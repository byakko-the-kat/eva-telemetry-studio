# EVA Telemetry Studio

**Turn your track day onboard footage into an Evangelion Entry-Plug cockpit HUD.**

A local, browser-driven, hardware-accelerated telemetry HUD studio and multi-threaded video exporter for **GoPro / DJI / Insta360 / Dashcam footage** paired with **Dragy Lap (`.vbo`)**, **VBOX (`.vbo`)**, or **RaceChrono (`.csv`)** telemetry.

Inspired by **Evangelion Entry Plug / NERV / MAGI** tactical displays and [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD).

<p align="center">
  <img src="docs/hero-cockpit.jpg" alt="EVA-00 Kai Curved Helmet-Visor Cockpit HUD" width="100%" />
</p>

<p align="center">
  <img src="docs/hard-braking.jpg" alt="Hard Braking Combat FX & Emergency Overheat Banner" width="49%" />
  <img src="docs/magi-outro.jpg" alt="PB MAGI Session Report Outro Card" width="49%" />
</p>

---

## Highlights

- **Concave Helmet-Visor Projection & Radial Optical Chromatic Aberration:** Real wraparound curved-canopy optics matched 1:1 between live WebGL preview and FFmpeg export.
- **First-Person G-Force Cockpit Inertia:** Lateral cornering G, braking lunge/zoom, acceleration pullback, and high-RPM chassis micro-vibration drive 3-layer depth parallax across the optical reticle, MAGI/Map plane, and primary instrument bay.
- **True 3D Perspective Hologram Track Map:** Auto-generated from GPS coordinates for **any circuit on Earth**, complete with speed/braking thermal coloring, a 4-second glowing comet trail, and a vertical beacon laser.
- **45+ Built-in Global Circuits + 1-Click Custom S/F Gate:** Ships with 45+ circuits across North America, Japan, Europe, and Asia-Pacific, reads `[laptiming]` from VBOX files automatically, and lets you mark any point on track as your Start/Finish gate in one click.
- **Vehicle-Agnostic Auto Gear & Redline Discovery:** Automatically clusters `RPM / Speed` peaks from your session to learn the exact gear ratios of **any car** (5MT, 6MT, 7PDK, 8DCT, 10AT, any tire diameter) and adapts default redline RPM automatically. Works gracefully even on GPS-only sessions without OBD.
- **Instant Zero-Footage Demo Mode:** Run `npm start` and immediately test the full HUD, curved visor, G-sway, themes, and MAGI Outro Card on a built-in synthetic 20Hz track session before importing your own footage.
- **Combat & Lap FX:** Smoothly faded Full-Throttle radial speed lines, Hard-Braking crimson tunnel & scrolling hazard rims, High-G Apex centrifugal arc + Peak-G ghost reticle, Upshift shockwave / Downshift rev-match pulse, 4-second Start/Finish lap freeze + `NEW RECORD` laser sweep, chronological Dragy-style Lap History pills, and a 3.2-second **PB MAGI Session Report** outro card.
- **Decoupled Multi-Threaded Render Queue (No Browser Required for Export):** Clicking **Add to Render Queue** dispatches an immutable ~2 KB JSON job to a multi-threaded Node `worker_threads` pool running `@napi-rs/canvas` (Rust/Skia) with a zero-copy `SharedArrayBuffer` ring buffer piping premultiplied RGBA frames straight into `ffmpeg` (`VideoToolbox` hardware decode/encode on macOS, automatic `libx264`/`libx265` fallback on Linux & Windows).
- **Metric & Imperial Units + Camera Mount Presets:** Switch `KM/H` ↔ `MPH` and `°C` ↔ `°F` live; pick `Helmet`, `Headrest`, or `Windshield` mount presets with fine-tune scale & margin sliders.
- **Pluggable JSON Themes (`themes/`):** Ships with 5 curated themes (`EVA-00 KAI`, `EVA-01 AWAKENED`, `EVA-02 PRODUCTION`, `NERV TACTICAL`, and `PRO GT TELEMETRY`). Drop any `.theme.json` into `themes/` or import via the UI — see [`THEME_SPEC.md`](./THEME_SPEC.md).

---

## Quick Start

### Prerequisites
- **Node.js 20+** (`node -v`)
- **FFmpeg & FFprobe** on your `PATH`:
  - macOS: `brew install ffmpeg`
  - Ubuntu/Debian: `sudo apt install ffmpeg`
  - Windows: `winget install Gyan.FFmpeg`
- **No Chrome / headless browser needed!** Rendering runs natively via `@napi-rs/canvas` (Skia) + `ffmpeg`.

### Install & Launch
```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```
Open **http://127.0.0.1:4000** in your browser.

- **Try immediately without footage:** If no local `.MP4` + `.vbo`/`.csv` files are found, Studio launches directly into the built-in **TOKYO-3 Synthetic Track Demo**.
- **Load your own track session:** Click **`+ 匯入` (Import)** in the top bar (one-click folder picker on macOS, or paste local file paths on Linux/Windows — zero gigabyte file uploads!). You can also drop session folders into `sessions/`.

---

## Camera & Telemetry Sync

| Camera / Source | Automatic Sync Method | Notes |
| --- | --- | --- |
| **GoPro Hero 11 / 12 / 13** | Embedded `gpmd` `GPS9` UTC | Millisecond-accurate auto-sync out of the box |
| **Older GoPro (Hero 5–10)** | Embedded `gpmd` `GPSU` UTC | Automatic UTC alignment |
| **DJI Osmo Action / Insta360 / iPhone / Dashcam** | MP4 `creation_time` coarse UTC + Manual Offset | Use the **Coarse Offset (sec)** field + `±2.0s` fine slider & `±10ms`/`±50ms` nudge buttons |

**Supported Telemetry Formats:**
- **Dragy Lap** (`.vbo` with 20Hz GPS + optional OBD RPM/Throttle/Coolant/Intake/Load)
- **RaceLogic VBOX / Harry's LapTimer / TrackAddict** (`.vbo`, including `[laptiming]` Start gate)
- **RaceChrono v3** (`.csv`, auto-detecting `m/s`, `km/h`, or `mph` units)

---

## Fonts (Authentic EVA Typography)

EVA Telemetry Studio uses `FOT-Matisse Pro` when installed on your system, and **does not bundle any commercial font files**.

If you do not own `FOT-Matisse Pro`, install the free open-source equivalent [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho) (or **Noto Serif TC**), or rely on built-in macOS `Songti TC` / `Hiragino Mincho ProN` fallback — the HUD automatically picks up installed system fonts cleanly.

---

## CLI Batch Export

You can also render clips directly from the terminal without opening the browser:

```bash
# Export your Best Lap with EVA-00 KAI curved-visor HUD
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# Export a custom slice (seconds) using EVA-01 theme at 30fps
node scripts/cli-export.js --start 245 --end 265 --fps 30 --theme eva01-awakened --out EVA01_Clip.mp4
```

---

## Creating Custom Themes (Agent-Friendly)

Every visual parameter — palette, typography, G-sway physics, parallax depths, and HUD copy — is defined in a standalone JSON file inside `themes/`. See [`THEME_SPEC.md`](./THEME_SPEC.md) for the complete schema so you (or your AI coding agent) can create and import new themes in seconds.

---

## Roadmap

- [x] 5-language Studio UI (`繁體中文`, `简体中文`, `English`, `日本語`, `한국어`) + authentic Anime Japanese/English HUD overlay script toggle
- [ ] Side-by-side dual-lap video comparison synced by normalized track distance (`lapDistM`) with live delta overlay
- [ ] Community track database PRs (`lib/tracks-db.js`)

---

## Disclaimer & License

This is an independent, non-commercial, fan-made motorsport telemetry tribute project and is not affiliated with, endorsed by, or associated with khara, Inc., Gainax, or *Neon Genesis Evangelion*.

Released under the [MIT License](./LICENSE).
