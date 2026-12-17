<template>
    <v-dialog
        v-model="showDialog"
        :max-width="400"
        content-class="overflow-x-hidden"
        @click:outside="closeDialog"
        @keydown.esc="closeDialog">
        <v-card>
            <start-print-dialog-thumbnail :file="file" :current-path="currentPath" />
            <v-card-title class="text-h5">
                {{ $t(isLaserMode ? 'LaserJob.Start' : 'Dialogs.StartPrint.Headline') }}
            </v-card-title>
            <v-card-text class="pb-0">
                <p class="body-2">
                    {{ question }}
                </p>
                <v-alert v-if="validationError" dense text type="error">{{ validationError }}</v-alert>
            </v-card-text>
            <start-print-dialog-afc v-if="!isLaserMode && afcExists" :file="file" />
            <start-print-dialog-mmu v-else-if="!isLaserMode && existsMmu" :file="file" />
            <start-print-dialog-spoolman v-else-if="!isLaserMode && existsSpoolman" :file="file" />
            <start-print-dialog-timelapse v-if="existsTimelapse" />
            <v-divider v-if="showDivider" class="my-0" />
            <v-card-actions>
                <v-tooltip v-if="!isLaserMode && afcExists" top>
                    <template #activator="{ on, attrs }">
                        <v-btn
                            icon
                            color="primary"
                            :aria-label="$t('Dialogs.StartPrint.Afc.AutoMap')"
                            :disabled="afcAutoMapDisabled"
                            v-bind="attrs"
                            @click="afcAutoMap(file)"
                            v-on="on">
                            <v-icon>{{ mdiAutoFix }}</v-icon>
                        </v-btn>
                    </template>
                    <span>{{ $t('Dialogs.StartPrint.Afc.AutoMap') }}</span>
                </v-tooltip>
                <v-spacer />
                <v-btn text @click="closeDialog">{{ $t('Buttons.Cancel') }}</v-btn>
                <v-btn
                    color="primary"
                    text
                    :loading="checking"
                    :disabled="printerIsPrinting || !klipperReadyForGui || checking"
                    @click="startPrint(file.filename)">
                    {{ $t(isLaserMode ? 'LaserJob.Engrave' : 'Dialogs.StartPrint.Print') }}
                </v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>
</template>

<script lang="ts">
import { Component, Mixins, Prop, VModel, Watch } from 'vue-property-decorator'
import BaseMixin from '@/components/mixins/base'
import { FileStateGcodefile } from '@/store/files/types'
import SettingsRow from '@/components/settings/SettingsRow.vue'
import { mdiAutoFix, mdiPrinter3d } from '@mdi/js'
import { SpoolmanSpool } from '@/types/spoolman'
import AfcMixin from '@/components/mixins/afc'

@Component({
    components: { SettingsRow },
})
export default class StartPrintDialog extends Mixins(BaseMixin, AfcMixin) {
    mdiPrinter3d = mdiPrinter3d
    mdiAutoFix = mdiAutoFix
    checking = false
    validationError = ''
    checkId = 0

    @Prop({ type: Boolean, default: false }) readonly laserPreview!: boolean

    beforeDestroy() {
        this.checkId++
    }

    @VModel({ type: Boolean }) showDialog!: boolean
    @Prop({ required: true, default: '' }) readonly currentPath!: string
    @Prop({ required: true }) readonly file!: FileStateGcodefile

    get existsMmu() {
        return this.$store.state.printer.mmu?.enabled && this.$store.state.printer.mmu?.gate !== -2
    }

    get existsSpoolman() {
        return this.moonrakerComponents.includes('spoolman')
    }

    get existsTimelapse() {
        return this.moonrakerComponents.includes('timelapse')
    }

    get showDivider() {
        return this.afcExists || this.existsSpoolman || this.existsTimelapse
    }

    get afcAutoMapDisabled() {
        if (this.printerIsPrinting || !this.klipperReadyForGui) return true

        return !this.file.filament_weights?.some((weight) => weight > 0)
    }

    get active_spool(): SpoolmanSpool | null {
        return this.$store.state.server.spoolman.active_spool ?? null
    }

    get question() {
        if (this.isLaserMode) return this.$t('LaserJob.Confirm', { filename: this.file?.filename ?? '' })
        if (this.active_spool)
            return this.$t('Dialogs.StartPrint.DoYouWantToStartFilenameFilament', {
                filename: this.file?.filename ?? 'unknown',
            })

        return this.$t('Dialogs.StartPrint.DoYouWantToStartFilename', { filename: this.file?.filename ?? 'unknown' })
    }

    async startPrint(filename = '') {
        if (this.checking || this.isLaserMode !== this.laserPreview) return
        if (this.laserPreview && filename !== this.$store.state.files.laserPreview) return
        if (!filename.includes('/')) {
            filename = `${this.currentPath}/${filename}`
        }

        if (filename.startsWith('/')) {
            filename = filename.substring(1)
        }

        if (this.isLaserMode) {
            const id = ++this.checkId
            const selected = this.file
            this.checking = true
            this.validationError = ''
            const error = await this.$store.dispatch('files/validateLaserJob', filename)
            if (id !== this.checkId) return
            this.checking = false
            if (
                !this.showDialog ||
                !this.isLaserMode ||
                selected.full_filename !== this.file.full_filename ||
                filename !== this.$store.state.files.laserPreview ||
                !this.klipperReadyForGui ||
                this.printerIsPrinting
            )
                return
            this.validationError = error
            if (error) return
        }
        this.closeDialog()

        try {
            await this.$socket.request('printer.print.start', { filename })
            await this.$store.dispatch('switchToDashboard')
        } catch (e) {
            window.console.error(`[StartPrintDialog] Failed to start the print "${filename}"`, e)
        }
    }

    closeDialog() {
        this.showDialog = false
    }

    @Watch('showDialog')
    onShowDialogChanged(newVal: boolean) {
        this.checkId++
        this.checking = false
        this.validationError = ''
        if (!newVal || !this.file || this.file.hasMetadata) return

        this.$store.dispatch('files/fetchMetadata', this.file.full_filename)
    }
}
</script>
