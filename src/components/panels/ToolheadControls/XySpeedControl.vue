<template>
    <div class="xy-speed mt-3">
        <v-divider class="mb-2" />
        <div class="d-flex align-center text-body-2 text--secondary">
            <v-icon small class="mr-2">{{ mdiSpeedometer }}</v-icon>
            <span>{{ $t('Settings.ControlTab.SpeedXY') }}</span>
            <v-spacer />
            <v-text-field
                :value="draft ?? speed"
                :aria-label="$t('Settings.ControlTab.SpeedXY') + ' (mm/min)'"
                :color="modeAccent"
                class="speed-input ml-2"
                type="number"
                inputmode="decimal"
                step="any"
                suffix="mm/min"
                dense
                outlined
                hide-details
                hide-spin-buttons
                @focus="$event.target.select()"
                @input="draft = $event"
                @blur="save(Number(draft))"
                @keydown.enter.prevent="$event.target.blur()"
                @keydown.esc.prevent="draft = null" />
        </div>
        <v-slider
            :value="Math.max(1, Math.round(speed))"
            :aria-label="$t('Settings.ControlTab.SpeedXY') + ' (mm/min)'"
            :color="modeAccent"
            :min="1"
            :max="Math.max(6000, Math.ceil(speed))"
            :step="1"
            dense
            hide-details
            @input="draft = $event"
            @change="save" />
        <div class="presets">
            <v-btn
                v-for="preset in presets"
                :key="preset"
                small
                depressed
                :color="speed === preset ? modeAccent : undefined"
                :aria-pressed="speed === preset"
                :aria-label="preset + ' mm/min'"
                @click="save(preset)">
                {{ preset }}
            </v-btn>
        </div>
    </div>
</template>

<script lang="ts">
import { Component, Prop } from 'vue-property-decorator'
import { mdiSpeedometer } from '@mdi/js'
import BaseMixin from '@/components/mixins/base'

@Component
export default class XySpeedControl extends BaseMixin {
    @Prop({ type: Boolean, default: false }) readonly preview!: boolean

    readonly mdiSpeedometer = mdiSpeedometer
    readonly presets = [300, 600, 1500, 3000, 6000]
    draft: string | number | null = null

    get speed(): number {
        // Mainsail stores manual movement speeds in mm/s.
        const mmPerSecond = Number(this.$store.state.gui.control.feedrateXY) || 100
        return Number((mmPerSecond * 60).toPrecision(15))
    }

    save(value: number) {
        this.draft = null
        if (value === this.speed || !Number.isFinite(value) || value <= 0) return
        const payload = { name: 'control.feedrateXY', value: value / 60 }
        if (this.preview) this.$store.commit('gui/saveSetting', payload)
        else this.$store.dispatch('gui/saveSetting', payload)
    }
}
</script>

<style scoped>
.speed-input {
    flex: 0 0 145px;
    min-width: 0;
}
.presets {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;
}
.presets .v-btn {
    min-width: 0;
    padding: 0;
}
</style>
