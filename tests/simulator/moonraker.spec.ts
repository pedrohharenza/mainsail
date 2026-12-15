import { describe, expect, it, vi } from 'vitest'
import { Moonraker, files } from '../../simulator/moonraker'

function setup() {
    const notify = vi.fn()
    const api = new Moonraker(notify)
    const script = (script: string) => api.request('printer.gcode.script', { script })
    return { api, notify, script, status: api.machine.status }
}

describe('Moonraker simulator', () => {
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

    it.each([...files.keys()])('executes, pauses and completes %s', (filename) => {
        const { api, script, status, notify } = setup()
        script('SET_MACHINE_MODE MODE=' + filename.split('-')[0])
        api.request('printer.print.start', { filename })
        for (let i = 0; i < 10; i++) api.tick(0.1)
        expect(status.virtual_sdcard.progress).toBeGreaterThan(0)
        expect(() => script('SET_MACHINE_MODE MODE=printer')).toThrow()
        api.request('printer.print.pause')
        const position = [...status.toolhead.position]
        api.tick(1)
        expect(status.toolhead.position).toEqual(position)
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
