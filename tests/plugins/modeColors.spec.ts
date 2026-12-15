// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import MoveToInput from '@/components/inputs/MoveToInput.vue'
import vuetify, { applyMachineModeColor } from '@/plugins/vuetify'

Vue.use(Vuex)

describe('machine mode colors', () => {
    const { dark, light } = vuetify.framework.theme.themes
    const defaults = [dark.secondary, light.secondary]

    afterEach(() => applyMachineModeColor())

    it('updates coordinate field accents when switching machines and restores the original fallback', async () => {
        const printer = { machine_mode: undefined as { mode: string } | undefined }
        const store = new Store({ state: { printer } })
        const vm = new Vue({
            vuetify,
            store,
            render: (h) => h(MoveToInput, { props: { value: '0', currentPos: '0', suffix: 'X' } }),
        }).$mount(document.body.appendChild(document.createElement('div')))
        try {
            const input = vm.$el.querySelector('input')!
            input.focus()
            for (const mode of [undefined, 'printer', 'laser', 'cnc', 'unknown', undefined]) {
                printer.machine_mode = mode ? { mode } : undefined
                await Vue.nextTick()
                const expected = mode && mode !== 'unknown' ? 'secondary' : 'primary'
                expect(vm.$el.querySelector('.v-input')?.classList.contains(expected + '--text')).toBe(true)
            }
        } finally {
            vm.$destroy()
            vm.$el.remove()
        }
    })

    it.each([
        ['printer', '#1565C0'],
        ['laser', '#C62828'],
        ['cnc', '#2E7D32'],
    ])('sets only the secondary color for %s in both themes', (mode, color) => {
        const originalDark = { ...dark }
        const originalLight = { ...light }
        applyMachineModeColor(mode)
        expect(dark).toEqual({ ...originalDark, secondary: color })
        expect(light).toEqual({ ...originalLight, secondary: color })
    })

    it.each([undefined, 'unknown'])('restores the default colors when mode is %s', (mode) => {
        applyMachineModeColor('laser')
        applyMachineModeColor(mode)
        expect([dark.secondary, light.secondary]).toEqual(defaults)
    })
})
