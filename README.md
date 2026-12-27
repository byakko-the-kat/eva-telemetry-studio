<p align="center">
  <img src="docs/banner-en.jpg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <strong>English</strong> &nbsp;|&nbsp;
  <a href="docs/README.zh-Hans.md">简体中文</a> &nbsp;|&nbsp;
  <a href="docs/README.zh-Hant.md">繁體中文</a> &nbsp;|&nbsp;
  <a href="docs/README.ja.md">日本語</a> &nbsp;|&nbsp;
  <a href="docs/README.ko.md">한국어</a>
</p>

<p align="center">
  Turn track-day onboard footage into a <strong>G-force reactive Evangelion Entry-Plug cockpit HUD</strong>.<br />
  Live 60fps WebGL visor preview · Native multi-threaded Skia + FFmpeg export · Zero headless browser bloat.
</p>

<p align="center">
  <code>10 Built-in Themes</code> &nbsp;·&nbsp;
  <code>16:9 &amp; 9:16 Reels</code> &nbsp;·&nbsp;
  <code>LHD / RHD</code> &nbsp;·&nbsp;
  <code>Standalone GoPro GPS+IMU</code> &nbsp;·&nbsp;
  <code>76 Circuits</code>
</p>

https://github.com/user-attachments/assets/ef7fd208-c2b2-4140-90df-648074ba8ec4

---

## Download (Zero Setup — Recommended)

No **Node.js** or **FFmpeg** installation required — everything is bundled inside!

> **[Download Latest Release (Windows & macOS)](https://github.com/byakko-the-kat/eva-telemetry-studio/releases/latest)**

| Platform | Package | How to Run |
| :--- | :--- | :--- |
| **Windows 10 / 11 (x64)** | `EVA-Telemetry-Studio-v*-Windows-x64.zip` | Extract the full ZIP → double-click **`EVA Telemetry Studio.exe`** *(SmartScreen first launch: **More info → Run anyway**)* |
| **macOS Apple Silicon (M1–M4)** | `EVA-Telemetry-Studio-v*-macOS-AppleSilicon.dmg` | Drag **`EVA Telemetry Studio.app`** into **Applications** → open *(macOS 15+ first launch: **System Settings → Privacy & Security → Open Anyway**)* |
| **macOS Intel (x64)** | `EVA-Telemetry-Studio-v*-macOS-Intel.dmg` | Same as above |

Exported videos are saved automatically to **`Videos\EVA Telemetry Studio`** (Windows) or **`~/Movies/EVA Telemetry Studio`** (macOS). Studio boots straight into a built-in **3D NERV Simulator Demo**, then click **`+ Import`** to load your footage (standalone GoPro `.MP4` works with zero external telemetry file!).

<details>
<summary><strong>Run from Source (Developers / Linux)</strong></summary>

Install **Node.js 20+** and **FFmpeg** (`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`):

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

Open **http://127.0.0.1:4000** — or double-click **`Start EVA Studio.command`** (macOS) / **`Start EVA Studio.bat`** (Windows).

</details>

---

## Studio Interface

<p align="center">
  <img src="docs/studio-en.jpg" alt="EVA Telemetry Studio — Live WebGL Preview & MAGI Command Console (English)" width="100%" />
</p>

<details>
<summary><strong>Gallery: All 10 Built-in HUD Themes (click to expand)</strong></summary>

<br />

Every preset ships with its own color system, typography, RPM bar geometry, gear indicator silhouette, and daylight-safe contrast plates — switch live in 1 click or author your own JSON preset via [`THEME_SPEC.md`](./THEME_SPEC.md).

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/themes/eva00-kai.jpg" alt="EVA-00 KAI Theme" width="100%" /><br />
      <strong>EVA-00 KAI · 零號機・改</strong> &nbsp;<code>eva00-kai</code><br />
      <sub>Signature Unit-00 ice-cyan &amp; cobalt Entry-Plug HUD with octagonal MAGI vitals and full NERV combat FX.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/themes/eva01-awakened.jpg" alt="EVA-01 Test Type Theme" width="100%" /><br />
      <strong>EVA-01 TEST TYPE · 初號機・覺醒</strong> &nbsp;<code>eva01-awakened</code><br />
      <sub>High-voltage neon chartreuse &amp; Unit-01 violet cockpit display tuned for aggressive night and track clips.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/themes/eva02-beast.jpg" alt="EVA-02 Production Theme" width="100%" /><br />
      <strong>EVA-02 PRODUCTION · 貳號機・突擊</strong> &nbsp;<code>eva02-beast</code><br />
      <sub>Assault scarlet &amp; amber combat telemetry with high-contrast redline warnings and battle-ready chrome.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/themes/eva08-mari.jpg" alt="EVA-08β Mari Theme" width="100%" /><br />
      <strong>EVA-08β MARI · 捌號機・狙擊</strong> &nbsp;<code>eva08-mari</code><br />
      <sub>Acid cerise magenta &amp; mint-cyan sniper optics featuring <strong>converging Twin-Blade RPM</strong> and a circular reticle gear ring.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/themes/nerv-tactical.jpg" alt="NERV Tactical Amber Theme" width="100%" /><br />
      <strong>NERV TACTICAL · NERV 經典琥珀</strong> &nbsp;<code>nerv-tactical</code><br />
      <sub>Classic TV-series NERV command-center amber &amp; crimson telemetry inspired by GeoFront tactical monitors.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/themes/seele-monolith.jpg" alt="SEELE Sound Only Theme" width="100%" /><br />
      <strong>SEELE // SOUND ONLY · 黑曜石碑</strong> &nbsp;<code>seele-monolith</code><br />
      <sub>Brutalist obsidian monolith pillars, ritual brass rules, CRT tach ticks &amp; surgical crimson alert drama.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/themes/wille-wunder.jpg" alt="WILLE AAA Wunder Daylight Theme" width="100%" /><br />
      <strong>WILLE // AAA WUNDER · 白晝艦橋 (DAY)</strong> &nbsp;<code>wille-wunder</code><br />
      <sub>Rebuild 3.0+1.0 optical-white &amp; cobalt bridge plates with Acid Volt Yellow stencil gear block for maximum bright-sun clarity.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/themes/n-performance.jpg" alt="Hyundai N Track Mode Theme" width="100%" /><br />
      <strong>HYUNDAI N // TRACK MODE</strong> &nbsp;<code>n-performance</code><br />
      <sub>Performance Blue &amp; Active Red factory TCR broadcast aesthetic with angled slash-plate gear box and chevron RPM.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/themes/jdm-90s-vfd.jpg" alt="90s JDM VFD Cluster Theme" width="100%" /><br />
      <strong>90s JDM // VFD CLUSTER · 復古螢光</strong> &nbsp;<code>jdm-90s-vfd</code><br />
      <sub>AE86 / S2000 smoked vacuum-fluorescent display with emerald-to-amber-to-coral CRT ticks and subtle scanlines.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/themes/track-clean.jpg" alt="Pro GT Telemetry Clean Theme" width="100%" /><br />
      <strong>PRO GT TELEMETRY · 賽道極簡</strong> &nbsp;<code>track-clean</code><br />
      <sub>Zero-distraction monochrome &amp; cyan motorsport telemetry cards built for clean lap analysis and coaching.</sub>
    </td>
  </tr>
</table>

</details>

---

## Core Systems

| System | What It Does |
| :--- | :--- |
| **Jerk Spring-Damper Physics** | Deterministic 2nd-order underdamped spring-damper + instantaneous Jerk (`ΔG/Δt`) drives 3-layer cockpit parallax — real helmet-strap brake bite and chicane rebound, never flat 2D stickers. |
| **Trail-Braking G-Radar & Grip Halo** | Auto-calibrates your session's 99th-percentile tire limit; draws a 2s **Red (Brake) → Amber (Transition) → Cyan (Throttle)** arc and elastically bulges the glowing outer ring toward peak load. |
| **`SYNC %` Overdrive (>100%)** | Blends engine output with live tire grip saturation — cruising sits around ~75%, while pushing your tires to 100% grip spikes `SYNC` past `100%` with a white-hot EVA overdrive flash. |
| **Curved Visor & 3D Gyro Map** | Concave helmet-visor projection + radial optical CA matched 1:1 between WebGL and FFmpeg; 3D hologram track tilts dynamically with pitch/roll G-forces across 76 built-in circuits (incl. 19 Greater China tracks + 1-click S/F gate). |
| **NERV Tactical Timeline** | Scrubber with per-lap segments, F1-purple PB indicator, speed-terrain sparkline, auto-clustered brake/apex/overheat pins, hover telemetry readout, and magnetic draggable `IN / OUT` handles. |
| **Works With Any Car** | Auto-clusters `RPM / Speed` peaks to learn gearbox ratios and redline for any vehicle (5MT–10AT or EV). Degrades cleanly on GPS-only sessions without OBD. |
| **Combat FX & 3D Purple PB Laser** | Full-throttle speed streaks, hard-braking crimson tunnel, apex centrifugal arc, upshift/downshift pulses, and 4s S/F lap freeze with flashing F1-purple 7-seg digits + 3D spatial laser burst emitted from the timing module. |
| **LHD / RHD &amp; 9:16 Reels Layouts** | 1-click **LHD / RHD** flip plus per-module Left / Center / Right placement for 16:9 (clears right-hand steering wheels cleanly), plus dedicated `1080×1920` vertical layouts across all 10 themes for Reels, Shorts &amp; TikTok. |
| **Standalone GoPro GPMF Mode** | Drop in a standalone GoPro Hero 5–13 `.MP4` with **no external telemetry file** — extracts embedded `GPS9`/`GPS5` + 200Hz `ACCL` IMU and auto-calibrates mount orientation via 3-axis ridge regression (`0.00s` sync!). |
| **Multi-Threaded Skia Export** | Node `worker_threads` + `@napi-rs/canvas` (Rust/Skia) + `SharedArrayBuffer` parallel LUT Visor+CA warper piped into FFmpeg with **automatic GPU acceleration & fallback** (macOS VideoToolbox, Windows NVENC / AMD AMF / Intel QSV, Linux NVENC / VA-API, CPU fallback) + batch per-lap queue. |

---

<details>
<summary><strong>Camera &amp; Telemetry Sync (Standalone GoPro / DJI / Insta360 / Dragy / RaceChrono / AiM / GPX)</strong></summary>

<br />

| Source | Auto-Sync Method | Notes |
| :--- | :--- | :--- |
| **GoPro Hero 5–13 (Standalone, No Logger!)** | Built-in `gpmd` `GPS9`/`GPS5` + `ACCL` IMU | Leave Telemetry blank! Auto-calibrates camera mount orientation via 3-axis regression (`0.00s` sync) |
| **GoPro Hero 11 / 12 / 13 + External Logger** | Embedded `gpmd` `GPS9` UTC | Millisecond-accurate auto-sync with OBD/Dragy/RaceChrono |
| **GoPro Hero 5–10 + External Logger** | Embedded `gpmd` `GPSU` UTC | Automatic UTC alignment |
| **DJI / Insta360 / iPhone / Dashcam** | Container `creation_time` + Offset | Coarse second offset + `±2.0s` fine slider &amp; `±10ms`/`±50ms` nudges |

**Telemetry files:** Dragy Lap (`.vbo`), RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo` with `[laptiming]`), RaceChrono v3 (`.csv`), AiM Race Studio / Solo / MyChron (`.csv`), RaceBox / TrackAddict / Generic (`.csv`), and GPX 1.0/1.1 (`.gpx`).

</details>

<details>
<summary><strong>CLI Batch Export &amp; Custom JSON Themes</strong></summary>

<br />

```bash
# Export Best Lap with EVA-00 KAI curved visor
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# Export 9:16 Vertical Reels directly from a standalone GoPro MP4 (zero external telemetry!)
node scripts/cli-export.js --mp4 /path/to/GX010034.MP4 --best-lap --aspect 9:16 --theme eva00-kai --out Reels_GoPro.mp4
```

Drop any `.theme.json` into `themes/` (or click **Import JSON** in Studio) — full schema & structural chrome options in [`THEME_SPEC.md`](./THEME_SPEC.md).

</details>

<details>
<summary><strong>Fonts, Credits, Roadmap &amp; License</strong></summary>

<br />

- **Fonts:** Uses `FOT-Matisse Pro` when installed locally (no commercial fonts bundled). Free open-source alternative: [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho).
- **Inspiration:** Evangelion Entry-Plug / NERV / MAGI tactical UI and [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD).
- **Roadmap:** Side-by-side dual-lap video comparison synced by track distance (`lapDistM`), optional synthesized EVA cockpit micro-SFX mix (`v2`), and community circuit PRs in [`lib/tracks-db.js`](./lib/tracks-db.js).
- **Disclaimer:** Independent, non-commercial fan-made motorsport telemetry tribute; not affiliated with khara, Inc. or *Neon Genesis Evangelion*.
- **License:** [MIT](./LICENSE).

</details>
