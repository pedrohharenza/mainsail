import Vue from 'vue'
import { getDefaultState } from './index'
import { MutationTree } from 'vuex'
import { PrinterState } from '@/store/printer/types'
import type { PrinterEndstopsStatus, PrinterInfo, PrinterObjectsStatus } from '@/types/moonraker/PrinterRPC'
import type { GcodeMetadata } from '@/types/moonraker/FileManagerRPC'
import { isPlainObject } from '@/store/printer/helpers'

export const mutations: MutationTree<PrinterState> = {
    reset(state): void {
        const defaultState = getDefaultState()

        // the printer objects are dynamic, so all keys except the default state and the sub modules are removed
        Object.keys(state)
            .filter((key) => !(key in defaultState) && key !== 'tempHistory')
            .forEach((key) => Vue.delete(state, key))

        Object.assign(state, defaultState)
    },

    setInfo(state, info: PrinterInfo): void {
        Vue.set(state, 'app_name', info.app ?? null)
        Vue.set(state, 'hostname', info.hostname)
        Vue.set(state, 'software_version', info.software_version)
        Vue.set(state, 'cpu_info', info.cpu_info)
    },

    /**
     * Merges the (changed) attributes of printer objects into the state.
     * The attributes are set one by one instead of replacing the whole object, because status updates arrive
     * several times per second and only the watchers of the changed attributes should be triggered.
     */
    setStatus(state, status: PrinterObjectsStatus): void {
        const previousMode = state.machine_mode?.mode
        const previousDuration = state.print_stats?.total_duration ?? 0
        const previousFile = state.print_stats?.filename
        Object.entries(status).forEach(([key, value]) => {
            const current = state[key]
            if (!isPlainObject(value)) {
                Vue.set(state, key, value)
                return
            }

            // copy new objects, so later updates don't modify the payload
            if (!isPlainObject(current)) {
                Vue.set(state, key, { ...value })
                return
            }

            Object.entries(value).forEach(([attribute, attributeValue]) => {
                Vue.set(current, attribute, attributeValue)
            })
        })

        // Capture the reference after merging the whole update, independently of dashboard mounting.
        const mode = state.machine_mode?.mode
        // Without extrusion Klipper keeps print_duration at zero, so account
        // for observed pauses in the job's wall clock instead.
        const stats = state.print_stats
        if (
            state.laserPause &&
            (mode !== 'laser' ||
                stats?.filename !== previousFile ||
                (stats?.total_duration ?? 0) < previousDuration ||
                stats?.state === 'standby')
        )
            Vue.delete(state, 'laserPause')
        if (mode === 'laser' && stats && status.print_stats) {
            const pause = state.laserPause
            if (stats.state === 'paused' && pause?.started == null)
                Vue.set(state, 'laserPause', { duration: pause?.duration ?? 0, started: stats.total_duration })
            else if (stats.state !== 'paused' && pause?.started != null)
                Vue.set(state, 'laserPause', { duration: pause.duration + stats.total_duration - pause.started })
        }
        if (mode !== previousMode) Vue.delete(state, 'modeZOrigin')
        if ((mode === 'laser' || mode === 'cnc') && state.modeZOrigin === undefined) {
            const z = state.motion_report?.live_position?.[2] ?? state.toolhead?.position?.[2]
            if (Number.isFinite(z)) Vue.set(state, 'modeZOrigin', z)
        }
    },

    setCurrentFile(state, file: GcodeMetadata): void {
        Vue.set(state, 'current_file', { ...file })
    },

    setEndstops(state, endstops: PrinterEndstopsStatus): void {
        Vue.set(state, 'endstops', endstops)
    },

    clearScrewsTiltAdjust(state): void {
        if (!state.screws_tilt_adjust) return

        Vue.set(state, 'screws_tilt_adjust', { ...state.screws_tilt_adjust, error: false, results: {} })
    },
}
