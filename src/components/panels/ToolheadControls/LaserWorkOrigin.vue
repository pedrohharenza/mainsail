<template>
    <v-container class="laser-work-origin pt-0">
        <v-divider class="mb-3" />
        <div class="d-flex align-center justify-space-between flex-wrap">
            <strong>{{ $t('MachineMode.WorkOrigin') }}</strong>
            <span class="text-body-2">X {{ origin[0].toFixed(2) }} · Y {{ origin[1].toFixed(2) }} mm</span>
        </div>
        <div class="text-caption text--secondary mb-2">
            {{ $t('MachineMode.WorkPosition') }}
            <template v-if="homed">X {{ work(0) }} · Y {{ work(1) }} mm</template>
            <template v-else>{{ $t('LivePosition.Home') }}</template>
        </div>
        <v-row v-if="editing" dense>
            <v-col v-for="(axis, i) in ['X', 'Y']" :key="axis" cols="6">
                <v-text-field
                    v-model="values[i]"
                    type="number"
                    :label="'G54 ' + axis"
                    suffix="mm"
                    :min="toolhead.axis_minimum[i]"
                    :max="toolhead.axis_maximum[i]"
                    step="any"
                    dense
                    outlined
                    color="secondary"
                    hide-details
                    :error="!valid(i)"
                    @keydown.enter.prevent="save"
                    @keydown.esc.prevent="editing = false" />
            </v-col>
            <v-col cols="6">
                <v-btn small block text @click="editing = false">{{ $t('Buttons.Cancel') }}</v-btn>
            </v-col>
            <v-col cols="6">
                <v-btn small block color="secondary" :disabled="!canSave" @click="save">{{ $t('Buttons.Save') }}</v-btn>
            </v-col>
        </v-row>
        <v-row v-else dense>
            <v-col cols="6">
                <v-btn small block color="secondary" :disabled="!available" @click="setOrigin()">
                    {{ $t('MachineMode.WorkHere') }}
                </v-btn>
            </v-col>
            <v-col>
                <v-btn block small outlined :disabled="!available" @click="edit">
                    {{ $t('MachineMode.WorkEdit') }}
                </v-btn>
            </v-col>
            <v-col>
                <v-btn block small outlined :disabled="!available || !origin.some(Boolean)" @click="setOrigin([0, 0])">
                    {{ $t('MachineMode.WorkReset') }}
                </v-btn>
            </v-col>
        </v-row>
        <div class="mt-2 text-caption text--secondary">{{ $t('MachineMode.WorkHint') }}</div>
    </v-container>
</template>

<script lang="ts">
import Vue from 'vue'
import { Component, Prop, Watch } from 'vue-property-decorator'

@Component
export default class LaserWorkOrigin extends Vue {
    @Prop({ required: true }) readonly origin!: number[]
    @Prop({ type: Boolean }) readonly ready!: boolean
    @Prop({ type: Boolean }) readonly preview!: boolean
    editing = false
    values = ['', '']

    get toolhead() {
        return this.$store.state.printer.toolhead
    }

    get homed() {
        return ['x', 'y'].every((a) => this.toolhead?.homed_axes.includes(a))
    }

    get available() {
        return this.ready && this.homed && !this.$store.state.printer.motion_report?.live_velocity
    }

    work(i: number) {
        const pos = this.$store.state.printer.motion_report?.live_position ?? this.toolhead.position
        return (pos[i] - this.origin[i]).toFixed(2)
    }

    @Watch('available')
    @Watch('origin', { deep: true })
    close() {
        this.editing = false
    }

    edit() {
        this.values = this.origin.map(String)
        this.editing = true
    }

    valid(i: number) {
        const n = Number(this.values[i])
        return (
            this.values[i].trim() !== '' &&
            Number.isFinite(n) &&
            n >= this.toolhead.axis_minimum[i] &&
            n <= this.toolhead.axis_maximum[i]
        )
    }

    get canSave() {
        return this.available && this.valid(0) && this.valid(1)
    }

    save() {
        if (this.canSave) this.setOrigin(this.values.map(Number))
    }

    setOrigin(xy?: number[]) {
        if (!this.available) return
        this.close()
        if (this.preview) {
            this.$store.commit('printer/setStatus', { laser: { g54_origin: xy ?? this.toolhead.position.slice(0, 2) } })
            return
        }
        this.$emit('command', xy ? `LASER_SET_G54 X=${xy[0]} Y=${xy[1]}` : 'LASER_SET_G54')
    }
}
</script>
