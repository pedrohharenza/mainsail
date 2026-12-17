import { describe, expect, it, vi } from 'vitest'
import { Moonraker, files } from '../../simulator/moonraker'
import { planLaserMotion, LaserMotion } from '../../simulator/laserMotion'
import { frameProgram } from '../../src/components/panels/laserFrame'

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
        api.upload(filename, frameProgram({ minX: 60, minY: 60, maxX: 160, maxY: 160 }, 0.5, 255, [0, 0], [220, 220])!)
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
