<template>
    <div class="laser-aim">
        <v-divider class="my-3" />
        <div class="d-flex flex-wrap align-center justify-space-between">
            <strong>{{ $t('MachineMode.Aim') }}</strong>
            <div role="group" :aria-label="$t('MachineMode.Aim')">
                <v-btn
                    v-for="level in powers"
                    :key="level"
                    small
                    depressed
                    class="ml-1"
                    :disabled="holding || laser.source === 'aim'"
                    :aria-pressed="power === level"
                    :color="power === level ? 'secondary' : undefined"
                    @click="power = level">
                    {{ level }}%
                </v-btn>
            </div>
        </div>
        <div class="aim-help my-2 text-caption text--secondary">
            <span :style="{ visibility: laser.simulation ? 'visible' : 'hidden' }">
                {{ $t('MachineMode.AimHelp', { seconds: laser.aim_preview_timeout }) }}
            </span>
            <span v-if="laser.motion_sync_enabled" :style="{ visibility: laser.simulation ? 'hidden' : 'visible' }">
                {{
                    outputAvailable
                        ? $t(isSimulator ? 'MachineMode.AimHelp' : 'MachineMode.AimPwmHelp', {
                              seconds: laser.aim_timeout,
                          })
                        : $t('MachineMode.AimUnavailable')
                }}
            </span>
        </div>
        <v-btn
            block
            height="36"
            width="100%"
            class="aim-hold"
            :color="holding ? 'warning' : 'secondary'"
            :disabled="!holding && !canStart"
            @pointerdown.native.prevent="press"
            @pointerup.native="release"
            @pointerleave.native="release"
            @pointercancel.native="release"
            @lostpointercapture.native="release"
            @contextmenu.native.prevent
            @keydown.native="keyDown"
            @keyup.native="release"
            @blur.native="release">
            {{ $t(holding ? 'MachineMode.AimActive' : 'MachineMode.AimHold') }}
        </v-btn>
    </div>
</template>

<script lang="ts">
import { Component, Prop, Watch } from 'vue-property-decorator'
import BaseMixin from '@/components/mixins/base'
import { framePowers } from './laserFrame'

@Component
export default class LaserAimControl extends BaseMixin {
    @Prop(Boolean) readonly preview!: boolean
    @Prop(Boolean) readonly ready!: boolean

    readonly powers = framePowers
    power: number = framePowers[0]
    holding = false
    timer?: number

    get laser() {
        return this.$store.state.printer.laser!
    }

    get seconds() {
        return (this.laser.simulation ? this.laser.aim_preview_timeout : this.laser.aim_timeout) ?? 0
    }

    get interlockReady(): boolean {
        const state = this.laser.interlock
        return state === 'closed' || state === 'unconfigured'
    }

    get outputAvailable(): boolean {
        const l = this.laser
        return !!(l.aim_enabled && l.motion_sync_enabled && l.pwm_enabled && this.interlockReady)
    }

    get safeToHold() {
        const p = this.$store.state.printer
        const l = this.laser
        const axes = p.toolhead?.homed_axes ?? ''
        return (
            this.ready &&
            this.klipperReadyForGui &&
            !this.printerIsPrinting &&
            !p.virtual_sdcard?.is_active &&
            !p.pause_resume?.is_paused &&
            !p.motion_report?.live_velocity &&
            axes.includes('x') &&
            axes.includes('y') &&
            !l.fault &&
            !l.moving &&
            (l.simulation || this.outputAvailable) &&
            (this.preview || this.interlockReady) &&
            !['running', 'paused', 'pausing'].includes(l.file_state ?? '')
        )
    }

    get canStart() {
        const l = this.laser
        return (
            this.safeToHold &&
            l.armed &&
            l.state === 'armed' &&
            (l.simulation ? !l.motion_armed : l.motion_armed === true) &&
            this.seconds > 0 &&
            this.seconds <= (l.simulation || this.isSimulator ? 5 : 0.25)
        )
    }

    press(event: PointerEvent) {
        if (event.button === 0 && event.isPrimary !== false) this.start()
    }

    keyDown(event: KeyboardEvent) {
        if (event.key !== ' ' && event.key !== 'Enter') return
        event.preventDefault()
        if (!event.repeat) this.start()
    }

    start() {
        if (!this.canStart || this.holding || document.hidden) return
        this.holding = true
        this.timer = window.setTimeout(this.release, this.seconds * 1000)
        if (this.preview) this.$emit('preview-aim', this.power / 100)
        else
            this.$store.dispatch(
                'printer/sendGcode',
                'LASER_AIM PERCENT=' + this.power + ' MOTION=' + (this.laser.simulation ? 0 : 1)
            )
    }

    @Watch('laser.armed')
    @Watch('safeToHold')
    checkHold() {
        if (!this.laser.armed) this.clearHold()
        else if (!this.safeToHold) this.release()
    }

    clearHold() {
        this.holding = false
        window.clearTimeout(this.timer)
    }

    release() {
        if (!this.holding) return
        this.clearHold()
        this.$emit('release')
    }

    mounted() {
        window.addEventListener('pointerup', this.release, true)
        window.addEventListener('blur', this.release)
        window.addEventListener('pagehide', this.release)
        document.addEventListener('visibilitychange', this.release)
    }

    beforeDestroy() {
        this.release()
        window.removeEventListener('pointerup', this.release, true)
        window.removeEventListener('blur', this.release)
        window.removeEventListener('pagehide', this.release)
        document.removeEventListener('visibilitychange', this.release)
    }
}
</script>

<style scoped>
.aim-help {
    display: grid;
}
.aim-help > span {
    grid-area: 1 / 1;
}
.aim-hold {
    touch-action: none;
    user-select: none;
}
</style>
