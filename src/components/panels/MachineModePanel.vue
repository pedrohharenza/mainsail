<template>
    <v-card v-if="machine" class="mb-3">
        <v-card-text>
            <div class="d-flex align-center flex-wrap">
                <div class="mr-auto pr-4">
                    <div class="text-caption">{{ $t('MachineMode.Active') }}</div>
                    <div class="text-h6 text--primary">{{ label(machine.mode) }}</div>
                </div>
                <v-btn
                    v-for="item in modes"
                    :key="item.id"
                    class="ma-1"
                    outlined
                    :color="machine.mode === item.id ? 'primary' : undefined"
                    :disabled="item.id === machine.mode || (!preview && (item.id === 'cnc' || !canChange || sending))"
                    @click="selectMode(item.id)">
                    <v-icon left>{{ item.icon }}</v-icon>
                    {{ label(item.id) }}
                </v-btn>
            </div>
            <div v-if="!preview && machine.mode !== 'cnc'" class="text-caption text-right">
                {{ label('cnc') }} · {{ $t('MachineMode.Unavailable') }}
            </div>
            <template v-if="machine.mode === 'laser'">
                <v-divider class="my-3" />
                <div class="d-flex align-center flex-wrap">
                    <template v-if="laser">
                        <v-chip class="mr-4 my-1" :color="laser.fault ? 'error' : laser.armed ? 'warning' : undefined">
                            {{ laser.state }}
                        </v-chip>
                        <span class="mr-4">
                            {{ $t(laser.simulation ? 'MachineMode.Simulation' : 'MachineMode.Output') }}
                            <strong>
                                {{ ((laser.simulation ? laser.simulated_power : laser.pwm_duty) * 100).toFixed(1) }}%
                            </strong>
                        </span>
                    </template>
                    <span v-else>{{ $t('MachineMode.Missing') }}</span>
                    <span v-if="machine.laser_z_mode === 'relative'" class="mr-4">
                        {{ $t('MachineMode.Focus') }}
                        <strong>{{ machine.laser_z_offset.toFixed(3) }} mm</strong>
                    </span>
                    <v-spacer />
                    <v-btn
                        v-if="laser"
                        :disabled="preview"
                        color="error"
                        @click="$store.dispatch('printer/sendGcode', 'LASER_OFF')">
                        {{ $t('MachineMode.Stop') }}
                    </v-btn>
                </div>
                <v-alert v-if="laser && laser.fault" type="error" class="mt-3 mb-0">{{ laser.fault }}</v-alert>
                <div v-if="laser" class="d-flex align-center flex-wrap mt-2">
                    <v-btn
                        v-if="armCommand"
                        class="mr-2 my-1"
                        color="primary"
                        :disabled="!laserReady"
                        @click="sendLaserCommand(armCommand)">
                        {{ $t('MachineMode.ArmSimulation') }}
                    </v-btn>
                    <v-btn
                        v-if="disarmCommand"
                        class="mr-4 my-1"
                        outlined
                        :disabled="preview || !klipperReadyForGui"
                        @click="disarm">
                        {{ $t('MachineMode.Disarm') }}
                    </v-btn>
                    <div v-if="focusSteps.length" class="d-flex align-center flex-wrap">
                        <span class="mr-2">{{ $t('MachineMode.FocusZ') }}</span>
                        <v-btn
                            v-for="step in focusSteps"
                            :key="step.distance"
                            class="mr-1 my-1"
                            outlined
                            :disabled="!laserReady || !step.inRange"
                            @click="sendLaserCommand(step.command)">
                            {{ step.distance > 0 ? '+' : '' }}{{ step.distance }}
                        </v-btn>
                    </div>
                </div>
            </template>
            <v-alert v-if="machine.tool_change_pending" type="warning" class="mt-3 mb-0">
                {{ $t('MachineMode.Pending', { mode: label(machine.pending_mode) }) }}
                <v-btn v-if="!request" outlined small class="ma-1" :disabled="sending" @click="request = 'cancel'">
                    {{ $t('MachineMode.Cancel') }}
                </v-btn>
            </v-alert>
            <div v-else-if="busy" class="mt-2">{{ $t('MachineMode.Idle') }}</div>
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
        </v-card-text>
    </v-card>
</template>

<script lang="ts">
import { Component, Prop, Watch } from 'vue-property-decorator'
import { mdiPrinter3dNozzle, mdiLaserPointer, mdiCogOutline } from '@mdi/js'
import BaseMixin from '@/components/mixins/base'
import type { PrinterState } from '@/store/printer/types'

@Component
export default class MachineModePanel extends BaseMixin {
    @Prop({ type: Boolean, default: false }) readonly preview!: boolean

    selectMode(mode: string) {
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

    get machine(): PrinterState['machine_mode'] {
        return this.$store.state.printer.machine_mode
    }

    get laser(): PrinterState['laser'] {
        return this.$store.state.printer.laser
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

    get laserReady(): boolean {
        return (
            !this.preview &&
            this.canChange &&
            !this.sending &&
            !this.request &&
            this.machine?.mode === 'laser' &&
            this.laser?.state === 'idle' &&
            !this.laser.fault
        )
    }

    get focusSteps(): { distance: number; command: string; inRange: boolean }[] {
        if (this.machine?.mode !== 'laser' || this.machine.laser_z_mode !== 'relative') return []
        const offset = this.machine.laser_z_offset
        const limit = Number(this.$store.state.printer.configfile?.settings?.machine_mode?.laser_z_max_travel ?? 5)
        return [
            { distance: -1, macro: 'FOCUS_DOWN' },
            { distance: -0.1, macro: 'FOCUS_DOWN_FINE' },
            { distance: 0.1, macro: 'FOCUS_UP_FINE' },
            { distance: 1, macro: 'FOCUS_UP' },
        ].flatMap(({ distance, macro }) => {
            if (!(macro in this.commands) && !('LASER_FOCUS' in this.commands)) return []
            const command = macro in this.commands ? macro : `LASER_FOCUS Z=${distance}`
            const inRange = Math.abs(distance) <= limit && Math.abs(offset + distance) <= limit
            return [{ distance, command, inRange }]
        })
    }

    async sendLaserCommand(command: string) {
        if (!this.laserReady) return
        if (command !== this.armCommand && !this.focusSteps.some((step) => step.inRange && step.command === command))
            return
        await this.sendCommand(command)
    }

    disarm() {
        if (this.preview || !this.klipperReadyForGui || this.machine?.mode !== 'laser' || !this.disarmCommand) return
        this.$store.dispatch('printer/sendGcode', this.disarmCommand)
    }

    label(mode: string | null): string {
        const item = this.modes.find((entry) => entry.id === mode)
        return item ? this.$t('MachineMode.' + item.name).toString() : (mode ?? '')
    }

    get busy(): boolean {
        const printer = this.$store.state.printer
        return (
            this.printerIsPrinting ||
            printer.idle_timeout?.state === 'Printing' ||
            !!printer.pause_resume?.is_paused ||
            !!printer.virtual_sdcard?.is_active ||
            !!this.laser?.moving ||
            !!this.laser?.armed
        )
    }

    get canChange(): boolean {
        return (
            this.klipperReadyForGui &&
            !this.busy &&
            this.machine?.tool_change_pending === false &&
            ['printer', 'laser'].includes(this.machine.mode)
        )
    }

    get validRequest(): boolean {
        if (!this.klipperReadyForGui || this.sending) return false
        if (this.request === 'cancel') return !!this.machine?.tool_change_pending
        return (
            this.canChange &&
            (this.request === 'printer' || this.request === 'laser') &&
            this.request !== this.machine?.mode
        )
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
