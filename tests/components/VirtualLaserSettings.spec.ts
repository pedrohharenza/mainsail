// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import vuetify from '@/plugins/vuetify'
import i18n from '@/plugins/i18n'
import { getDefaultState as guiState } from '@/store/gui'
import MachineModePanel from '@/components/panels/MachineModePanel.vue'
import VirtualLaserSettings from '@/components/panels/VirtualLaserSettings.vue'
import { Moonraker } from '../../simulator/moonraker'

vi.mock('@/components/mixins/base', async (original) => {
    const { default: Base } = await original<typeof import('@/components/mixins/base')>()
    const { default: Component } = await import('vue-class-component')
    class SimulatorBase extends Base {
        get isSimulator() {
            return true
        }
    }
    return { default: Component(SimulatorBase) }
})

Vue.use(Vuex)

it('configures and arms virtual motion using only simulator requests', async () => {
    const api = new Moonraker(vi.fn())
    api.machine.script('SET_MACHINE_MODE MODE=laser')
    const printer = api.machine.status
    const send = vi.fn()
    const store = new Store({
        state: {
            socket: { isConnected: true },
            server: { klippy_connected: true, klippy_state: 'ready' },
            printer,
            gui: guiState(),
        },
        getters: { 'gui/getPanelExpand': () => () => true },
        actions: { 'printer/sendGcode': send },
    })
    const vm = new Vue({ store, vuetify, i18n, render: (h) => h(MachineModePanel) }).$mount()
    const request = vi.fn(async (method, params) => api.request(method, params))
    const attach = (node: Vue) => {
        if (node instanceof MachineModePanel || node instanceof VirtualLaserSettings)
            Object.defineProperty(node, '$socket', { value: { request } })
        node.$children.forEach(attach)
    }
    attach(vm)
    const button = (key: string) =>
        Array.from(vm.$el.querySelectorAll('button')).find((b) => b.textContent?.trim() === i18n.t(key))!
    try {
        expect(button('MachineMode.ArmLaser').disabled).toBe(true)
        button('MachineMode.VirtualSettings').click()
        await Vue.nextTick()
        const switches = vm.$el.querySelectorAll<HTMLInputElement>('.laser-control-panel input[type="checkbox"]')
        expect(switches).toHaveLength(3)
        expect(switches[1].disabled).toBe(true)
        for (const input of switches) {
            input.click()
            await Vue.nextTick()
        }
        expect(printer.laser.motion_sync_enabled).toBe(false)
        switches[0].click()
        await Vue.nextTick()
        expect(switches[1].disabled).toBe(true)
        expect(switches[2].disabled).toBe(true)
        for (const input of switches) {
            input.click()
            await Vue.nextTick()
            expect(input.checked).toBe(true)
        }
        button('Buttons.Save').click()
        await Vue.nextTick()
        expect(printer.laser.continuous_motion).toBe(true)
        expect(button('MachineMode.ArmLaser').disabled).toBe(false)
        const row = vm.$el.querySelector('.laser-status')!
        const hold = button('MachineMode.AimHold')
        const checkStatus = (key: string) => {
            expect(vm.$el.querySelector('.laser-status')).toBe(row)
            const visible = row.querySelectorAll('span:not([aria-hidden="true"])')
            expect(visible).toHaveLength(1)
            expect(visible[0].textContent?.trim()).toBe(i18n.t('MachineMode.' + key))
            expect(vm.$el.querySelector('.aim-hold')).toBe(hold)
            expect(vm.$el.textContent).not.toContain(i18n.t('MachineMode.Idle'))
        }
        checkStatus('Disarmed')
        button('MachineMode.ArmLaser').click()
        await Vue.nextTick()
        button('MachineMode.ConfirmMotion').click()
        await Vue.nextTick()
        expect(printer.laser.motion_armed).toBe(true)
        checkStatus('VirtualArmed')
        api.machine.script('LASER_AIM PERCENT=0.25 MOTION=1')
        await Vue.nextTick()
        checkStatus('LaserActive')
        api.machine.script('LASER_OFF')
        await Vue.nextTick()
        checkStatus('Disarmed')
        api.machine.script('ARM_LASER')
        await Vue.nextTick()
        checkStatus('SimulationArmed')
        expect(request.mock.calls.map(([method]) => method)).toEqual([
            'simulator.laser.configure',
            'simulator.laser.arm',
        ])
        expect(send).not.toHaveBeenCalled()
    } finally {
        vm.$destroy()
    }
})
