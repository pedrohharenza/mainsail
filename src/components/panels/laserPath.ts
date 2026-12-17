import type { KlipperPrinterObjectMap } from '@/types/klipper'
import type { FrameBounds } from './laserFrame.ts'

// Keep the preview dialect aligned with klippy/extras/laser_gcode.py.
// Only numeric coordinates are emitted. File contents are never sent to the printer.
const parameters: Record<string, string> = {
    G0: 'XYFS',
    G1: 'XYFS',
    G17: '',
    G21: '',
    G90: '',
    G91: '',
    G92: 'XY',
    G94: '',
    M3: 'S',
    M4: 'S',
    M5: '',
    M2: '',
    M30: '',
    S: 'S',
    F: 'F',
}

export type LaserPath = {
    frame: FrameBounds | null
    positionDependent: boolean
    travel: string
    engraving: string
    segments: Float64Array
    minX: number
    minY: number
    maxX: number
    maxY: number
}
export type PreviewResult = LaserPath | { error: 'Invalid' | 'Empty' | 'Large' | 'ReadError'; line?: number }

export function parseLaserPath(text: string): PreviewResult {
    const word = /([A-Z])\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*/y
    const travel: string[] = []
    const engraving: string[] = []
    // Preserve execution order across travel and engraving, including G92 resets.
    const segments: number[] = []
    let absolute = true
    let enabled = false
    let ended = false
    let power = 0
    let frame: FrameBounds | null = null
    let knownX = false,
        knownY = false,
        positionDependent = false
    let x = 0,
        y = 0
    let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity
    let line = 0
    for (const raw of text.split(/\r\n?|\n/)) {
        line++
        const block = raw
            .split(';', 1)[0]
            .replace(/\([^()]*\)/g, ' ')
            .trim()
            .toUpperCase()
        if (!block) continue
        const invalid = { error: 'Invalid', line } as const
        if (ended) return invalid
        word.lastIndex = 0
        let command = ''
        const args: Record<string, number> = {}
        while (word.lastIndex < block.length) {
            const match = word.exec(block)
            if (!match) return invalid
            const [, letter, token] = match
            if (!command) {
                if (letter === 'G' || letter === 'M') {
                    if (!/^\d+$/.test(token)) return invalid
                    command = letter + Number(token)
                    if (!Object.hasOwn(parameters, command)) return invalid
                    continue
                }
                command = letter
            }
            if (!parameters[command]?.includes(letter) || letter in args || !Number.isFinite(Number(token)))
                return invalid
            args[letter] = Number(token)
        }
        if (args.F <= 0 || args.S < 0) return invalid
        power = args.S ?? power
        switch (command) {
            case 'M3':
            case 'M4':
                enabled = true
                break
            case 'M2':
            case 'M30':
            case 'M5':
                enabled = false
                power = 0
                ended = command !== 'M5'
                break
            case 'G90':
            case 'G91':
                absolute = command === 'G90'
                break
            case 'G92':
                if (!('X' in args || 'Y' in args)) return invalid
                positionDependent = true
                x = args.X ?? x
                y = args.Y ?? y
                break
            case 'G0':
            case 'G1': {
                const powered = command === 'G1' && enabled && power > 0
                // Physical sessions start at the current XY, previews at (0, 0).
                if (powered && (!knownX || !knownY)) positionDependent = true
                if (absolute && 'X' in args) knownX = true
                if (absolute && 'Y' in args) knownY = true
                const nextX = absolute ? (args.X ?? x) : x + (args.X ?? 0)
                const nextY = absolute ? (args.Y ?? y) : y + (args.Y ?? 0)
                if (nextX === x && nextY === y) break
                if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return invalid
                if (travel.length + engraving.length >= 200000) return { error: 'Large' }
                const path = powered ? engraving : travel
                if (powered) {
                    frame ??= { minX: x, minY: y, maxX: x, maxY: y }
                    frame.minX = Math.min(frame.minX, x, nextX)
                    frame.minY = Math.min(frame.minY, y, nextY)
                    frame.maxX = Math.max(frame.maxX, x, nextX)
                    frame.maxY = Math.max(frame.maxY, y, nextY)
                }
                segments.push(x, y, nextX, nextY)
                path.push('M' + x + ' ' + y + 'L' + nextX + ' ' + nextY)
                minX = Math.min(minX, x, nextX)
                minY = Math.min(minY, y, nextY)
                maxX = Math.max(maxX, x, nextX)
                maxY = Math.max(maxY, y, nextY)
                x = nextX
                y = nextY
            }
        }
    }
    if (!travel.length && !engraving.length) return { error: 'Empty' }
    return {
        frame,
        positionDependent,
        travel: travel.join(''),
        engraving: engraving.join(''),
        segments: new Float64Array(segments),
        minX,
        minY,
        maxX,
        maxY,
    }
}

export function simulatedSegment(path: LaserPath, laser?: KlipperPrinterObjectMap['laser']) {
    if (!laser?.simulation || laser.fault) return null
    const paused = laser.file_state === 'paused'
    if (!paused && (laser.file_state !== 'running' || laser.source !== 'file' || laser.state !== 'active')) return null
    const count = laser.move_count ?? 0
    const end = count * 4
    if (!Number.isInteger(count) || count < 1 || end > path.segments.length) return null
    const [x, y, toX, toY] = path.segments.subarray(end - 4, end)
    // Ignore stale paths while a newly selected file is loading.
    if (laser.preview_position?.[0] !== toX || laser.preview_position?.[1] !== toY) return null
    const duration = laser.last_move?.duration ?? 0
    const remaining = laser.preview_resume_remaining ?? (paused ? 0 : duration)
    if (!Number.isFinite(remaining) || remaining < 0 || remaining > duration) return null
    const fraction = duration > 0 ? remaining / duration : 0
    const startX = toX + (x - toX) * fraction
    const startY = toY + (y - toY) * fraction
    return {
        count,
        x: startX,
        y: startY,
        toX: paused ? startX : toX,
        toY: paused ? startY : toY,
        seconds: !paused && laser.moving ? remaining : 0,
    }
}
