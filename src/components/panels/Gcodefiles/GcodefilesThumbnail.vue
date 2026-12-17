<template>
    <v-icon v-if="item.isDirectory">{{ mdiFolder }}</v-icon>
    <svg
        v-else-if="fileMode"
        :data-file-mode="fileMode"
        :aria-label="modeLabel"
        role="img"
        width="32"
        height="32"
        viewBox="0 0 32 32"
        class="d-block mx-auto">
        <title>{{ modeLabel }}</title>
        <rect width="32" height="32" rx="6" :fill="modeColor" />
        <g fill="white">
            <path d="M8 5h16v5H8zM10 11.5h12l-3 4h-6z" />
            <g v-if="fileMode === 'laser'" fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round">
                <path d="M16 17v6m-9 3h18M8 20l4 3m12-3-4 3M11 17.5l2 2m8-2-2 2" />
            </g>
            <path v-else d="M13 17h6v2l-6 2.5zm0 6 6-2.5V23l-6 2.5zm1 3.7 5-2.1v1.2L16 28z" />
        </g>
    </svg>
    <v-tooltip
        v-else-if="smallThumbnailUrl"
        top
        content-class="tooltip__content-opacity1"
        :color="bigThumbnailTooltipColor"
        :disabled="!bigThumbnailUrl">
        <template #activator="{ on, attrs }">
            <vue-load-image>
                <img
                    slot="image"
                    :src="smallThumbnailUrl"
                    width="32"
                    height="32"
                    :alt="item.filename"
                    v-bind="attrs"
                    v-on="on" />
                <div slot="preloader">
                    <v-progress-circular indeterminate color="primary" />
                </div>
                <div slot="error">
                    <v-icon>{{ mdiFile }}</v-icon>
                </div>
            </vue-load-image>
        </template>
        <span>
            <img :src="bigThumbnailUrl" width="250" :alt="item.filename" />
        </span>
    </v-tooltip>
    <v-icon v-else>{{ mdiFile }}</v-icon>
</template>
<script lang="ts">
import { Component, Mixins, Prop, Watch } from 'vue-property-decorator'
import BaseMixin from '@/components/mixins/base'
import { FileStateGcodefile } from '@/store/files/types'
import { mdiFile, mdiFolder } from '@mdi/js'
import {
    defaultBigThumbnailBackground,
    modeColors,
    thumbnailBigMin,
    thumbnailSmallMax,
    thumbnailSmallMin,
} from '@/store/variables'
import { getFileHeader, type FileMachineMode } from '@/store/files/machineMode'
import { escapePath } from '@/plugins/helpers'
import { ServerJobQueueStateJob } from '@/store/server/jobQueue/types'
import type { GcodeThumbnail } from '@/types/moonraker/FileManagerRPC'

@Component
export default class GcodefilesThumbnail extends Mixins(BaseMixin) {
    mdiFile = mdiFile
    mdiFolder = mdiFolder

    @Prop({ type: Object }) declare readonly item: FileStateGcodefile | ServerJobQueueStateJob

    fileMode: FileMachineMode | null = null

    get modeLabel() {
        return this.$t(this.fileMode === 'laser' ? 'MachineMode.Laser' : 'MachineMode.Cnc')
    }

    get modeColor() {
        return this.fileMode && modeColors.get(this.fileMode)
    }

    get headerSource() {
        const file = this.file
        if (!file || file.isDirectory || !file.size || /\.ufp$/i.test(file.full_filename)) return null
        const url = this.apiUrl + '/server/files/gcodes/' + escapePath(file.full_filename)
        return { url, modified: this.fileTimestamp, size: file.size }
    }

    @Watch('headerSource', { immediate: true })
    async updateFileMode() {
        const source = this.headerSource
        this.fileMode = null
        this.$emit('laser-metadata', null)
        if (!source) return
        const header = await getFileHeader(source.url, source.modified, source.size)
        if (source !== this.headerSource) return
        this.fileMode = header?.mode ?? null
        this.$emit('laser-metadata', header?.laser ?? null)
    }

    get bigThumbnailBackground() {
        return this.$store.state.gui.uiSettings.bigThumbnailBackground ?? defaultBigThumbnailBackground
    }

    get bigThumbnailTooltipColor() {
        if (defaultBigThumbnailBackground.toLowerCase() === this.bigThumbnailBackground.toLowerCase()) {
            return undefined
        }

        return this.bigThumbnailBackground
    }

    get file(): FileStateGcodefile | null {
        // job queue entries contain the gcode file as metadata
        if ('time_added' in this.item) return this.item.metadata ?? null

        return this.item
    }

    get fileTimestamp() {
        return this.file?.modified.getTime() ?? 0
    }

    get thumbnails(): GcodeThumbnail[] {
        return this.file?.thumbnails ?? []
    }

    get subdirectory() {
        const full_filename = this.file?.full_filename ?? this.item.filename
        if (!full_filename.includes('/')) return null

        return escapePath(full_filename.substring(0, full_filename.lastIndexOf('/')))
    }

    get smallThumbnail() {
        return this.thumbnails?.find(
            (thumbnail) =>
                thumbnail.width >= thumbnailSmallMin &&
                thumbnail.width <= thumbnailSmallMax &&
                thumbnail.height >= thumbnailSmallMin &&
                thumbnail.height <= thumbnailSmallMax
        )
    }

    get smallThumbnailUrl() {
        if (this.smallThumbnail === undefined || !('relative_path' in this.smallThumbnail)) return null

        return this.buildUrl(this.smallThumbnail.relative_path)
    }

    get bigThumbnail() {
        return this.thumbnails?.find((thumbnail) => thumbnail.width >= thumbnailBigMin)
    }

    get bigThumbnailUrl() {
        if (this.bigThumbnail === undefined || !('relative_path' in this.bigThumbnail)) return null

        return this.buildUrl(this.bigThumbnail.relative_path)
    }

    buildUrl(relativePath: string) {
        const baseArray = [this.apiUrl, 'server/files/gcodes']
        if (this.subdirectory !== null) {
            let subdirectory = this.subdirectory
            if (subdirectory.startsWith('/')) subdirectory = subdirectory.substring(1)

            baseArray.push(subdirectory)
        }
        baseArray.push(escapePath(relativePath))
        const baseUrl = baseArray.join('/')

        return `${baseUrl}?timestamp=${this.fileTimestamp}`
    }
}
</script>
