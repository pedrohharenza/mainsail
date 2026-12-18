// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import axios from 'axios'
import vuetify from '@/plugins/vuetify'
import i18n, { setAndLoadLocale } from '@/plugins/i18n'
import LaserFrameControl from '@/components/panels/LaserFrameControl.vue'
import LivePositionPanel from '@/components/panels/LivePositionPanel.vue'
import { parseLaserPath } from '@/components/panels/laserPath'
import { Moonraker, files } from '../../simulator/moonraker'

Vue.use(Vuex)

describe('laser framing dashboard', () => {
    let vm: Vue
    afterEach(() => {
        vm.$destroy()
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    function mount(expire = false, showPlot = false, filename = 'laser-arrow.gcode', origin?: number[]) {
        const api = new Moonraker(vi.fn())
        const printer = api.machine.status
        api.machine.script('SET_MACHINE_MODE MODE=laser')
        if (origin) api.machine.script(`LASER_SET_G54 X=${origin[0]} Y=${origin[1]}`)
        const store = new Store({
            state: {
                printer,
                gui: { control: { feedrateXY: 10 } },
                files: { laserPreview: filename },
                socket: { isConnected: true },
                server: { klippy_connected: true, klippy_state: 'ready' },
            },
            getters: {
                'socket/getUrl': () => '',
                'gui/getPanelExpand': () => () => true,
                'files/allGcodeFiles': () => [{ full_filename: filename }],
            },
            actions: { 'printer/sendGcode': (_, command) => api.machine.script(command) },
        })
        const path = parseLaserPath(files.get('laser-outline.gcode')!)
        vm = new Vue({
            store,
            vuetify,
            i18n,
            render: (h) =>
                showPlot
                    ? h(LivePositionPanel, { props: { mode: 'laser' } })
                    : h(LaserFrameControl, {
                          props: { path, jobFile: api.machine.running ? printer.print_stats.filename : '' },
                      }),
        }).$mount()
        const request = vi.fn(async (method, params) => api.request(method, params))
        const error = vi.fn()
        const findControl = (node: Vue): object | undefined =>
            node instanceof LaserFrameControl ? node : node.$children.map(findControl).find(Boolean)
        const control = findControl(vm)!
        Object.defineProperty(control, '$socket', { value: { request } })
        Object.defineProperty(control, '$toast', { value: { error } })
        vi.spyOn(axios, 'post').mockImplementation(async (_, form) => {
            if (!(form instanceof FormData)) throw Error('Expected a frame upload')
            const file = form.get('file') as File
            const body = await new Promise<string>((resolve) => {
                const reader = new FileReader()
                reader.onload = () => resolve(String(reader.result))
                reader.readAsText(file)
            })
            if (expire) api.tick(61)
            return { data: api.upload(file.name, body) }
        })
        const buttons = () => vm.$el.querySelectorAll<HTMLButtonElement>('button')
        return { api, printer, request, error, buttons }
    }

    it('requires a current, in-bounds preview before enabling engraving', async () => {
        const filename = 'laser-joins.gcode'
        const workers: Array<{ onmessage: (event: { data: ReturnType<typeof parseLaserPath> }) => void }> = []
        vi.spyOn(axios, 'get').mockResolvedValue({ data: new Blob() })
        vi.stubGlobal(
            'Worker',
            class {
                onmessage!: (event: { data: ReturnType<typeof parseLaserPath> }) => void
                postMessage() {
                    workers.push(this)
                }
                terminate() {}
            }
        )
        const { api, printer } = mount(false, true, filename)
        const start = () => vm.$el.querySelector<HTMLButtonElement>('.start-engraving')!
        await vi.waitFor(() => expect(workers).toHaveLength(1))
        api.machine.script('ARM_LASER')
        await Vue.nextTick()
        expect(start().disabled).toBe(true)
        const valid = parseLaserPath(files.get(filename)!)
        workers[0].onmessage({ data: valid })
        await Vue.nextTick()
        expect(start().disabled).toBe(false)
        printer.laser.g54_origin = [70, 0]
        await vi.waitFor(() => expect(workers).toHaveLength(2))
        expect(start().disabled).toBe(true)
        workers[0].onmessage({ data: valid })
        workers[1].onmessage({ data: parseLaserPath(files.get(filename)!, [70, 0]) })
        await Vue.nextTick()
        expect(start().disabled).toBe(true)
        expect(api.machine.running).toBe(false)
    })

    it('updates the loaded G54 drawing and frame when the origin changes', async () => {
        const filename = 'laser-g54.gcode'
        vi.spyOn(axios, 'get').mockResolvedValue({ data: new Blob() })
        vi.stubGlobal(
            'Worker',
            class {
                onmessage!: (event: { data: ReturnType<typeof parseLaserPath> }) => void
                postMessage({ origin }: { origin: number[] }) {
                    this.onmessage({ data: parseLaserPath(files.get(filename)!, origin) })
                }
                terminate() {}
            }
        )
        const { api } = mount(false, true, filename)
        const frame = () => vm.$el.querySelector('.plot rect[stroke-dasharray]')
        await vi.waitFor(() => expect(frame()?.getAttribute('x')).toBe('0'))
        api.machine.script('LASER_SET_G54 X=40 Y=30')
        await vi.waitFor(() => expect(frame()?.getAttribute('x')).toBe('40'))
        expect(frame()?.getAttribute('y')).toBe('30')
        expect(vm.$el.querySelector('.plot path.secondary--text')?.getAttribute('d')).toContain('M40 30L80 30')
        expect(vm.$el.querySelector('.plot')?.textContent).not.toContain('G54')
        expect(vm.$el.querySelector('.plot .work-origin')?.getAttribute('stroke')).toBe('#fff')
        expect(vm.$el.querySelector('.plot .work-origin')?.getAttribute('d')).toBe('M-3 -3L3 3 M-3 3L3 -3')
    })

    it('toggles preview paths independently and leaves a button to restore each hidden label', async () => {
        const filename = 'laser-arrow.gcode'
        vi.spyOn(axios, 'get').mockResolvedValue({ data: new Blob() })
        vi.stubGlobal(
            'Worker',
            class {
                onmessage!: (event: { data: ReturnType<typeof parseLaserPath> }) => void
                postMessage() {
                    this.onmessage({ data: parseLaserPath(files.get(filename)!) })
                }
                terminate() {}
            }
        )
        const { api, request } = mount(false, true, filename)
        await vi.waitFor(() => expect(vm.$el.querySelectorAll('.legend-toggle')).toHaveLength(3))
        const items = [
            ['Engraving', 'path.secondary--text'],
            ['Travel', 'path[stroke-dasharray]'],
            ['FramePath', 'rect.frame[stroke-dasharray]'],
        ]
        for (const [label, selector] of items) {
            const name = i18n.t('LivePosition.' + label).toString()
            const toggle = vm.$el.querySelector<HTMLButtonElement>(`.legend-toggle[aria-label="${name}"]`)!
            const layer = vm.$el.querySelector<SVGElement>('.plot ' + selector)!
            toggle.click()
            await Vue.nextTick()
            expect(toggle.getAttribute('aria-pressed')).toBe('false')
            expect(toggle.textContent?.trim()).toBe('')
            expect(layer.style.display).toBe('none')
            expect(vm.$el.querySelectorAll('.legend-toggle[aria-pressed="true"]')).toHaveLength(2)
            toggle.click()
            await Vue.nextTick()
            expect(layer.style.display).not.toBe('none')
            expect(toggle.textContent).toContain(name)
        }
        expect(request).not.toHaveBeenCalled()
        expect(api.machine.running).toBe(false)
        expect(axios.get).toHaveBeenCalledTimes(1)
    })

    it('keeps the selected arrow visible while the marker follows the frame and after stopping', async () => {
        const origin = [50, 75]
        const arrow = parseLaserPath(files.get('laser-arrow.gcode')!, origin)
        if ('error' in arrow) throw Error(arrow.error)
        vi.spyOn(axios, 'get').mockResolvedValue({ data: new Blob() })
        vi.stubGlobal(
            'Worker',
            class {
                onmessage!: (event: { data: typeof arrow }) => void
                postMessage() {
                    this.onmessage({ data: arrow })
                }
                terminate() {}
            }
        )
        const { api, buttons } = mount(false, true, 'laser-arrow.gcode', origin)
        vm.$store.state.gui.control.feedrateXY = 50
        const drawing = () => vm.$el.querySelector('.plot path.secondary--text')?.getAttribute('d')
        await vi.waitFor(() => expect(drawing()).toBe(arrow.engraving))
        api.machine.script('ARM_LASER')
        await Vue.nextTick()
        Array.from(buttons()).at(-1)!.click()
        await vi.waitFor(() => expect(api.machine.running).toBe(true))
        for (let i = 0; i < 21; i++) api.tick(0.1)
        await Vue.nextTick()
        expect(drawing()).toBe(arrow.engraving)
        expect(vm.$el.querySelector('.plot rect[stroke-dasharray]')?.getAttribute('width')).toBe('120')
        const marker = vm.$el.querySelector<SVGElement>('.simulation-marker')!
        expect(marker.style.transform).toBe('translate(170px,75px)')
        const toggle = vm.$el.querySelector('.simulation-cross')!.closest('button')!
        toggle.click()
        await Vue.nextTick()
        expect(marker.parentElement?.getAttribute('visibility')).toBe('hidden')
        toggle.click()
        await Vue.nextTick()
        expect(vm.$el.querySelector('.simulation-marker')).toBe(marker)
        expect(marker.parentElement?.getAttribute('visibility')).toBe('visible')
        expect(api.machine.running).toBe(true)
        Array.from(buttons()).at(-1)!.click()
        await Vue.nextTick()
        expect(api.machine.running).toBe(false)
        expect(drawing()).toBe(arrow.engraving)
        expect(vm.$el.querySelector('.simulation-marker')).toBeNull()
        expect(axios.get).toHaveBeenCalledTimes(1)
    })

    it('captures the selected XY speed for travel and framing even if changed during upload', async () => {
        await setAndLoadLocale('en')
        const { api, printer, buttons } = mount()
        vm.$store.state.gui.control.feedrateXY = 1500.5 / 60
        api.machine.script('ARM_LASER')
        await Vue.nextTick()
        buttons()[2].click()
        vm.$store.state.gui.control.feedrateXY = 100
        await vi.waitFor(() => expect(api.machine.running).toBe(true))
        const program = api.readFile(printer.print_stats.filename)
        expect(program).toMatch(/^G0 .* F1500\.5$/m)
        expect(program).toMatch(/^G1 .* F1500\.5$/m)
        expect(vm.$el.textContent).toContain('1500.5 mm/min')
    })

    it('requires arming, starts the selected frame and cleans up after Stop', async () => {
        const { api, printer, buttons, error } = mount()
        expect(buttons()[2].disabled).toBe(true)
        buttons()[1].click()
        api.machine.script('ARM_LASER')
        await Vue.nextTick()
        buttons()[2].click()
        await vi.waitFor(() => expect(api.machine.running).toBe(true))
        const name = printer.print_stats.filename
        expect(api.readFile(name)?.match(/ F600\n/g)).toHaveLength(2)
        expect(api.readFile(name)).toContain('M3 S5\n')
        expect(buttons()).toHaveLength(1)
        buttons()[0].click()
        await Vue.nextTick()
        expect(printer.laser.armed).toBe(false)
        expect(api.readFile(name)).toBeUndefined()
        expect(error).not.toHaveBeenCalled()
    })

    it('blocks unhomed axes, stationary PWM and unconfirmed synchronized motion', async () => {
        const { api, printer, buttons } = mount()
        api.machine.script('ARM_LASER')
        printer.toolhead.homed_axes = 'x'
        await Vue.nextTick()
        expect(buttons()[2].disabled).toBe(true)
        printer.toolhead.homed_axes = 'xy'
        printer.laser.simulation = false
        await Vue.nextTick()
        expect(buttons()[2].disabled).toBe(true)
        Vue.set(printer.laser, 'motion_armed', true)
        Vue.set(printer.laser, 'motion_sync_enabled', true)
        await Vue.nextTick()
        expect(vm.$el.querySelector('input[type="checkbox"]')).toBeNull()
        expect(buttons()[2].disabled).toBe(false)
        buttons()[2].click()
        await Vue.nextTick()
        expect(vm.$el.textContent).toContain(i18n.t('LivePosition.FrameConfirm'))
        buttons()[2].click() // Cancel
        await Vue.nextTick()
        expect(buttons()).toHaveLength(3)
        buttons()[2].click()
        await Vue.nextTick()
        buttons()[1].click() // Changing power invalidates the prompt.
        await Vue.nextTick()
        expect(buttons()).toHaveLength(3)
        expect(axios.post).not.toHaveBeenCalled()
        buttons()[2].click()
        await Vue.nextTick()
        buttons()[3].click() // Confirm
        await vi.waitFor(() => expect(api.machine.running).toBe(true))
        expect(axios.post).toHaveBeenCalledOnce()
    })

    it('does not start a file if arming expires during upload', async () => {
        const { api, buttons, request, error } = mount(true)
        api.machine.script('ARM_LASER')
        await Vue.nextTick()
        buttons()[2].click()
        await vi.waitFor(() => expect(error).toHaveBeenCalledOnce())
        expect(request.mock.calls.map(([method]) => method)).toEqual([
            'printer.objects.query',
            'server.files.delete_file',
        ])
        expect(api.machine.running).toBe(false)
    })
})
