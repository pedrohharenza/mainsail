<template>
    <v-app :style="toolbarStyles">
        <v-app-bar app color="secondary" dark dense>
            <v-toolbar-title>{{ $t('MachineMode.Preview') }}</v-toolbar-title>
            <v-spacer />
            <v-btn text href="./">{{ $t('MachineMode.Exit') }}</v-btn>
        </v-app-bar>
        <v-main>
            <v-container fluid>
                <p class="text-body-2">{{ $t('MachineMode.PreviewInfo') }}</p>
                <page-dashboard
                    preview
                    @preview-mode="selectMode"
                    @preview-position="setPosition"
                    @preview-arm="setArmed"
                    @preview-aim="previewAim"
                    @preview-focus="adjustFocus" />
            </v-container>
        </v-main>
    </v-app>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import PageDashboard from '@/pages/Dashboard.vue'
import { checkKlipperConfigModules, panelToolbarHeight } from '@/store/variables'

@Component({ components: { PageDashboard } })
export default class OfflinePreview extends Vue {
    readonly toolbarStyles = {
        '--panel-toolbar-icon-btn-width': panelToolbarHeight + 'px',
        '--panel-toolbar-text-btn-height': panelToolbarHeight + 'px',
    }
    mode = new URLSearchParams(location.search).get('preview') === 'laser' ? 'laser' : 'printer'
    armTimer: number | undefined = undefined

    setPosition(position: number[], homedAxes: string) {
        this.$store.commit('printer/setStatus', {
            toolhead: { position, homed_axes: homedAxes },
            gcode_move: { gcode_position: [...position] },
        })
    }

    previewAim(power: number) {
        this.$store.commit('printer/setStatus', { laser: { state: 'active', source: 'aim', simulated_power: power } })
    }

    setArmed(armed: boolean) {
        window.clearTimeout(this.armTimer)
        this.$store.commit('printer/setStatus', {
            laser: { armed, state: armed ? 'armed' : 'idle', simulated_power: 0, source: null },
        })
        if (armed) this.armTimer = window.setTimeout(() => this.setArmed(false), 60000)
    }

    adjustFocus(distance: number) {
        const toolhead = this.$store.state.printer.toolhead
        if (!toolhead || this.mode !== 'laser') return
        const position = [...toolhead.position]
        position[2] = Number((position[2] + distance).toFixed(3))
        this.setPosition(position, toolhead.homed_axes)
        const offset = this.$store.state.printer.machine_mode?.laser_z_offset ?? 0
        this.$store.commit('printer/setStatus', {
            machine_mode: { laser_z_offset: Number((offset + distance).toFixed(3)) },
        })
    }

    beforeDestroy() {
        window.clearTimeout(this.armTimer)
    }

    selectMode(mode: string) {
        if (mode === this.mode) return
        this.setArmed(false)
        this.mode = mode
        const xy = this.$store.state.printer.toolhead?.homed_axes.replace('z', '') ?? ''
        this.$store.commit('printer/setStatus', {
            machine_mode: { mode, laser_z_offset: 0 },
            toolhead: { homed_axes: mode === 'printer' ? xy + 'z' : xy },
        })
    }

    created() {
        this.$store.commit('socket/setConnected')
        this.$store.commit('server/setData', { klippy_connected: true, klippy_state: 'ready' })
        const settings = {
            ...Object.fromEntries(checkKlipperConfigModules.map((name) => [name, {}])),
            display_status: {},
            printer: { kinematics: 'cartesian', max_velocity: 300, max_accel: 3000 },
            extruder: { nozzle_diameter: 0.4, filament_diameter: 1.75, min_extrude_temp: 170, max_temp: 260 },
            heater_bed: { max_temp: 110 },
        }
        this.$store.commit('printer/setStatus', {
            configfile: { settings, config: settings },
            gcode: { commands: { ARM_LASER: {}, DISARM_LASER: {}, LASER_FOCUS: {}, LASER_SET_G54: {} } },
            machine_mode: {
                mode: this.mode,
                pending_mode: null,
                tool_change_pending: false,
                laser_z_mode: 'relative',
                laser_z_offset: 0,
            },
            laser: {
                g54_origin: [0, 0],
                aim_preview_timeout: 5,
                state: 'idle',
                simulation: true,
                armed: false,
                moving: false,
                fault: null,
                simulated_power: 0,
                pwm_duty: 0,
            },
            print_stats: { state: 'standby', filename: '', print_duration: 0, total_duration: 0, filament_used: 0 },
            idle_timeout: { state: 'Ready' },
            toolhead: {
                homed_axes: this.mode === 'printer' ? 'xyz' : 'xy',
                position: [110, 110, 5, 0],
                axis_minimum: [0, 0, 0, 0],
                axis_maximum: [220, 220, 250, 0],
                extruder: 'extruder',
                max_velocity: 300,
                max_accel: 3000,
                square_corner_velocity: 5,
                minimum_cruise_ratio: 0.5,
            },
            gcode_move: {
                gcode_position: [110, 110, 5, 0],
                homing_origin: [0, 0, 0, 0],
                speed_factor: 1,
                extrude_factor: 1,
            },
            heaters: { available_heaters: ['extruder', 'heater_bed'], available_sensors: ['extruder', 'heater_bed'] },
            extruder: { temperature: 24.5, target: 0, power: 0, can_extrude: false },
            heater_bed: { temperature: 23.8, target: 0, power: 0 },
            fan: { speed: 0 },
        })
    }
}
</script>
