<template>
    <div v-if="isSimulator" class="mt-3">
        <v-divider />
        <v-btn block text small class="mt-2" :disabled="disabled" @click="toggle">
            <v-icon small left>{{ mdiCogOutline }}</v-icon>
            {{ $t('MachineMode.VirtualSettings') }}
            <v-spacer />
            <v-icon small>{{ draft ? mdiChevronUp : mdiChevronDown }}</v-icon>
        </v-btn>
        <div v-if="draft" class="pt-1">
            <v-switch
                v-model="draft.enable_pwm"
                dense
                hide-details
                color="secondary"
                :label="$t('MachineMode.VirtualPwm')"
                @change="syncDependencies" />
            <v-switch
                v-model="draft.enable_motion_sync"
                dense
                hide-details
                color="secondary"
                :disabled="!draft.enable_pwm"
                :label="$t('MachineMode.VirtualSync')"
                @change="syncDependencies" />
            <v-switch
                v-model="draft.continuous_motion"
                dense
                hide-details
                color="secondary"
                :disabled="!draft.enable_motion_sync"
                :label="$t('MachineMode.VirtualContinuous')" />
            <v-row dense class="mt-3">
                <v-col cols="6">
                    <v-text-field
                        v-model.number="draft.s_max"
                        type="number"
                        label="S max"
                        min="1"
                        color="secondary"
                        dense
                        outlined
                        hide-details />
                </v-col>
                <v-col cols="6">
                    <v-text-field
                        v-model.number="draft.arm_timeout"
                        type="number"
                        :label="$t('MachineMode.VirtualTimeout')"
                        min="1"
                        suffix="s"
                        dense
                        outlined
                        hide-details
                        color="secondary" />
                </v-col>
                <v-col cols="12">
                    <v-text-field
                        v-model.number="draft.pwm_cycle_time"
                        type="number"
                        :label="$t('MachineMode.VirtualCycle')"
                        min="0.001"
                        max="0.025"
                        step="0.001"
                        suffix="s"
                        dense
                        outlined
                        hide-details
                        color="secondary" />
                </v-col>
            </v-row>
            <div v-if="!valid" class="text-caption warning--text">{{ $t('MachineMode.VirtualInvalid') }}</div>
            <div class="d-flex justify-end mt-2">
                <v-btn small text :disabled="saving" @click="draft = null">{{ $t('Buttons.Cancel') }}</v-btn>
                <v-btn small color="secondary" :disabled="!valid || disabled" :loading="saving" @click="save">
                    {{ $t('Buttons.Save') }}
                </v-btn>
            </div>
        </div>
    </div>
</template>

<script lang="ts">
import { Component, Prop, Watch } from 'vue-property-decorator'
import { mdiCogOutline, mdiChevronDown, mdiChevronUp } from '@mdi/js'
import BaseMixin from '@/components/mixins/base'
import type { VirtualLaserConfig } from '@/types/klipper'

@Component
export default class VirtualLaserSettings extends BaseMixin {
    @Prop({ required: true }) readonly config!: VirtualLaserConfig
    @Prop({ type: Boolean }) readonly disabled!: boolean
    readonly mdiCogOutline = mdiCogOutline
    readonly mdiChevronDown = mdiChevronDown
    readonly mdiChevronUp = mdiChevronUp
    draft: VirtualLaserConfig | null = null
    saving = false

    @Watch('disabled')
    close() {
        this.draft = null
    }

    toggle() {
        this.draft = this.draft ? null : { ...this.config }
    }

    syncDependencies() {
        if (!this.draft) return
        if (!this.draft.enable_pwm) this.draft.enable_motion_sync = false
        if (!this.draft.enable_motion_sync) this.draft.continuous_motion = false
    }

    get valid() {
        const d = this.draft
        return (
            !!d &&
            Number.isFinite(d.s_max) &&
            d.s_max > 0 &&
            Number.isFinite(d.arm_timeout) &&
            d.arm_timeout > 0 &&
            d.pwm_cycle_time >= 0.001 &&
            d.pwm_cycle_time <= 0.025
        )
    }

    async save() {
        if (!this.isSimulator || !this.draft || !this.valid || this.disabled || this.saving) return
        this.saving = true
        try {
            await this.$socket.request('simulator.laser.configure', { config: { ...this.draft } })
            this.close()
        } catch {
            this.$toast.error(this.$t('MachineMode.VirtualFailed').toString())
        } finally {
            this.saving = false
        }
    }
}
</script>
