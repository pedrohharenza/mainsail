// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import vuetify from '@/plugins/vuetify'
import i18n from '@/plugins/i18n'
import MachineModePanel from '@/components/panels/MachineModePanel.vue'
import OfflinePreview from '@/pages/OfflinePreview.vue'
import { printer } from '@/store/printer'
import { socket, getDefaultState as socketState } from '@/store/socket'
import { server, getDefaultState as serverState } from '@/store/server'

vi.mock('@/components/panels/StatusPanel.vue', () => ({
    default: { render: (h: typeof Vue.prototype.$createElement) => h('div', 'Standby') },
}))

Vue.use(Vuex)

describe('MachineModePanel', () => {
    let vm: Vue

    function mount() {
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
            simulated_power: 0,
            fault: null as string | null,
        }
        const gcode = { commands: { ARM_LASER: {}, DISARM_LASER: {}, LASER_FOCUS: {} } as Record<string, object> }
        const configfile = { settings: { machine_mode: { laser_z_max_travel: 2 } } }
        const stats = { state: 'standby' }
        const store = new Store({
            state: {
                socket: { isConnected: true },
                server: { klippy_connected: true, klippy_state: 'ready' },
                printer: { machine_mode: machine, print_stats: stats, laser, gcode, configfile },
            },
            actions: { 'printer/sendGcode': (_, script) => send(script) },
            getters: { 'gui/getPanelExpand': () => () => true },
        })
        vm = new Vue({
            store,
            vuetify,
            i18n,
            render: (h) => h('v-app', [h(MachineModePanel)]),
        }).$mount()
        return { machine, stats, send, laser, gcode }
    }

    function button(key: string) {
        const label = i18n.t('MachineMode.' + key).toString()
        return Array.from(vm.$el.querySelectorAll('button')).find(
            (el) => el.getAttribute('aria-label') === label || el.textContent?.includes(label)
        )
    }

    afterEach(() => vm.$destroy())

    function focus(distance: string) {
        return Array.from(vm.$el.querySelectorAll('button')).find((el) => el.textContent?.trim() === distance)
    }

    it('arms simulation only in laser mode and keeps disarm available while armed', async () => {
        const { machine, laser, send } = mount()
        expect(button('ArmSimulation')).toBeUndefined()
        machine.mode = 'laser'
        await Vue.nextTick()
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
                socket: { ...socket, state: socketState() },
                server: { ...server, state: serverState() },
                printer: { ...printer, state: {}, actions: { sendGcode: send } },
            },
        })
        vm = new Vue({ store, vuetify, i18n, render: (h) => h(OfflinePreview) }).$mount()
        expect(vm.$el.querySelector('.laser-control-panel')).toBeNull()
        button('Laser')!.click()
        await Vue.nextTick()
        const panel = vm.$el.querySelector('.laser-control-panel')!
        expect(panel.previousElementSibling?.textContent).toBe('Standby')
        expect(panel.closest('[inert]')).toBeNull()
        expect(panel.querySelector('header')?.contains(button('Stop')!)).toBe(true)
        focus('+1')!.click()
        await Vue.nextTick()
        focus('-0.1')!.click()
        await Vue.nextTick()
        expect(vm.$el.textContent).toContain('1.150 mm')
        for (const key of ['Disarm', 'Stop']) {
            button('ArmSimulation')!.click()
            await Vue.nextTick()
            expect(focus('+1')?.disabled).toBe(true)
            button(key)!.click()
            await Vue.nextTick()
            expect(focus('+1')?.disabled).toBe(false)
        }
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
