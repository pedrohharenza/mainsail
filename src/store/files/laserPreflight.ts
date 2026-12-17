import axios from 'axios'
import type { LaserCheckResult } from '@/components/panels/laserPath'
import { escapePath } from '@/plugins/helpers'
import i18n from '@/plugins/i18n'
import type { PrinterState } from '@/store/printer/types'

function setup(printer: PrinterState) {
    const th = printer.toolhead
    if (!printer.laser?.motion_armed || !th?.homed_axes?.includes('x') || !th.homed_axes.includes('y')) return null
    const origin = printer.laser.g54_origin?.slice(0, 2)
    const start = th.position?.slice(0, 2)
    const minimum = th.axis_minimum?.slice(0, 2)
    const maximum = th.axis_maximum?.slice(0, 2)
    if (![origin, start, minimum, maximum].every((xy) => xy?.length === 2 && xy.every(Number.isFinite))) return null
    return { origin, limits: { start, minimum, maximum } }
}

// Klipper repeats this check on the exact file used by the SD worker.
export async function laserPreflight(printer: PrinterState, url: string, file: File | string): Promise<string> {
    if (!printer.laser?.motion_armed) return ''
    const state = setup(printer)
    if (!state) return i18n.t('LaserJob.CheckSetup').toString()
    let worker: Worker | undefined
    try {
        if (typeof file === 'string' && file.split('/').some((part) => !part || part === '.' || part === '..'))
            return i18n.t('LivePosition.ReadError').toString()
        const blob =
            typeof file === 'string'
                ? (await axios.get<Blob>(url + '/server/files/gcodes/' + escapePath(file), { responseType: 'blob' }))
                      .data
                : file
        const result = await new Promise<LaserCheckResult>((resolve, reject) => {
            worker = new Worker(new URL('../../components/panels/laserPath.worker.ts', import.meta.url), {
                type: 'module',
            })
            worker.onmessage = ({ data }) => resolve(data)
            worker.onerror = worker.onmessageerror = reject
            worker.postMessage({ file: blob, ...state })
        })
        if (JSON.stringify(state) !== JSON.stringify(setup(printer))) return i18n.t('LaserJob.CheckSetup').toString()
        if (result === null) return ''
        if (result.error === 'OutOfBounds') return i18n.t('LaserJob.OutOfBounds', result).toString()
        return i18n.t('LivePosition.' + result.error, { line: result.line }).toString()
    } catch {
        return i18n.t('LivePosition.ReadError').toString()
    } finally {
        worker?.terminate()
    }
}
