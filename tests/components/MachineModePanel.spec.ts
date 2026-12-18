// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import vuetify from '@/plugins/vuetify'
import i18n from '@/plugins/i18n'
import MachineModePanel from '@/components/panels/MachineModePanel.vue'
import OfflinePreview from '@/pages/OfflinePreview.vue'
import { printer } from '@/store/printer'
import { getDefaultState as guiState, gui } from '@/store/gui'
import { socket, getDefaultState as socketState } from '@/store/socket'
import { server, getDefaultState as serverState } from '@/store/server'

vi.mock('@/components/panels/StatusPanel.vue', () => ({
    default: { render: (h: typeof Vue.prototype.$createElement) => h('div', 'Standby') },
}))

Vue.use(Vuex)

describe('MachineModePanel', () => {
    let vm: Vue

    function mount(motion = false) {
        const send = vi.fn()
        const machine = {
            mode: 'printer',
            pending_mode: null as string | null,
            tool_change_pending: false,
            laser_z_mode: 'relative',
            laser_z_offset: 0,
        }
        const laser = {
            state: 'idle',
            armed: false,
            simulation: true,
            moving: false,
            pwm_enabled: motion,
            pwm_duty: 0,
            motion_sync_enabled: motion,
            motion_armed: false,
            host_watchdog: 'idle',
            interlock: 'closed',
            simulated_power: 0,
            fault: null as string | null,
        }
        const gcode = { commands: { ARM_LASER: {}, DISARM_LASER: {}, LASER_FOCUS: {} } as Record<string, object> }
        if (motion) Object.assign(gcode.commands, { LASER_ARM: {}, LASER_OFF: {} })
        const configfile = { settings: { machine_mode: { laser_z_max_travel: 2 } } }
        const stats = { state: 'standby' }
        const toolhead = {
            homed_axes: 'xy',
            position: [110, 110, 5, 0],
            axis_minimum: [0, 0, 0, 0],
            axis_maximum: [220, 220, 250, 0],
        }
        const store = new Store({
            state: {
                socket: { isConnected: true },
                server: { klippy_connected: true, klippy_state: 'ready' },
                printer: { machine_mode: machine, print_stats: stats, laser, gcode, configfile, toolhead },
                gui: guiState(),
            },
            actions: {
                'printer/sendGcode': (_, script) => send(script),
                'gui/saveSetting': ({ state }, { name, value }) => {
                    expect(name).toBe('control.feedrateXY')
                    state.gui.control.feedrateXY = value
                },
            },
            getters: { 'gui/getPanelExpand': () => () => true },
        })
        vm = new Vue({
            store,
            vuetify,
            i18n,
            render: (h) => h('v-app', [h(MachineModePanel)]),
        }).$mount()
        return { machine, stats, send, laser, gcode, toolhead }
    }

    function button(key: string) {
        const label = i18n.t('MachineMode.' + key).toString()
        return Array.from(vm.$el.querySelectorAll('button')).find(
            (el) => el.getAttribute('aria-label') === label || el.textContent?.includes(label)
        )
    }

    afterEach(() => vm.$destroy())

    it('requires output support and checks configured interlocks for stationary PWM', async () => {
        const { machine, laser, send, gcode } = mount(true)
        machine.mode = 'laser'
        Vue.set(gcode.commands, 'LASER_AIM', {})
        Vue.set(laser, 'aim_timeout', 0.25)
        laser.armed = laser.motion_armed = true
        laser.state = 'armed'
        laser.simulation = false
        await Vue.nextTick()
        const hold = button('AimHold')!
        expect(hold.disabled).toBe(true)
        Vue.set(laser, 'aim_enabled', true)
        for (const state of ['open', 'unknown', undefined, 'unexpected']) {
            Vue.set(laser, 'interlock', state)
            await Vue.nextTick()
            expect(hold.disabled).toBe(true)
        }
        for (const state of ['unconfigured', 'closed']) {
            laser.interlock = state
            await Vue.nextTick()
            expect(hold.disabled).toBe(false)
        }
        expect(vm.$el.querySelector('.laser-aim .warning--text')).toBeNull()
        expect(vm.$el.querySelector('.aim-help')?.textContent).toContain(
            i18n.t('MachineMode.AimPwmHelp', { seconds: 0.25 })
        )
        hold.dispatchEvent(new MouseEvent('pointerdown'))
        expect(send).toHaveBeenCalledWith('LASER_AIM PERCENT=0.25 MOTION=1')
        laser.interlock = 'open'
        await Vue.nextTick()
        expect(send).toHaveBeenLastCalledWith('LASER_OFF')
    })

    it('aims once per hold and releases on pointer up, loss of focus and timeout', async () => {
        const { machine, laser, send, gcode } = mount(true)
        machine.mode = 'laser'
        Vue.set(gcode.commands, 'LASER_AIM', {})
        Vue.set(laser, 'aim_preview_timeout', 5)
        await Vue.nextTick()
        const hold = button('AimHold')!
        expect(hold.disabled).toBe(true)
        laser.state = 'armed'
        laser.armed = true
        await Vue.nextTick()
        expect(hold.disabled).toBe(false)
        hold.dispatchEvent(new MouseEvent('pointerdown'))
        hold.dispatchEvent(new MouseEvent('pointerup'))
        expect(send.mock.calls).toEqual([['LASER_AIM PERCENT=0.25 MOTION=0'], ['LASER_OFF']])
        vi.useFakeTimers()
        try {
            hold.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }))
            hold.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true }))
            vi.advanceTimersByTime(5000)
            expect(send).toHaveBeenCalledTimes(4)
            expect(send).toHaveBeenLastCalledWith('LASER_OFF')
            hold.dispatchEvent(new MouseEvent('pointerdown'))
            window.dispatchEvent(new Event('blur'))
            expect(send).toHaveBeenCalledTimes(6)
            expect(send).toHaveBeenLastCalledWith('LASER_OFF')
        } finally {
            vi.useRealTimers()
        }
    })

    function focus(distance: string) {
        return Array.from(vm.$el.querySelectorAll('.laser-xy-panel .laser-focus button')).find(
            (el) => el.textContent?.trim() === distance
        ) as HTMLButtonElement | undefined
    }

    function xy(label: string): HTMLButtonElement {
        const text = label === 'XY' ? i18n.t('Panels.ToolheadControlPanel.ALL') : label.replace('-', '–')
        return Array.from(vm.$el.querySelectorAll<HTMLButtonElement>('.laser-xy-panel button')).find(
            (el) => el.textContent?.trim() === text
        )!
    }

    it('permits explicit simulation rearm while keeping physical controls locked', async () => {
        const { machine, stats, laser, send } = mount()
        machine.mode = 'laser'
        stats.state = 'paused'
        Vue.set(laser, 'file_state', 'paused')
        Vue.set(vm.$store.state.printer, 'pause_resume', { is_paused: true })
        await Vue.nextTick()
        expect(xy('XY').disabled).toBe(true)
        expect(focus('+1')?.disabled).toBe(true)
        expect(button('ArmSimulation')?.disabled).toBe(false)
        button('ArmSimulation')!.click()
        expect(send).toHaveBeenCalledWith('ARM_LASER')
        laser.simulation = false
        await Vue.nextTick()
        expect(button('ArmSimulation')?.disabled).toBe(true)
    })

    it('has only X and Y inputs and submits a bounded absolute move for one axis', async () => {
        const { machine, send } = mount()
        machine.mode = 'laser'
        await Vue.nextTick()
        const fields = vm.$el.querySelectorAll<HTMLInputElement>('.laser-xy-panel form input')
        expect(fields).toHaveLength(2)
        const y = fields[1]
        for (const value of ['250', '42.5']) {
            y.value = value
            y.dispatchEvent(new Event('input'))
            await Vue.nextTick()
            y.form!.dispatchEvent(new Event('submit'))
            await Vue.nextTick()
        }
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith(
            'SAVE_GCODE_STATE NAME=_ui_movement\nG90\nG1 Y42.5 F600\nRESTORE_GCODE_STATE NAME=_ui_movement'
        )
    })

    it('applies the selected dashboard speed to the next jog', async () => {
        const { machine, send } = mount()
        machine.mode = 'laser'
        await Vue.nextTick()
        xy('1500').click()
        await Vue.nextTick()
        expect(send).not.toHaveBeenCalled()
        expect(xy('1500').classList.contains('secondary')).toBe(true)
        xy('+10').click()
        expect(send).toHaveBeenCalledWith(expect.stringContaining('G1 X10 F1500'))
    })

    it('accepts a custom mm/min speed above the presets and restores invalid edits', async () => {
        const { machine, send } = mount()
        machine.mode = 'laser'
        await Vue.nextTick()
        const field = vm.$el.querySelector<HTMLInputElement>('.xy-speed input[type="number"]')!
        expect(field.value).toBe('600')
        for (const value of ['7123.5', '0', '-1', '']) {
            field.value = value
            field.dispatchEvent(new Event('input'))
            await Vue.nextTick()
            field.dispatchEvent(new Event('blur'))
            await Vue.nextTick()
            expect(field.value).toBe('7123.5')
        }
        expect(send).not.toHaveBeenCalled()
        xy('+10').click()
        expect(send).toHaveBeenCalledWith(expect.stringContaining('G1 X10 F7123.5'))
    })

    it.each([
        ['X', 'G28 X'],
        ['Y', 'G28 Y'],
        ['XY', 'G28 X Y'],
    ])('homes only %s in laser mode', async (name, command) => {
        const { machine, send, toolhead } = mount()
        expect(vm.$el.querySelector('.laser-xy-panel')).toBeNull()
        machine.mode = 'laser'
        toolhead.homed_axes = ''
        await Vue.nextTick()
        xy('1500').click()
        await Vue.nextTick()
        expect(xy('+10').disabled).toBe(true)
        xy(name).click()
        expect(send).toHaveBeenCalledWith(command)
    })

    it('uses the mode color for homed controls and keeps unhomed axes in warning color', async () => {
        const { machine, toolhead } = mount()
        machine.mode = 'laser'
        await Vue.nextTick()
        expect(vm.$el.querySelectorAll('.laser-xy-panel .text-center button.secondary')).toHaveLength(2)
        expect(xy('X').classList.contains('secondary')).toBe(true)
        expect(xy('Y').classList.contains('secondary')).toBe(true)
        toolhead.homed_axes = 'x'
        await Vue.nextTick()
        expect(xy('X').classList.contains('secondary')).toBe(true)
        expect(xy('Y').classList.contains('warning')).toBe(true)
        expect(xy('XY').classList.contains('warning')).toBe(true)
    })

    it('uses relative XY moves and blocks out-of-range, unhomed and armed jogging', async () => {
        const { machine, toolhead, send, laser } = mount()
        machine.mode = 'laser'
        toolhead.homed_axes = 'x'
        toolhead.position = [215, 110, 5, 0]
        await Vue.nextTick()
        expect(xy('+10').disabled).toBe(true)
        expect(vm.$el.querySelector<HTMLButtonElement>('.jog-row + .jog-row button')?.disabled).toBe(true)
        xy('-10').click()
        expect(send).toHaveBeenCalledWith(
            'SAVE_GCODE_STATE NAME=_ui_movement\nG91\nG1 X-10 F600\nRESTORE_GCODE_STATE NAME=_ui_movement'
        )
        laser.armed = true
        await Vue.nextTick()
        expect(xy('-10').disabled).toBe(true)
        expect(xy('XY').disabled).toBe(true)
    })

    it('shows the G54 controls only on supported laser machines and checks readiness', async () => {
        const { machine, laser, gcode, send, toolhead } = mount()
        machine.mode = 'laser'
        await Vue.nextTick()
        expect(button('WorkHere')).toBeUndefined()
        Vue.set(laser, 'g54_origin', [40, 30])
        Vue.set(gcode.commands, 'LASER_SET_G54', {})
        await Vue.nextTick()
        expect(vm.$el.querySelector('.laser-work-origin')?.textContent).toContain('X 70.00')
        button('WorkEdit')!.click()
        await Vue.nextTick()
        const field = vm.$el.querySelector<HTMLInputElement>('.laser-work-origin input')!
        field.value = '45.5'
        field.dispatchEvent(new Event('input'))
        await Vue.nextTick()
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 }))
        expect(send).toHaveBeenCalledWith('LASER_SET_G54 X=45.5 Y=30')
        toolhead.homed_axes = 'x'
        await Vue.nextTick()
        expect(button('WorkHere')?.disabled).toBe(true)
        toolhead.homed_axes = 'xy'
        laser.armed = true
        await Vue.nextTick()
        expect(button('WorkHere')?.disabled).toBe(true)
    })

    it('requires explicit confirmation for physical arming and keeps disarm available', async () => {
        const { machine, laser, send } = mount(true)
        expect(button('ArmLaser')).toBeUndefined()
        machine.mode = 'laser'
        await Vue.nextTick()
        button('ArmLaser')!.click()
        await Vue.nextTick()
        expect(send).not.toHaveBeenCalled()
        expect(button('ArmSimulation')?.disabled).toBe(true)
        button('ConfirmMotion')!.click()
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith('LASER_ARM MOTION=1')
        Object.assign(laser, { simulation: false, armed: true, motion_armed: true, state: 'armed' })
        await Vue.nextTick()
        expect(vm.$el.querySelector('.laser-status span:not([aria-hidden="true"])')?.textContent?.trim()).toBe(
            i18n.t('MachineMode.MotionArmed')
        )
        expect(button('ArmLaser')?.disabled).toBe(true)
        expect(button('ArmSimulation')?.disabled).toBe(true)
        button('Disarm')!.click()
        expect(send).toHaveBeenLastCalledWith('DISARM_LASER')
    })

    it('rechecks physical readiness when confirming and discards stale confirmations', async () => {
        const { machine, laser, send, toolhead, stats } = mount(true)
        machine.mode = 'laser'
        await Vue.nextTick()
        button('ArmLaser')!.click()
        await Vue.nextTick()
        laser.interlock = 'open'
        button('ConfirmMotion')!.click()
        await Vue.nextTick()
        expect(button('ConfirmMotion')).toBeUndefined()
        expect(button('ArmLaser')?.disabled).toBe(true)
        laser.interlock = 'closed'
        toolhead.homed_axes = 'x'
        await Vue.nextTick()
        expect(button('ArmLaser')?.disabled).toBe(true)
        toolhead.homed_axes = 'xy'
        stats.state = 'printing'
        await Vue.nextTick()
        expect(button('ArmLaser')?.disabled).toBe(true)
        stats.state = 'standby'
        laser.fault = 'fault'
        await Vue.nextTick()
        expect(button('ArmLaser')?.disabled).toBe(true)
        expect(send).not.toHaveBeenCalled()
    })

    it('only offers the matching arming mode for a paused laser file', async () => {
        const { machine, laser, stats } = mount(true)
        machine.mode = 'laser'
        stats.state = 'paused'
        Vue.set(laser, 'file_state', 'paused')
        Vue.set(vm.$store.state.printer, 'pause_resume', { is_paused: true })
        await Vue.nextTick()
        expect(button('ArmLaser')?.disabled).toBe(true)
        laser.simulation = false
        await Vue.nextTick()
        expect(button('ArmLaser')?.disabled).toBe(false)
        expect(button('ArmSimulation')?.disabled).toBe(true)
    })

    it('arms simulation only in laser mode and keeps disarm available while armed', async () => {
        const { machine, laser, send } = mount()
        expect(button('ArmSimulation')).toBeUndefined()
        machine.mode = 'laser'
        await Vue.nextTick()
        expect(button('ArmLaser')?.disabled).toBe(true)
        button('ArmSimulation')!.click()
        expect(send).toHaveBeenCalledWith('ARM_LASER')
        laser.armed = true
        laser.state = 'armed'
        await Vue.nextTick()
        expect(focus('+1')?.disabled).toBe(true)
        button('Disarm')!.click()
        expect(send).toHaveBeenLastCalledWith('DISARM_LASER')
    })

    it.each([
        ['-1', 'FOCUS_DOWN'],
        ['-0.1', 'FOCUS_DOWN_FINE'],
        ['+0.1', 'FOCUS_UP_FINE'],
        ['+1', 'FOCUS_UP'],
    ])('uses the configured macro for %s mm', async (distance, macro) => {
        const { machine, gcode, send } = mount()
        machine.mode = 'laser'
        gcode.commands = { [macro]: {} }
        await Vue.nextTick()
        focus(distance)!.click()
        expect(send).toHaveBeenCalledWith(macro)
    })

    it('jogs Z in fine steps and enforces both ends of travel', async () => {
        const { machine, send } = mount()
        machine.mode = 'laser'
        machine.laser_z_offset = -2
        await Vue.nextTick()
        expect(focus('-0.05')?.disabled).toBe(true)
        expect(vm.$el.querySelector('.laser-focus')?.textContent).toContain('-2.000 mm')
        machine.laser_z_offset = 2
        await Vue.nextTick()
        expect(focus('+0.05')?.disabled).toBe(true)
        focus('-0.05')!.click()
        expect(send).toHaveBeenCalledWith('LASER_FOCUS Z=-0.05')
    })

    it('explains disabled focus and never sends a standard Z move', async () => {
        const { machine, gcode, send } = mount()
        machine.mode = 'laser'
        machine.laser_z_mode = 'disabled'
        await Vue.nextTick()
        expect(vm.$el.textContent).toContain(i18n.t('MachineMode.FocusDisabled'))
        machine.laser_z_mode = 'relative'
        gcode.commands = {}
        await Vue.nextTick()
        expect(vm.$el.textContent).toContain(i18n.t('MachineMode.FocusUnavailable'))
        expect(focus('+1')).toBeUndefined()
        expect(send).not.toHaveBeenCalled()
    })

    it('locks focus while laser file state is pausing or paused', async () => {
        const { machine, laser, send } = mount()
        machine.mode = 'laser'
        for (const state of ['pausing', 'paused']) {
            Vue.set(laser, 'file_state', state)
            await Vue.nextTick()
            expect(focus('+0.05')?.disabled).toBe(true)
            focus('+0.05')!.click()
        }
        expect(send).not.toHaveBeenCalled()
    })

    it('uses relative focus within the configured travel and waits for the reported offset', async () => {
        const { machine, send } = mount()
        machine.mode = 'laser'
        machine.laser_z_offset = 1.9
        await Vue.nextTick()
        expect(focus('+1')?.disabled).toBe(true)
        focus('+0.1')!.click()
        focus('-1')!.click()
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith('LASER_FOCUS Z=0.1')
        expect(machine.laser_z_offset).toBe(1.9)
        machine.laser_z_mode = 'disabled'
        await Vue.nextTick()
        expect(focus('+1')).toBeUndefined()
    })

    it('blocks arming and focus during jobs, faults and pending tool changes', async () => {
        const { machine, stats, laser } = mount()
        machine.mode = 'laser'
        for (const state of ['printing', 'paused', 'fault', 'pending']) {
            stats.state = state
            laser.fault = state === 'fault' ? 'fault' : null
            machine.tool_change_pending = state === 'pending'
            await Vue.nextTick()
            expect(button('ArmSimulation')?.disabled).toBe(true)
            expect(focus('-1')?.disabled).toBe(true)
        }
    })

    it('simulates focus, arm, disarm and stop without dispatching commands', async () => {
        const send = vi.fn()
        const store = new Store({
            getters: { 'gui/getPanels': () => () => [] },
            modules: {
                gui: { namespaced: true, state: guiState(), mutations: gui.mutations },
                socket: { ...socket, state: socketState() },
                server: { ...server, state: serverState() },
                printer: { ...printer, state: {}, actions: { sendGcode: send } },
            },
        })
        vm = new Vue({ store, vuetify, i18n, render: (h) => h(OfflinePreview) }).$mount()
        expect(vm.$el.querySelector('.laser-control-panel')).toBeNull()
        expect(vm.$el.querySelector('.live-position-panel')).toBeNull()
        button('Laser')!.click()
        await Vue.nextTick()
        const panel = vm.$el.querySelector('.laser-control-panel')!
        expect(button('ArmLaser')?.disabled).toBe(true)
        const toolhead = vm.$el.querySelector('.laser-xy-panel')!
        expect(toolhead.previousElementSibling?.textContent).toBe('Standby')
        expect(panel.previousElementSibling).toBe(toolhead)
        xy('3000').click()
        await Vue.nextTick()
        const slider = toolhead.querySelector('.xy-speed [role="slider"]')!
        slider.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 39 }))
        await Vue.nextTick()
        expect(store.state.gui.control.feedrateXY).toBe(3001 / 60)
        expect(send).not.toHaveBeenCalled()
        xy('+10').click()
        await Vue.nextTick()
        const x = toolhead.querySelector('input')!
        expect(x.value).toBe('120.00')
        button('WorkHere')!.click()
        await Vue.nextTick()
        expect(vm.$store.state.printer.laser?.g54_origin).toEqual([120, 110])
        button('WorkReset')!.click()
        await Vue.nextTick()
        expect(vm.$store.state.printer.laser?.g54_origin).toEqual([0, 0])
        const plot = vm.$el.querySelector('.live-position-panel')!
        expect(plot.textContent).toContain('0.000')
        expect(plot.textContent).toContain('120.00')
        const cross = plot.querySelector('.marker path')!
        expect(cross.getAttribute('d')).toBe('M-16 0H16 M0 -16V16')
        expect(cross.getAttribute('stroke')).toBe('#ffeb3b')
        expect(plot.querySelector('.marker circle')).toBeNull()
        toolhead.querySelector<HTMLButtonElement>('.text-center button:last-child')!.click()
        await Vue.nextTick()
        expect(x.disabled).toBe(true)
        expect(plot.querySelector('.marker')).toBeNull()
        xy('X').click()
        await Vue.nextTick()
        expect(x.disabled).toBe(false)
        expect(toolhead.querySelectorAll('input')[1].disabled).toBe(true)
        xy('XY').click()
        await Vue.nextTick()
        expect(xy('-1').disabled).toBe(true)
        expect(x.value).toBe('0.00')
        expect(plot.querySelector('.marker')).not.toBeNull()
        expect(panel.closest('[inert]')).toBeNull()
        expect(panel.querySelector('header')?.contains(button('Stop')!)).toBe(true)
        focus('+1')!.click()
        await Vue.nextTick()
        focus('-0.1')!.click()
        await Vue.nextTick()
        expect(vm.$el.textContent).toContain('0.900 mm')
        expect(plot.textContent).toContain('+0.900')
        button('ArmSimulation')!.click()
        await Vue.nextTick()
        const hold = button('AimHold')!
        hold.dispatchEvent(new MouseEvent('pointerdown'))
        expect(vm.$store.state.printer.laser?.simulated_power).toBe(0.0025)
        await Vue.nextTick()
        expect(vm.$el.querySelector('.text--primary.ml-1')?.textContent?.trim()).toBe('0.25%')
        hold.dispatchEvent(new MouseEvent('pointerup'))
        expect(vm.$store.state.printer.laser?.armed).toBe(false)
        await Vue.nextTick()
        for (const key of ['Disarm', 'Stop']) {
            button('ArmSimulation')!.click()
            await Vue.nextTick()
            expect(focus('+1')?.disabled).toBe(true)
            button(key)!.click()
            await Vue.nextTick()
            expect(focus('+1')?.disabled).toBe(false)
        }
        button('Cnc')!.click()
        store.commit('printer/setStatus', { motion_report: { live_position: [42, 16, 4.4, 0] } })
        await Vue.nextTick()
        const cnc = vm.$el.querySelector('.live-position-panel')!
        expect(cnc.textContent).toContain('42.00')
        expect(cnc.textContent).toContain('-1.500')
        expect(cnc.querySelector('.marker')).not.toBeNull()
        expect(cnc.querySelector('.marker path')).toBeNull()
        button('Laser')!.click()
        await Vue.nextTick()
        expect(vm.$el.querySelector('.live-position-panel')!.textContent).toContain('0.000')
        expect(send).not.toHaveBeenCalled()
    })

    it('requires confirmation and waits for firmware status before showing a pending change', async () => {
        const { machine, send } = mount()
        expect(button('Cnc')?.disabled).toBe(true)
        button('Laser')!.click()
        await Vue.nextTick()
        expect(send).not.toHaveBeenCalled()
        button('Confirm')!.click()
        await Vue.nextTick()
        expect(send).toHaveBeenCalledWith('SET_MACHINE_MODE MODE=laser')
        expect(button('Cancel')).toBeUndefined()
        machine.pending_mode = 'laser'
        machine.tool_change_pending = true
        await Vue.nextTick()
        expect(button('Laser')?.disabled).toBe(true)
        button('Cancel')!.click()
        await Vue.nextTick()
        button('Confirm')!.click()
        expect(send).toHaveBeenLastCalledWith('CANCEL_TOOL_CHANGE')
    })

    it('withdraws a confirmation when a job starts and keeps switching disabled during pause', async () => {
        const { stats, send } = mount()
        button('Laser')!.click()
        await Vue.nextTick()
        stats.state = 'printing'
        await Vue.nextTick()
        expect(button('Confirm')).toBeUndefined()
        stats.state = 'paused'
        await Vue.nextTick()
        expect(button('Laser')?.disabled).toBe(true)
        expect(send).not.toHaveBeenCalled()
    })
})
