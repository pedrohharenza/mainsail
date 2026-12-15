<template>
    <v-row>
        <v-col v-for="(column, index) in columns" :key="viewport + index" :cols="column.width">
            <template v-if="index === 0">
                <machine-mode-panel
                    v-if="klipperReadyForGui && $store.state.printer.machine_mode"
                    :preview="preview"
                    v-on="$listeners">
                    <status-panel :inert="preview || null" />
                </machine-mode-panel>
                <status-panel v-else :inert="preview || null" />
            </template>
            <live-position-panel
                v-if="index === (isMobile ? 0 : 1) && previewMode"
                :key="previewMode"
                :mode="previewMode"
                :preview="preview" />
            <component
                :is="extractPanelName(component.name)"
                v-for="component in column.panels"
                :key="component.name"
                :inert="preview || null"
                :panel-id="extractPanelId(component.name)" />
        </v-col>
    </v-row>
</template>

<script lang="ts">
import type { GuiStateLayoutoption } from '@/store/gui/types'
import Component from 'vue-class-component'
import { Mixins, Prop } from 'vue-property-decorator'
import AfcPanel from '@/components/panels/AfcPanel.vue'
import ExtruderControlPanel from '@/components/panels/ExtruderControlPanel.vue'
import DashboardMixin from '@/components/mixins/dashboard'
import KlippyStatePanel from '@/components/panels/KlippyStatePanel.vue'
import LedEffectsPanel from '@/components/panels/LedEffectsPanel.vue'
import LivePositionPanel from '@/components/panels/LivePositionPanel.vue'
import MachineSettingsPanel from '@/components/panels/MachineSettingsPanel.vue'
import MachineModePanel from '@/components/panels/MachineModePanel.vue'
import MacrogroupPanel from '@/components/panels/MacrogroupPanel.vue'
import MacrosPanel from '@/components/panels/MacrosPanel.vue'
import MiniconsolePanel from '@/components/panels/MiniconsolePanel.vue'
import MinSettingsPanel from '@/components/panels/MinSettingsPanel.vue'
import MiscellaneousPanel from '@/components/panels/MiscellaneousPanel.vue'
import SpoolmanPanel from '@/components/panels/SpoolmanPanel.vue'
import MmuPanel from '@/components/panels/MmuPanel.vue'
import StatusPanel from '@/components/panels/StatusPanel.vue'
import ToolheadControlPanel from '@/components/panels/ToolheadControlPanel.vue'
import TemperaturePanel from '@/components/panels/TemperaturePanel.vue'
import WebcamPanel from '@/components/panels/WebcamPanel.vue'

@Component({
    components: {
        AfcPanel,
        ExtruderControlPanel,
        KlippyStatePanel,
        LedEffectsPanel,
        LivePositionPanel,
        MachineSettingsPanel,
        MachineModePanel,
        MacrogroupPanel,
        MacrosPanel,
        MiniconsolePanel,
        MinSettingsPanel,
        MiscellaneousPanel,
        SpoolmanPanel,
        MmuPanel,
        StatusPanel,
        ToolheadControlPanel,
        TemperaturePanel,
        WebcamPanel,
    },
})
export default class PageDashboard extends Mixins(DashboardMixin) {
    @Prop({ type: Boolean, default: false }) readonly preview!: boolean

    get previewMode(): 'laser' | 'cnc' | null {
        const mode = this.$store.state.printer.machine_mode?.mode
        return this.klipperReadyForGui && (mode === 'laser' || mode === 'cnc') ? mode : null
    }

    get columns(): { width: number; panels: GuiStateLayoutoption[] }[] {
        const widths = { mobile: [12], tablet: [6, 6], desktop: [5, 7], widescreen: [3, 5, 4] }
        return widths[this.viewport].map((width, index) => ({
            width,
            panels: this.$store.getters['gui/getPanels'](this.viewport, this.isMobile ? 0 : index + 1, true),
        }))
    }

    extractPanelName(name: string) {
        return name.split('_')[0] + '-panel'
    }

    extractPanelId(name: string) {
        return name.split('_')[1] ?? null
    }
}
</script>
