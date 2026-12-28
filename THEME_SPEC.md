# Theme Authoring Guide (`THEME_SPEC.md`)

`eva-telemetry-studio` uses a pluggable, zero-boilerplate theme system so you—or any AI coding agent—can design, drop in, or import new HUD themes without touching the core renderer.

## Ways to Add a Theme

1. **Drop a JSON file into `themes/`**: Save any `<your-id>.theme.json` file inside `themes/`. Refresh the browser—`/api/themes` auto-discovers it immediately.
2. **Import directly in the Studio UI**: Click **Import JSON / 匯入 JSON** in the Style tab to load and persist a `.theme.json` file into `themes/`.
3. **Export & remix**: Click **Export / 匯出** to download the active theme JSON as a starting template.

---

## Theme JSON Schema

Every field except `id` and `name` is optional and merges cleanly over the default `eva00-kai` base theme.

```json
{
  "id": "my-custom-theme",
  "name": "My Custom Theme Display Name",
  "description": "Short summary of visual style and target aesthetic.",
  "author": "Your Handle",
  "version": "1.0.0",
  "unitNumber": "00",
  "defaultPilotLabel": "UNIT-00 // PILOT",
  "palette": {
    "primary": "#68DCFF",
    "primaryBright": "#E2F8FF",
    "secondary": "#1D74FF",
    "accentWarm": "#FF981A",
    "accentYellow": "#FFE14D",
    "danger": "#FF242E",
    "magiOk": "#3EE896",
    "magiWarn": "#FFA41B",
    "throttle": "#4EE6FF",
    "brake": "#FF2A36",
    "panelBg": "rgba(4, 11, 22, 0.72)",
    "panelBorder": "rgba(104, 220, 255, 0.50)",
    "hexStroke": "rgba(104, 220, 255, 0.11)",
    "unlitSeg": "rgba(104, 220, 255, 0.16)",
    "textDim": "rgba(210, 240, 255, 0.82)",
    "nervColor": "#E62328",
    "badgeBg": "rgba(16, 73, 184, 0.85)",
    "reticle": "rgba(104, 220, 255, 0.34)"
  },
  "typography": {
    "kanjiFont": "\"FOT-Matisse Pro\", \"Songti TC\", serif",
    "numericFont": "\"DIN Condensed\", \"Barlow Condensed\", sans-serif",
    "monoFont": "\"DIN Alternate\", \"SF Mono\", monospace",
    "gearFont": null,
    "labelFont": null,
    "kanjiScaleX": 0.85
  },
  "chrome": {
    "backdrop": "none",
    "showNervMark": true,
    "showReticle": true,
    "showSync": true,
    "combatFx": true,
    "glowStrength": 1.0,
    "floatingScrim": true,
    "depthGhostAlpha": 0.14,
    "rpmBarStyle": "segments",
    "rpmBaseColor": null,
    "gearStyle": "halo-box",
    "magiShape": "octagon",
    "reticleStyle": "arcs",
    "scanlineAlpha": 0.0,
    "plateTheme": "dark",
    "verticalLayout": "entry-plug",
    "hazardColors": ["#110202", "#FF1E26", "#FFFFFF", "#FFDD44"]
  },
  "motion": {
    "gSwayEnabled": true,
    "swayX": 50,
    "swayY": 38,
    "rollDeg": 3.4,
    "zoomScale": 0.058,
    "vibrationPx": 3.0,
    "parallax": {
      "reticle": 0.45,
      "mid": 1.0,
      "near": 1.65
    }
  },
  "copy": {
    "magiHeader": "MAGI SYSTEM // 機體狀態監控",
    "magiNodes": ["MELCHIOR·1", "BALTHASAR·2", "CASPER·3"],
    "gearTitleEn": "CURRENT GEAR",
    "gearTitleZh": "主變速器",
    "gearUnitTag": "變速機 UNIT-00",
    "mapPrefix": "TACTICAL MAP",
    "statusStandby": ["STANDBY MODE", "出擊待命"],
    "statusNormal": ["SYNCHRONIZATION ACTIVE", "同期作戰中"],
    "statusFullThrottle": ["FULL THROTTLE", "全力全開"],
    "statusHardBraking": ["HARD BRAKING", "緊急制動"],
    "statusOverRev": ["OVER REV", "回轉數超過"],
    "emergencyTitle": "非常事態",
    "emergencySub": "冷卻液溫度異常 OVERHEAT",
    "emergencyKicker": "MAGI WARNING // EMERGENCY",
    "verdictCaution": null,
    "verdictWarn": null,
    "verdictOk": null
  }
}
```

### Key Field Notes
- `chrome.backdrop`:
  - `"none"` *(default)* — Pure floating HUD directly over cockpit video with adaptive readability scrims and crisp dark halos.
  - `"vignette"` — Subtle feathered dark radial shadow behind clusters for extra bright outdoor footage.
  - `"glass"` — Clean translucent chamfered glass panels without hexagonal honeycomb texture.
  - `"hex"` — Translucent chamfered dark panels with hexagonal honeycomb grid texture.
- **Structural Chrome Variants** (design distinct cockpit silhouettes without modifying JS):
  - `chrome.rpmBarStyle`: `"segments"` | `"chevron"` | `"crt-ticks"` | `"twin-blade"` (F1 converging shift lights)
  - `chrome.gearStyle`: `"halo-box"` | `"stencil-block"` | `"monolith-plate"` | `"reticle-ring"` | `"slash-plate"`
  - `chrome.magiShape`: `"octagon"` | `"pillar"` | `"card-clean"`
  - `chrome.plateTheme`: `"dark"` *(default)* | `"light"` (opaque daylight cards; pair with `palette.textOnLight`)
  - `chrome.scanlineAlpha`: `0.0–0.16` adds subtle CRT / VFD scanlines inside data plates & gear boxes.
  - `chrome.hazardColors`: `[bg, stripe, text, accent]` customizes the overheat emergency banner palette.
- `typography.gearFont` / `typography.labelFont`: Optional font stack overrides for the hero Gear digit and micro-labels.
- `copy.magiNodes` & `copy.verdictCaution/Warn/Ok`: Override the 3 engine-vital card headers and `[top, bottom, english]` verdict badges for non-EVA motorsport or OEM clusters.
- `motion`: Controls the deterministic first-person mech cockpit inertia engine driven by live `gLat`, `gLon`, and high-RPM vibration across three Z-depth parallax layers (`reticle`, `mid`, `near`).
