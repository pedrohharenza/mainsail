<template>
    <small v-if="summary" :title="details">{{ summary }}</small>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { formatPrintTime } from '@/plugins/helpers'
import type { LaserMetadata } from '@/store/files/machineMode'

@Component
export default class LaserFileSummary extends Vue {
    @Prop(Object) readonly data!: LaserMetadata
    @Prop(Number) readonly estimate?: number

    get summary() {
        const { width, height, passes, estimatedTime, material, generator } = this.data
        const seconds = estimatedTime ?? this.estimate
        const parts = []
        if (width && height) parts.push(width + ' × ' + height + ' mm')
        if (seconds && seconds > 0) parts.push(formatPrintTime(Math.round(seconds)))
        if (passes) parts.push(this.$tc('LaserJob.PassCount', passes, { count: passes }))
        return parts.join(' · ') || material || generator || this.details
    }

    get details() {
        const { generator, material, maxPower, speed } = this.data
        return [
            generator,
            material,
            maxPower && this.$t('LaserJob.MaxPower', { power: maxPower }),
            speed && speed + ' mm/min',
        ]
            .filter(Boolean)
            .join(' · ')
    }
}
</script>
