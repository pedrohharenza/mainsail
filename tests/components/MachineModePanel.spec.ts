// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import vuetify from '@/plugins/vuetify'
import i18n from '@/plugins/i18n'
import MachineModePanel from '@/components/panels/MachineModePanel.vue'

Vue.use(Vuex)

describe('MachineModePanel', () => {
    let vm: Vue

    function mount(preview = false) {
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
        })
        vm = new Vue({
            store,
            vuetify,
            i18n,
            render: (h) => h('v-app', [h(MachineModePanel, { props: { preview } })]),
        }).$mount()
        return { machine, stats, send, laser, gcode }
    }

    function button(key: string) {
        return Array.from(vm.$el.querySelectorAll('button')).find((el) =>
            el.textContent?.includes(i18n.t('MachineMode.' + key).toString())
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

    it('keeps offline controls read-only', async () => {
        const { machine, send } = mount(true)
        machine.mode = 'laser'
        await Vue.nextTick()
        for (const control of [button('ArmSimulation'), button('Disarm'), focus('+1'), button('Stop')]) {
            expect(control?.disabled).toBe(true)
            control!.click()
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
