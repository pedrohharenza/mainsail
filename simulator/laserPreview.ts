// Virtual-SD preview only. No physical toolhead, PWM or synchronized motion commands.
interface PreviewMove {
    command: string
    position: number[]
    duration: number
    speed: number
    power: number
    mode: string
}

function initialStatus() {
    return {
        simulation: true,
        armed: false,
        state: 'idle',
        file_state: 'idle',
        source: null as string | null,
        moving: false,
        fault: null,
        arm_timeout: 60,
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
    private absolute = true
    private power = 0

    constructor(private readonly limits: { max_velocity: number; max_accel: number }) {}

    arm() {
        if (this.status.state !== 'idle') throw Error('Laser is already armed')
        this.armTime = this.status.arm_timeout
        this.status.state = 'armed'
        this.status.armed = true
    }

    begin(resume = false) {
        const s = this.status
        if (!s.armed || s.state !== 'armed') throw Error('Arm simulation before starting or resuming the laser job')
        if (!resume) {
            Object.assign(s, initialStatus())
            this.remaining = 0
            this.feed = 1500
            this.absolute = true
            this.power = 0
        }
        s.armed = true
        s.state = 'active'
        s.file_state = 'running'
        s.source = 'file'
        this.updateMotion()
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

    // Only the built-in laser sample enters this interpreter.
    process(line: string) {
        const [command, ...words] = line.split(/\s+/)
        const params = Object.fromEntries(words.map((word) => [word[0], Number(word.slice(1))]))
        const s = this.status
        s.preview_resume_remaining = null
        this.feed = params.F ?? this.feed
        if (params.S !== undefined) this.power = params.S / 1000
        switch (command) {
            case 'G90':
            case 'G91':
                this.absolute = command === 'G90'
                return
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

        const [x, y] = s.preview_position
        const position = this.absolute ? [params.X ?? x, params.Y ?? y] : [x + (params.X ?? 0), y + (params.Y ?? 0)]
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
        if (s.state !== 'active') return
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
