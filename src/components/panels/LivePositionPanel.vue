<template>
    <panel
        :icon="mdiAxisArrow"
        :title="$t('LivePosition.Headline')"
        collapsible
        :local-expand="preview"
        card-class="live-position-panel">
        <template #buttons>
            <v-btn
                v-for="button in buttons"
                :key="button.name"
                icon
                :title="$t('LivePosition.' + button.name)"
                :aria-label="$t('LivePosition.' + button.name)"
                :disabled="!view || zoom === button.limit"
                @click="changeZoom(button.factor)">
                <v-icon>{{ button.icon }}</v-icon>
            </v-btn>
        </template>
        <div v-if="laserFilesEnabled" class="px-3 pt-3 text-caption">
            <div class="file-actions mb-2">
                <v-autocomplete
                    :value="filename"
                    :items="filenames"
                    :label="$t('LivePosition.Open')"
                    :loading="!!request"
                    :prepend-inner-icon="mdiFolderOpenOutline"
                    :disabled="!!jobFile"
                    color="secondary"
                    item-color="secondary"
                    dense
                    outlined
                    clearable
                    hide-details
                    @change="selectFile" />
                <v-btn
                    class="start-engraving"
                    color="secondary"
                    depressed
                    :disabled="!canEngrave"
                    @click="confirmStart = true">
                    <v-icon left>{{ mdiPlay }}</v-icon>
                    {{ $t('LaserJob.Start') }}
                </v-btn>
            </div>
            <div
                v-if="filename && (estimateTime || estimateCommand)"
                class="d-flex align-center justify-center flex-wrap mb-2">
                <span v-if="estimateTime">{{ $t('LaserJob.KlipperEstimate', { time: estimateTime }) }}</span>
                <v-btn
                    v-if="estimateCommand"
                    class="mx-1"
                    small
                    text
                    color="secondary"
                    :loading="estimating"
                    @click="estimateFile">
                    {{ $t('LaserJob.Estimate') }}
                </v-btn>
            </div>
            <start-print-dialog
                v-if="confirmStart && canEngrave && selectedFile"
                v-model="confirmStart"
                :file="selectedFile"
                current-path=""
                laser-preview />
            <div v-if="error" role="alert" class="warning--text">
                {{ $t('LivePosition.' + error.error, { line: error.line }) }}
            </div>
            <div v-if="path" class="d-flex justify-center flex-wrap">
                <button
                    v-for="layer in legendLayers"
                    :key="layer.id"
                    type="button"
                    class="legend-toggle"
                    :aria-label="$t(layer.label)"
                    :title="$t(layer.label)"
                    :aria-pressed="String(visible[layer.id])"
                    @click="visible[layer.id] = !visible[layer.id]">
                    <svg
                        v-if="layer.id === 'simulation'"
                        class="simulation-cross"
                        width="14"
                        height="14"
                        viewBox="-16 -16 32 32"
                        aria-hidden="true">
                        <path :d="crossPath" class="crosshair" stroke="currentColor" />
                    </svg>
                    <span
                        v-else
                        class="legend"
                        :class="layer.id === 'engraving' ? 'secondary--text' : layer.id"
                        aria-hidden="true" />
                    <span v-if="visible[layer.id]">{{ $t(layer.label) }}</span>
                </button>
            </div>
            <div v-if="outside" class="text-center warning--text">{{ $t('LivePosition.Bounds') }}</div>
        </div>
        <div v-if="view" class="plot-container pa-3">
            <svg
                ref="plot"
                class="plot"
                :class="{ zoomed: zoom > 1, 'laser-plot': mode === 'laser' }"
                :viewBox="'0 0 400 ' + (view.bottom + 22)"
                role="img"
                :aria-label="$t('LivePosition.Headline')"
                @pointerdown="beginPan"
                @pointermove="pan"
                @lostpointercapture="drag = null">
                <rect
                    :x="view.left"
                    :y="view.top"
                    :width="view.width"
                    :height="view.height"
                    fill="currentColor"
                    fill-opacity=".025"
                    stroke="currentColor"
                    stroke-opacity=".45" />
                <g
                    v-for="tick in xTicks"
                    :key="'x' + tick.value"
                    :transform="'translate(' + view.x(tick.value) + ' 0)'">
                    <line :y1="view.top" :y2="view.bottom" :class="{ major: tick.major }" />
                    <text v-if="tick.major" class="axis-label" :y="view.bottom + 14" text-anchor="middle">
                        {{ tick.value }}
                    </text>
                </g>
                <g
                    v-for="tick in yTicks"
                    :key="'y' + tick.value"
                    :transform="'translate(0 ' + view.y(tick.value) + ')'">
                    <line :x1="view.left" :x2="view.left + view.width" :class="{ major: tick.major }" />
                    <text v-if="tick.major" class="axis-label" :x="view.left - 5" y="0.35em" text-anchor="end">
                        {{ tick.value }}
                    </text>
                </g>
                <svg
                    v-if="path"
                    :x="view.left"
                    :y="view.top"
                    :width="view.width"
                    :height="view.height"
                    overflow="hidden">
                    <g :transform="pathTransform" fill="none" stroke="currentColor" pointer-events="none">
                        <path
                            v-show="visible.travel"
                            :d="path.travel"
                            stroke-dasharray="5 4"
                            stroke-opacity=".6"
                            vector-effect="non-scaling-stroke" />
                        <path
                            v-show="visible.engraving"
                            class="secondary--text"
                            stroke="currentColor"
                            :d="path.engraving"
                            stroke-width="2"
                            vector-effect="non-scaling-stroke" />
                        <rect
                            v-if="path.frame && showFrame"
                            v-show="visible.frame"
                            class="frame"
                            :x="path.frame.minX"
                            :y="path.frame.minY"
                            :width="path.frame.maxX - path.frame.minX"
                            :height="path.frame.maxY - path.frame.minY"
                            stroke="currentColor"
                            stroke-dasharray="6 4"
                            vector-effect="non-scaling-stroke" />
                    </g>
                    <g
                        v-if="simulatedMove"
                        :visibility="visible.simulation ? 'visible' : 'hidden'"
                        :transform="pathTransform"
                        pointer-events="none">
                        <g
                            :key="simulatedMove.count + '-' + simulatedMove.seconds"
                            class="simulation-marker"
                            :style="{
                                '--start': 'translate(' + simulatedMove.x + 'px,' + simulatedMove.y + 'px)',
                                transform: 'translate(' + simulatedMove.toX + 'px,' + simulatedMove.toY + 'px)',
                                animationDuration: simulatedMove.seconds + 's',
                            }">
                            <path
                                :d="crossPath"
                                class="crosshair"
                                :transform="'scale(' + 1.25 / view.pixels + ')'"
                                stroke="currentColor" />
                        </g>
                    </g>
                </svg>
                <g
                    v-if="path && path.g54Origin"
                    :transform="'translate(' + view.x(path.g54Origin[0]) + ' ' + view.y(path.g54Origin[1]) + ')'">
                    <path
                        class="work-origin"
                        d="M-3 -3L3 3 M-3 3L3 -3"
                        stroke="#fff"
                        stroke-width="1"
                        vector-effect="non-scaling-stroke" />
                </g>
                <g
                    v-if="marker"
                    :key="zoom"
                    class="secondary--text marker"
                    :class="{
                        tracking: live && !drag,
                        'virtual-motion': isSimulator && $store.state.printer.laser?.motion_armed,
                    }"
                    :style="{ transform: 'translate(' + marker.x + 'px,' + marker.y + 'px)' }">
                    <template v-if="mode === 'laser'">
                        <path :d="crossPath" class="crosshair" stroke="#ffeb3b" />
                        <circle
                            v-if="$store.state.printer.laser?.source === 'aim'"
                            r="6"
                            fill="#ff5252"
                            stroke="white" />
                    </template>
                    <template v-else>
                        <circle
                            r="10"
                            fill="none"
                            :stroke="$vuetify.theme.dark ? 'white' : 'black'"
                            stroke-opacity=".6"
                            stroke-width="4" />
                        <circle
                            r="10"
                            fill="currentColor"
                            fill-opacity=".16"
                            stroke="currentColor"
                            stroke-width="2.5" />
                        <circle r="4" fill="currentColor" />
                    </template>
                </g>
            </svg>
            <div class="d-flex flex-wrap justify-space-around text-caption mt-1">
                <span v-for="(axis, i) in axes" :key="axis">
                    {{ axis === 'Z' ? $t('LivePosition.RelativeZ') : axis }}
                    <strong class="text-body-2 font-weight-bold">{{ coordinate(i) }}</strong>
                    mm
                </span>
            </div>
        </div>
        <div v-if="notice" class="text-center text-caption pb-3 px-2" :class="{ 'pt-3': !view }">
            {{ $t('LivePosition.' + notice) }}
        </div>
        <laser-frame-control v-if="laserFilesEnabled" :path="path" :job-file="jobFile" @frame="frameJob = $event" />
    </panel>
</template>

<script lang="ts">
import { Component, Prop, Watch } from 'vue-property-decorator'
import axios from 'axios'
import { escapePath, formatPrintTime } from '@/plugins/helpers'
import { laserEstimate } from '@/store/printer/helpers'
import type { FileStateGcodefile } from '@/store/files/types'
import StartPrintDialog from '@/components/dialogs/StartPrintDialog.vue'
import { mdiPlay, mdiFolderOpenOutline } from '@mdi/js'
import { simulatedSegment, type LaserPath, type PreviewResult } from './laserPath'
import { mdiAxisArrow, mdiFitToScreenOutline, mdiMagnifyMinusOutline, mdiMagnifyPlusOutline } from '@mdi/js'
import BaseMixin from '@/components/mixins/base'
import Panel from '@/components/ui/Panel.vue'
import LaserFrameControl from './LaserFrameControl.vue'
import { grid, viewport, workArea, type Point } from './livePosition'

type LegendLayer = 'engraving' | 'travel' | 'frame' | 'simulation'

@Component({ components: { Panel, LaserFrameControl, StartPrintDialog } })
export default class LivePositionPanel extends BaseMixin {
    @Prop({ required: true }) readonly mode!: 'laser' | 'cnc'
    @Prop({ type: Boolean, default: false }) readonly preview!: boolean
    readonly mdiAxisArrow = mdiAxisArrow
    readonly mdiPlay = mdiPlay
    confirmStart = false
    loadedVersion = ''

    estimating = false

    get estimateTime() {
        const seconds = laserEstimate(this.$store.state.printer.laser, this.filename)
        return seconds ? formatPrintTime(Math.max(1, Math.round(seconds))) : ''
    }

    get estimateCommand() {
        const printer = this.$store.state.printer
        const laser = printer.laser
        if (
            !this.laserFilesEnabled ||
            !this.klipperReadyForGui ||
            this.printerIsPrinting ||
            !this.selectedFile ||
            !this.path ||
            this.loadedVersion !== this.fileVersion ||
            laser?.state !== 'idle' ||
            laser.armed ||
            !('LASER_ESTIMATE' in (printer.gcode?.commands ?? {})) ||
            /[\r\n]/.test(this.filename)
        )
            return ''
        return 'LASER_ESTIMATE FILENAME=' + JSON.stringify(this.filename)
    }

    async estimateFile() {
        if (!this.estimateCommand || this.estimating) return
        this.estimating = true
        try {
            await this.$store.dispatch('printer/sendGcode', this.estimateCommand)
        } finally {
            this.estimating = false
        }
    }

    get selectedFile() {
        return this.machineFiles.find((item) => item.full_filename === this.filename)
    }

    get canEngrave(): boolean {
        return !!(
            this.laserFilesEnabled &&
            this.selectedFile &&
            this.view &&
            this.path &&
            this.loadedVersion === this.fileVersion &&
            !this.request &&
            !this.error &&
            !this.outside &&
            !this.printerIsPrinting &&
            this.klipperReadyForGui &&
            this.$store.state.printer.laser?.armed
        )
    }

    @Watch('canEngrave')
    onReadyChanged(ready: boolean) {
        if (!ready) this.confirmStart = false
    }
    readonly mdiFolderOpenOutline = mdiFolderOpenOutline
    request: AbortController | null = null
    worker: Worker | null = null
    path: LaserPath | null = null
    frameJob: { filename: string; path: LaserPath } | null = null
    error: Exclude<PreviewResult, LaserPath> | null = null

    visible: Record<LegendLayer, boolean> = { engraving: true, travel: true, frame: true, simulation: true }

    get showFrame(): boolean {
        return !!this.path?.frame && (!this.jobFile || !!this.activeFrame)
    }

    get legendLayers(): { id: LegendLayer; label: string }[] {
        const layers: { id: LegendLayer; label: string }[] = []
        if (this.path?.engraving) layers.push({ id: 'engraving', label: 'LivePosition.Engraving' })
        if (this.path?.travel) layers.push({ id: 'travel', label: 'LivePosition.Travel' })
        if (this.showFrame) layers.push({ id: 'frame', label: 'LivePosition.FramePath' })
        if (this.simulatedMove) layers.push({ id: 'simulation', label: 'MachineMode.Simulator' })
        return layers
    }

    get outside(): boolean {
        const area = workArea(this.toolhead?.axis_minimum, this.toolhead?.axis_maximum)
        const p = this.path
        return (
            !!area &&
            !!p &&
            (p.minX < area.x || p.minY < area.y || p.maxX > area.x + area.width || p.maxY > area.y + area.height)
        )
    }

    get pathTransform(): string {
        if (!this.view) return ''
        const { minX, minY, height, pixels } = this.view
        return `translate(${-minX * pixels} ${height + minY * pixels}) scale(${pixels} ${-pixels})`
    }

    get laserFilesEnabled(): boolean {
        return this.mode === 'laser' && !this.preview
    }

    get jobFile(): string {
        return this.laserFilesEnabled && this.printerIsPrinting
            ? (this.$store.state.printer.print_stats?.filename ?? '')
            : ''
    }

    get activeFrame() {
        return this.frameJob?.filename === this.jobFile ? this.frameJob.path : null
    }

    get simulatedMove() {
        // Frame move counts refer to the rectangle, not the selected engraving.
        const motionPath = this.activeFrame ?? this.path
        if (!this.jobFile || !motionPath) return null
        return simulatedSegment(motionPath, this.$store.state.printer.laser)
    }

    get filename(): string {
        if (!this.laserFilesEnabled) return ''
        if (this.jobFile && !this.activeFrame) return this.jobFile
        return this.$store.state.files.laserPreview || ''
    }

    get machineFiles(): FileStateGcodefile[] {
        return this.laserFilesEnabled ? this.$store.getters['files/allGcodeFiles'] : []
    }

    get filenames(): string[] {
        const paths = this.machineFiles.map((file) => file.full_filename)
        if (this.jobFile && !paths.includes(this.jobFile)) paths.push(this.jobFile)
        return paths
    }

    selectFile(filename: string | null) {
        this.$store.commit('files/setLaserPreview', filename || null)
    }

    get fileVersion(): string {
        const file = this.selectedFile
        return JSON.stringify([this.filename, file?.modified, file?.size, this.$store.state.printer.laser?.g54_origin])
    }

    beforeDestroy() {
        this.cancelLoad()
    }

    cancelLoad() {
        this.request?.abort()
        this.request = null
        this.worker?.terminate()
        this.worker = null
    }

    @Watch('fileVersion', { immediate: true })
    async loadFile() {
        this.cancelLoad()
        this.confirmStart = false
        this.loadedVersion = ''
        const version = this.fileVersion
        this.path = null
        this.error = null
        const filename = this.filename
        if (!filename) return
        if (filename.split('/').some((part) => !part || part === '.' || part === '..')) {
            this.error = { error: 'ReadError' }
            return
        }
        const limit = 10 * 1024 * 1024
        if ((this.machineFiles.find((file) => file.full_filename === filename)?.size ?? 0) > limit) {
            this.error = { error: 'Large' }
            return
        }
        const request = new AbortController()
        this.request = request
        const finish = (result: PreviewResult) => {
            if (request.signal.aborted || version !== this.fileVersion) return
            this.cancelLoad()
            if ('error' in result) this.error = result
            else {
                this.zoom = 1
                this.path = result
                this.loadedVersion = version
            }
        }
        try {
            const response = await axios.get<Blob>(this.apiUrl + '/server/files/gcodes/' + escapePath(filename), {
                responseType: 'blob',
                signal: request.signal,
            })
            if (request.signal.aborted) return
            if (response.data.size > limit) return finish({ error: 'Large' })
            const worker = new Worker(new URL('./laserPath.worker.ts', import.meta.url), { type: 'module' })
            this.worker = worker
            worker.onmessage = ({ data }: MessageEvent<PreviewResult>) => finish(data)
            worker.onerror = () => finish({ error: 'ReadError' })
            worker.postMessage({ file: response.data, origin: this.$store.state.printer.laser?.g54_origin })
        } catch {
            finish({ error: 'ReadError' })
        }
    }

    readonly crossPath = 'M-16 0H16 M0 -16V16'
    readonly axes = ['X', 'Y', 'Z']
    readonly buttons = [
        { name: 'ZoomOut', icon: mdiMagnifyMinusOutline, factor: 0.5, limit: 1 },
        { name: 'ZoomIn', icon: mdiMagnifyPlusOutline, factor: 2, limit: 8 },
        { name: 'Fit', icon: mdiFitToScreenOutline, factor: 0, limit: 1 },
    ]
    zoom = 1
    center: Point = { x: 0, y: 0 }
    drag: Point | null = null

    get toolhead() {
        return this.$store.state.printer.toolhead
    }

    get live(): number[] | undefined {
        const pos = this.$store.state.printer.motion_report?.live_position
        return pos && Number.isFinite(pos[0]) && Number.isFinite(pos[1]) ? pos : undefined
    }

    get position(): number[] {
        return this.live ?? this.toolhead?.position ?? []
    }

    get homed(): string {
        return this.toolhead?.homed_axes ?? ''
    }

    get view() {
        const area = workArea(this.toolhead?.axis_minimum, this.toolhead?.axis_maximum)
        return area && viewport(area, this.zoom, this.center)
    }

    get xTicks() {
        return this.view ? grid(this.view.minX, this.view.width, this.view.pixels, this.zoom === 1) : []
    }

    get yTicks() {
        return this.view ? grid(this.view.minY, this.view.height, this.view.pixels, this.zoom === 1) : []
    }

    get hasXY(): boolean {
        return this.homed.includes('x') && this.homed.includes('y')
    }

    get marker(): Point | null {
        const v = this.view
        if (!v || !this.hasXY) return null
        const x = v.x(this.position[0])
        const y = v.y(this.position[1])
        return x >= v.left - 0.001 && x <= v.left + v.width + 0.001 && y >= v.top - 0.001 && y <= v.bottom + 0.001
            ? { x, y }
            : null
    }

    get notice(): string {
        if (!this.view) return 'Unavailable'
        if (!this.hasXY) return 'Home'
        if (!Number.isFinite(this.position[0]) || !Number.isFinite(this.position[1])) return 'Unavailable'
        if (!this.marker) return 'Outside'
        return this.live || this.preview ? '' : 'Reported'
    }

    coordinate(i: number): string {
        if (i === 2) {
            const printer = this.$store.state.printer
            const machine = printer.machine_mode
            const origin = machine?.z_origin ?? printer.modeZOrigin
            const offset =
                this.mode === 'laser' && machine?.laser_z_mode === 'relative'
                    ? machine.laser_z_offset
                    : this.position[2] - (origin ?? NaN)
            if (!Number.isFinite(offset)) return '—'
            const rounded = Number(offset.toFixed(3))
            return (rounded > 0 ? '+' : '') + rounded.toFixed(3)
        }
        return this.homed.includes(this.axes[i].toLowerCase()) && Number.isFinite(this.position[i])
            ? this.position[i].toFixed(2)
            : '—'
    }

    changeZoom(factor: number) {
        const v = this.view
        if (!v) return
        this.center =
            this.marker && factor > 1
                ? { x: this.position[0], y: this.position[1] }
                : { x: v.minX + v.width / (2 * v.pixels), y: v.minY + v.height / (2 * v.pixels) }
        this.zoom = factor ? this.zoom * factor : 1
    }

    beginPan(event: PointerEvent) {
        if (this.zoom === 1 || !event.isPrimary || event.button !== 0) return
        const plot = this.$refs.plot as SVGSVGElement
        plot.setPointerCapture(event.pointerId)
        this.drag = { x: event.clientX, y: event.clientY }
    }

    pan(event: PointerEvent) {
        const v = this.view
        if (!this.drag || !v || !event.isPrimary) return
        const plot = this.$refs.plot as SVGSVGElement
        const ratio = 400 / plot.getBoundingClientRect().width
        this.center = {
            x: v.minX + (v.width / 2 + (this.drag.x - event.clientX) * ratio) / v.pixels,
            y: v.minY + (v.height / 2 + (event.clientY - this.drag.y) * ratio) / v.pixels,
        }
        this.drag = { x: event.clientX, y: event.clientY }
    }
}
</script>

<style scoped>
.live-position-panel {
    scroll-margin-top: 72px;
}
.legend-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 4px 8px;
    min-height: 32px;
    min-width: 36px;
    border-radius: 4px;
    color: inherit;
}
.legend-toggle[aria-pressed='false'] {
    opacity: 0.55;
}
.legend-toggle:hover,
.legend-toggle:focus-visible {
    outline: 1px solid currentColor;
    outline-offset: -2px;
    opacity: 1;
}
.legend {
    display: inline-block;
    width: 20px;
    border-top: 2px solid;
}
.frame {
    color: #2196f3;
}
.legend.frame,
.legend.travel {
    border-top-style: dashed;
}
.legend.travel {
    opacity: 0.6;
}
.file-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}
.file-actions .v-input {
    flex: 1 1 210px;
    min-width: 0;
}
.start-engraving {
    flex: 1 0 auto;
}
.plot-container {
    container-type: inline-size;
}
.plot.laser-plot {
    max-width: 1050px;
}
.plot {
    display: block;
    width: 100%;
    max-width: 480px;
    margin: auto;
    user-select: none;
}
.zoomed {
    cursor: grab;
    touch-action: none;
}
.zoomed:active {
    cursor: grabbing;
}
line {
    stroke: currentColor;
    stroke-opacity: 0.09;
    stroke-width: 0.7;
}
line.major {
    stroke-opacity: 0.24;
    stroke-width: 1;
}
text {
    fill: currentColor;
    opacity: 0.8;
    font-size: 12px;
}
.axis-label {
    font-size: 6px;
}
@container (max-width: 520px) {
    .axis-label {
        font-size: 8px;
    }
}
@container (max-width: 380px) {
    .axis-label {
        font-size: 10px;
    }
}
.crosshair {
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
}
.simulation-cross,
.simulation-marker {
    color: #00bcd4;
}
@keyframes follow-segment {
    from {
        transform: var(--start);
    }
}
@media (prefers-reduced-motion: no-preference) {
    .simulation-marker {
        animation-name: follow-segment;
        animation-timing-function: linear;
    }
    /* Match the 250 ms Klipper subscription interval between live samples. */
    .marker.tracking {
        transition: transform 250ms linear;
    }
    .marker.tracking.virtual-motion {
        transition-duration: 100ms;
    }
}
</style>
