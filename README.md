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
  Turn track-day onboard footage into a curved-visor <strong>Evangelion Entry-Plug</strong> cockpit HUD.<br />
  Live 60fps WebGL preview. Native multi-threaded Skia + FFmpeg export. Zero browser headless bloat.
</p>

<p align="center">
  <img src="docs/hero-cockpit.jpg" alt="EVA-00 Kai Curved Helmet-Visor Cockpit HUD" width="100%" />
</p>

<p align="center">
  <img src="docs/hard-braking.jpg" alt="Hard Braking Combat FX & Overheat Emergency" width="49.4%" />
  <img src="docs/magi-outro.jpg" alt="PB MAGI Session Report Outro Card" width="49.4%" />
</p>

---

## Quick Start

Install **Node.js 20+** and **FFmpeg** (`brew install ffmpeg` / `winget install Gyan.FFmpeg` / `sudo apt install ffmpeg`), then:

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

Open **http://127.0.0.1:4000** — Studio opens straight into a built-in **TOKYO-3 Synthetic Track Demo** so you can test the HUD immediately, then click **`+ Import`** to load your own footage with zero file uploads.

---

## What Makes It Different

| System | What It Does |
| :--- | :--- |
| **Concave Visor & Optical CA** | Wraparound curved-canopy lens warp + radial chromatic aberration matched 1:1 between live WebGL and FFmpeg export. |
| **G-Force Cockpit Inertia** | Cornering G, braking lunge, acceleration pullback, and RPM micro-vibration drive 3-layer depth parallax across every element. |
| **3D Hologram Track Map** | Auto-generated from GPS for any circuit on Earth, with thermal speed coloring, 4s comet trail, 46 built-in circuits, and 1-click custom S/F gate. |
| **Works With Any Car** | Auto-clusters `RPM / Speed` peaks to learn your gearbox ratios and redline automatically. Degrades cleanly on GPS-only sessions without OBD. |
| **Combat & Lap FX** | Full-throttle speed lines, hard-braking crimson tunnel, apex G-arc, upshift/downshift pulses, 4s lap freeze + `NEW RECORD` laser, and 3.2s MAGI PB outro card. |
| **Fast Background Queue** | Node `worker_threads` + `@napi-rs/canvas` (Rust/Skia) + zero-copy `SharedArrayBuffer` piped into FFmpeg (`VideoToolbox` on macOS, `libx264`/`libx265` on Windows & Linux). |
| **5 Themes & 5 Languages** | Ships with `EVA-00 KAI`, `EVA-01`, `EVA-02`, `NERV TACTICAL`, and `PRO GT`. Live `KM/H ↔ MPH`, `°C ↔ °F`, and authentic JP/CN HUD overlay script switch. |

---

<details>
<summary><strong>Camera & Telemetry Compatibility</strong></summary>

<br />

| Source | Sync Method | Notes |
| :--- | :--- | :--- |
| **GoPro Hero 11 / 12 / 13** | Embedded `gpmd` `GPS9` UTC | Millisecond-accurate auto-sync out of the box |
| **GoPro Hero 5–10** | Embedded `gpmd` `GPSU` UTC | Automatic UTC alignment |
| **DJI / Insta360 / iPhone / Dashcam** | Container `creation_time` + Offset | Coarse second offset + `±2.0s` fine slider & `±10ms`/`±50ms` nudges |

**Telemetry files:** Dragy Lap (`.vbo`), RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo` with `[laptiming]`), and RaceChrono v3 (`.csv`).

</details>

<details>
<summary><strong>CLI Batch Export & Custom Themes</strong></summary>

<br />

Render straight from the terminal without opening a browser:

```bash
# Export Best Lap with EVA-00 KAI curved visor
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# Export a custom slice (seconds) with EVA-01 at 30fps
node scripts/cli-export.js --start 245 --end 265 --fps 30 --theme eva01-awakened --out EVA01_Clip.mp4
```

Drop any `.theme.json` into `themes/` (or click **Import JSON** in the Studio UI) to add your own theme — full schema in [`THEME_SPEC.md`](./THEME_SPEC.md).

</details>

<details>
<summary><strong>Fonts, Credits, Roadmap & License</strong></summary>

<br />

- **Fonts:** Uses `FOT-Matisse Pro` if installed locally (no commercial fonts bundled). Free open-source alternative: [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho) or system CJK serif fallbacks.
- **Inspiration:** Evangelion Entry-Plug / NERV / MAGI displays and [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD).
- **Roadmap:** Side-by-side dual-lap comparison synced by track distance (`lapDistM`), plus community circuit PRs in [`lib/tracks-db.js`](./lib/tracks-db.js).
- **Disclaimer:** Independent, non-commercial fan-made motorsport telemetry tribute; not affiliated with khara, Inc. or *Neon Genesis Evangelion*.
- **License:** [MIT](./LICENSE).

</details>
