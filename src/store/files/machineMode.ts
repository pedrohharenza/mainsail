export type FileMachineMode = 'laser' | 'cnc'

const headerSize = 1024
export interface LaserMetadata {
    generator?: string
    material?: string
    width?: number
    height?: number
    estimatedTime?: number
    passes?: number
    maxPower?: number
    speed?: number
}

interface FileHeader {
    mode: FileMachineMode | null
    laser?: LaserMetadata
}

const cache = new Map<string, { header: Promise<FileHeader | null>; mode: Promise<FileMachineMode | null> }>()

export function parseMachineMode(header: string): FileMachineMode | null {
    for (const raw of header.split(/\r\n?|\n/)) {
        const line = raw.trim()
        if (!line) continue
        if (!line.startsWith(';')) break
        const match = /^;\s*MACHINE_MODE\s*:\s*(.*)$/i.exec(line)
        if (!match) continue
        const mode = match[1].toLowerCase()
        return mode === 'laser' || mode === 'cnc' ? mode : null
    }
    return null
}

export function parseFileHeader(header: string): FileHeader {
    const mode = parseMachineMode(header)
    if (mode !== 'laser') return { mode }
    const fields = new Map<string, string>()
    for (const line of header.split(/\r\n?|\n/)) {
        if (!line.trim()) continue
        if (!line.trimStart().startsWith(';')) break
        const match = /^\s*;\s*([A-Z_]+)\s*:\s*(.+?)\s*$/i.exec(line)
        if (match) fields.set(match[1].toUpperCase(), match[2].trim())
    }
    const positive = (key: string) => {
        const raw = fields.get(key) ?? ''
        const value = Number(raw)
        return /^\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(value) && value > 0 ? value : undefined
    }
    const passes = positive('PASSES')
    const power = positive('MAX_POWER')
    return {
        mode,
        laser: {
            generator: fields.get('GENERATOR'),
            material: fields.get('MATERIAL'),
            width: positive('WIDTH'),
            height: positive('HEIGHT'),
            estimatedTime: positive('ESTIMATED_TIME'),
            passes: Number.isSafeInteger(passes) ? passes : undefined,
            maxPower: power && power <= 100 ? power : undefined,
            speed: positive('SPEED'),
        },
    }
}

async function readHeader(url: string): Promise<FileHeader> {
    const response = await fetch(url, { headers: { Range: 'bytes=0-' + (headerSize - 1) }, cache: 'no-cache' })
    if (!response.ok || !response.body) throw Error('G-code header unavailable')

    // Some servers ignore Range. Stop reading as soon as the header is available.
    const reader = response.body.getReader()
    const bytes = new Uint8Array(headerSize)
    let count = 0
    try {
        while (count < headerSize) {
            const { value, done } = await reader.read()
            if (done) break
            const part = value.subarray(0, headerSize - count)
            bytes.set(part, count)
            count += part.length
        }
    } finally {
        await reader.cancel()
    }
    const header = new TextDecoder().decode(bytes.subarray(0, count))
    // Never classify a value truncated at the byte limit.
    return parseFileHeader(count === headerSize ? header.replace(/[^\r\n]+$/, '') : header)
}

// Share in-flight reads across dashboard, browser and queue. A replacement gets a new version.
function cachedHeader(url: string, modified: number, size: number) {
    const key = JSON.stringify([url, modified, size])
    const cached = cache.get(key)
    if (cached) return cached
    const header = readHeader(url).catch(() => {
        cache.delete(key)
        return null
    })
    const request = { header, mode: header.then((result) => result?.mode ?? null) }
    if (cache.size >= 512) cache.delete(cache.keys().next().value!)
    cache.set(key, request)
    return request
}

export function getFileMachineMode(url: string, modified: number, size: number) {
    return cachedHeader(url, modified, size).mode
}

export function getFileHeader(url: string, modified: number, size: number) {
    return cachedHeader(url, modified, size).header
}
