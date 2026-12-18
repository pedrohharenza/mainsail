<template>
    <div v-if="running || (path && !jobFile)" class="px-3 pb-3 text-caption">
        <v-divider class="mb-3" />
        <div v-if="running" class="d-flex align-center">
            <span>{{ $t('LivePosition.FrameRunning', { power, speed: runningSpeed }) }}</span>
            <v-spacer />
            <v-btn small color="error" @click="stop">{{ $t('LivePosition.FrameStop') }}</v-btn>
        </div>
        <template v-else>
            <div class="d-flex align-center mb-2">
                <span>{{ $t('LivePosition.FramePower') }}</span>
                <v-spacer />
                <strong v-if="bounds">
                    {{ (bounds.maxX - bounds.minX).toFixed(2) }} × {{ (bounds.maxY - bounds.minY).toFixed(2) }} mm
                </strong>
            </div>
            <div class="d-flex mb-2" role="group" :aria-label="$t('LivePosition.FramePower')">
                <v-btn
                    v-for="p in powers"
                    :key="p"
                    class="flex-grow-1 mx-1"
                    small
                    depressed
                    :disabled="pending"
                    :aria-pressed="power === p"
                    :color="power === p ? 'secondary' : undefined"
                    @click="power = p">
                    {{ p }}%
                </v-btn>
            </div>
            <div v-if="reason" class="mb-2 text--secondary">{{ $t('LivePosition.' + reason) }}</div>
            <div v-if="confirming && requiresConfirmation && !reason" @keydown.esc="resetConfirmation">
                <p class="mb-2">{{ $t('LivePosition.FrameConfirm') }}</p>
                <div class="d-flex justify-end">
                    <v-btn small text @click="resetConfirmation">{{ $t('Buttons.Cancel') }}</v-btn>
                    <v-btn small color="warning" @click="confirmFrame">{{ $t('Buttons.Confirm') }}</v-btn>
                </div>
            </div>
            <v-btn
                v-else
                block
                small
                :color="requiresConfirmation ? 'warning' : 'secondary'"
                :disabled="!!reason || pending"
                :loading="pending"
                @click="start">
                <v-icon small left>{{ mdiVectorRectangle }}</v-icon>
                {{ $t(motion ? 'LivePosition.Frame' : 'LivePosition.FrameSimulation') }}
            </v-btn>
        </template>
    </div>
</template>

<script lang="ts">
import axios from 'axios'
import { mdiVectorRectangle } from '@mdi/js'
import { Component, Prop, Watch } from 'vue-property-decorator'
import { xySpeedMmMin } from '@/store/gui/xySpeed'
import BaseMixin from '@/components/mixins/base'
import type { FileUploadResponse } from '@/types/moonraker/FileManagerRPC'
import { parseLaserPath, type LaserPath } from './laserPath'
import { framePowers, frameProgram } from './laserFrame'

@Component
export default class LaserFrameControl extends BaseMixin {
    @Prop({ required: true }) readonly path!: LaserPath | null
    @Prop({ required: true }) readonly jobFile!: string

    readonly mdiVectorRectangle = mdiVectorRectangle
    readonly powers = framePowers
    power: number = framePowers[0]
    runningSpeed = 0
    confirming = false
    confirmed = false
    pending = false
    ownedFile = ''
    private disposed = false

    get bounds() {
        return this.path?.frame ?? null
    }

    get running() {
        return !!this.ownedFile && this.jobFile === this.ownedFile
    }

    get laser() {
        return this.$store.state.printer.laser
    }

    get motion() {
        return this.laser?.simulation === false && !!this.laser.motion_armed && !!this.laser.motion_sync_enabled
    }

    get requiresConfirmation() {
        return this.motion && !(this.isSimulator && this.laser?.simulator_config)
    }

    get speed() {
        return xySpeedMmMin(this.$store.state.gui?.control?.feedrateXY)
    }

    get program() {
        const t = this.$store.state.printer.toolhead
        return frameProgram(
            this.bounds,
            this.power,
            this.laser?.s_max ?? NaN,
            this.speed,
            t?.axis_minimum,
            t?.axis_maximum
        )
    }

    originMatches(origin?: number[]) {
        return !this.path?.g54Origin || this.path.g54Origin.every((n, i) => n === origin?.[i])
    }

    get reason() {
        const printer = this.$store.state.printer
        const laser = this.laser
        const axes = printer.toolhead?.homed_axes ?? ''
        if (!this.originMatches(laser?.g54_origin)) return 'FrameOrigin'
        if (!this.program) return 'FrameUnavailable'
        if (this.motion && this.path?.positionDependent) return 'FramePosition'
        if (
            !this.klipperReadyForGui ||
            printer.machine_mode?.mode !== 'laser' ||
            printer.machine_mode.tool_change_pending !== false ||
            this.jobFile ||
            this.printerIsPrinting ||
            printer.virtual_sdcard?.is_active ||
            printer.pause_resume?.is_paused ||
            !axes.includes('x') ||
            !axes.includes('y') ||
            !laser ||
            laser.fault ||
            laser.moving ||
            ['paused', 'running', 'pausing'].includes(laser.file_state ?? '')
        )
            return 'FrameBusy'
        if (laser.state === 'idle' && !laser.armed) return 'FrameArm'
        if (!laser.armed || laser.state !== 'armed' || (!this.motion && !laser.simulation)) return 'FrameBusy'
        return ''
    }

    @Watch('speed')
    speedChanged() {
        if (!this.pending) this.resetConfirmation()
    }

    @Watch('path')
    @Watch('motion')
    @Watch('power')
    @Watch('reason')
    @Watch('requiresConfirmation')
    resetConfirmation() {
        this.confirming = this.confirmed = false
    }

    confirmFrame() {
        if (!this.confirming || !this.requiresConfirmation || this.reason || this.pending) return
        this.confirming = false
        this.confirmed = true
        void this.start()
    }

    beforeDestroy() {
        this.disposed = true
    }

    async start() {
        const speed = this.speed
        const program = this.program
        const motion = this.motion
        const source = this.path
        if (this.pending || this.reason || !program) return
        if (this.requiresConfirmation && !this.confirmed) {
            this.confirming = true
            return
        }
        this.pending = true
        let uploaded = ''
        try {
            const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
                b.toString(16).padStart(2, '0')
            ).join('')
            const filename = 'laser-frame-' + id + '.gcode'
            const form = new FormData()
            form.append('root', 'gcodes')
            form.append('file', new File([program], filename, { type: 'text/plain' }))
            const { data } = await axios.post<FileUploadResponse>(this.apiUrl + '/server/files/upload', form)
            if (data.item.path !== filename || data.print_started || data.print_queued || data.action !== 'create_file')
                throw Error('Unexpected frame upload response')
            uploaded = filename
            // Arming can expire or change while Moonraker processes the upload.
            const { status } = await this.$socket.request('printer.objects.query', {
                objects: { laser: null, machine_mode: null, toolhead: null, print_stats: null },
            })
            const laser = status.laser
            const t = status.toolhead
            if (
                this.disposed ||
                this.reason ||
                this.path !== source ||
                motion !== this.motion ||
                status.machine_mode?.mode !== 'laser' ||
                status.machine_mode.tool_change_pending !== false ||
                !['standby', 'complete', 'cancelled'].includes(status.print_stats?.state ?? '') ||
                !t?.homed_axes?.includes('x') ||
                !t.homed_axes.includes('y') ||
                !laser?.armed ||
                !this.originMatches(laser.g54_origin) ||
                laser.state !== 'armed' ||
                laser.moving ||
                laser.fault ||
                laser.simulation !== !motion ||
                !!laser.motion_armed !== motion ||
                (motion && !laser.motion_sync_enabled) ||
                (this.requiresConfirmation && !this.confirmed) ||
                (this.isSimulator && !laser.simulator_config) ||
                frameProgram(this.bounds, this.power, laser.s_max ?? NaN, speed, t.axis_minimum, t.axis_maximum) !==
                    program
            )
                throw Error('Frame session changed')
            const path = parseLaserPath(program)
            if ('error' in path) throw Error('Invalid frame path')
            this.runningSpeed = speed
            this.ownedFile = filename
            this.$emit('frame', { filename, path })
            await this.$socket.request('printer.print.start', { filename })
        } catch {
            this.$toast.error(this.$t('LivePosition.FrameFailed').toString())
            if (uploaded && !this.running) await this.cleanup(uploaded)
        } finally {
            this.pending = this.confirmed = false
        }
    }

    stop() {
        if (!this.running) return
        const command = this.printer_state === 'paused' ? 'CANCEL_PRINT' : 'LASER_OFF'
        this.$store.dispatch('printer/sendGcode', command)
    }

    @Watch('running')
    onRunningChanged(running: boolean, previous: boolean) {
        if (
            previous &&
            !running &&
            this.klipperReadyForGui &&
            ['complete', 'cancelled', 'error'].includes(this.printer_state)
        )
            void this.cleanup(this.ownedFile)
    }

    async cleanup(filename: string) {
        if (this.ownedFile === filename) {
            this.ownedFile = ''
            this.$emit('frame', null)
        }
        try {
            await this.$socket.request('server.files.delete_file', { path: 'gcodes/' + filename })
        } catch {
            this.$toast.error(this.$t('LivePosition.FrameCleanup', { name: filename }).toString())
        }
    }
}
</script>
