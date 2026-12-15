// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import vuetify, { applyMachineModeColor } from '@/plugins/vuetify'

describe('machine mode colors', () => {
    const { dark, light } = vuetify.framework.theme.themes
    const defaults = [dark.secondary, light.secondary]

    afterEach(() => applyMachineModeColor())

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
