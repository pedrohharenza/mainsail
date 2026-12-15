import { describe, expect, it } from 'vitest'
import { grid, viewport, workArea } from '@/components/panels/livePosition'

describe('live position geometry', () => {
    const area = workArea([-20, -10], [200, 100])!
    it('requires valid travel limits', () => {
        expect(workArea()).toBeNull()
        expect(workArea([0, 0], [100, 0])).toBeNull()
        expect(workArea([0, 0], [NaN, 50])).toBeNull()
    })
    it('keeps equal scale on rectangular beds with negative origins and Y pointing up', () => {
        const v = viewport(area, 1, { x: 0, y: 0 })
        expect(v.x(-20)).toBe(v.left)
        expect(v.y(-10)).toBe(v.bottom)
        expect(v.y(100)).toBeCloseTo(v.top)
        expect(v.x(50) - v.x(0)).toBeCloseTo(v.y(0) - v.y(50))
        const labels = grid(v.minX, v.width, v.pixels, true).filter((t) => t.major)
        expect(labels[0].value).toBe(-20)
        expect(labels.at(-1)?.value).toBe(200)
    })
    it('clamps panning to the work area when zoomed', () => {
        const v = viewport(area, 4, { x: 999, y: -999 })
        expect(v.y(-10)).toBe(v.bottom)
        expect(v.x(200)).toBeCloseTo(v.left + v.width)
        expect(v.minX).toBe(145)
    })
})
