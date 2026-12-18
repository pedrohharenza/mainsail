import { LaserPreview } from './laserPreview.ts'
import { LaserMotion, planLaserMotion } from './laserMotion.ts'
import type { VirtualLaserConfig } from '../src/types/klipper/index.ts'

const settings = {
    virtual_sdcard: { path: '/simulator/gcodes' },
    pause_resume: {},
    'gcode_macro pause': {},
    'gcode_macro resume': {},
    'gcode_macro cancel_print': {},
    display_status: {},
    machine_mode: { laser_z_max_travel: 5 },
    printer: { kinematics: 'cartesian', max_velocity: 300, max_accel: 3000 },
    extruder: { nozzle_diameter: 0.4, filament_diameter: 1.75, min_extrude_temp: 170, max_temp: 260 },
    heater_bed: { max_temp: 110 },
    bed_mesh: { mesh_min: [10, 10], mesh_max: [210, 210], probe_count: [3, 3] },
}
const matrix = [
    [0.04, 0.01, -0.02],
    [0.02, 0, -0.05],
    [0.03, -0.01, -0.03],
]
const commands =
    'G0 G1 G28 G90 G91 M84 M104 M140 M106 M107 M114 M220 M221 SET_MACHINE_MODE ARM_LASER DISARM_LASER LASER_OFF LASER_FOCUS SET_HEATER_TEMPERATURE TURN_OFF_HEATERS PAUSE RESUME CANCEL_PRINT SDCARD_RESET_FILE'
const heater = () => ({ temperature: 24, target: 0, power: 0 })
const initialPosition = [110, 110, 5, 0]
const axes = 'XYZE'

export class Machine {
    private readonly preview = new LaserPreview(settings.printer)
    private motion?: LaserMotion
    status = {
        configfile: { settings, config: settings, warnings: [], save_config_pending: false },
        gcode: {
            commands: Object.fromEntries(
                [...commands.split(' '), 'LASER_ARM', 'LASER_SET_G54', 'LASER_AIM'].map((k) => [k, {}])
            ),
        },
        machine_mode: {
            mode: 'printer',
            pending_mode: null,
            tool_change_pending: false,
            laser_z_mode: 'relative',
            laser_z_offset: 0,
            z_origin: initialPosition[2],
        },
        laser: this.preview.status,
        print_stats: {
            state: 'standby',
            filename: '',
            print_duration: 0,
            total_duration: 0,
            filament_used: 0,
            message: '',
            info: {},
        },
        idle_timeout: { state: 'Ready' },
        pause_resume: { is_paused: false },
        virtual_sdcard: { is_active: false, progress: 0, file_position: 0, file_size: 0 },
        display_status: { progress: 0, message: '' },
        toolhead: {
            homed_axes: 'xyz',
            position: initialPosition,
            axis_minimum: [0, 0, 0, 0],
            axis_maximum: [220, 220, 250, 0],
            extruder: 'extruder',
            max_velocity: 300,
            max_accel: 3000,
            square_corner_velocity: 5,
            minimum_cruise_ratio: 0.5,
        },
        motion_report: { live_position: initialPosition, live_velocity: 0, live_extruder_velocity: 0 },
        gcode_move: {
            gcode_position: initialPosition,
            position: initialPosition,
            homing_origin: [0, 0, 0, 0],
            absolute_coordinates: true,
            absolute_extrude: true,
            speed_factor: 1,
            extrude_factor: 1,
            speed: 1500,
        },
        heaters: {
            available_heaters: ['extruder', 'heater_bed'],
            available_sensors: ['extruder', 'heater_bed'],
            available_monitors: [],
        },
        extruder: { ...heater(), can_extrude: false },
        heater_bed: heater(),
        fan: { speed: 0 },
        bed_mesh: {
            profile_name: 'default',
            mesh_min: [10, 10],
            mesh_max: [210, 210],
            probed_matrix: matrix,
            mesh_matrix: matrix,
            profiles: {
                default: {
                    points: matrix,
                    mesh_params: {
                        min_x: 10,
                        max_x: 210,
                        min_y: 10,
                        max_y: 210,
                        x_count: 3,
                        y_count: 3,
                        algo: 'lagrange',
                        tension: 0.2,
                        mesh_x_pps: 0,
                        mesh_y_pps: 0,
                    },
                },
            },
        },
    }
    private queue: string[] = []
    private move?: { target: number[]; speed: number; bytes: number }
    private previewBytes = 0
    private printerZHomed = true
    private savedMove?: { absolute_coordinates: boolean; speed: number }

    get running() {
        return ['printing', 'paused'].includes(this.status.print_stats.state)
    }

    configureLaser(config: VirtualLaserConfig) {
        if (
            this.status.machine_mode.mode !== 'laser' ||
            this.status.laser.armed ||
            this.running ||
            this.move ||
            this.queue.length
        )
            throw Error('Select laser mode and stop all motion before changing settings')
        this.preview.configure(config)
    }

    armLaser(motion: boolean) {
        const { machine_mode, toolhead, pause_resume } = this.status
        if (machine_mode.mode !== 'laser') throw Error('Select laser mode')
        if (this.move || ((this.running || this.queue.length) && !pause_resume.is_paused)) throw Error('Machine busy')
        if (motion && !['x', 'y'].every((axis) => toolhead.homed_axes.includes(axis))) throw Error('Home XY first')
        this.preview.arm(motion)
    }

    start(filename: string, body: string) {
        if (this.running || this.move || this.queue.length) throw Error('Machine busy')
        if (this.status.machine_mode.mode === 'laser') {
            const { laser, toolhead } = this.status
            if (laser.motion_armed) {
                const moves = planLaserMotion(
                    body,
                    toolhead.position,
                    toolhead,
                    laser.s_max,
                    laser.continuous_motion,
                    laser.g54_origin
                )
                this.motion = new LaserMotion(moves)
            } else if (body.split('\n').some((line) => Number(line.match(/\bS([\d.]+)/)?.[1]) > laser.s_max)) {
                throw Error('File power exceeds S maximum')
            }
            this.preview.begin()
        }
        this.status.print_stats = {
            state: 'printing',
            filename,
            print_duration: 0,
            total_duration: 0,
            filament_used: 0,
            message: '',
            info: {},
        }
        this.status.virtual_sdcard = { is_active: true, progress: 0, file_position: 0, file_size: body.length }
        this.status.display_status.progress = 0
        this.status.idle_timeout.state = 'Printing'
        this.queue = this.motion ? [] : body.trimEnd().split('\n')
    }

    job(action: string) {
        const s = this.status
        if (!this.running) throw Error('No active job')
        if (action === 'pause' || action === 'resume') {
            if (s.pause_resume.is_paused === (action === 'pause')) return
            if (s.machine_mode.mode === 'laser') {
                if (action === 'pause') this.preview.pause()
                else this.preview.begin(true)
            }
            s.pause_resume.is_paused = action === 'pause'
            if (this.motion) {
                s.motion_report.live_velocity = 0
                s.idle_timeout.state = action === 'pause' ? 'Ready' : 'Printing'
            }
            s.print_stats.state = action === 'pause' ? 'paused' : 'printing'
            s.virtual_sdcard.is_active = action === 'resume'
            return
        }
        this.stop(action === 'complete')
        s.print_stats.state = action === 'cancel' ? 'cancelled' : 'complete'
        if (action === 'complete') s.display_status.progress = s.virtual_sdcard.progress = 1
    }

    stop(complete = false) {
        const s = this.status
        this.queue = []
        this.move = undefined
        this.motion = undefined
        s.motion_report.live_velocity = 0
        s.motion_report.live_extruder_velocity = 0
        this.preview.stop(complete)
        this.previewBytes = 0
        s.pause_resume.is_paused = s.virtual_sdcard.is_active = false
        s.heater_bed.target = s.extruder.target = s.fan.speed = 0
        s.idle_timeout.state = 'Ready'
        if (this.running) s.print_stats.state = 'cancelled'
    }

    script(script: string) {
        const lines = script
            .toUpperCase()
            .split(/\r?\n/)
            .map((line) => line.split(';')[0].trim())
            .filter(Boolean)
        const action = lines[0]
        if (action?.split(/\s/)[0] === 'LASER_AIM') {
            const match = /^LASER_AIM PERCENT=(\d+(?:\.\d+)?) MOTION=([01])$/.exec(action)
            if (
                !match ||
                lines.length !== 1 ||
                this.running ||
                this.queue.length ||
                this.move ||
                this.status.machine_mode.mode !== 'laser' ||
                !['x', 'y'].every((a) => this.status.toolhead.homed_axes.includes(a))
            )
                throw Error('Invalid aim request')
            this.preview.aim(Number(match[1]), match[2] === '1')
            return
        }
        if (action?.split(/\s/)[0] === 'LASER_SET_G54') {
            const { laser, toolhead, machine_mode } = this.status
            if (
                lines.length !== 1 ||
                machine_mode.mode !== 'laser' ||
                laser.armed ||
                this.running ||
                this.move ||
                this.queue.length
            )
                throw Error('G54 requires an idle, disarmed laser')
            if (!['x', 'y'].every((axis) => toolhead.homed_axes.includes(axis))) throw Error('Home XY first')
            const args = action.split(/\s+/).slice(1)
            const origin = toolhead.position.slice(0, 2)
            if (args.length) {
                const values = Object.fromEntries(args.map((v) => v.split('=')))
                if (args.length !== 2 || !values.X || !values.Y) throw Error('Expected both X and Y')
                origin[0] = Number(values.X)
                origin[1] = Number(values.Y)
            }
            if (!origin.every((v, i) => v >= toolhead.axis_minimum[i] && v <= toolhead.axis_maximum[i]))
                throw Error('G54 origin outside XY limits')
            laser.g54_origin = origin
            return
        }
        if (action === 'PAUSE' || action === 'RESUME' || action === 'CANCEL_PRINT')
            return this.job(action.split('_')[0].toLowerCase())
        if (action === 'LASER_OFF' || action === 'DISARM_LASER' || action === 'LASER_DISARM') {
            if (this.status.laser.file_state === 'running') this.job('cancel')
            else this.preview.disarm()
            return
        }
        if (action === 'ARM_LASER' || action === 'LASER_ARM' || action === 'LASER_ARM MOTION=1') {
            if (lines.length !== 1) throw Error('Arm separately')
            return this.armLaser(action === 'LASER_ARM MOTION=1')
        }
        if (action === 'M114')
            return axes
                .split('')
                .map((a, i) => a + ':' + this.status.toolhead.position[i].toFixed(2))
                .join(' ')
        if (this.status.laser.armed) throw Error('Disarm the laser before manual commands')
        for (const line of lines) {
            const command = line.split(/\s/)[0]
            if (
                !(command in this.status.gcode.commands) &&
                !['SAVE_GCODE_STATE', 'RESTORE_GCODE_STATE', 'M18'].includes(command)
            )
                throw Error('Unsupported simulator command: ' + command)
            if (
                this.running &&
                ![
                    'M104',
                    'M140',
                    'M106',
                    'M107',
                    'M220',
                    'M221',
                    'SET_HEATER_TEMPERATURE',
                    'TURN_OFF_HEATERS',
                ].includes(command)
            )
                throw Error('Job active')
        }
        if (this.running) lines.forEach((line) => this.execute(line))
        else {
            this.queue.push(...lines)
            this.advance()
        }
    }

    private advance() {
        if (this.running && this.status.machine_mode.mode === 'laser') {
            if (this.status.laser.moving) return
            if (this.previewBytes) this.finishLine(this.previewBytes)
            this.previewBytes = 0
            while (this.queue.length) {
                const line = this.queue.shift()!
                if (!line.startsWith(';')) this.preview.process(line)
                if (this.status.laser.moving) {
                    this.previewBytes = line.length + 1
                    return
                }
                this.finishLine(line.length + 1)
            }
            this.job('complete')
            return
        }
        while (!this.move && this.queue.length) {
            const line = this.queue.shift()!
            try {
                if (!line.trimStart().startsWith(';')) this.execute(line)
            } catch (error) {
                this.queue = []
                this.restoreMove()
                throw error
            }
            if (!this.move) this.finishLine(line.length + 1)
        }
        if (!this.move && this.running && !this.queue.length) this.job('complete')
    }

    private finishLine(bytes: number) {
        if (!this.running) return
        const sd = this.status.virtual_sdcard
        sd.file_position += bytes
        sd.progress = this.status.display_status.progress = sd.file_position / sd.file_size
    }

    private restoreMove() {
        if (this.savedMove) Object.assign(this.status.gcode_move, this.savedMove)
        this.savedMove = undefined
    }

    private execute(line: string) {
        const [command, ...args] = line.split(/\s+/)
        const value = (key: string) => args.find((x) => x.startsWith(key))?.slice(key.length)
        function number(key: string, fallback?: number) {
            const n = Number(value(key) ?? fallback)
            if (!Number.isFinite(n)) throw Error('Invalid ' + key)
            return n
        }
        const s = this.status
        const { gcode_move: g, toolhead: t, machine_mode: mode } = s
        switch (command) {
            case 'SDCARD_RESET_FILE':
                s.print_stats = {
                    ...s.print_stats,
                    state: 'standby',
                    filename: '',
                    print_duration: 0,
                    total_duration: 0,
                    filament_used: 0,
                }
                s.virtual_sdcard = { is_active: false, progress: 0, file_position: 0, file_size: 0 }
                s.display_status.progress = 0
                break
            case 'SAVE_GCODE_STATE':
                this.savedMove = { absolute_coordinates: g.absolute_coordinates, speed: g.speed }
                break
            case 'RESTORE_GCODE_STATE':
                this.restoreMove()
                break
            case 'G90':
            case 'G91':
                g.absolute_coordinates = command === 'G90'
                break
            case 'G28':
            case 'G0':
            case 'G1': {
                const target = t.position.map((p, i) => {
                    const a = axes[i]
                    if (command === 'G28') {
                        if (i === 2 && mode.mode !== 'printer') return p
                        if (i === 3 || (args.length && value(a) === undefined)) return p
                        if (!t.homed_axes.includes(a.toLowerCase())) t.homed_axes += a.toLowerCase()
                        return 0
                    }
                    if (value(a) === undefined) return p
                    if (i === 2 && mode.mode === 'cnc') {
                        const z = number(a) + (g.absolute_coordinates ? mode.z_origin : p)
                        if (Math.abs(z - mode.z_origin) > t.axis_maximum[2]) throw Error('Move out of range')
                        return z
                    }
                    if (i < 3 && !t.homed_axes.includes(a.toLowerCase())) throw Error('Home ' + a + ' first')
                    const pos = number(a) + (g.absolute_coordinates ? 0 : p)
                    if (i < 3 && (pos < 0 || pos > t.axis_maximum[i])) throw Error('Move out of range')
                    return pos
                })
                g.speed = number('F', g.speed)
                const speed = command === 'G28' ? 50 : Math.max(1, Math.min(g.speed / 60, 300))
                this.move = { target, speed, bytes: line.length + 1 }
                break
            }
            case 'M18':
            case 'M84':
                t.homed_axes = ''
                this.printerZHomed = false
                break
            case 'SET_MACHINE_MODE': {
                const next = value('MODE=')?.toLowerCase()
                if (!next || !['printer', 'laser', 'cnc'].includes(next) || s.laser.armed)
                    throw Error('Mode unavailable')
                if (next === mode.mode) break
                if (mode.mode === 'printer') this.printerZHomed = t.homed_axes.includes('z')
                t.homed_axes = t.homed_axes.replace('z', '')
                if (next === 'printer' && this.printerZHomed) t.homed_axes += 'z'
                mode.mode = next
                mode.z_origin = t.position[2]
                mode.laser_z_offset = 0
                s.extruder.target = s.heater_bed.target = 0
                break
            }
            case 'LASER_FOCUS': {
                const offset = Number((mode.laser_z_offset + number('Z=')).toFixed(3))
                if (mode.mode !== 'laser' || Math.abs(offset) > 5) throw Error('Invalid focus offset')
                mode.laser_z_offset = offset
                const position = [...t.position]
                position[2] = Number((mode.z_origin + offset).toFixed(3))
                s.motion_report.live_position = g.position = g.gcode_position = t.position = position
                break
            }
            case 'M104':
                s.extruder.target = number('S')
                break
            case 'M140':
                s.heater_bed.target = number('S')
                break
            case 'SET_HEATER_TEMPERATURE': {
                const name = value('HEATER=')?.toLowerCase()
                if (name !== 'heater_bed' && name !== 'extruder') throw Error('Unknown heater')
                s[name].target = number('TARGET=')
                break
            }
            case 'TURN_OFF_HEATERS':
                s.heater_bed.target = s.extruder.target = 0
                break
            case 'M106':
                s.fan.speed = number('S', 255) / 255
                break
            case 'M107':
                s.fan.speed = 0
                break
            case 'M220':
                g.speed_factor = number('S') / 100
                break
            case 'M221':
                g.extrude_factor = number('S') / 100
                break
            default:
                throw Error('Unsupported simulator command: ' + command)
        }
    }

    tick(dt: number) {
        const s = this.status
        this.preview.tick(dt)
        for (const h of [s.heater_bed, s.extruder]) {
            const diff = Math.max(24, h.target) - h.temperature
            h.power = diff > 0 ? 1 : h.target > 0 ? 0.3 : 0
            h.temperature += Math.max(-dt * 3, Math.min(dt * 6, diff))
        }
        s.extruder.can_extrude = s.extruder.temperature >= 170
        if (this.running) s.print_stats.total_duration += dt
        if (s.pause_resume.is_paused) {
            s.motion_report.live_velocity = 0
            s.motion_report.live_extruder_velocity = 0
            return
        }
        if (this.running) s.print_stats.print_duration += dt
        if (this.motion) {
            const point = this.motion.tick(dt)
            if (!point) return this.job('complete')
            const { laser, toolhead, motion_report, gcode_move, virtual_sdcard } = s
            const pos = [...point.position, ...toolhead.position.slice(2)]
            toolhead.position = motion_report.live_position = gcode_move.position = gcode_move.gcode_position = pos
            motion_report.live_velocity = laser.preview_speed = point.speed
            laser.moving = !point.done
            laser.pwm_duty = point.duty
            laser.entry_speed = point.move.entry
            laser.pwm_pulse_time = point.duty * laser.simulator_config.pwm_cycle_time
            laser.requested_power = point.move.power
            laser.power_mode = !point.move.power ? 'off' : point.move.dynamic ? 'dynamic' : 'constant'
            laser.preview_position = point.move.end
            laser.move_count = point.count
            this.finishLine(point.move.offset - virtual_sdcard.file_position)
            if (point.done) {
                this.finishLine(virtual_sdcard.file_size - virtual_sdcard.file_position)
                this.job('complete')
            }
            return
        }
        if (this.move) {
            const { target, speed } = this.move
            const delta = target.map((v, i) => v - s.toolhead.position[i])
            const distance = Math.hypot(...delta)
            const velocity = Math.max(1, speed * s.gcode_move.speed_factor)
            const fraction = distance ? Math.min(1, (velocity * dt) / distance) : 1
            const pos = fraction === 1 ? target : s.toolhead.position.map((v, i) => v + delta[i] * fraction)
            if (this.running) s.print_stats.filament_used += Math.max(0, pos[3] - s.toolhead.position[3])
            s.motion_report.live_position =
                s.gcode_move.position =
                s.gcode_move.gcode_position =
                s.toolhead.position =
                    pos
            s.motion_report.live_velocity = fraction === 1 ? 0 : velocity
            s.motion_report.live_extruder_velocity = fraction === 1 ? 0 : (delta[3] * fraction) / dt
            if (fraction === 1) {
                this.finishLine(this.move.bytes)
                this.move = undefined
            }
        }
        this.advance()
    }
}
