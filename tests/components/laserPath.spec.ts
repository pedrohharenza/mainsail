import { describe, it, expect } from 'vitest'
import { parseLaserPath, simulatedSegment } from '@/components/panels/laserPath'
import { frameProgram } from '@/components/panels/laserFrame'

describe('laser file preflight', () => {
    const limits = { start: [10, 20], minimum: [-5, 0], maximum: [200, 220] }
    it('checks unpowered travel after a burn with G54 and a cleared temporary offset', () => {
        const file = 'G54\r\nG0 X0 Y0\r\nM3 S100\r\nG1 X10\r\nM5\r\nG92 X0\r\nG92.1\r\nG0 X176'
        expect(parseLaserPath(file, [25, 10], limits)).toEqual({
            error: 'OutOfBounds',
            line: 8,
            axis: 'X',
            target: 201,
            min: -5,
            max: 200,
        })
        expect(parseLaserPath(file, [24, 10], limits)).toBeNull()
    })
    it('uses current XY for relative moves and includes both machine limits', () => {
        expect(parseLaserPath('G91\nG0 X-15 Y200', [40, 50], limits)).toBeNull()
        expect(parseLaserPath('G91\nG1 Y1\nG0 Y-22', [0, 0], limits)).toMatchObject({
            error: 'OutOfBounds',
            line: 3,
            axis: 'Y',
            target: -1,
        })
    })
})

describe('rectangular laser frame', () => {
    it('excludes travel and zero power moves and uses the configured power scale', () => {
        const path = parseLaserPath('G0 X20 Y30\nM3 S100\nG91\nG1 X20 Y10\nG1 X100 S0\nG0 Y90')
        if ('error' in path) throw Error(path.error)
        expect(path.frame).toEqual({ minX: 20, minY: 30, maxX: 40, maxY: 40 })
        expect(frameProgram(path.frame, 0.25, 1000, 3000, [0, 0], [50, 50])).toContain('M3 S2.5\n')
        expect(frameProgram(path.frame, 0.5, 255, 3000, [0, 0], [50, 50])).toContain('M3 S1.275\n')
        expect(path.positionDependent).toBe(false)
    })

    it('rejects unsupported power, missing scale, invalid rectangles and machine limit violations', () => {
        const box = { minX: 1, minY: 5, maxX: 60, maxY: 80 }
        for (const speed of [0, -1, NaN, Infinity, 1e-8])
            expect(frameProgram(box, 0.25, 1000, speed, [0, 0], [100, 100])).toBeNull()
        for (const power of [0, 0.1, 0.2, 1, 2, NaN])
            expect(frameProgram(box, power, 1000, 3000, [0, 0], [100, 100])).toBeNull()
        expect(frameProgram(box, 0.5, NaN, 3000, [0, 0], [100, 100])).toBeNull()
        expect(frameProgram(box, 0.5, 1000, 3000, [0, 0], [60, 79])).toBeNull()
        expect(frameProgram({ ...box, maxX: 1 }, 0.5, 1000, 3000, [0, 0], [100, 100])).toBeNull()
        expect(parseLaserPath('G0 X20 Y50')).toMatchObject({ frame: null })
        expect(parseLaserPath('M3 S1\nG1 X50 Y50')).toMatchObject({ positionDependent: true })
        expect(parseLaserPath('G92 X10\nM3 S1\nG1 X40 Y50')).toMatchObject({ positionDependent: true })
    })
})

describe('local laser preview', () => {
    it('separates powered lines from rapid travel, zero power and stopped motion', () => {
        const path = parseLaserPath(
            'g00 x10y20 (start)\r\nM04 S150\nG01 X30 ; cut\nG0Y40\nG1S0X20\nS100\nG1Y50\nM05\nG1Y60'
        )
        expect(path).toEqual({
            frame: { minX: 10, minY: 20, maxX: 30, maxY: 50 },
            positionDependent: false,
            travel: 'M0 0L10 20M30 20L30 40M30 40L20 40M20 50L20 60',
            engraving: 'M10 20L30 20M20 40L20 50',
            segments: new Float64Array([
                0, 0, 10, 20, 10, 20, 30, 20, 30, 20, 30, 40, 30, 40, 20, 40, 20, 40, 20, 50, 20, 50, 20, 60,
            ]),
            minX: 0,
            minY: 0,
            maxX: 30,
            maxY: 60,
        })
    })
    it('keeps the path in machine coordinates across G92 without drawing a connecting line', () => {
        expect(parseLaserPath('G21\nG92 X10 Y-2\nG91\nM3\nG1 X-1 Y.5 S200 F300\nG90\nG1 X0\nM30')).toMatchObject({
            travel: '',
            engraving: 'M0 0L-1 0.5M-1 0.5L-10 0.5',
            minY: 0,
        })
    })
    it('uses G54 only on selection and clears G92 without clearing the work origin', () => {
        const origin = [40, 30]
        expect(
            parseLaserPath('G54\nG0 X10 Y5\nG92 X0\nG54\nM3 S1\nG1 X3\nG92.1\nG1 X3\nG91\nG1 Y2', origin)
        ).toMatchObject({
            engraving: 'M50 35L53 35M53 35L43 35M43 35L43 37',
            frame: { minX: 43, maxX: 53, minY: 35, maxY: 37 },
            positionDependent: false,
            g54Origin: origin,
        })
        expect(parseLaserPath('G0 X1 Y2', origin)).toMatchObject({ travel: 'M0 0L1 2' })
    })
    it.each([
        'G54 X2',
        'G92.1 X0',
        'G92.2',
        'G2 X1',
        'G20',
        'G1 X1 X2',
        'G1 X+',
        'G1 X0 Z1',
        'S-1',
        'F0',
        'G92',
        '<svg>',
    ])('rejects %s without returning a partial path', (command) => {
        expect(parseLaserPath('G1 X2\n; test\n' + command)).toEqual({ error: 'Invalid', line: 3 })
    })
    it('rejects commands after the program ends and handles empty files', () => {
        expect(parseLaserPath('G1 X1\nM2\nG0 X10')).toEqual({ error: 'Invalid', line: 3 })
        expect(parseLaserPath('G21\nM5\n; empty')).toEqual({ error: 'Empty' })
    })
})

describe('laser file simulation marker', () => {
    const path = parseLaserPath(
        'G0 X10 Y10\nM4 S500\nG1 X30 Y10 F120\nG1 X30 Y30\nG1 X10 Y30\nG1 X10 Y10\nM5\nG0 X0 Y0'
    )
    if ('error' in path) throw Error(path.error)
    const status = {
        state: 'active',
        simulation: true,
        armed: true,
        moving: true,
        fault: null,
        pwm_duty: 0,
        simulated_power: 0.5,
        source: 'file',
        file_state: 'running',
        move_count: 2,
        preview_position: [30, 10],
        last_move: { duration: 10.001 },
    }
    it('tracks the current segment independently of physical coordinates', () => {
        expect(simulatedSegment(path, status)).toEqual({ count: 2, x: 10, y: 10, toX: 30, toY: 10, seconds: 10.001 })
        expect(simulatedSegment(path, { ...status, move_count: 6, preview_position: [0, 0] })).toMatchObject({
            x: 10,
            y: 10,
            toX: 0,
            toY: 0,
        })
    })
    it('holds and continues a partially simulated move', () => {
        const move = { ...status, last_move: { duration: 10 }, preview_resume_remaining: 6 }
        expect(simulatedSegment(path, { ...move, file_state: 'paused', source: null, state: 'idle' })).toMatchObject({
            toX: 18,
            toY: 10,
            seconds: 0,
        })
        expect(simulatedSegment(path, move)).toMatchObject({ x: 18, y: 10, toX: 30, toY: 10, seconds: 6 })
    })
    it('holds the completed endpoint while paused on older hosts', () => {
        expect(simulatedSegment(path, { ...status, file_state: 'paused', source: null, state: 'idle' })).toMatchObject({
            seconds: 0,
            toX: 30,
            toY: 10,
        })
    })
    it.each([
        { simulation: false },
        { source: 'console' },
        { file_state: 'complete' },
        { file_state: 'cancelled' },
        { move_count: 7 },
        { preview_position: [0, 0] },
        { fault: 'test' },
    ])('ignores inactive or mismatched status %o', (change) => {
        expect(simulatedSegment(path, { ...status, ...change })).toBeNull()
    })
})
