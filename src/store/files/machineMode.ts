export type FileMachineMode = 'laser' | 'cnc'

const headerSize = 1024
const cache = new Map<string, Promise<FileMachineMode | null>>()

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

async function readMode(url: string): Promise<FileMachineMode | null> {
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
    return parseMachineMode(count === headerSize ? header.replace(/[^\r\n]+$/, '') : header)
}

// Share in-flight reads across dashboard, browser and queue. A replacement gets a new version.
export function getFileMachineMode(url: string, modified: number, size: number): Promise<FileMachineMode | null> {
    const key = JSON.stringify([url, modified, size])
    const cached = cache.get(key)
    if (cached) return cached
    const request = readMode(url).catch(() => {
        cache.delete(key)
        return null
    })
    if (cache.size >= 512) cache.delete(cache.keys().next().value!)
    cache.set(key, request)
    return request
}
