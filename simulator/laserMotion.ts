// Kinematic model for the simulator's built-in files and validated rectangular frames.
// Positions are in mm, velocities in mm/s and PWM duties in [0, 1].
import { LaserCoordinates } from '../src/components/panels/laserCoordinates.ts'

interface Limits {
    max_velocity: number
    max_accel: number
    square_corner_velocity: number
    axis_minimum: number[]
    axis_maximum: number[]
}

interface Segment {
    restart: boolean
    start: number[]
    end: number[]
    length: number
    feed: number
    limit: number
    power: number
    dynamic: boolean
    offset: number
}

function junction(a: Segment, b: Segment, cornerSpeed: number) {
    if (!a.power || !b.power) return 0
    const dot = (a.end[0] - a.start[0]) * (b.end[0] - b.start[0]) + (a.end[1] - a.start[1]) * (b.end[1] - b.start[1])
    const cosine = Math.max(-1, Math.min(1, dot / (a.length * b.length)))
    const half = Math.sqrt((1 + cosine) / 2)
    // Junction deviation chosen to give square_corner_velocity at a right angle.
    const corner = half === 1 ? Infinity : cornerSpeed * Math.sqrt(((Math.SQRT2 - 1) * half) / (1 - half))
    return Math.min(a.limit, b.limit, corner)
}

function profile(segment: Segment, entry: number, exit: number, accel: number) {
    const peak = Math.min(segment.limit, Math.sqrt(accel * segment.length + (entry ** 2 + exit ** 2) / 2))
    const up = (peak - entry) / accel
    const down = (peak - exit) / accel
    const ramp = ((peak + entry) * up) / 2
    const cruise = Math.max(0, (segment.length - ramp - ((peak + exit) * down) / 2) / peak)
    const duration = up + cruise + down
    function sample(time: number) {
        if (time >= duration) return { speed: exit, distance: segment.length }
        if (time < up) return { speed: entry + accel * time, distance: (entry + (accel * time) / 2) * time }
        if (time < up + cruise) return { speed: peak, distance: ramp + (time - up) * peak }
        const left = duration - time
        return { speed: exit + accel * left, distance: segment.length - (exit + (accel * left) / 2) * left }
    }
    return { ...segment, duration, entry, sample }
}

export function planLaserMotion(
    body: string,
    start: number[],
    limits: Limits,
    sMax: number,
    continuous: boolean,
    origin?: number[]
) {
    const coords = new LaserCoordinates(origin)
    let restart = true
    const segments: Segment[] = []
    let position = start.slice(0, 2)
    let mode = 'M5'
    let power = 0
    let feed = 25
    let offset = 0
    for (const line of body.trimEnd().split('\n')) {
        offset += line.length + 1
        if (line.startsWith(';')) continue
        const [cmd, ...words] = line.split(/\s+/)
        const args = Object.fromEntries(words.map((word) => [word[0], Number(word.slice(1))]))
        if (coords.apply(cmd, args, position[0], position[1])) {
            if (['G54', 'G92', 'G92.1'].includes(cmd)) restart = true
            continue
        }
        if (args.S !== undefined) power = args.S / sMax
        if (args.F !== undefined) feed = args.F / 60
        if (!(power >= 0 && power <= 1 && feed > 0 && Number.isFinite(feed))) throw Error('Invalid laser power or feed')
        if (['M3', 'M4', 'M5'].includes(cmd)) {
            mode = cmd
            if (cmd === 'M5') power = 0
            continue
        }
        if (cmd !== 'G0' && cmd !== 'G1') throw Error('Unsupported virtual motion command')
        const end = [coords.target(0, position[0], args.X), coords.target(1, position[1], args.Y)]
        if (!end.every((v, i) => v >= limits.axis_minimum[i] && v <= limits.axis_maximum[i]))
            throw Error('Move out of range')
        const length = Math.hypot(end[0] - position[0], end[1] - position[1])
        if (!length) continue
        segments.push({
            restart,
            start: position,
            end,
            length,
            feed,
            limit: Math.min(feed, limits.max_velocity),
            power: cmd === 'G1' && mode !== 'M5' ? power : 0,
            dynamic: mode === 'M4',
            offset,
        })
        position = end
        restart = false
    }
    const speeds = new Array<number>(segments.length + 1).fill(0)
    if (continuous) {
        // Forward and backward passes keep short moves within the acceleration limit.
        for (let i = 1; i < segments.length; i++) {
            if (segments[i].restart) continue
            const prev = segments[i - 1]
            speeds[i] = Math.min(
                junction(prev, segments[i], limits.square_corner_velocity),
                Math.sqrt(speeds[i - 1] ** 2 + 2 * limits.max_accel * prev.length)
            )
        }
        for (let i = segments.length - 1; i > 0; i--)
            speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i + 1] ** 2 + 2 * limits.max_accel * segments[i].length))
    }
    return segments.map((segment, i) => profile(segment, speeds[i], speeds[i + 1], limits.max_accel))
}

export class LaserMotion {
    private index = 0
    private elapsed = 0
    constructor(private readonly moves: ReturnType<typeof planLaserMotion>) {}

    tick(dt: number) {
        this.elapsed += dt
        let move = this.moves[this.index]
        while (move && this.elapsed >= move.duration && this.index < this.moves.length - 1) {
            this.elapsed -= move.duration
            move = this.moves[++this.index]
        }
        if (!move) return null
        const { speed, distance } = move.sample(this.elapsed)
        const position = move.end.map((v, i) => move.start[i] + ((v - move.start[i]) * distance) / move.length)
        const done = this.elapsed >= move.duration
        const duty = done || speed <= 0 ? 0 : move.power * (move.dynamic ? Math.min(1, speed / move.feed) : 1)
        return { position, speed, duty, done, move, count: this.index + 1 }
    }
}
