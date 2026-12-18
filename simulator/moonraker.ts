import { Machine } from './machine.ts'
import { parseFileHeader } from '../src/store/files/machineMode.ts'
import type { VirtualLaserConfig } from '../src/types/klipper/index.ts'
import { frameName, framePowers, frameProgram } from '../src/components/panels/laserFrame.ts'
import { parseLaserPath } from '../src/components/panels/laserPath.ts'
import type { HistoryJob } from '../src/types/moonraker/HistoryRPC.ts'

const square = ['G1 X60 Y60 F3000', 'G1 X160 Y60', 'G1 X160 Y160', 'G1 X60 Y160', 'G1 X60 Y60']
function laserHeader(width: number, height: number, seconds: number, power: number, speed = 3000) {
    return [
        '; MACHINE_MODE: LASER',
        '; GENERATOR: Mainsail Simulator',
        '; MATERIAL: Plywood',
        '; WIDTH: ' + width,
        '; HEIGHT: ' + height,
        '; ESTIMATED_TIME: ' + seconds,
        '; PASSES: 1',
        '; MAX_POWER: ' + power,
        '; SPEED: ' + speed,
        'G90',
        'G54',
        'G92.1',
    ]
}
const samples = new Map([
    [
        'laser-g54.gcode',
        [
            ...laserHeader(40, 25, 6, 1),
            '; 40 x 25 mm relative to the saved work origin',
            'G0 X0 Y0 F3000',
            'M4 S10',
            'G1 X40 Y0',
            'G92 X0',
            'G1 Y25',
            'G92.1',
            'G1 X0',
            'G1 Y0',
            'M5',
        ],
    ],
    [
        'laser-joins.gcode',
        [
            ...laserHeader(160, 100, 7, 50, 6000),
            'G0 X0 Y0 F6000',
            'M4 S500',
            'G1 X40 Y0',
            'G1 X80 Y0',
            'G1 X120 Y0',
            'G1 X160 Y0',
            'G1 X160 Y50',
            'G1 X80 Y100',
            'G1 X0 Y50',
            'G1 X0 Y0',
            'M5',
        ],
    ],
    [
        'printer-square.gcode',
        [
            'G90',
            'M104 S200',
            'M140 S60',
            'G1 Z0.2',
            ...square.map((line, i) => line + ' E' + i * 4),
            'G1 Z0.4',
            ...square.slice(1).map((line, i) => line + ' E' + (i + 5) * 4),
        ],
    ],
    [
        'laser-outline.gcode',
        [
            ...laserHeader(100, 100, 10, 50),
            'G0 X0 Y0 F3000',
            'M4 S500',
            'G1 X100 Y0',
            'G1 X100 Y100',
            'G1 X0 Y100',
            'G1 X0 Y0',
            'M5',
        ],
    ],
    [
        'laser-arrow.gcode',
        [
            ...laserHeader(120, 70, 12, 1),
            'G0 X0 Y0 F3000',
            'G0 X0 Y20',
            'M4 S10',
            'G1 X70 Y20',
            'G1 X70 Y0',
            'G1 X120 Y35',
            'G1 X70 Y70',
            'G1 X70 Y50',
            'G1 X0 Y50',
            'G1 X0 Y20',
            'M5',
            'G0 X120 Y70',
        ],
    ],
    [
        'cnc-holes.gcode',
        [
            '; MACHINE_MODE: CNC',
            'G90',
            'G1 Z10 F1500',
            ...square.slice(0, 4).flatMap((line) => [line, 'G1 Z2 F300', 'G1 Z10 F1500']),
        ],
    ],
])
export const files = new Map([...samples].map(([filename, lines]) => [filename, lines.join('\n') + '\n']))
const modified = Math.floor(Date.now() / 1000)
function laserMetadata(body: string) {
    const data = parseFileHeader(body.slice(0, 1024)).laser
    if (!data) return null
    return {
        estimated_time: data.estimatedTime,
        gcode_start_byte: body.search(/^[ \t]*[^;\s]/m),
        gcode_end_byte: body.length,
    }
}
function metadata(filename: string) {
    const body = files.get(filename)
    if (!body) throw Error('File not found')
    return {
        filename,
        size: body.length,
        modified,
        permissions: 'r',
        slicer: 'Mainsail Simulator',
        ...(laserMetadata(body) ?? { estimated_time: 15, gcode_start_byte: 0, gcode_end_byte: body.length }),
        thumbnails: [],
    }
}

type Params = {
    config?: VirtualLaserConfig
    objects?: Record<string, string[] | null>
    filename?: string
    script?: string
    path?: string
    namespace?: string
    key?: string
    value?: unknown
    start?: number
    limit?: number
}
export type Subscription = NonNullable<Params['objects']>
type Notify = (method: string, data?: unknown) => void

export class Moonraker {
    readonly systemStats = { cpu_temp: 34, system_cpu_usage: { cpu: 1 }, network: {} }
    machine = new Machine()
    private database = new Map<string, Record<string, unknown>>()
    private jobs: HistoryJob[] = []
    private shutdown = false
    private events: { type: string; message: string; time: number }[] = []
    constructor(private notify: Notify) {}

    // Uploads stay in memory. Only an exact match for a regenerated frame can run.
    private uploads = new Map<string, { body: string; modified: number }>()

    private frameJob(filename: string) {
        const body = this.uploads.get(filename)?.body
        if (!frameName.test(filename) || !body || body.length > 512) return
        const path = parseLaserPath(body)
        if ('error' in path) return
        const { toolhead, laser } = this.machine.status
        // Accept only a complete canonical frame at the requested feed.
        const speed = Number(/^G0 .* F(\d+(?:\.\d+)?)$/m.exec(body)?.[1])
        for (const power of framePowers) {
            const job = frameProgram(
                path.frame,
                power,
                laser.s_max,
                speed,
                toolhead.axis_minimum,
                toolhead.axis_maximum
            )
            if (job === body) return job
        }
    }

    readFile(name: string) {
        return files.get(name) ?? this.uploads.get(name)?.body
    }

    private fileMetadata(filename: string) {
        const upload = this.uploads.get(filename)
        if (!upload) return metadata(filename)
        return {
            filename,
            modified: upload.modified,
            size: Buffer.byteLength(upload.body),
            ...laserMetadata(upload.body),
            permissions: 'r',
            thumbnails: [],
        }
    }

    upload(filename: string, body: string) {
        if (!body || files.has(filename) || !/^[^/\\]+\.(gcode|g|gco|nc)$/i.test(filename))
            throw Error('Choose a unique G-code filename')
        const modified = Date.now() / 1000
        const action = this.uploads.has(filename) ? 'modify_file' : 'create_file'
        this.uploads.set(filename, { body, modified })
        const item = { root: 'gcodes', path: filename, modified, size: Buffer.byteLength(body), permissions: 'r' }
        this.notify('notify_filelist_changed', { action, item })
        return { action, item, print_started: false, print_queued: false }
    }

    snapshot(objects: Subscription) {
        const status: Record<string, object> = {}
        for (const [name, data] of Object.entries(this.machine.status)) {
            if (!Object.hasOwn(objects, name)) continue
            const fields = objects[name]
            if (fields !== null && !Array.isArray(fields)) throw Error('Invalid subscription')
            status[name] = fields
                ? Object.fromEntries(Object.entries(data).filter(([key]) => fields.includes(key)))
                : data
        }
        return { status, eventtime: performance.now() / 1000 }
    }

    private settings({ namespace = 'mainsail', key, value }: Params, method: string) {
        const root: Record<string, unknown> = this.database.get(namespace) ?? {}
        this.database.set(namespace, root)
        if (!key) return { namespace, key: null, value: root }
        const parts = key.split('.')
        const leaf = parts.pop()!
        let record = root
        for (const part of [...parts, leaf]) {
            if (['__proto__', 'constructor', 'prototype'].includes(part)) throw Error('Invalid key')
        }
        for (const part of parts) {
            if (!Object.hasOwn(record, part)) {
                if (method !== 'server.database.post_item') return { namespace, key, value: null }
                record[part] = {}
            }
            const child = record[part]
            if (!child || typeof child !== 'object') throw Error('Invalid settings path')
            record = child as Record<string, unknown>
        }
        if (method === 'server.database.post_item') record[leaf] = value
        if (method === 'server.database.delete_item') delete record[leaf]
        return { namespace, key, value: Object.hasOwn(record, leaf) ? record[leaf] : null }
    }

    private syncHistory() {
        const job = this.jobs[0]
        if (!job || job.end_time !== null) return
        const stats = this.machine.status.print_stats
        job.print_duration = stats.print_duration
        job.total_duration = stats.total_duration
        job.filament_used = stats.filament_used
        if (this.machine.running) return
        job.end_time = Date.now() / 1000
        job.status = stats.state === 'complete' ? 'completed' : 'cancelled'
        this.notify('notify_history_changed', { action: 'finished', job })
    }

    tick(dt: number) {
        try {
            this.machine.tick(dt)
        } catch (error) {
            this.machine.stop()
            this.notify('notify_gcode_response', '!! ' + String(error))
        }
        this.syncHistory()
    }

    request(method: string, p: Params = {}, connectionId = 1): unknown {
        const state = this.shutdown ? 'shutdown' : 'ready'
        const machine = this.machine
        switch (method) {
            case 'server.connection.identify':
                return { connection_id: connectionId }
            case 'server.info':
                return {
                    klippy_connected: true,
                    klippy_state: state,
                    components: ['file_manager', 'database', 'history'],
                    failed_components: [],
                    warnings: [],
                    registered_directories: ['config', 'gcodes'],
                    api_version: [1, 5, 0],
                    api_version_string: '1.5.0',
                    moonraker_version: 'v0.9.0-simulator',
                    websocket_count: 1,
                }
            case 'server.config':
                return {
                    config: { server: {}, file_manager: {}, data_store: { temperature_store_size: 1200 } },
                    orig: {},
                    files: [],
                }
            case 'machine.system_info':
                return {
                    system_info: {
                        cpu_info: { cpu_count: 1, model: 'Virtual CPU', total_memory: 1048576 },
                        distribution: { name: 'Simulator' },
                        network: {},
                        available_services: [],
                        service_state: {},
                        virtualization: { virt_type: 'none' },
                    },
                }
            case 'machine.proc_stats':
                return {
                    ...this.systemStats,
                    system_uptime: process.uptime(),
                    moonraker_stats: [],
                    throttled_state: { bits: 0, flags: [] },
                }
            case 'server.database.list':
                return { namespaces: [...this.database.keys()] }
            case 'server.database.get_item':
            case 'server.database.post_item':
            case 'server.database.delete_item':
                return this.settings(p, method)
            case 'server.webcams.list':
                return { webcams: [] }
            case 'server.gcode_store':
                return { gcode_store: this.events }
            case 'server.temperature_store':
                return Object.fromEntries(
                    (['extruder', 'heater_bed'] as const).map((name) => {
                        const h = machine.status[name]
                        return [name, { temperatures: [h.temperature], targets: [h.target], powers: [h.power] }]
                    })
                )
            case 'server.files.get_directory': {
                const name = p.path?.replace(/^\/+|\/+$/g, '') || 'gcodes'
                if (!['config', 'gcodes'].includes(name)) throw Error('Unknown directory')
                return {
                    dirs: [],
                    files:
                        name === 'gcodes'
                            ? [...files.keys(), ...this.uploads.keys()].map((name) => this.fileMetadata(name))
                            : [],
                    disk_usage: { total: 1000000, used: 1000, free: 999000 },
                    root_info: { name, permissions: name === 'gcodes' ? 'rw' : 'r' },
                }
            }
            case 'server.files.delete_file': {
                const filename = p.path?.replace(/^gcodes\//, '') ?? ''
                if (
                    !this.frameJob(filename) ||
                    (this.machine.running && machine.status.print_stats.filename === filename)
                )
                    throw Error('Only inactive generated frames can be removed')
                this.uploads.delete(filename)
                for (const job of this.jobs) if (job.filename === filename) job.exists = false
                const item = { root: 'gcodes', path: filename }
                this.notify('notify_filelist_changed', { action: 'delete_file', item })
                return { action: 'delete_file', item }
            }
            case 'server.files.metadata':
            case 'server.files.metascan':
                return this.fileMetadata(p.filename ?? '')
            case 'server.history.list':
                return {
                    count: this.jobs.length,
                    jobs: this.jobs.slice(p.start ?? 0, (p.start ?? 0) + (p.limit ?? 100)),
                }
            case 'server.history.totals': {
                const totals = {
                    total_jobs: 0,
                    total_time: 0,
                    total_print_time: 0,
                    total_filament_used: 0,
                    longest_job: 0,
                    longest_print: 0,
                }
                for (const job of this.jobs) {
                    if (job.end_time === null) continue
                    totals.total_jobs++
                    totals.total_time += job.total_duration
                    totals.total_print_time += job.print_duration
                    totals.total_filament_used += job.filament_used
                    totals.longest_job = Math.max(totals.longest_job, job.total_duration)
                    totals.longest_print = Math.max(totals.longest_print, job.print_duration)
                }
                return { job_totals: totals, auxiliary_totals: [] }
            }
            case 'printer.info':
                return {
                    state,
                    state_message: this.shutdown ? 'Simulated emergency stop' : 'Printer is ready',
                    hostname: 'Virtual machine',
                    software_version: 'v0.13.0-simulator',
                    config_file: '/simulator/config/printer.cfg',
                }
            case 'printer.objects.list':
                return { objects: Object.keys(machine.status) }
            case 'printer.query_endstops.status':
                return Object.fromEntries(
                    ['x', 'y', 'z'].map((axis, i) => [
                        'stepper_' + axis,
                        machine.status.toolhead.position[i] === 0 ? 'TRIGGERED' : 'open',
                    ])
                )
            case 'printer.objects.query':
            case 'printer.objects.subscribe':
                return this.snapshot(p.objects ?? {})
            case 'printer.emergency_stop':
                machine.stop()
                this.shutdown = true
                this.notify('notify_klippy_shutdown')
                break
            case 'printer.restart':
            case 'printer.firmware_restart':
                machine.stop()
                this.syncHistory()
                this.machine = new Machine()
                this.shutdown = false
                this.notify('notify_klippy_ready')
                break
            default:
                if (this.shutdown) throw Error('Restart the virtual machine first')
                this.handleCommand(method, p)
        }
        this.syncHistory()
        return 'ok'
    }

    private handleCommand(method: string, p: Params) {
        switch (method) {
            case 'simulator.laser.configure':
                if (!p.config) throw Error('Missing virtual laser configuration')
                this.machine.configureLaser(p.config)
                break
            case 'simulator.laser.arm':
                this.machine.armLaser(true)
                break
            case 'printer.gcode.script': {
                const message = p.script ?? ''
                const response = this.machine.script(message) ?? 'ok'
                const time = Date.now() / 1000
                this.events.push({ type: 'command', message, time }, { type: 'response', message: response, time })
                this.events = this.events.slice(-200)
                this.notify('notify_gcode_response', response)
                break
            }
            case 'printer.print.start': {
                const filename = p.filename ?? ''
                const body = files.get(filename) ?? this.frameJob(filename)
                if (!body)
                    throw Error('Simulator uploads are preview-only. Select a built-in sample to simulate a job.')
                if (!filename.startsWith(this.machine.status.machine_mode.mode + '-'))
                    throw Error('Select the matching machine mode first')
                const { toolhead, machine_mode } = this.machine.status
                const required = machine_mode.mode === 'printer' ? 'xyz' : 'xy'
                if ([...required].some((axis) => !toolhead.homed_axes.includes(axis)))
                    throw Error('Home ' + required.toUpperCase() + ' first')
                this.machine.start(filename, body)
                const job: HistoryJob = {
                    job_id: String(this.jobs.length + 1),
                    user: 'Simulator',
                    filename,
                    exists: true,
                    status: 'in_progress',
                    start_time: Date.now() / 1000,
                    end_time: null,
                    print_duration: 0,
                    total_duration: 0,
                    filament_used: 0,
                    metadata: this.fileMetadata(filename),
                }
                this.jobs.unshift(job)
                this.notify('notify_history_changed', { action: 'added', job })
                break
            }
            case 'printer.print.pause':
            case 'printer.print.resume':
            case 'printer.print.cancel':
                this.machine.job(method.split('.')[2])
                break
            default:
                throw Error('Unsupported simulator method: ' + method)
        }
    }
}
