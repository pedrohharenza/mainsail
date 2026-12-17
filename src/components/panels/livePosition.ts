export interface Point {
    x: number
    y: number
}

export function workArea(min?: number[], max?: number[]) {
    if (!min || !max || ![min[0], min[1], max[0], max[1]].every(Number.isFinite)) return null
    const width = max[0] - min[0]
    const height = max[1] - min[1]
    if (!Number.isFinite(width + height) || width <= 0 || height <= 0) return null
    return { x: min[0], y: min[1], width, height }
}

type Area = NonNullable<ReturnType<typeof workArea>>

// Keep the same scale on both axes. Machine Y increases upwards, SVG Y downwards.
export function viewport(area: Area, zoom: number, center: Point) {
    // Reserve 38 units for Y labels and 18 for the rightmost X label.
    const scale = 344 / Math.max(area.width, area.height)
    const width = area.width * scale
    const height = area.height * scale
    const left = 38 + (344 - width) / 2
    const top = 16
    const bottom = top + height
    const start = (min: number, span: number, focus: number) =>
        Math.max(min, Math.min(min + span - span / zoom, focus - span / (2 * zoom)))
    const minX = start(area.x, area.width, center.x)
    const minY = start(area.y, area.height, center.y)
    const pixels = scale * zoom
    const x = (value: number) => left + (value - minX) * pixels
    const y = (value: number) => bottom - (value - minY) * pixels
    return { left, top, bottom, width, height, pixels, minX, minY, x, y }
}

// Major divisions use 1, 2 or 5 times a power of ten, with five minor cells each.
export function grid(min: number, length: number, pixels: number, showLimits = false) {
    const target = 48 / pixels
    const unit = 10 ** Math.floor(Math.log10(target))
    const step = (([1, 2, 5, 10].find((n) => n * unit >= target) ?? 10) * unit) / 5
    const first = Math.ceil(min / step)
    const last = Math.floor((min + length / pixels) / step)
    const ticks = Array.from({ length: last - first + 1 }, (_, i) => {
        const index = first + i
        const value = Number((index * step).toPrecision(10))
        const offset = (value - min) * pixels
        const major = index % 5 === 0 && (!showLimits || Math.min(offset, length - offset) >= 36)
        return { value, major }
    })
    if (!showLimits || length < 36) return ticks
    const max = Number((min + length / pixels).toPrecision(10))
    return [
        { value: min, major: true },
        ...ticks.filter((t) => t.value > min && t.value < max),
        { value: max, major: true },
    ]
}
