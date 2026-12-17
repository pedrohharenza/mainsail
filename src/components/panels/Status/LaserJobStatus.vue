<template>
    <v-card-text class="laser-job pa-0">
        <v-progress-linear :value="progress" :color="modeAccent" height="4" />
        <div class="job-values text-center py-3">
            <div v-for="(value, key) in times" :key="key">
                <strong>{{ $t('LaserJob.' + key) }}</strong>
                <div>{{ value }}</div>
            </div>
        </div>
        <template v-if="running">
            <v-divider />
            <div class="job-values text-center py-3">
                <div v-for="(value, key) in readings" :key="key">
                    <strong>{{ $t('LaserJob.' + key) }}</strong>
                    <div>{{ value }}</div>
                </div>
            </div>
        </template>
        <div v-if="details" class="text-caption text-center px-2 pb-2">{{ details }}</div>
    </v-card-text>
</template>

<script lang="ts">
import { Component } from 'vue-property-decorator'
import BaseMixin from '@/components/mixins/base'

function duration(seconds: number) {
    const time = Math.floor(seconds)
    return [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60]
        .map((part) => String(part).padStart(2, '0'))
        .join(':')
}

@Component
export default class LaserJobStatus extends BaseMixin {
    get running() {
        return ['printing', 'paused'].includes(this.printer_state)
    }

    get metadata() {
        const printer = this.$store.state.printer
        const file = printer.current_file
        return file?.filename === printer.print_stats?.filename ? file?.laser : undefined
    }

    get progress() {
        return this.$store.getters['printer/printPercent'] * 100
    }

    get times() {
        const elapsed = this.$store.getters['printer/laserElapsed']
        const remaining = this.$store.getters['printer/estimatedTimeAvg']
        const complete = this.printer_state === 'complete'
        const known = this.running && remaining > 0
        return {
            Elapsed: duration(elapsed),
            Remaining: complete ? duration(0) : known ? duration(remaining) : '--',
            Total: complete ? duration(elapsed) : known ? duration(elapsed + remaining) : '--',
            ETA:
                known && this.printer_state === 'printing'
                    ? this.$store.getters['printer/estimatedTimeEtaFormatted']
                    : '--',
        }
    }

    get readings() {
        const printer = this.$store.state.printer
        const laser = printer.laser
        const power = laser?.simulation ? laser.simulated_power : laser?.pwm_duty
        const speed = laser?.simulation ? laser.preview_speed : printer.motion_report?.live_velocity
        const offset = printer.machine_mode?.laser_z_offset
        const passes = this.metadata?.passes
        const pass = laser?.current_pass ?? (passes === 1 ? 1 : undefined)
        return {
            [laser?.simulation ? 'SimPower' : 'Power']: power == null ? '--' : (power * 100).toFixed(1) + '%',
            Speed: speed == null ? '--' : Math.round(speed * 60) + ' mm/min',
            [pass ? 'Pass' : 'Passes']: pass && passes ? pass + '/' + passes : (pass ?? passes ?? '--'),
            Focus: offset == null ? '--' : (offset > 0 ? '+' : '') + offset.toFixed(3) + ' mm',
        }
    }

    get details() {
        const data = this.metadata
        return [data?.generator, data?.material, data?.width && data.height && data.width + ' × ' + data.height + ' mm']
            .filter(Boolean)
            .join(' · ')
    }
}
</script>

<style scoped>
.job-values {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    font-variant-numeric: tabular-nums;
    row-gap: 8px;
}
.laser-job {
    container-type: inline-size;
    overflow-wrap: anywhere;
}
@container (max-width: 410px) {
    .job-values {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
</style>
