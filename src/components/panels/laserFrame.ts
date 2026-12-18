export interface FrameBounds {
    minX: number
    minY: number
    maxX: number
    maxY: number
}

export const framePowers = [0.25, 0.5] as const
export const frameName = /^laser-frame-[a-f0-9]{32}\.gcode$/

// Build a fresh job from numbers only. Never copy commands from the selected file.
export function frameProgram(
    bounds: FrameBounds | null,
    percent: number,
    sMax: number,
    speed: number,
    minimum?: number[],
    maximum?: number[]
): string | null {
    if (!bounds || !minimum || !maximum || !framePowers.some((p) => p === percent)) return null
    if (!Number.isFinite(speed) || speed <= 0 || String(speed).includes('e')) return null
    const coords = [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY]
    const [x, y, right, top] = coords.map((n) => Number(n.toFixed(6)))
    if (right <= x || top <= y) return null
    if (!coords.every((n, i) => Number.isFinite(n) && n >= minimum[i % 2] && n <= maximum[i % 2])) return null
    if (x < minimum[0] || y < minimum[1] || right > maximum[0] || top > maximum[1]) return null
    const power = Number(((sMax * percent) / 100).toFixed(9))
    if (!Number.isFinite(power) || power <= 0 || power > (sMax * 0.5) / 100 || String(power).includes('e')) return null
    return [
        '; MACHINE_MODE: LASER',
        'G90',
        `G0 X${x} Y${y} F${speed}`,
        `M3 S${power}`,
        `G1 X${right} Y${y} F${speed}`,
        `G1 X${right} Y${top}`,
        `G1 X${x} Y${top}`,
        `G1 X${x} Y${y}`,
        'M5',
        '',
    ].join('\n')
}
