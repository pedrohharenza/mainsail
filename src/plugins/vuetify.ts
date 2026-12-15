import Vue from 'vue'
import { modeColors } from '@/store/variables'
import Vuetify from 'vuetify'
import { Touch, Ripple } from 'vuetify/lib/directives'

Vue.use(Vuetify, {
    directives: { Touch, Ripple },
})

const vuetify = new Vuetify({
    theme: {
        dark: true,
        options: { customProperties: true },
    },
    icons: {
        iconfont: 'mdiSvg',
    },
    breakpoint: {
        mobileBreakpoint: 768,
    },
})

const { dark, light } = vuetify.framework.theme.themes
const defaultSecondary = { dark: dark.secondary, light: light.secondary }

export function applyMachineModeColor(mode?: string): void {
    const color = modeColors.get(mode ?? '')
    dark.secondary = color ?? defaultSecondary.dark
    light.secondary = color ?? defaultSecondary.light
}

export default vuetify
