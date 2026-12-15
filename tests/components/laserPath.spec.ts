import { describe, it, expect } from 'vitest'
import { parseLaserPath } from '@/components/panels/laserPath'

describe('local laser preview', () => {
    it('separates powered lines from rapid travel, zero power and stopped motion', () => {
        const path = parseLaserPath(
            'g00 x10y20 (start)\r\nM04 S150\nG01 X30 ; cut\nG0Y40\nG1S0X20\nS100\nG1Y50\nM05\nG1Y60'
        )
        expect(path).toEqual({
            travel: 'M0 0L10 20M30 20L30 40M30 40L20 40M20 50L20 60',
            engraving: 'M10 20L30 20M20 40L20 50',
            minX: 0,
            minY: 0,
            maxX: 30,
            maxY: 60,
        })
    })
    it('uses the fork’s G92 preview position without drawing a connecting line', () => {
        expect(parseLaserPath('G21\nG92 X10 Y-2\nG91\nM3\nG1 X-1 Y.5 S200 F300\nG90\nG1 X0\nM30')).toMatchObject({
            travel: '',
            engraving: 'M10 -2L9 -1.5M9 -1.5L0 -1.5',
            minY: -2,
        })
    })
    it.each(['G2 X1', 'G20', 'G1 X1 X2', 'G1 X+', 'G1 X0 Z1', 'S-1', 'F0', 'G92', '<svg>'])(
        'rejects %s without returning a partial path',
        (command) => {
            expect(parseLaserPath('G1 X2\n; test\n' + command)).toEqual({ error: 'Invalid', line: 3 })
        }
    )
    it('rejects commands after the program ends and handles empty files', () => {
        expect(parseLaserPath('G1 X1\nM2\nG0 X10')).toEqual({ error: 'Invalid', line: 3 })
        expect(parseLaserPath('G21\nM5\n; empty')).toEqual({ error: 'Empty' })
    })
})
