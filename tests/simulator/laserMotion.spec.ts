import { describe, expect, it, vi } from 'vitest'
import { Moonraker, files } from '../../simulator/moonraker'
import { planLaserMotion, LaserMotion } from '../../simulator/laserMotion'
import { frameProgram } from '../../src/components/panels/laserFrame'
import { parseLaserPath } from '../../src/components/panels/laserPath'

const config = {
    enable_pwm: true,
    enable_motion_sync: true,
    continuous_motion: true,
    s_max: 1000,
    pwm_cycle_time: 0.002,
    arm_timeout: 5,
}

function setup() {
    const api = new Moonraker(vi.fn())
    const script = (command: string) => api.request('printer.gcode.script', { script: command })
    script('SET_MACHINE_MODE MODE=laser')
    const configure = (values = config) => api.request('simulator.laser.configure', { config: values })
    const arm = () => api.request('simulator.laser.arm')
    const start = (filename = 'laser-outline.gcode') => api.request('printer.print.start', { filename })
    return { api, script, configure, arm, start, status: api.machine.status }
}

describe('virtual laser hardware', () => {
    it.each([
        ['laser-g54.gcode', 40, 25],
        ['laser-outline.gcode', 100, 100],
        ['laser-arrow.gcode', 120, 70],
        ['laser-joins.gcode', 160, 100],
    ] as const)('anchors %s at G54 and fits at the far bed corner', (filename, width, height) => {
        const { api, configure, script, arm, start, status } = setup()
        const body = files.get(filename)!
        expect(body).toContain('G90\nG54\nG92.1\n')
        const x = 220 - width
        const y = 220 - height
        const path = parseLaserPath(body, [x, y])
        expect(path).toMatchObject({
            g54Origin: [x, y],
            frame: { minX: x, minY: y, maxX: 220, maxY: 220 },
        })
        configure()
        for (const origin of [
            [0, 0],
            [x, y],
        ]) {
            script('LASER_SET_G54 X=' + origin[0] + ' Y=' + origin[1])
            arm()
            start(filename)
            api.tick(30)
            expect(status.laser.file_state).toBe('complete')
        }
    })

    it('limits each aim to one stationary hold even if release never arrives', () => {
        const { api, script, status, arm, configure } = setup()
        const aim = 'LASER_AIM PERCENT=0.25 MOTION=0'
        expect(() => script(aim)).toThrow()
        script('ARM_LASER')
        for (const power of [0.1, 1, 2]) {
            expect(() => script('LASER_AIM PERCENT=' + power + ' MOTION=0')).toThrow()
        }
        script(aim)
        expect(status.laser.simulated_power).toBe(0.0025)
        expect(status.laser.pwm_duty).toBe(0)
        expect(() => script('G1 X20')).toThrow()
        expect(() => script(aim)).toThrow()
        api.tick(5)
        expect(status.laser.armed).toBe(false)
        expect(status.laser.simulated_power).toBe(0)
        configure()
        arm()
        expect(() => script(aim)).toThrow()
        script('LASER_AIM PERCENT=0.5 MOTION=1')
        expect(status.laser.pwm_duty).toBe(0.005)
        script('LASER_OFF')
        expect(status.laser.pwm_duty).toBe(0)
        expect(status.laser.armed).toBe(false)
    })

    it('shares G54 across preview, framing and motion and never applies it twice', () => {
        const { api, script, status, arm, start, configure } = setup()
        const filename = 'laser-g54.gcode'
        script('LASER_SET_G54')
        expect(status.laser.g54_origin).toEqual([110, 110])
        expect(() => script('LASER_SET_G54 X=221 Y=0')).toThrow()
        script('LASER_SET_G54 X=40 Y=30')
        expect(status.toolhead.position).toEqual([110, 110, 5, 0])
        const path = parseLaserPath(files.get(filename)!, status.laser.g54_origin)
        if ('error' in path) throw Error(path.error)
        expect(path.frame).toEqual({ minX: 40, minY: 30, maxX: 80, maxY: 55 })
        script('ARM_LASER')
        expect(() => script('LASER_SET_G54')).toThrow()
        start(filename)
        for (let i = 0; i < 60; i++) api.tick(0.1)
        expect(status.laser.preview_position).toEqual([40, 30])
        configure()
        arm()
        start(filename)
        api.tick(10)
        expect(status.toolhead.position).toEqual([40, 30, 5, 0])
        const frame = 'laser-frame-' + 'c'.repeat(32) + '.gcode'
        api.upload(frame, frameProgram(path.frame, 0.25, 1000, 3000, [0, 0], [220, 220])!)
        arm()
        start(frame)
        api.tick(10)
        expect(status.toolhead.position).toEqual([40, 30, 5, 0])
        script('LASER_SET_G54 X=200 Y=210')
        arm()
        expect(() => start(filename)).toThrow('out of range')
    })
    it('validates settings, homing and idle state, and expires the configured arming window', () => {
        const { api, configure, arm, script, status } = setup()
        expect(arm).toThrow()
        for (const patch of [
            { enable_pwm: false },
            { enable_motion_sync: false },
            { s_max: 0 },
            { pwm_cycle_time: 0.03 },
            { arm_timeout: -1 },
        ])
            expect(() => configure({ ...config, ...patch })).toThrow()
        configure()
        arm()
        expect(status.laser).toMatchObject({ simulation: false, motion_armed: true, pwm_duty: 0 })
        expect(() => configure()).toThrow()
        api.tick(5)
        expect(status.laser).toMatchObject({ simulation: true, motion_armed: false, armed: false })
        script('M84')
        expect(arm).toThrow('Home XY')
        expect(setup().status.laser.motion_sync_enabled).toBe(false)
    })

    it('moves from actual XY, keeps travel dark, pauses and rearms only in motion mode', () => {
        const { api, configure, arm, start, script, status } = setup()
        configure()
        script('LASER_SET_G54 X=60 Y=60')
        arm()
        start()
        api.tick(0.5)
        expect(status.toolhead.position[0]).toBeLessThan(110)
        expect(status.toolhead.position[0]).toBeGreaterThan(60)
        expect(status.laser.pwm_duty).toBe(0)
        api.tick(1.5)
        expect(status.laser.pwm_duty).toBeCloseTo(0.5)
        expect(status.laser.pwm_pulse_time).toBeCloseTo(0.001, 8)
        expect(status.motion_report.live_position).toEqual(status.gcode_move.gcode_position)
        const before = status.toolhead.position
        script('PAUSE')
        api.tick(1)
        expect(status.laser).toMatchObject({ simulation: false, motion_armed: false, pwm_duty: 0 })
        expect(status.toolhead.position).toEqual(before)
        expect(() => script('ARM_LASER')).toThrow('same mode')
        expect(() => script('RESUME')).toThrow()
        expect(() => configure()).toThrow()
        arm()
        script('RESUME')
        api.tick(0.2)
        expect(status.toolhead.position[0]).toBeGreaterThan(before[0])
        api.tick(20)
        expect(status.toolhead.position).toEqual([60, 60, 5, 0])
        expect(status.laser).toMatchObject({ simulation: true, armed: false, pwm_duty: 0, file_state: 'complete' })
    })

    it('preserves stationary preview behavior even with virtual hardware enabled', () => {
        const { api, configure, script, start, status } = setup()
        configure()
        script('LASER_SET_G54 X=60 Y=60')
        script('ARM_LASER')
        start()
        for (let i = 0; i < 25; i++) api.tick(0.1)
        expect(status.laser).toMatchObject({ simulated_power: 0.5, simulation: true, pwm_duty: 0 })
        expect(status.toolhead.position).toEqual([110, 110, 5, 0])
    })

    it('keeps straight joins moving, limits right angles, stops at reversals and scales M4', () => {
        const { status } = setup()
        const plan = (continuous: boolean) =>
            planLaserMotion(files.get('laser-joins.gcode')!, [110, 110], status.toolhead, 1000, continuous)
        const moves = plan(true)
        expect(moves[1].sample(0).speed).toBe(0)
        expect(moves[2].sample(0).speed).toBe(100)
        expect(moves[5].sample(0).speed).toBeCloseTo(5)
        expect(new LaserMotion(moves.slice(5)).tick(0)?.duty).toBeCloseTo(0.025)
        expect(plan(false).every((m) => m.sample(0).speed === 0 && m.sample(m.duration).speed === 0)).toBe(true)
        const reverse = planLaserMotion('M3 S100\nG1 X150\nG1 X50', [110, 110], status.toolhead, 1000, true)
        expect(reverse[1].sample(0).speed).toBe(0)
    })

    it('executes generated frames with constant duty using the configured S scale and stops immediately', () => {
        const { api, configure, script, start, status } = setup()
        configure({ ...config, s_max: 255 })
        const filename = 'laser-frame-' + 'b'.repeat(32) + '.gcode'
        api.upload(
            filename,
            frameProgram({ minX: 60, minY: 60, maxX: 160, maxY: 160 }, 0.5, 255, 3000, [0, 0], [220, 220])!
        )
        script('LASER_ARM MOTION=1')
        start(filename)
        api.tick(2)
        expect(status.laser.pwm_duty).toBeCloseTo(0.005, 8)
        expect(status.toolhead.position[1]).toBe(60)
        script('LASER_OFF')
        const stopped = status.toolhead.position
        api.tick(2)
        expect(status.toolhead.position).toEqual(stopped)
        expect(status.laser).toMatchObject({ file_state: 'cancelled', pwm_duty: 0, armed: false })
    })
})
