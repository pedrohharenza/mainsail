// Manual XY speeds are stored in mm/s. The selector and frame G-code use mm/min.
export const defaultXySpeed = 10

export function xySpeedMmMin(value?: number): number {
    const speed = Number(value)
    const mmPerSecond = Number.isFinite(speed) && speed > 0 ? speed : defaultXySpeed
    return Number((mmPerSecond * 60).toPrecision(15))
}
