<template>
    <v-row :class="{ 'laser-wide': wideLaser, 'laser-stack': previewMode === 'laser' && !wideLaser }">
        <v-col
            v-for="(column, index) in columns"
            :key="viewport + index"
            :cols="column.width"
            :class="'dashboard-column-' + index">
            <template v-if="index === 0">
                <machine-mode-panel
                    v-if="klipperReadyForGui && $store.state.printer.machine_mode"
                    :preview="preview"
                    v-on="$listeners">
                    <status-panel class="machine-status" :inert="preview || null" />
                    <live-position-panel v-if="isMobile && previewMode === 'laser'" mode="laser" :preview="preview" />
                </machine-mode-panel>
                <status-panel v-else :inert="preview || null" />
            </template>
            <live-position-panel
                v-if="previewMode && (isMobile ? index === 0 && previewMode === 'cnc' : index === 1)"
                :key="previewMode"
                :mode="previewMode"
                :preview="preview" />
            <div v-if="column.panels.length" class="dashboard-extras">
                <component
                    :is="extractPanelName(component.name)"
                    v-for="component in column.panels"
                    :key="component.name"
                    :inert="preview || null"
                    :panel-id="extractPanelId(component.name)" />
            </div>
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

    get wideLaser() {
        return this.previewMode === 'laser' && this.isWidescreen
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

<style scoped>
@media (min-width: 768px) {
    .laser-stack {
        display: grid;
        grid-template-columns: min(50%, clamp(370px, 35%, 440px)) minmax(0, 1fr);
    }
    .laser-stack > .dashboard-column-0,
    .laser-stack > .dashboard-column-1 {
        max-width: none;
        min-width: 0;
    }
}
.laser-stack ::v-deep .machine-panels {
    display: flex;
    flex-direction: column;
}
.laser-stack ::v-deep .laser-xy-panel {
    order: 1;
}
.laser-wide {
    display: grid;
    grid-template-columns: minmax(380px, 1fr) minmax(0, 2.3fr) minmax(400px, 1fr);
    grid-template-rows: max-content max-content auto auto 1fr;
    column-gap: 24px;
    padding: 12px;
    align-items: start;
}
.laser-wide > .dashboard-column-0,
.laser-wide ::v-deep .machine-panels {
    display: contents;
}
.laser-wide > .dashboard-column-1,
.laser-wide > .dashboard-column-2 {
    max-width: none;
    min-width: 0;
    padding: 0;
}
.laser-wide > .dashboard-column-1 {
    grid-area: 1 / 2 / 6 / 3;
}
.laser-wide > .dashboard-column-2 {
    grid-area: 4 / 3 / 6 / 4;
}
.laser-wide ::v-deep .machine-selector {
    grid-area: 1 / 1;
}
.laser-wide .machine-status {
    grid-area: 2 / 1;
}
.laser-wide ::v-deep .laser-control-panel {
    grid-area: 3 / 1 / 5 / 2;
}
.laser-wide ::v-deep .laser-xy-panel {
    grid-area: 1 / 3 / 4 / 4;
}
.laser-wide .dashboard-column-0 > .dashboard-extras {
    grid-area: 5 / 1;
}
</style>
