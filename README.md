# EVA Telemetry Studio

A local, browser-driven, hardware-accelerated telemetry HUD studio and video renderer built for **GoPro Hero 13 (`.MP4` with `GPS9`) + Dragy Lap (`.vbo` with OBD)** track day footage.

Inspired by **Evangelion Entry Plug / NERV / MAGI** tactical displays and [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD).

## Features

- **Automatic Millisecond GPS Sync:** Reads embedded GoPro Hero 12/13 `GPS9` UTC timestamps (`gpmd` stream) and aligns 20Hz Dragy VBO telemetry automatically, with `±10ms` / `±50ms` manual fine-tuning in the studio.
- **Borderless Floating Mech-Cockpit HUD:** Elements project cleanly onto the cockpit footage with crisp readability halos (optional soft vignette or hex-panel backdrops available).
- **First-Person G-Force Cockpit Inertia & 3-Layer Depth Parallax:** Lateral cornering G, braking lunge/zoom, acceleration pullback, and high-RPM micro-vibration drive deterministic multi-layer parallax across the optical reticle, tactical map/MAGI layer, and primary instrument cluster.
- **Pluggable Theme System (`themes/`):** Ships with 5 presets (`EVA-00 KAI`, `EVA-01 TEST TYPE`, `EVA-02 PRODUCTION`, `NERV TACTICAL`, and `PRO GT TELEMETRY`). Drop a `.theme.json` into `themes/` or import via the UI—see [`THEME_SPEC.md`](./THEME_SPEC.md) for the full agent-friendly theme contract.
- **Smart Derived Telemetry Channels:** Normalizes OBD throttle position to `0–100%`, derives live gear from RPM/velocity ratios, computes smoothed lateral/longitudinal G-forces and braking intensity, detects laps & real-time Best Lap delta by track distance.
- **Decoupled Multi-Threaded Render Queue:** The browser is purely a lightweight real-time editor. Clicking **Add to Render Queue** sends an immutable ~2 KB JSON job spec to `POST /api/jobs` and returns immediately—you can keep editing or close the tab completely while a Node `worker_threads` pool running `@napi-rs/canvas` (Rust/Skia) renders 1080p60 RGBA frames in parallel and streams zero-copy straight into `ffmpeg` (`h264_videotoolbox` / `hevc_videotoolbox`) with live Server-Sent Events (SSE) progress.
- **Shared Core Renderer (`shared/`):** Both the browser preview and the backend Skia worker pool import the exact same `shared/hud-renderer.js` and `shared/telemetry-engine.js`, guaranteeing pixel parity without needing a headless browser.

## Quick Start

### Prerequisites
- macOS with Node.js 20+ (`node -v`), `ffmpeg` / `ffprobe` (`brew install ffmpeg`), and Google Chrome (for CLI headless export).
- Optional: `FOT-Matisse Pro` and `DIN Condensed` fonts installed locally for authentic Evangelion typography (falls back gracefully to `Songti TC` / `Hiragino Mincho ProN`).

### Run the Studio
```bash
npm install
npm start
```
Open **http://127.0.0.1:4000** in your browser. Place any session folder containing both a `.MP4` and `.vbo` file inside the parent workspace (or a `sessions/` folder inside this repo), and it will appear automatically in the project selector.

### CLI Headless Export
```bash
# Export Best Lap with default EVA-00 KAI floating HUD
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# Export a custom time slice (in seconds) using EVA-01 theme
node scripts/cli-export.js --start 245 --end 265 --theme eva01-awakened --out EVA01_Clip.mp4
```

## Roadmap
- [ ] Phase 2: Side-by-side dual-lap video comparison synced by normalized track distance (`lapDistM`) with live time-delta overlay.
- [ ] Drag-and-drop local file ingestion directly in the browser.
