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

    function mount() {
        const send = vi.fn()
        const machine = { mode: 'printer', pending_mode: null as string | null, tool_change_pending: false }
        const stats = { state: 'standby' }
        const store = new Store({
            state: {
                socket: { isConnected: true },
                server: { klippy_connected: true, klippy_state: 'ready' },
                printer: { machine_mode: machine, print_stats: stats },
            },
            actions: { 'printer/sendGcode': (_, script) => send(script) },
        })
        vm = new Vue({ store, vuetify, i18n, render: (h) => h('v-app', [h(MachineModePanel)]) }).$mount()
        return { machine, stats, send }
    }

    function button(key: string) {
        return Array.from(vm.$el.querySelectorAll('button')).find((el) =>
            el.textContent?.includes(i18n.t('MachineMode.' + key).toString())
        )
    }

    afterEach(() => vm.$destroy())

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
