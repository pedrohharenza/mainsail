import { describe, expect, it, vi } from 'vitest'
import { Moonraker, files } from '../../simulator/moonraker'
import { parseLaserPath, simulatedSegment } from '../../src/components/panels/laserPath'
import { frameProgram, framePowers } from '../../src/components/panels/laserFrame'

function setup() {
    const notify = vi.fn()
    const api = new Moonraker(notify)
    const script = (script: string) => api.request('printer.gcode.script', { script })
    return { api, notify, script, status: api.machine.status }
}

describe('Moonraker simulator', () => {
    it('frames the 120 × 70 mm arrow without the approach and exit moves', () => {
        const { api, script, status } = setup()
        const filename = 'laser-arrow.gcode'
        const path = parseLaserPath(api.readFile(filename)!, [50, 75])
        expect(path).toMatchObject({
            frame: { minX: 50, minY: 75, maxX: 170, maxY: 145 },
            positionDependent: false,
            maxX: 170,
            maxY: 145,
        })
        script('SET_MACHINE_MODE MODE=laser')
        script('LASER_SET_G54 X=50 Y=75')
        script('ARM_LASER')
        api.request('printer.print.start', { filename })
        for (let i = 0; i < 200 && api.machine.running; i++) api.tick(0.1)
        expect(status.laser).toMatchObject({ file_state: 'complete', armed: false, preview_position: [170, 145] })
    })

    it.each(framePowers)('runs only the generated rectangle at %s percent and disarms', (power) => {
        const { api, script, status } = setup()
        script('SET_MACHINE_MODE MODE=laser')
        const filename = 'laser-frame-' + 'a'.repeat(32) + '.gcode'
        const start = () => api.request('printer.print.start', { filename })
        const remove = () => api.request('server.files.delete_file', { path: 'gcodes/' + filename })
        const bounds = { minX: 10, minY: 20, maxX: 110, maxY: 90 }
        const job = frameProgram(bounds, power, 1000, 3000, [0, 0], [220, 220])!
        api.upload(filename, job + 'G1 X1\n')
        expect(start).toThrow('preview-only')
        api.upload(filename, job)
        expect(start).toThrow('Arm simulation')
        script('ARM_LASER')
        start()
        expect(remove).toThrow()
        api.tick(0.1)
        expect(status.laser.simulated_power).toBe(0)
        const corners: number[][] = []
        for (let i = 0; i < 100 && api.machine.running; i++) {
            api.tick(0.1)
            if (!status.laser.simulated_power) continue
            expect(status.laser.simulated_power).toBeCloseTo(power / 100, 8)
            const target = status.laser.preview_position
            if (corners.at(-1) !== target) corners.push(target)
        }
        expect(corners).toEqual([
            [110, 20],
            [110, 90],
            [10, 90],
            [10, 20],
        ])
        expect(status.laser).toMatchObject({ armed: false, simulated_power: 0, file_state: 'complete' })
        script('ARM_LASER')
        start()
        api.tick(0.1)
        script('LASER_OFF')
        expect(status.laser).toMatchObject({ armed: false, simulated_power: 0, file_state: 'cancelled' })
        remove()
        expect(api.readFile(filename)).toBeUndefined()
    })

    it('lists uploaded files, notifies connected clients and keeps uploads preview-only', () => {
        const { api, notify } = setup()
        const filename = 'laser-test #1.gcode'
        const body = 'G0 X20 Y10\nM4 S50\nG1 X50\nM5'
        api.upload(filename, body)
        expect(notify).toHaveBeenCalledWith(
            'notify_filelist_changed',
            expect.objectContaining({ action: 'create_file' })
        )
        expect(api.readFile(filename)).toBe(body)
        expect(api.request('server.files.get_directory', { path: 'gcodes' })).toMatchObject({
            files: expect.arrayContaining([expect.objectContaining({ filename })]),
        })
        expect(api.request('server.files.metadata', { filename })).toMatchObject({ size: body.length })
        expect(() => api.request('printer.print.start', { filename })).toThrow('preview-only')
        expect(() => api.upload('laser-outline.gcode', body)).toThrow()
        expect(() => api.upload('../test.gcode', body)).toThrow()
        api.upload(filename, 'G1 X5')
        expect(api.readFile(filename)).toBe('G1 X5')
        expect(setup().api.readFile(filename)).toBeUndefined()
    })

    it('reports a ready machine and limits snapshots to subscribed objects and fields', () => {
        const { api } = setup()
        expect(api.request('server.info')).toMatchObject({ klippy_connected: true, klippy_state: 'ready' })
        const objects = { toolhead: ['position'], missing: null }
        expect(api.request('printer.objects.subscribe', { objects })).toEqual({
            eventtime: expect.any(Number),
            status: { toolhead: { position: [110, 110, 5, 0] } },
        })
    })

    it('interpolates dashboard jogs, restores absolute positioning and respects limits', () => {
        const { api, script, status } = setup()
        script('SAVE_GCODE_STATE NAME=_ui_movement\nG91\nG1 X10 F600\nRESTORE_GCODE_STATE NAME=_ui_movement')
        api.tick(0.5)
        expect(status.motion_report.live_position[0]).toBe(115)
        api.tick(0.5)
        expect(status.gcode_move.gcode_position[0]).toBe(120)
        expect(status.gcode_move.absolute_coordinates).toBe(true)
        expect(status.gcode_move.speed).toBe(1500)
        expect(() => script('G1 X221')).toThrow('range')
        script('M84')
        expect(() => script('G1 Y30')).toThrow('Home')
        script('G28 X Y')
        api.tick(10)
        expect(status.toolhead.position).toEqual([0, 0, 5, 0])
    })

    it('handles focus and arm timeout in laser mode', () => {
        const { api, script, status } = setup()
        script('SET_MACHINE_MODE MODE=laser')
        expect(status.toolhead.homed_axes).toBe('xy')
        expect(status.toolhead.position[2]).toBe(5)
        script('LASER_FOCUS Z=0.1')
        expect(status.machine_mode.laser_z_offset).toBe(0.1)
        expect(status.motion_report.live_position[2]).toBe(5.1)
        expect(status.gcode_move.gcode_position[2]).toBe(5.1)
        expect(() => script('LASER_FOCUS Z=5')).toThrow()
        script('ARM_LASER')
        expect(() => script('SET_MACHINE_MODE MODE=printer')).toThrow()
        api.tick(60)
        expect(status.laser.armed).toBe(false)
        script('SET_MACHINE_MODE MODE=cnc')
        expect(status.machine_mode.mode).toBe('cnc')
        expect(status.machine_mode.z_origin).toBe(5.1)
        expect(status.machine_mode.laser_z_offset).toBe(0)
        script('G91\nG1 Z-1.5')
        api.tick(1)
        expect(status.toolhead.position[2]).toBeCloseTo(3.6)
        script('G90\nG1 Z0')
        api.tick(1)
        expect(status.toolhead.position[2]).toBe(5.1)
        script('SET_MACHINE_MODE MODE=printer')
        expect(status.toolhead.homed_axes).toBe('xyz')
        expect(status.toolhead.position[2]).toBe(5.1)
    })

    it('requires arming and resumes the unfinished part of the same preview segment', () => {
        const { api, script, status } = setup()
        const filename = 'laser-outline.gcode'
        const start = () => api.request('printer.print.start', { filename })
        script('SET_MACHINE_MODE MODE=laser')
        script('LASER_SET_G54 X=60 Y=60')
        expect(start).toThrow('Arm simulation')
        expect(status.print_stats.state).toBe('standby')
        script('LASER_ARM')
        api.tick(59)
        start()
        for (let i = 0; i < 25; i++) api.tick(0.1)
        const laser = status.laser
        expect(laser).toMatchObject({
            file_state: 'running',
            state: 'active',
            source: 'file',
            armed: true,
            move_count: 2,
            preview_position: [160, 60],
        })
        expect(laser.simulated_power).toBeCloseTo(0.5)
        script('PAUSE')
        const remaining = laser.preview_resume_remaining!
        expect(remaining).toBeGreaterThan(0)
        expect(remaining).toBeLessThan(laser.last_move!.duration)
        expect(laser).toMatchObject({
            file_state: 'paused',
            state: 'idle',
            source: null,
            armed: false,
            moving: false,
            simulated_power: 0,
        })
        expect(() => script('RESUME')).toThrow('Arm simulation')
        script('ARM_LASER')
        api.tick(61)
        expect(() => api.request('printer.print.resume')).toThrow('Arm simulation')
        expect(laser.preview_resume_remaining).toBe(remaining)
        script('ARM_LASER')
        script('RESUME')
        const path = parseLaserPath(files.get(filename)!, status.laser.g54_origin)
        if ('error' in path) throw Error(path.error)
        expect(simulatedSegment(path, laser)).toMatchObject({ count: 2, seconds: remaining, toX: 160, toY: 60 })
        api.tick(remaining)
        expect(simulatedSegment(path, laser)).toMatchObject({ count: 3, x: 160, y: 60, toX: 160, toY: 160 })
        script('LASER_OFF')
        expect(laser).toMatchObject({ file_state: 'cancelled', armed: false, moving: false, simulated_power: 0 })
        expect(status.print_stats.state).toBe('cancelled')
    })

    it('visits every laser outline corner without moving the toolhead', () => {
        const { api, script, status } = setup()
        const filename = 'laser-outline.gcode'
        script('SET_MACHINE_MODE MODE=laser')
        script('LASER_SET_G54 X=60 Y=60')
        script('ARM_LASER')
        api.request('printer.print.start', { filename })
        const points: number[][] = []
        for (let i = 0; i < 150; i++) {
            api.tick(0.1)
            if (status.laser.move_count > points.length) points.push(status.laser.preview_position)
            expect(status.motion_report.live_position).toEqual([110, 110, 5, 0])
            expect(status.toolhead.position).toEqual([110, 110, 5, 0])
        }
        expect(points).toEqual([
            [60, 60],
            [160, 60],
            [160, 160],
            [60, 160],
            [60, 60],
        ])
        expect(status.laser).toMatchObject({
            file_state: 'complete',
            armed: false,
            state: 'idle',
            source: null,
            simulated_power: 0,
        })
    })

    it.each([...files.keys()])('executes, pauses and completes %s', (filename) => {
        const { api, script, status, notify } = setup()
        script('SET_MACHINE_MODE MODE=' + filename.split('-')[0])
        if (status.machine_mode.mode === 'laser') script('ARM_LASER')
        api.request('printer.print.start', { filename })
        for (let i = 0; i < 10; i++) api.tick(0.1)
        expect(status.virtual_sdcard.progress).toBeGreaterThan(0)
        expect(() => script('SET_MACHINE_MODE MODE=printer')).toThrow()
        api.request('printer.print.pause')
        const position = [...status.toolhead.position]
        api.tick(1)
        expect(status.toolhead.position).toEqual(position)
        if (status.machine_mode.mode === 'laser') script('ARM_LASER')
        api.request('printer.print.resume')
        for (let i = 0; i < 600; i++) api.tick(0.1)
        expect(status.print_stats.state).toBe('complete')
        expect(status.virtual_sdcard.file_position).toBe(files.get(filename)?.length)
        expect(notify).toHaveBeenCalledWith('notify_history_changed', expect.objectContaining({ action: 'finished' }))
        expect(api.request('server.history.totals')).toMatchObject({ job_totals: { total_jobs: 1 } })
        script('SDCARD_RESET_FILE')
        expect(status.print_stats.state).toBe('standby')
    })

    it('stops simulation and resets on restart', () => {
        const { api, script, status } = setup()
        expect(() => api.request('printer.print.start', { filename: 'laser-outline.gcode' })).toThrow('mode')
        api.request('printer.print.start', { filename: 'printer-square.gcode' })
        api.tick(0.1)
        api.tick(1)
        expect(status.extruder.temperature).toBeGreaterThan(24)
        api.request('printer.emergency_stop')
        expect(status.extruder.target).toBe(0)
        expect(status.print_stats.state).toBe('cancelled')
        expect(() => script('G28')).toThrow()
        api.request('printer.firmware_restart')
        expect(api.request('printer.info')).toMatchObject({ state: 'ready' })
        expect(api.machine.status.print_stats.state).toBe('standby')
    })

    it('stores nested settings in memory for the current server only', () => {
        const { api } = setup()
        api.request('server.database.post_item', { key: 'general.printername', value: 'Local' })
        expect(api.request('server.database.get_item')).toMatchObject({ value: { general: { printername: 'Local' } } })
        expect(setup().api.request('server.database.get_item')).toMatchObject({ value: {} })
        expect(() => api.request('server.database.post_item', { key: '__proto__.polluted', value: true })).toThrow()
    })
})
