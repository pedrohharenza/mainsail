/**
 * Klipper printer object types
 *
 * The structure mirrors the source of the types:
 * - status.ts     → Klipper printer objects (get_status), incl. Kalico specific fields
 * - settings.ts   → Klipper config settings (configfile.settings)
 * - kalico.ts     → printer objects and config sections, that only exist in Kalico
 * - afc.ts        → AFC (Armored Turtle) printer objects and config sections
 * - happyHare.ts  → Happy Hare printer objects
 * - extensions.ts → other third party extensions (Beacon, Cartographer)
 *
 * @see https://www.klipper3d.org/Status_Reference.html
 */

import type {
    AngleStatus,
    BedMeshStatus,
    BedScrewsStatus,
    CanbusStatsStatus,
    ConfigFileStatus,
    DisplayStatusStatus,
    DualCarriageStatus,
    EndstopPhaseStatus,
    ExcludeObjectStatus,
    ExtruderKey,
    ExtruderStatus,
    ExtruderStepperStatus,
    FanStatus,
    FilamentSensorStatus,
    FirmwareRetractionStatus,
    GcodeButtonStatus,
    GcodeMacroStatus,
    GcodeMoveStatus,
    GcodeStatus,
    HallFilamentWidthSensorStatus,
    HeatersStatus,
    HeaterStatus,
    IdleTimeoutStatus,
    LedStatus,
    LoadCellProbeStatus,
    LoadCellStatus,
    ManualProbeStatus,
    McuStatus,
    MenuStatus,
    MotionReportStatus,
    OutputPinStatus,
    Palette2Status,
    PauseResumeStatus,
    PrintStatsStatus,
    ProbeStatus,
    QueryEndstopsStatus,
    SaveVariablesStatus,
    ScrewsTiltAdjustStatus,
    SkewCorrectionStatus,
    StepperEnableStatus,
    SystemStatsStatus,
    TemperatureFanStatus,
    TemperatureProbeStatus,
    TemperatureSensorReadingStatus,
    TemperatureSensorStatus,
    TmcKey,
    TmcStatus,
    ToolheadStatus,
    VirtualSdcardStatus,
    WebhooksStatus,
    ZThermalAdjustStatus,
    ZTiltStatus,
} from './status'
import type {
    AfcBufferStatus,
    AfcExtruderStatus,
    AfcHubStatus,
    AfcLaneStatus,
    AfcLedStatus,
    AfcStatus,
    AfcUnitKey,
    AfcUnitStatus,
} from './afc'
import type { MmuMachineStatus, MmuStatus } from './happyHare'
import type {
    KalicoBelayStatus,
    KalicoDockableProbeStatus,
    KalicoMixingExtruderStatus,
    KalicoToolsCalibrateStatus,
    KalicoTradRackStatus,
    KalicoZCalibrationStatus,
} from './kalico'
import type { BeaconStatus } from './extensions'

/** In-memory settings published only by the development simulator. */
export interface VirtualLaserConfig {
    enable_pwm: boolean
    enable_motion_sync: boolean
    continuous_motion: boolean
    s_max: number
    arm_timeout: number
    pwm_cycle_time: number
}

/** The status of all known Klipper printer objects, keyed by the object name */
export type KlipperPrinterObjectMap = {
    [key in ExtruderKey]: ExtruderStatus
} & {
    configfile: ConfigFileStatus
    gcode: GcodeStatus
    gcode_move: GcodeMoveStatus
    idle_timeout: IdleTimeoutStatus
    machine_mode: {
        mode: string
        pending_mode: string | null
        tool_change_pending: boolean
        laser_z_mode: 'disabled' | 'relative'
        laser_z_offset: number
        /** Machine Z at mode entry, if supplied by the simulator. */
        z_origin?: number
    }
    laser: {
        g54_origin?: number[]
        aim_enabled?: boolean
        aim_timeout?: number
        aim_preview_timeout?: number
        simulator_config?: VirtualLaserConfig
        continuous_motion?: boolean
        file_estimate?: {
            filename: string
            seconds: number
            moves: number
            queue_starts: number
            continuous: boolean
            start_position: number[]
            g54_origin: number[]
        } | null
        pwm_pulse_time?: number
        entry_speed?: number
        state: string
        simulation: boolean
        motion_armed?: boolean
        motion_sync_enabled?: boolean
        pwm_enabled?: boolean
        interlock?: string
        host_watchdog?: string
        s_max?: number
        armed: boolean
        moving: boolean
        fault: string | null
        pwm_duty: number
        simulated_power: number
        file_state?: string
        source?: string | null
        move_count?: number
        preview_position?: number[]
        preview_speed?: number
        current_pass?: number
        preview_resume_remaining?: number | null
        last_move?: { duration: number } | null
    }
    system_stats: SystemStatsStatus
    toolhead: ToolheadStatus
    webhooks: WebhooksStatus
    heaters: HeatersStatus
    motion_report: MotionReportStatus
    stepper_enable: StepperEnableStatus
    query_endstops: QueryEndstopsStatus

    mcu: McuStatus
    [key: `mcu ${string}`]: McuStatus
    [key: `canbus_stats ${string}`]: CanbusStatsStatus
    [key: `extruder_stepper ${string}`]: ExtruderStepperStatus
    [key: TmcKey]: TmcStatus
    [key: `angle ${string}`]: AngleStatus
    [key: `endstop_phase ${string}`]: EndstopPhaseStatus
    dual_carriage: DualCarriageStatus

    heater_bed: HeaterStatus
    [key: `heater_generic ${string}`]: HeaterStatus
    [key: `temperature_sensor ${string}`]: TemperatureSensorStatus
    [key: `temperature_fan ${string}`]: TemperatureFanStatus
    [key: `temperature_probe ${string}`]: TemperatureProbeStatus
    [
        key: `${'aht10' | 'bme280' | 'htu21d' | 'sht3x' | 'lm75' | 'temperature_host' | 'temperature_combined'} ${string}`
    ]: TemperatureSensorReadingStatus
    z_thermal_adjust: ZThermalAdjustStatus

    fan: FanStatus
    [key: `${'fan_generic' | 'heater_fan' | 'controller_fan'} ${string}`]: FanStatus
    [key: `${'output_pin' | 'pwm_tool' | 'pwm_cycle_time' | 'servo'} ${string}`]: OutputPinStatus
    [key: `${'led' | 'neopixel' | 'dotstar' | 'pca9533' | 'pca9632'} ${string}`]: LedStatus

    [key: `gcode_macro ${string}`]: GcodeMacroStatus
    [key: `gcode_button ${string}`]: GcodeButtonStatus
    [key: `${'filament_switch_sensor' | 'filament_motion_sensor'} ${string}`]: FilamentSensorStatus
    hall_filament_width_sensor: HallFilamentWidthSensorStatus

    print_stats: PrintStatsStatus
    virtual_sdcard: VirtualSdcardStatus
    display_status: DisplayStatusStatus
    pause_resume: PauseResumeStatus
    exclude_object: ExcludeObjectStatus
    firmware_retraction: FirmwareRetractionStatus
    save_variables: SaveVariablesStatus
    skew_correction: SkewCorrectionStatus
    menu: MenuStatus
    palette2: Palette2Status

    /** probe, bltouch, smart_effector, probe_eddy_current and load_cell_probe also register as `probe` */
    probe: ProbeStatus | LoadCellProbeStatus
    bltouch: ProbeStatus
    smart_effector: ProbeStatus
    [key: `probe_eddy_current ${string}`]: ProbeStatus
    load_cell_probe: LoadCellProbeStatus
    manual_probe: ManualProbeStatus
    bed_mesh: BedMeshStatus
    bed_screws: BedScrewsStatus
    screws_tilt_adjust: ScrewsTiltAdjustStatus
    z_tilt: ZTiltStatus
    quad_gantry_level: ZTiltStatus
    load_cell: LoadCellStatus
    [key: `load_cell ${string}`]: LoadCellStatus

    // Kalico
    z_tilt_ng: ZTiltStatus
    [key: `belay ${string}`]: KalicoBelayStatus
    dockable_probe: KalicoDockableProbeStatus
    mixing_extruder: KalicoMixingExtruderStatus
    tools_calibrate: KalicoToolsCalibrateStatus
    trad_rack: KalicoTradRackStatus
    z_calibration: KalicoZCalibrationStatus

    // third party extensions
    beacon: BeaconStatus

    mmu: MmuStatus
    mmu_machine: MmuMachineStatus

    AFC: AfcStatus
    [key: `AFC_extruder ${string}`]: AfcExtruderStatus
    [key: `AFC_buffer ${string}`]: AfcBufferStatus
    [key: `AFC_${'lane' | 'stepper'} ${string}`]: AfcLaneStatus
    [key: `AFC_hub ${string}`]: AfcHubStatus
    [key: `AFC_led ${string}`]: AfcLedStatus
    [key: AfcUnitKey]: AfcUnitStatus
}

/**
 * The status of all Klipper printer objects, keyed by the object name.
 * All objects are optional, because they depend on the config and the subscription.
 * Unknown objects (e.g. of other extensions) are untyped.
 */
export type KlipperPrinterObjects = Partial<KlipperPrinterObjectMap> & {
    [key: string]: Record<string, unknown> | undefined
}
