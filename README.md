<p align="center">
  <a>
    <img src="https://raw.githubusercontent.com/mainsail-crew/docs/master/assets/img/logo.png" alt='Mainsail logo' height="152">
    <h1 align="center">Mainsail</h1>
  </a>
</p>
<p align="center">
  Makes Klipper more accessible by adding a lightweight, responsive web user interface, centred around an intuitive and consistent design philosophy.
</p>
<p align="center">
  <a aria-label="Downloads" href="https://github.com/mainsail-crew/mainsail/releases">
    <img src="https://img.shields.io/github/downloads/mainsail-crew/mainsail/total?style=flat-square">
  </a>
  <a aria-label="Stars" href="https://github.com/mainsail-crew/mainsail/stargazers">
    <img src="https://img.shields.io/github/stars/mainsail-crew/mainsail?style=flat-square">
  </a>
  <a aria-label="Forks" href="https://github.com/mainsail-crew/mainsail/network/members">
    <img src="https://img.shields.io/github/forks/mainsail-crew/mainsail?style=flat-square">
  </a>
  <a href="https://hosted.weblate.org/engage/mainsail/">
    <img src="https://hosted.weblate.org/widget/mainsail/mainsail/svg-badge.svg" alt="Übersetzungsstatus" />
  </a>
  <a aria-label="License" href="https://github.com/mainsail-crew/mainsail/blob/develop/LICENSE">
    <img src="https://img.shields.io/github/license/mainsail-crew/mainsail?style=flat-square">
  </a>
  <a aria-label="Last commit" href="https://github.com/mainsail-crew/mainsail/commits/">
    <img src="https://img.shields.io/github/last-commit/meteyou/mainsail?style=flat-square">
  </a>
  <br />
  <a aria-label="Size" href="https://github.com/mainsail-crew/mainsail/">
    <img src="https://img.shields.io/github/repo-size/meteyou/mainsail?style=flat-square">
  </a>
  <a aria-label="Discord" href="https://discord.gg/skWTwTD">
    <img src="https://img.shields.io/discord/758059413700345988?color=%235865F2&label=discord&logo=discord&logoColor=white&style=flat-square">
  </a>
  <a aria-label="Patreon" href="https://www.patreon.com/meteyou">
    <img src="https://img.shields.io/endpoint.svg?url=https%3A%2F%2Fshieldsio-patreon.vercel.app%2Fapi%3Fusername%3Dmeteyou%26type%3Dpatrons&style=flat-square">
  </a>
</p>

## Getting Started

Visit [docs.mainsail.xyz/setup](https://docs.mainsail.xyz/setup) to get started with Mainsail.

Mainsail is also available in remote mode on [http://my.mainsail.xyz](http://my.mainsail.xyz). Find
out [more](https://docs.mainsail.xyz/setup#mymainsailxyz).

## Local Moonraker simulator

After installing dependencies, run `npm run simulate` and open [127.0.0.1:8081](http://127.0.0.1:8081/).
Look for the **Simulation** badge in the top bar. The normal Mainsail app connects to a virtual machine
over WebSocket on the same local port. The simulator has no hardware connection.

Select a mode on the dashboard and confirm the change. In Laser mode, click **Arm simulation** first.
For stationary aiming, select 0.25% or 0.5% and press **Hold to aim** with the pointer or keyboard
(Space or Enter). Release to disarm. Each simulated hold expires after five seconds, even if the browser
disconnects. Arm again for another hold. Jogging and file runs are unavailable during aiming.
Click the matching sample file. In laser mode, review the drawing in **Live position**, choose
**Start engraving** and confirm with **Engrave**. In printer mode, select **Print**.
Start the job within 60 seconds of arming the laser simulation.

| Mode         | Sample                 |
| ------------ | ---------------------- |
| Printer      | `printer-square.gcode` |
| Laser        | `laser-outline.gcode`  |
| Laser        | `laser-arrow.gcode`    |
| Laser        | `laser-joins.gcode`    |
| Laser        | `laser-g54.gcode`      |
| CNC drilling | `cnc-holes.gcode`      |

**Arm simulation** runs a preview. The cyan cross follows each segment and the yellow toolhead stays in place.

In the simulator's **Laser** panel, open **Simulator settings** while idle. Enable **Emulate laser PWM**,
**Synchronized XY motion** and optionally **Continuous motion**, then click **Save**. The settings take effect
immediately for all connected tabs. Defaults are S max 1000, PWM cycle 0.001 s and arm timeout 60 s.
**Arm laser** in the simulator moves the yellow toolhead and models PWM without driving hardware.
Use **Frame rectangle** for a virtual motion frame or run **laser-joins.gcode** to compare motion settings.
Along the bottom edge, the entry speed stays at 100 mm/s through straight joins with continuous motion on.
With it off, every segment starts at rest. M3 keeps constant duty on powered segments and M4 scales duty
with speed. The simulator reports nominal pulse width and uses approximate acceleration and corner speeds.

Pausing disarms either mode. Rearm in the same mode and then click **Resume**. Completion, cancellation and
**Stop laser** disarm the virtual laser.

Try jogging the toolhead, sending `M114` from the console, pausing a job, or opening **G-Code Viewer → Current File**.
The sidebar uses the existing viewer in all modes. CNC support here simulates motion only.

To show a red laser or green drill icon in the file list, put `; MACHINE_MODE: LASER` or `; MACHINE_MODE: CNC`
in the first line of your G-code. Untagged files keep their usual thumbnails. The tag does not switch modes or arm the laser.

### Laser dashboard metadata

The laser dashboard reads optional comments from the first 1,024 bytes, before the first command.
For example, the outline sample includes these fields.

```gcode
; MACHINE_MODE: LASER
; GENERATOR: Mainsail Simulator
; MATERIAL: Plywood
; WIDTH: 100
; HEIGHT: 100
; ESTIMATED_TIME: 10
; PASSES: 1
; MAX_POWER: 50
; SPEED: 3000
```

Dimensions are in mm, estimated time in seconds, maximum power in percent and speed in mm/min.
These values describe the file and never change machine settings. Hover over the file summary
to see the generator, material, maximum power and speed. For multiple passes, the dashboard
shows the total unless the controller also reports `laser.current_pass`.

The initial estimate comes from the header or Moonraker metadata. As the file advances, the
fraction processed determines the weight given to the measured progress estimate. Without
an estimate the dashboard waits for progress. ETA uses the same remaining time and hides
during pauses. When Klipper reports zero print time for jobs without extrusion, Mainsail
uses the total job duration minus pauses observed since connecting.

In Laser mode, click a file, choose **Load file** from its context menu, or use **Upload & Load**.
These actions open the drawing in **Live position**. **Start engraving** is available after the
preview loads within the XY limits and the laser or simulation is armed. Changing the file or
G54 origin reloads the preview. Files over 10 MiB or 200,000 plotted moves exceed the preview limit.
The preview follows the active laser job automatically. The simulator accepts preview uploads up to 10 MiB in
the G-Code Files root. These files stay in memory until the server restarts. Only built-in samples and
validated rectangular frame jobs can run.

To check placement, select **laser-arrow.gcode** in **Live position**. The dashed rectangle should measure
120 × 70 mm, enclosing the arrow while excluding both the approach and exit moves.
Choose **0.25%** or **0.5%**, click **Arm simulation**, then **Simulate frame**.
The preview travels to the first corner with power off, traces the four sides once and disarms.
Both moves use the dashboard XY speed selected when framing starts. The default is 600 mm/min.
Saved speeds are preserved. Changes during framing apply to the next frame. Engraving uses the file's feed rates. The engraving stays visible while the cyan cross follows the dashed rectangle.
Use **Stop frame** to cancel. Mainsail uploads a separate temporary frame file
and removes it after completion or cancellation while the dashboard stays connected.

The Klipper fork's synchronized hardware mode is experimental and intended for electrical testing
with the laser disconnected. When connected to real Klipper, **Arm laser** requests a physical motion session
after confirmation. It does not start a job. The button stays disabled in offline preview and configurations
without synchronized motion and PWM. **Arm simulation** remains separate.
Motion framing requires an armed motion session and known absolute XY coordinates before engraving.

With synchronized laser motion armed, confirming **Engrave** checks the
entire file against the reported XY limits, including travel, relative moves and work offsets.
If a target is outside those limits, Mainsail reports its line, axis and coordinate. Adjust the
origin or file placement and retry. Install the matching Klipper fork with laser preflight for
independent enforcement on every physical file start, including queued and direct API jobs.
Check material placement and fixture clearance separately.

### G54 work origin

In **Laser → Toolhead**, home XY and use **Set here** to save the toolhead position or **Edit** to enter
machine coordinates in mm. **Reset** sets both values to zero. None of these actions move the toolhead.
The origin lasts until Klipper or the simulator restarts. The panel requires the fork's `LASER_SET_G54` command.

All four laser samples use `G90`, `G54` and `G92.1` before moving. The saved origin marks the lower-left
corner of the engraving bounds. Try **X40 Y30** to fit every example on the simulated 220 × 220 mm bed.

| Sample | Engraving size | Maximum G54 X | Maximum G54 Y |
| --- | --- | --- | --- |
| `laser-g54.gcode` | 40 × 25 mm | 180 | 195 |
| `laser-outline.gcode` | 100 × 100 mm | 120 | 120 |
| `laser-arrow.gcode` | 120 × 70 mm | 100 | 150 |
| `laser-joins.gcode` | 160 × 100 mm | 60 | 120 |

Select **laser-g54.gcode** to preview a 40 × 25 mm rectangle. With G54 set to X40 Y30, it spans X40–80
and Y30–55. Each laser job starts in machine coordinates. Put `G54` on its own line before the first
absolute XY move to use the saved origin. `G92.1` clears temporary G92 offsets while keeping G54 selected.
The preview and frame use machine coordinates, so the frame never adds the work origin twice.

The simulator supports a subset of Moonraker and G-code. Motion and temperatures are
approximations. All connected tabs share the virtual machine. Refreshing the page preserves its state.
Stop the server with Ctrl+C and restart it to reset settings, job history, and machine state.
The regular `npm run serve` command and production build use the normal connection settings.

## Documentation

Visit [docs.mainsail.xyz](https://docs.mainsail.xyz) to view the full documentation.  
You can find the latest release notes [here](https://github.com/mainsail-crew/mainsail/releases).

## Screenshots

![screenshot-dashboard](https://raw.githubusercontent.com/mainsail-crew/docs/master/assets/img/screenshot.png)
![Features](https://raw.githubusercontent.com/mainsail-crew/docs/master/assets/img/features.png)

## Features

- **Responsive Web Interface:** _Optimized for desktops, tablets and mobile devices_
- **Printer Farm:** _Supports multiple 3D printers_
- **[Localization](https://docs.mainsail.xyz/features/localization):** _Choose between 12 different languages_
- **File Manager:** _Delete, rename and upload your G-Code and config files_
- **File Editor:** _Edit G-Code, config, and markdown files with syntax highlighting in your browser_
- **[Print History](https://docs.mainsail.xyz/features/history):** _See your previous prints and their status_
- **[Statistics](https://docs.mainsail.xyz/features/history):** _View how much time your printer has been in use and the number of jobs that have succeeded or failed_
- **Job Queue:** _Queue multiple jobs and add them directly from your slicer_
- **[Temperature Presets](https://docs.mainsail.xyz/features/presets):** _Manage different temperature presets for easy preheating_
- **[Bed Mesh Visualisation](https://docs.mainsail.xyz/features/bedmesh):** _View your bed using a 3D mesh graph_
- **G-Code Viewer:** _View a 3D render of your print and follow the progress_
- **Multi-Webcam Support:** _View your print from different angles with multiple webcams_
- **Timelapse Integration:** _Automatically record a timelapse of your print using [moonraker-timelapse](https://github.com/mainsail-crew/moonraker-timelapse)_
- **Power Control:** _Control power devices such as relays, TP-Link and Tasmota devices, and more_
- **Powerful Macro-Management:** _Manage your macros on a micro level_
- **[Configurable Dashboard](https://docs.mainsail.xyz/features/dashboard-organisation):** _Create your own personal dashboard_
- **[Theming Support](https://docs.mainsail.xyz/features/theming):** _Customizable user interface including logos, backgrounds, and custom CSS_
- **[Additional Sensors](https://docs.mainsail.xyz/quicktips/additional-sensors):** _Add extra sensors to the temperature graph_
- **Exclude Objects:** _Exclude parts of your print <sup>(not officially supported by Klipper yet)</sup>_

## Help and Support

Do you need help or just want to talk? Join our active community on [Discord](https://discord.gg/skWTwTD)!

Did you find a bug or did you thought of a feature?
Please create an [Issue](https://github.com/mainsail-crew/mainsail/issues) in GitHub and let us know.

## Official Sponsors

<p align='center'>
    <img src="https://raw.githubusercontent.com/mainsail-crew/docs/master/assets/img/logo-bigtreetech.png" alt='Mainsail logo' width="150">
</p>

**BIGTREETECH** is the official mainboard partner of Mainsail. BIGTREETECH is committed to developing innovative and competitive products to better serve the 3D printing community.

## Support Mainsail

Mainsail is primarily developed and maintained by meteyou. To keep the project going he invests his free time, almost
every day. To motivate him (☕🍺😜) there are several ways to support him:

[![patreon](https://img.shields.io/badge/patreon-participate-yellow.svg?style=flat-square)](https://www.patreon.com/meteyou)
[![kofi](https://img.shields.io/badge/buy%20me%20a%20coffee-donate-yellow.svg?style=flat-square)](https://ko-fi.com/mainsail)

## Contributing

Contributions to Mainsail are always welcome!

- 📥 Pull requests and 🌟 Stars are always welcome.
- Read our [contributing guidelines](CONTRIBUTING.md) to get started,
  or find us on [Discord](https://discord.gg/mainsail), we will take the time to guide you.

Looking for a first issue to tackle?

- We tag issues with [![Good First Issue](https://img.shields.io/github/issues/mainsail-crew/mainsail/good%20first%20issue.svg)](https://github.com/mainsail-crew/mainsail/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22) when we think they are well suited for people who are new to the codebase or OSS in general.
- [Talk to us](https://discord.gg/mainsail), we'll find something that suits your skills and learning interest.

## Credit, sources and inspiration

- [Kevin O'Connor](https://github.com/KevinOConnor) for the awesome 3D printer firmware [Klipper](https://github.com/KevinOConnor/klipper)
- [Eric Callahan (arksine)](https://github.com/Arksine) for [Moonraker (Klipper API)](https://github.com/Arksine/moonraker). Without Moonraker, Mainsail would not be possible.
- [lixxbox](https://github.com/lixxbox) for the Mainsail logo & Docs
- [Vue.js](https://vuejs.org/): The Progressive JavaScript Framework
- [Vuetify](https://vuetifyjs.com/): Material Design Component Framework for Vue.js

Massive thanks to the whole [Voron Design](http://vorondesign.com/) community. Without them such a project would not be
possible.

[Full Credits & License information](https://docs.mainsail.xyz/credits)
