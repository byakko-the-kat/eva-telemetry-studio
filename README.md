<p align="center">
  <img src="docs/banner.svg" alt="EVA Telemetry Studio" width="100%" />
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

https://github.com/user-attachments/assets/47e8bfc9-ea8f-4e18-acea-c220d887256b

---

## Quick Start

Install **Node.js 20+** and **FFmpeg** (`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`):

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

Open **http://127.0.0.1:4000** — Studio boots straight into a built-in **TOKYO-3 Synthetic Track Demo**, then click **`+ Import`** to load your local video & telemetry with zero file uploads.

---

## Core Systems

| System | What It Does |
| :--- | :--- |
| **Jerk Spring-Damper Physics** | Deterministic 2nd-order underdamped spring-damper + instantaneous Jerk (`ΔG/Δt`) drives 3-layer cockpit parallax — real helmet-strap brake bite and chicane rebound, never flat 2D stickers. |
| **Trail-Braking G-Radar & Grip Halo** | Auto-calibrates your session's 99th-percentile tire limit; draws a 2s **Red (Brake) → Amber (Transition) → Cyan (Throttle)** arc and elastically bulges the glowing outer ring toward peak load. |
| **`SYNC %` Overdrive (>100%)** | Blends engine output with live tire grip saturation — cruising sits around ~75%, while pushing your tires to 100% grip spikes `SYNC` past `100%` with a white-hot EVA overdrive flash. |
| **Curved Visor & 3D Gyro Map** | Concave helmet-visor projection + radial optical CA matched 1:1 between WebGL and FFmpeg; 3D hologram track tilts dynamically with pitch/roll G-forces across 46 built-in circuits (+ 1-click S/F gate). |
| **Works With Any Car** | Auto-clusters `RPM / Speed` peaks to learn gearbox ratios and redline for any vehicle (5MT–10AT or EV). Degrades cleanly on GPS-only sessions without OBD. |
| **Combat FX & PB Outro Card** | Full-throttle speed streaks, hard-braking crimson tunnel, apex centrifugal arc, upshift/downshift pulses, 4s S/F lap freeze + `NEW RECORD` laser, and 3.2s MAGI PB Session Report outro. |
| **Multi-Threaded Skia Export** | Node `worker_threads` + `@napi-rs/canvas` (Rust/Skia) + zero-copy `SharedArrayBuffer` piped into FFmpeg (`VideoToolbox` on macOS, `libx264`/`libx265` on Windows & Linux) — 5 themes & 5 languages built in. |

---

## Studio Interface

<p align="center">
  <img src="docs/studio-en.jpg" alt="EVA Telemetry Studio — Live WebGL Preview & MAGI Command Console (English)" width="100%" />
</p>

---

<details>
<summary><strong>Camera & Telemetry Sync (GoPro / DJI / Insta360 / Dragy / RaceChrono)</strong></summary>

<br />

| Source | Auto-Sync Method | Notes |
| :--- | :--- | :--- |
| **GoPro Hero 11 / 12 / 13** | Embedded `gpmd` `GPS9` UTC | Millisecond-accurate auto-sync out of the box |
| **GoPro Hero 5–10** | Embedded `gpmd` `GPSU` UTC | Automatic UTC alignment |
| **DJI / Insta360 / iPhone / Dashcam** | Container `creation_time` + Offset | Coarse second offset + `±2.0s` fine slider & `±10ms`/`±50ms` nudges |

**Telemetry files:** Dragy Lap (`.vbo`), RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo` with `[laptiming]`), and RaceChrono v3 (`.csv`).

</details>

<details>
<summary><strong>CLI Batch Export & Custom JSON Themes</strong></summary>

<br />

```bash
# Export Best Lap with EVA-00 KAI curved visor
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# Export a custom slice (seconds) with EVA-01 at 30fps
node scripts/cli-export.js --start 245 --end 265 --fps 30 --theme eva01-awakened --out EVA01_Clip.mp4
```

Drop any `.theme.json` into `themes/` (or click **Import JSON** in Studio) — schema in [`THEME_SPEC.md`](./THEME_SPEC.md).

</details>

<details>
<summary><strong>Fonts, Credits, Roadmap & License</strong></summary>

<br />

- **Fonts:** Uses `FOT-Matisse Pro` when installed locally (no commercial fonts bundled). Free open-source alternative: [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho).
- **Inspiration:** Evangelion Entry-Plug / NERV / MAGI tactical UI and [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD).
- **Roadmap:** Side-by-side dual-lap video comparison synced by track distance (`lapDistM`), optional synthesized EVA cockpit micro-SFX mix (`v2`), and community circuit PRs in [`lib/tracks-db.js`](./lib/tracks-db.js).
- **Disclaimer:** Independent, non-commercial fan-made motorsport telemetry tribute; not affiliated with khara, Inc. or *Neon Genesis Evangelion*.
- **License:** [MIT](./LICENSE).

</details>
