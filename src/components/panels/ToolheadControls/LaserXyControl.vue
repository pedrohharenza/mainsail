<template>
    <panel
        :icon="mdiGamepad"
        :title="$t('Panels.ToolheadControlPanel.Headline')"
        :collapsible="true"
        :local-expand="preview"
        card-class="laser-xy-panel">
        <template #buttons>
            <toolhead-panel-settings xy-only :preview="preview" />
        </template>
        <v-container v-if="view.showPosition || view.showCoordinates" :class="{ 'pb-0': view.showControl }">
            <v-row v-if="view.showPosition" class="pb-1">
                <v-col class="v-subheader text--secondary">
                    <v-icon small class="mr-1">{{ mdiCrosshairsGps }}</v-icon>
                    {{ $t('Panels.ToolheadControlPanel.Position') }}:&nbsp;
                    {{
                        $t(
                            absolute_coordinates
                                ? 'Panels.ToolheadControlPanel.Absolute'
                                : 'Panels.ToolheadControlPanel.Relative'
                        )
                    }}
                </v-col>
            </v-row>
            <v-row v-if="view.showCoordinates" dense>
                <v-col v-for="axis in axes" :key="axis.name" cols="6">
                    <move-to-input
                        v-model="inputs[axis.name]"
                        :label="livePosition(axis.index)"
                        :suffix="axis.name"
                        :step="0.01"
                        :current-pos="coordinate(axis.index)"
                        :readonly="!ready"
                        :disabled="!isHomed(axis.name)"
                        @submit="moveTo(axis)" />
                </v-col>
            </v-row>
        </v-container>
        <v-container v-if="view.showControl">
            <div class="text-center mb-2">
                <v-btn
                    small
                    :disabled="!ready"
                    :color="isHomed('XY') ? 'secondary' : 'warning'"
                    :aria-label="$t('MachineMode.Home', { axis: 'XY' })"
                    @click="home('XY')">
                    <v-icon class="mr-1">{{ mdiHome }}</v-icon>
                    {{ $t('Panels.ToolheadControlPanel.ALL') }}
                </v-btn>
                <v-btn
                    small
                    class="ml-2"
                    :disabled="!ready"
                    :color="homedAxes ? 'secondary' : 'warning'"
                    :aria-label="$t('Settings.ControlTab.MotorsOff', { isDefault: '' })"
                    :title="$t('Settings.ControlTab.MotorsOff', { isDefault: '' })"
                    @click="motorsOff">
                    <v-icon>{{ mdiEngineOff }}</v-icon>
                </v-btn>
            </div>
            <div v-for="axis in axes" :key="axis.name" class="jog-row mt-2">
                <v-btn
                    v-for="distance in distances"
                    :key="distance"
                    depressed
                    :class="{ 'axis-home font-weight-bold': distance === 0 }"
                    :color="distance === 0 ? (isHomed(axis.name) ? 'secondary' : 'warning') : undefined"
                    :aria-label="
                        distance === 0
                            ? $t('MachineMode.Home', { axis: axis.name })
                            : $t('MachineMode.Jog', { axis: axis.name, distance })
                    "
                    :disabled="distance === 0 ? !ready : !canJog(axis, distance)"
                    @click="distance === 0 ? home(axis.name) : jog(axis, distance)">
                    <span v-if="distance" class="body-2">{{ distance > 0 ? '+' : '–' }}{{ Math.abs(distance) }}</span>
                    <template v-else>{{ axis.name }}</template>
                </v-btn>
            </div>
            <xy-speed-control :preview="preview" />
        </v-container>
        <slot name="focus" />
    </panel>
</template>

<script lang="ts">
import { Component, Prop, Watch } from 'vue-property-decorator'
import { mdiGamepad, mdiHome, mdiEngineOff, mdiCrosshairsGps } from '@mdi/js'
import Panel from '@/components/ui/Panel.vue'
import MoveToInput from '@/components/inputs/MoveToInput.vue'
import ToolheadPanelSettings from '@/components/panels/ToolheadControls/ToolheadPanelSettings.vue'
import XySpeedControl from '@/components/panels/ToolheadControls/XySpeedControl.vue'
import ControlMixin from '@/components/mixins/control'
import type { PrinterState } from '@/store/printer/types'
import type { GuiState } from '@/store/gui/types'

interface Axis {
    name: 'X' | 'Y'
    index: 0 | 1
}

@Component({ components: { Panel, MoveToInput, ToolheadPanelSettings, XySpeedControl } })
export default class LaserXyControl extends ControlMixin {
    @Prop({ type: Boolean, required: true }) readonly ready!: boolean
    @Prop({ type: Boolean, required: true }) readonly preview!: boolean

    readonly mdiGamepad = mdiGamepad
    readonly mdiHome = mdiHome
    readonly mdiEngineOff = mdiEngineOff
    readonly mdiCrosshairsGps = mdiCrosshairsGps
    readonly axes: Axis[] = [
        { name: 'X', index: 0 },
        { name: 'Y', index: 1 },
    ]
    inputs = { X: '', Y: '' }

    get view(): GuiState['view']['toolhead'] {
        return this.$store.state.gui.view.toolhead
    }

    get toolhead(): PrinterState['toolhead'] {
        return this.$store.state.printer.toolhead
    }

    get positions(): number[] {
        return this.$store.state.printer.gcode_move?.gcode_position ?? this.toolhead?.position ?? []
    }

    @Watch('positions', { immediate: true })
    resetInputs() {
        for (const axis of this.axes) this.inputs[axis.name] = this.coordinate(axis.index)
    }

    coordinate(index: number): string {
        return this.positions[index]?.toFixed(2) ?? ''
    }

    livePosition(index: number): string {
        const live = this.$store.state.printer.motion_report?.live_position
        return live?.[index]?.toFixed(2) ?? this.coordinate(index)
    }

    get distances(): number[] {
        const steps = this.$store.state.gui.control.stepsXY
        const positive = [...new Set(steps)].filter((step) => Number.isFinite(step) && step > 0).sort((a, b) => a - b)
        return [...positive.map((step) => -step).reverse(), 0, ...positive]
    }

    isHomed(name: string): boolean {
        return [...name.toLowerCase()].every((axis) => this.homedAxes.includes(axis))
    }

    canJog(axis: Axis, distance: number): boolean {
        if (!this.ready || !this.isHomed(axis.name) || !this.toolhead) return false
        const { position, axis_minimum, axis_maximum } = this.toolhead
        const target = position[axis.index] + distance
        return target >= axis_minimum[axis.index] && target <= axis_maximum[axis.index]
    }

    motorsOff() {
        if (!this.ready || !this.toolhead) return
        if (this.preview) this.$emit('preview-position', [...this.toolhead.position], '')
        else this.$emit('command', 'M84')
    }

    home(name: string) {
        if (!this.ready || !this.toolhead) return
        if (!this.preview) {
            this.$emit('command', name === 'XY' ? 'G28 X Y' : 'G28 ' + name)
            return
        }
        const position = [...this.toolhead.position]
        for (const axis of this.axes) {
            if (name.includes(axis.name)) position[axis.index] = this.toolhead.axis_minimum[axis.index]
        }
        const homed = [...'xyz'].filter((axis) => this.homedAxes.includes(axis) || name.toLowerCase().includes(axis))
        this.$emit('preview-position', position, homed.join(''))
    }

    moveTo(axis: Axis) {
        const value = this.inputs[axis.name]
        this.inputs[axis.name] = this.coordinate(axis.index)
        if (!value.trim() || value === this.inputs[axis.name]) return
        const target = Number(value)
        if (!Number.isFinite(target)) return
        this.jog(axis, target - this.positions[axis.index], target)
    }

    jog(axis: Axis, distance: number, target?: number) {
        if (!this.canJog(axis, distance) || !this.toolhead) return
        if (!this.preview) {
            this.$emit(
                'command',
                this.moveCommand(axis.name + (target ?? distance), this.feedrateXY, target !== undefined)
            )
            return
        }
        const position = [...this.toolhead.position]
        position[axis.index] = Number((position[axis.index] + distance).toFixed(6))
        this.$emit('preview-position', position, this.homedAxes)
    }
}
</script>

<style scoped>
.jog-row {
    display: flex;
    border-radius: 4px;
    overflow: hidden;
}
.jog-row .v-btn {
    flex: 1 1 0;
    height: 28px;
    min-width: 0;
    padding: 0;
    border-radius: 0;
    border: thin solid rgba(255, 255, 255, 0.12);
}
.jog-row .v-btn:not(.axis-home) {
    opacity: 0.8;
}
.jog-row .axis-home {
    flex: 0 0 36px;
}
.jog-row .v-btn + .v-btn {
    border-left: 0;
}
.theme--light .jog-row .v-btn {
    border-color: rgba(0, 0, 0, 0.12);
}
</style>
