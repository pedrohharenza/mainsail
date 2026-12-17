<template>
    <div class="machine-panels">
        <v-card v-if="machine" class="machine-selector mb-3 mb-md-6 pa-2">
            <div class="mode-buttons" role="group" :aria-label="$t('MachineMode.Active')">
                <v-btn
                    v-for="item in modes"
                    :key="item.id"
                    :title="label(item.id)"
                    :aria-label="label(item.id)"
                    :aria-pressed="item.id === machine.mode"
                    :disabled="
                        item.id !== machine.mode && !preview && (!supportsMode(item.id) || !canChange || sending)
                    "
                    :color="item.id === machine.mode ? 'secondary' : undefined"
                    :class="{ 'white--text': item.id === machine.mode }"
                    :text="item.id !== machine.mode"
                    depressed
                    @click="selectMode(item.id)">
                    <v-icon small left>{{ item.icon }}</v-icon>
                    {{ $t('MachineMode.Short' + item.name) }}
                </v-btn>
            </div>
            <div v-if="preview && machine.mode === 'cnc'" class="pa-2 text-body-2">
                {{ $t('MachineMode.PreviewCnc') }}
            </div>
            <v-alert v-if="machine.tool_change_pending" type="warning" class="mt-3 mb-0">
                {{ $t('MachineMode.Pending', { mode: label(machine.pending_mode) }) }}
                <v-btn v-if="!request" outlined small class="ma-1" :disabled="sending" @click="request = 'cancel'">
                    {{ $t('MachineMode.Cancel') }}
                </v-btn>
            </v-alert>
            <div v-else-if="machineBusy && !preview" class="mt-2">{{ $t('MachineMode.Idle') }}</div>
            <v-alert v-if="request" outlined type="warning" class="mt-3 mb-0">
                {{
                    request === 'cancel'
                        ? $t('MachineMode.CancelWarning')
                        : $t('MachineMode.ChangeWarning', { mode: label(request) })
                }}
                <div class="mt-2">
                    <v-btn small text @click="request = null">{{ $t('MachineMode.Dismiss') }}</v-btn>
                    <v-btn small color="warning" :disabled="!validRequest" @click="confirmChange">
                        {{ $t('MachineMode.Confirm') }}
                    </v-btn>
                </div>
            </v-alert>
        </v-card>
        <slot />
        <laser-xy-control
            v-if="machine && machine.mode === 'laser' && toolheadAvailable"
            :preview="preview"
            :ready="laserReady"
            @command="sendMovement"
            @preview-position="previewPosition">
            <template #focus>
                <laser-work-origin
                    v-if="laser && laser.g54_origin && 'LASER_SET_G54' in commands"
                    :origin="laser.g54_origin"
                    :ready="laserReady && !['running', 'paused', 'pausing'].includes(laser.file_state || '')"
                    :preview="preview"
                    @command="sendMovement" />
                <v-container v-if="laser" class="laser-focus pt-0">
                    <v-divider class="mb-3" />
                    <div class="d-flex align-center justify-space-between flex-wrap">
                        <strong>{{ $t('MachineMode.Focus') }}</strong>
                        <strong v-if="focusAvailable" class="text--primary">
                            {{ machine.laser_z_offset > 0 ? '+' : '' }}{{ machine.laser_z_offset.toFixed(3) }} mm
                        </strong>
                    </div>
                    <template v-if="focusAvailable">
                        <div class="text-caption text--secondary mb-2">
                            {{ $t('MachineMode.FocusRange', { limit: focusLimit }) }}
                        </div>
                        <div class="focus-steps" role="group" :aria-label="$t('MachineMode.FocusZ')">
                            <v-btn
                                v-for="step in focusSteps"
                                :key="step.distance"
                                depressed
                                :aria-label="$t('MachineMode.Jog', { axis: 'Z', distance: step.distance })"
                                :disabled="!focusReady || !step.inRange"
                                @click="sendLaserCommand(step.command)">
                                {{ step.distance > 0 ? '+' : '' }}{{ step.distance }}
                            </v-btn>
                        </div>
                    </template>
                    <div v-else class="text-caption text--secondary">
                        {{
                            $t(
                                machine.laser_z_mode === 'disabled'
                                    ? 'MachineMode.FocusDisabled'
                                    : 'MachineMode.FocusUnavailable'
                            )
                        }}
                    </div>
                </v-container>
            </template>
        </laser-xy-control>
        <panel
            v-if="machine && machine.mode === 'laser'"
            :icon="mdiLaserPointer"
            :title="$t('MachineMode.Controls')"
            :collapsible="true"
            :local-expand="preview"
            card-class="laser-control-panel">
            <template #buttons>
                <v-btn v-if="laser" text tile color="error" @click="stopLaser('LASER_OFF')">
                    <v-icon small left>{{ mdiStopCircle }}</v-icon>
                    {{ $t('MachineMode.Stop') }}
                </v-btn>
            </template>
            <v-card-text v-if="laser">
                <div class="d-flex align-center justify-space-between">
                    <v-chip small :color="laser.fault ? 'error' : laser.armed ? 'warning' : undefined">
                        {{ laser.state }}
                    </v-chip>
                    <span>
                        {{ $t(laser.simulation ? 'MachineMode.Simulation' : 'MachineMode.Output') }}
                        <strong class="text--primary ml-1">
                            {{ ((laser.simulation ? laser.simulated_power : laser.pwm_duty) * 100).toFixed(1) }}%
                        </strong>
                    </span>
                </div>
                <v-alert v-if="laser.fault" type="error" class="mt-3 mb-0">{{ laser.fault }}</v-alert>
                <v-row v-if="armCommand || disarmCommand" dense class="mt-2">
                    <v-col v-if="armCommand">
                        <v-btn
                            block
                            small
                            color="secondary"
                            :disabled="!canArmSimulation"
                            @click="sendLaserCommand(armCommand)">
                            {{ $t('MachineMode.ArmSimulation') }}
                        </v-btn>
                    </v-col>
                    <v-col v-if="disarmCommand">
                        <v-btn block small outlined :disabled="!klipperReadyForGui" @click="stopLaser(disarmCommand)">
                            {{ $t('MachineMode.Disarm') }}
                        </v-btn>
                    </v-col>
                </v-row>
                <v-btn
                    v-if="!confirmMotion"
                    block
                    small
                    class="mt-3"
                    color="warning"
                    :disabled="!!motionBlock"
                    @click="confirmMotion = true">
                    <v-icon small left>{{ mdiLaserPointer }}</v-icon>
                    {{ $t('MachineMode.ArmLaser') }}
                </v-btn>
                <v-alert v-else outlined type="warning" class="mt-3 mb-0">
                    {{ $t(isSimulator ? 'MachineMode.VirtualWarning' : 'MachineMode.MotionWarning') }}
                    <div class="mt-2 d-flex flex-wrap">
                        <v-btn small text class="ma-1" @click="confirmMotion = false">
                            {{ $t('MachineMode.Dismiss') }}
                        </v-btn>
                        <v-btn small color="warning" class="ma-1" :disabled="!!motionBlock" @click="armMotion">
                            {{ $t('MachineMode.ConfirmMotion') }}
                        </v-btn>
                    </div>
                </v-alert>
                <div class="laser-status mt-2 text-caption font-weight-bold" role="status" aria-atomic="true">
                    <span
                        v-for="(color, key) in statusColors"
                        :key="key"
                        :class="color"
                        :style="{ visibility: key === laserStatus ? 'visible' : 'hidden' }"
                        :aria-hidden="key !== laserStatus">
                        <v-icon x-small :class="color" class="mr-1">{{ mdiCircle }}</v-icon>
                        {{ $t('MachineMode.' + key) }}
                    </span>
                </div>
                <div
                    v-if="motionBlock && (motionBlock !== 'MotionBusy' || (!laser.armed && !sending && machineBusy))"
                    class="mt-2 text-caption text--secondary">
                    {{ $t('MachineMode.' + motionBlock) }}
                </div>
                <laser-aim-control
                    v-if="preview || ('LASER_AIM' in commands && 'LASER_OFF' in commands)"
                    :preview="preview"
                    :ready="!sending && !request && !machine.tool_change_pending && !confirmMotion"
                    @preview-aim="$emit('preview-aim', $event)"
                    @release="stopLaser('LASER_OFF')" />
                <div v-if="preview" class="mt-3 text-caption">{{ $t('MachineMode.PreviewArmed') }}</div>
                <template v-if="isSimulator && !preview && laser.simulator_config">
                    <div v-if="laser.motion_sync_enabled" class="text-caption">
                        {{ $t(laser.continuous_motion ? 'MachineMode.VirtualContinuous' : 'MachineMode.VirtualStops') }}
                        · PWM {{ ((laser.pwm_pulse_time || 0) * 1000000).toFixed(1) }} µs
                        <div>
                            {{ $t('MachineMode.VirtualEntry') }} {{ (laser.entry_speed || 0).toFixed(1) }} mm/s ·
                            {{ $t('MachineMode.VirtualSpeed') }}
                            {{ ($store.state.printer.motion_report?.live_velocity || 0).toFixed(1) }} mm/s
                        </div>
                    </div>
                    <virtual-laser-settings :config="laser.simulator_config" :disabled="!laserReady || confirmMotion" />
                </template>
            </v-card-text>
            <v-card-text v-else>{{ $t('MachineMode.Missing') }}</v-card-text>
        </panel>
    </div>
</template>

<script lang="ts">
import { Component, Prop, Watch } from 'vue-property-decorator'
import { mdiCircle, mdiPrinter3dNozzle, mdiLaserPointer, mdiCogOutline, mdiStopCircle } from '@mdi/js'
import Panel from '@/components/ui/Panel.vue'
import LaserXyControl from '@/components/panels/ToolheadControls/LaserXyControl.vue'
import LaserWorkOrigin from '@/components/panels/ToolheadControls/LaserWorkOrigin.vue'
import VirtualLaserSettings from './VirtualLaserSettings.vue'
import LaserAimControl from './LaserAimControl.vue'
import BaseMixin from '@/components/mixins/base'
import type { PrinterState } from '@/store/printer/types'

@Component({ components: { Panel, LaserXyControl, LaserWorkOrigin, VirtualLaserSettings, LaserAimControl } })
export default class MachineModePanel extends BaseMixin {
    @Prop({ type: Boolean, default: false }) readonly preview!: boolean

    readonly mdiLaserPointer = mdiLaserPointer
    readonly mdiStopCircle = mdiStopCircle
    readonly mdiCircle = mdiCircle
    readonly statusColors = {
        Disarmed: 'text--secondary',
        SimulationArmed: 'info--text',
        VirtualArmed: 'warning--text',
        MotionArmed: 'error--text',
        LaserActive: 'error--text',
        LaserStopping: 'warning--text',
        LaserFault: 'error--text',
    }

    get laserStatus(): keyof typeof this.statusColors {
        const laser = this.laser
        if (laser?.fault || laser?.state === 'fault') return 'LaserFault'
        if (laser?.state === 'stopping') return 'LaserStopping'
        if (laser?.state === 'active') return 'LaserActive'
        if (!laser?.armed) return 'Disarmed'
        if (laser.simulation) return 'SimulationArmed'
        return this.isSimulator ? 'VirtualArmed' : 'MotionArmed'
    }

    selectMode(mode: string) {
        if (mode === this.machine?.mode) return
        if (this.preview) this.$emit('preview-mode', mode)
        else this.request = mode
    }

    readonly modes = [
        { id: 'printer', name: 'Printer', icon: mdiPrinter3dNozzle },
        { id: 'laser', name: 'Laser', icon: mdiLaserPointer },
        { id: 'cnc', name: 'Cnc', icon: mdiCogOutline },
    ]
    request: string | null = null
    sending = false
    confirmMotion = false

    get machine(): PrinterState['machine_mode'] {
        return this.$store.state.printer.machine_mode
    }

    get laser(): PrinterState['laser'] {
        return this.$store.state.printer.laser
    }

    get toolheadAvailable(): boolean {
        return !!this.$store.state.printer.toolhead && this.$store.getters['printer/kinematics'] !== 'none'
    }

    async sendMovement(command: string) {
        if (this.preview || !this.laserReady) return
        await this.sendCommand(command)
    }

    previewPosition(position: number[], homedAxes: string) {
        if (this.preview && this.laserReady) this.$emit('preview-position', position, homedAxes)
    }

    get commands(): Record<string, unknown> {
        return this.$store.state.printer.gcode?.commands ?? {}
    }

    get armCommand(): string | null {
        if ('ARM_LASER' in this.commands) return 'ARM_LASER'
        return 'LASER_ARM' in this.commands ? 'LASER_ARM' : null
    }

    get disarmCommand(): string | null {
        if ('DISARM_LASER' in this.commands) return 'DISARM_LASER'
        return 'LASER_DISARM' in this.commands ? 'LASER_DISARM' : null
    }

    get canRearmPausedFile(): boolean {
        const printer = this.$store.state.printer
        const laser = this.laser
        return !!(
            this.klipperReadyForGui &&
            !this.sending &&
            !this.request &&
            this.machine?.mode === 'laser' &&
            this.machine.tool_change_pending === false &&
            laser?.file_state === 'paused' &&
            laser.state === 'idle' &&
            !laser.armed &&
            !laser.fault &&
            !laser.moving &&
            printer.print_stats?.state === 'paused' &&
            printer.pause_resume?.is_paused &&
            !printer.virtual_sdcard?.is_active
        )
    }

    get canArmSimulation(): boolean {
        if (this.confirmMotion) return false
        if (this.laser?.file_state === 'paused') return this.canRearmPausedFile && this.laser.simulation
        return this.laserReady
    }

    get motionBlock(): string {
        const printer = this.$store.state.printer
        const laser = this.laser
        if (this.preview || (this.isSimulator && !laser?.simulator_config)) return 'MotionPreview'
        if (this.isSimulator && !laser?.motion_sync_enabled) return 'VirtualSetup'
        if (
            !laser?.motion_sync_enabled ||
            !laser.pwm_enabled ||
            !('LASER_ARM' in this.commands) ||
            !this.disarmCommand ||
            !('LASER_OFF' in this.commands)
        )
            return 'MotionUnavailable'
        if (laser.interlock !== 'closed' && laser.interlock !== 'unconfigured') return 'MotionInterlock'
        const axes = printer.toolhead?.homed_axes ?? ''
        if (!axes.includes('x') || !axes.includes('y')) return 'MotionHome'
        if (
            laser.motion_armed !== false ||
            laser.armed !== false ||
            laser.moving !== false ||
            laser.pwm_duty !== 0 ||
            laser.host_watchdog !== 'idle' ||
            printer.idle_timeout?.state === 'Printing' ||
            (printer.motion_report?.live_velocity ?? 0) !== 0 ||
            this.machine?.pending_mode != null
        )
            return 'MotionBusy'
        // The fork reports simulation=false for a paused physical file, even while disarmed.
        if (laser.file_state === 'paused')
            return this.canRearmPausedFile && laser.simulation === false ? '' : 'MotionBusy'
        return this.laserReady && laser.simulation === true && !['running', 'pausing'].includes(laser.file_state ?? '')
            ? ''
            : 'MotionBusy'
    }

    @Watch('motionBlock')
    @Watch('laser.file_state')
    resetMotionConfirmation() {
        this.confirmMotion = false
    }

    async armMotion() {
        if (!this.confirmMotion || this.motionBlock) return
        this.confirmMotion = false
        if (!this.isSimulator) return this.sendCommand('LASER_ARM MOTION=1')
        this.sending = true
        try {
            await this.$socket.request('simulator.laser.arm')
        } catch {
            this.$toast.error(this.$t('MachineMode.VirtualFailed').toString())
        } finally {
            this.sending = false
        }
    }

    get laserReady(): boolean {
        return (
            this.canChange &&
            !this.sending &&
            !this.request &&
            this.machine?.mode === 'laser' &&
            this.laser?.state === 'idle' &&
            !this.laser.fault
        )
    }

    get focusLimit(): number {
        return Number(this.$store.state.printer.configfile?.settings?.machine_mode?.laser_z_max_travel ?? 5)
    }

    get focusAvailable(): boolean {
        return (
            this.focusSteps.length > 0 &&
            Number.isFinite(this.machine?.laser_z_offset) &&
            Number.isFinite(this.focusLimit) &&
            this.focusLimit > 0
        )
    }

    get focusReady(): boolean {
        return (
            this.focusAvailable &&
            this.laserReady &&
            !['running', 'paused', 'pausing'].includes(this.laser?.file_state ?? '')
        )
    }

    get focusSteps(): { distance: number; command: string; inRange: boolean }[] {
        if (this.machine?.mode !== 'laser' || this.machine.laser_z_mode !== 'relative') return []
        const offset = this.machine.laser_z_offset
        const limit = this.focusLimit
        return [
            { distance: -1, macro: 'FOCUS_DOWN' },
            { distance: -0.1, macro: 'FOCUS_DOWN_FINE' },
            { distance: -0.05 },
            { distance: 0.05 },
            { distance: 0.1, macro: 'FOCUS_UP_FINE' },
            { distance: 1, macro: 'FOCUS_UP' },
        ].flatMap(({ distance, macro }) => {
            const useMacro = macro && macro in this.commands
            if (!useMacro && !('LASER_FOCUS' in this.commands)) return []
            const command = macro && useMacro ? macro : `LASER_FOCUS Z=${distance}`
            const inRange = Math.abs(distance) <= limit && Math.abs(offset + distance) <= limit
            return [{ distance, command, inRange }]
        })
    }

    async sendLaserCommand(command: string) {
        if (command === this.armCommand ? !this.canArmSimulation : !this.laserReady) return
        const focus = this.focusSteps.find((step) => step.inRange && step.command === command)
        if (command !== this.armCommand && (!focus || !this.focusReady)) return
        if (this.preview) {
            if (focus) this.$emit('preview-focus', focus.distance)
            else this.$emit('preview-arm', true)
            return
        }
        await this.sendCommand(command)
    }

    stopLaser(command: string) {
        this.confirmMotion = false
        if (this.preview) this.$emit('preview-arm', false)
        else this.$store.dispatch('printer/sendGcode', command)
    }

    label(mode: string | null): string {
        const item = this.modes.find((entry) => entry.id === mode)
        return item ? this.$t('MachineMode.' + item.name).toString() : (mode ?? '')
    }

    get busy(): boolean {
        return this.machineBusy || !!this.laser?.armed
    }

    get machineBusy(): boolean {
        const printer = this.$store.state.printer
        return (
            this.printerIsPrinting ||
            printer.idle_timeout?.state === 'Printing' ||
            !!printer.pause_resume?.is_paused ||
            !!printer.virtual_sdcard?.is_active ||
            !!this.laser?.moving
        )
    }

    supportsMode(mode: string | null | undefined): boolean {
        return mode === 'printer' || mode === 'laser' || (this.isSimulator && mode === 'cnc')
    }

    get canChange(): boolean {
        return (
            this.klipperReadyForGui &&
            !this.busy &&
            this.machine?.tool_change_pending === false &&
            this.supportsMode(this.machine.mode)
        )
    }

    get validRequest(): boolean {
        if (!this.klipperReadyForGui || this.sending) return false
        if (this.request === 'cancel') return !!this.machine?.tool_change_pending
        return this.canChange && this.supportsMode(this.request) && this.request !== this.machine?.mode
    }

    @Watch('machine.mode')
    @Watch('machine.pending_mode')
    @Watch('busy')
    resetRequest() {
        this.request = null
    }

    async confirmChange() {
        if (!this.validRequest) return
        const command = this.request === 'cancel' ? 'CANCEL_TOOL_CHANGE' : 'SET_MACHINE_MODE MODE=' + this.request
        this.request = null
        await this.sendCommand(command)
    }

    async sendCommand(command: string) {
        this.sending = true
        try {
            await this.$store.dispatch('printer/sendGcode', command)
        } finally {
            this.sending = false
        }
    }
}
</script>

<style scoped>
/* Size the row to the tallest translated label, including wrapped lines. */
.laser-status {
    display: grid;
}
.laser-status > span {
    grid-area: 1 / 1;
}
.focus-steps {
    display: flex;
    gap: 4px;
}
.focus-steps .v-btn {
    min-width: 0;
    flex: 1 1 0;
    padding: 0;
    letter-spacing: normal;
}
@media (max-width: 380px) {
    .focus-steps .v-btn {
        font-size: 0.75rem;
    }
}
.mode-buttons {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
}
.mode-buttons .v-btn {
    padding: 0 4px;
    font-size: 0.75rem;
}
</style>
