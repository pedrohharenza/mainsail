import type { VirtualLaserConfig } from '../src/types/klipper/index.ts'
import { framePowers } from '../src/components/panels/laserFrame.ts'
import { LaserCoordinates } from '../src/components/panels/laserCoordinates.ts'

const defaults: VirtualLaserConfig = {
    enable_pwm: false,
    enable_motion_sync: false,
    continuous_motion: false,
    s_max: 1000,
    arm_timeout: 60,
    pwm_cycle_time: 0.001,
}
interface PreviewMove {
    command: string
    position: number[]
    duration: number
    speed: number
    power: number
    mode: string
}

function initialStatus(config = { ...defaults }, g54_origin = [0, 0]) {
    return {
        g54_origin,
        simulator_config: config,
        pwm_enabled: config.enable_pwm,
        motion_sync_enabled: config.enable_motion_sync,
        continuous_motion: config.continuous_motion,
        motion_armed: false,
        host_watchdog: 'idle',
        interlock: 'closed',
        pwm_pulse_time: 0,
        entry_speed: 0,
        simulation: true,
        aim_enabled: config.enable_motion_sync,
        aim_timeout: 5,
        aim_preview_timeout: 5,
        s_max: config.s_max,
        armed: false,
        state: 'idle',
        file_state: 'idle',
        source: null as string | null,
        moving: false,
        fault: null,
        arm_timeout: config.arm_timeout,
        pwm_duty: 0,
        simulated_power: 0,
        power_mode: 'off',
        requested_power: 0,
        preview_position: [0, 0],
        preview_speed: 0,
        preview_duration: 0,
        preview_resume_remaining: null as number | null,
        move_count: 0,
        last_move: null as PreviewMove | null,
    }
}

export class LaserPreview {
    readonly status = initialStatus()
    private armTime = 0
    private remaining = 0
    private feed = 1500
    private coords = new LaserCoordinates()
    private power = 0

    constructor(private readonly limits: { max_velocity: number; max_accel: number }) {}

    configure(config: VirtualLaserConfig) {
        if (
            !config ||
            typeof config.enable_pwm !== 'boolean' ||
            typeof config.enable_motion_sync !== 'boolean' ||
            typeof config.continuous_motion !== 'boolean' ||
            (config.enable_motion_sync && !config.enable_pwm) ||
            (config.continuous_motion && !config.enable_motion_sync) ||
            !Number.isFinite(config.s_max) ||
            config.s_max <= 0 ||
            !Number.isFinite(config.arm_timeout) ||
            config.arm_timeout <= 0 ||
            !Number.isFinite(config.pwm_cycle_time) ||
            config.pwm_cycle_time < 0.001 ||
            config.pwm_cycle_time > 0.025
        )
            throw Error('Invalid virtual laser settings')
        Object.assign(this.status, initialStatus({ ...config }, this.status.g54_origin))
    }

    arm(motion = false) {
        const s = this.status
        if (s.state !== 'idle') throw Error('Laser is already armed')
        if (motion && !s.motion_sync_enabled) throw Error('Enable virtual synchronized motion first')
        if (s.file_state === 'paused' && s.simulation === motion)
            throw Error('Rearm in the same mode as the paused job')
        this.armTime = s.arm_timeout
        s.state = 'armed'
        s.armed = true
        s.simulation = !motion
        s.motion_armed = motion
        s.host_watchdog = motion ? 'confirmed' : 'idle'
    }

    aim(percent: number, motion: boolean) {
        const s = this.status
        if (
            s.state !== 'armed' ||
            !s.armed ||
            s.motion_armed !== motion ||
            s.fault ||
            s.interlock !== 'closed' ||
            s.file_state === 'paused'
        )
            throw Error('Arm the matching laser mode before aiming')
        if (!framePowers.some((level) => level === percent)) throw Error('Invalid aiming power')
        const duty = percent / 100
        this.remaining = motion ? s.aim_timeout : s.aim_preview_timeout
        s.source = 'aim'
        s.power_mode = 'constant'
        s.state = 'active'
        s.motion_armed = false
        s.requested_power = duty
        s.simulated_power = motion ? 0 : duty
        s.pwm_duty = motion ? duty : 0
        s.pwm_pulse_time = s.pwm_duty * s.simulator_config.pwm_cycle_time
    }

    begin(resume = false) {
        const s = this.status
        if (!s.armed || s.state !== 'armed') throw Error('Arm simulation before starting or resuming the laser job')
        if (!resume) {
            const { simulation, motion_armed, host_watchdog } = s
            Object.assign(s, initialStatus(s.simulator_config, s.g54_origin), {
                simulation,
                motion_armed,
                host_watchdog,
            })
            this.remaining = 0
            this.feed = 1500
            this.coords = new LaserCoordinates(s.g54_origin)
            this.power = 0
        }
        s.armed = true
        s.state = 'active'
        s.file_state = 'running'
        s.source = 'file'
        if (s.simulation) this.updateMotion()
    }

    pause() {
        this.status.file_state = 'paused'
        this.status.preview_resume_remaining = this.remaining
        this.disarm()
    }

    disarm() {
        const s = this.status
        s.state = 'idle'
        s.source = null
        s.armed = false
        if (s.file_state !== 'paused') s.simulation = true
        s.motion_armed = false
        s.host_watchdog = 'idle'
        s.pwm_duty = s.pwm_pulse_time = 0
        s.entry_speed = 0
        s.moving = false
        s.preview_speed = s.requested_power = s.simulated_power = 0
        s.power_mode = 'off'
    }

    stop(complete = false) {
        const s = this.status
        if (s.file_state === 'running' || s.file_state === 'paused') s.file_state = complete ? 'complete' : 'cancelled'
        s.preview_resume_remaining = null
        this.remaining = 0
        this.disarm()
    }

    // Only the built-in laser sample and validated rectangular frames enter here.
    process(line: string) {
        const [command, ...words] = line.split(/\s+/)
        const params = Object.fromEntries(words.map((word) => [word[0], Number(word.slice(1))]))
        const s = this.status
        s.preview_resume_remaining = null
        this.feed = params.F ?? this.feed
        if (params.S !== undefined) this.power = params.S / s.s_max
        const [x, y] = s.preview_position
        if (this.coords.apply(command, params, x, y)) return
        switch (command) {
            case 'M3':
            case 'M4':
                s.power_mode = command === 'M4' ? 'dynamic' : 'constant'
                return
            case 'M5':
                this.power = 0
                s.power_mode = 'off'
                return
            case 'G0':
            case 'G1':
                break
            default:
                throw Error('Unsupported laser sample command: ' + command)
        }

        const position = [this.coords.target(0, x, params.X), this.coords.target(1, y, params.Y)]
        const distance = Math.hypot(position[0] - x, position[1] - y)
        if (!distance) return

        // Same rest-to-rest trapezoid estimate as Klipper's LaserProgram._move.
        const speed = Math.min(this.limits.max_velocity, this.feed / 60, Math.sqrt(distance * this.limits.max_accel))
        const duration = distance / speed + speed / this.limits.max_accel
        const meanSpeed = distance / duration
        const power = command === 'G1' && s.power_mode !== 'off' ? this.power : 0
        s.last_move = {
            command,
            position,
            duration,
            speed: meanSpeed,
            mode: s.power_mode,
            power: s.power_mode === 'dynamic' ? power * Math.min(1, meanSpeed / (this.feed / 60)) : power,
        }
        s.preview_position = position
        s.move_count++
        s.preview_duration += duration
        this.remaining = duration
        this.updateMotion()
    }

    tick(dt: number) {
        const s = this.status
        if (s.state === 'armed' && (this.armTime -= dt) <= 0) this.disarm()
        if (s.source === 'aim') {
            this.remaining -= dt
            if (this.remaining <= 1e-9 || s.interlock !== 'closed' || s.fault) this.disarm()
            return
        }
        if (s.state !== 'active' || !s.simulation) return
        this.remaining = Math.max(0, this.remaining - dt)
        this.updateMotion()
    }

    private updateMotion() {
        const s = this.status
        const move = s.last_move
        s.moving = this.remaining > 0
        if (!move || !s.moving) {
            s.simulated_power = s.preview_speed = 0
            return
        }
        s.power_mode = move.mode
        s.requested_power = this.power
        const ramp = Math.min(move.duration - this.remaining, this.remaining)
        s.preview_speed = Math.min(this.limits.max_velocity, this.feed / 60, this.limits.max_accel * ramp)
        s.simulated_power =
            move.mode === 'dynamic' && move.command === 'G1'
                ? (this.power * s.preview_speed) / (this.feed / 60)
                : move.power
    }
}
