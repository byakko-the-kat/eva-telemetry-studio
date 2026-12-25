<p align="center">
  <img src="docs/banner.svg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  Turn track-day onboard footage into a <strong>G-force reactive Evangelion Entry-Plug cockpit HUD</strong>.<br />
  Live 60fps WebGL visor preview · Native multi-threaded Skia + FFmpeg export · Zero headless browser bloat.
</p>

<p align="center">
  <img src="docs/showcase.webp" alt="EVA Telemetry Studio — 19s Multi-Theme G-Force Physics & Trail-Braking Showcase" width="100%" />
  <br />
  <sub>Real onboard footage · EVA-00 / EVA-02 / EVA-01 themes · Jerk spring-damper G-sway · Trail-braking G-radar · PB MAGI outro</sub>
</p>

> **Other Languages (click to expand in place — no page jump):**

<details>
<summary><strong>简体中文</strong></summary>

<br />

把赛道日车载视频变成 **G 值驱动的 EVA 插入栓第一人称机甲座舱 HUD**。浏览器 60fps 实时曲面预览，原生多线程 Rust/Skia + FFmpeg 极速导出，无需无头浏览器。

### 快速开始
安装 **Node.js 20+** 与 **FFmpeg**（`brew install ffmpeg` / `winget install Gyan.FFmpeg` / `sudo apt install ffmpeg`）：
```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install && npm start
```
浏览器打开 **http://127.0.0.1:4000** — 无需素材即可直接体验内置 **TOKYO-3 模拟赛道 Demo**，点击右上角 **`+ 导入`** 即可读取本地影片与遥测文件（零大文件上传）。

### 核心亮点
| 模块 | 效果 |
| :--- | :--- |
| **Jerk 弹簧阻尼座舱惯性** | 确定性二阶弹簧阻尼 + 加加速度冲击算法：重刹瞬间有安全带前顿回弹感，S 弯翻切有轻微过冲，驱动三层景深视差。 |
| **循迹刹车雷达 & 胎极限光环** | 自动按本场 99% 分位总 G 标定轮胎极限；2 秒轨迹按 **红(刹)→黄(过渡)→青(油)** 绘制，逼近极限时外环沿受力方向弹性发光外鼓。 |
| **同步率 `SYNC` 突破 100%** | 将发动机输出与轮胎抓地力饱和度融合，重刹切弯压榨极限时 `SYNC` 一路飙破 `100%` 泛白闪烁。 |
| **曲面头盔 & 3D 陀螺仪沙盘** | 凹面球形护目镜投影 + 径向光学色差（WebGL 与 FFmpeg 1:1 一致）；3D 全息赛道随 G 值动态俯仰/侧倾，内置全球 46 条赛道 + 一键设起终点。 |
| **不挑车型 & 多线程极速导出** | 自动聚类 `RPM / 车速` 学习任意车型齿比与红线（纯 GPS 无 OBD 同样适配）；零拷贝 `SharedArrayBuffer` + Skia 多线程直连 FFmpeg。 |
| **5 套主题 & 五语言界面** | 内置 `零号机·改`、`初号机`、`贰号机`、`NERV 战术`、`赛道极简`；支持 `KM/H ↔ MPH`、`°C ↔ °F` 及原作日文 HUD 切换。 |

</details>

<details>
<summary><strong>繁體中文</strong></summary>

<br />

將賽道日車載影片化為 **G 值驅動的 EVA 插入栓第一人稱機甲座艙 HUD**。瀏覽器 60fps 即時曲面預覽，原生多執行緒 Rust/Skia + FFmpeg 極速導出，免無頭瀏覽器。

### 快速開始
安裝 **Node.js 20+** 與 **FFmpeg**（`brew install ffmpeg` / `winget install Gyan.FFmpeg` / `sudo apt install ffmpeg`）：
```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install && npm start
```
開啟 **http://127.0.0.1:4000** — 無需素材即可直接體驗內建 **TOKYO-3 模擬賽道 Demo**，點擊右上角 **`+ 匯入`** 即可讀取本機影片與遙測檔（零大檔上傳）。

### 核心亮點
| 模組 | 效果 |
| :--- | :--- |
| **Jerk 彈簧阻尼座艙慣性** | 確定性二階彈簧阻尼 + 加加速度衝擊演算法：重煞瞬間有安全帶前頓回彈感，S 彎翻切有輕微過衝，驅動三層景深視差。 |
| **循跡煞車雷達 & 胎極限光環** | 自動依本場 99% 分位總 G 標定輪胎極限；2 秒軌跡依 **紅(煞)→黃(過渡)→青(油)** 繪製，逼近極限時外環沿受力方向彈性發光外鼓。 |
| **同步率 `SYNC` 突破 100%** | 融合引擎輸出與輪胎抓地力飽和度，重煞切彎壓榨極限時 `SYNC` 飆破 `100%` 泛白閃爍。 |
| **曲面頭盔 & 3D 陀螺儀沙盤** | 凹面球形護目鏡投影 + 徑向光學色差（WebGL 與 FFmpeg 1:1 一致）；3D 全息賽道隨 G 值動態俯仰/側傾，內建全球 46 條賽道 + 一鍵設起終點。 |
| **跨車型自動學習 & 極速導出** | 自動聚類 `RPM / 車速` 學習任意車款齒比與紅線（純 GPS 無 OBD 同樣適配）；零拷貝 `SharedArrayBuffer` + Skia 多執行緒直連 FFmpeg。 |
| **5 套主題 & 五語言介面** | 內建 `零號機・改`、`初號機`、`貳號機`、`NERV 戰術`、`賽道極簡`；支援 `KM/H ↔ MPH`、`°C ↔ °F` 及原作日文 HUD 切換。 |

</details>

<details>
<summary><strong>日本語</strong></summary>

<br />

サーキット車載映像を **G慣性連動のエヴァ・エントリープラグ風コックピット HUD** へ。60fps WebGL 曲面プレビュー＆マルチスレッド Rust/Skia + FFmpeg 高速書き出し（ヘッドレスブラウザ不要）。

### クイックスタート
**Node.js 20+** と **FFmpeg**（`brew install ffmpeg` / `winget install Gyan.FFmpeg` / `sudo apt install ffmpeg`）を用意：
```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install && npm start
```
**http://127.0.0.1:4000** を開くと、内蔵 **TOKYO-3 デモ** ですぐ全エフェクトを体験可能。右上の **`+ 読込`** から大容量コピーなしで自分の映像を読み込めます。

### 主な特徴
| システム | 内容 |
| :--- | :--- |
| **Jerk スプリング減衰コックピット** | 2次ばね減衰＋加加速度（Jerk）物理により、急制動の突っ込み・切り返しの慣性揺れを 3 層パララックスでリアルに再現。 |
| **トレイルブレーキング＆グリップ限界** | 走行データの上位 99% からタイヤ限界 G を自動校正。2秒軌跡を **赤(制動)→黄(移行)→青(加速)** で色分けし、限界付近で外周リングが弾性発光。 |
| **シンクロ率 `SYNC` 100% 突破** | エンジン負荷とタイヤグリップ飽和度を統合し、限界コーナリング時に `SYNC` が `100%` を超えて白熱点滅。 |
| **曲面バイザー＆3D ジャイロマップ** | 凹面キャノピー投影＋放射状色収差（WebGL と FFmpeg が 1:1 一致）。3D コース図が G に応じて傾き、世界 46 サーキット内蔵＋ワンクリック S/F 設定対応。 |
| **全車種自動学習＆高速キュー** | `RPM / 車速` からギア比・レッドラインを自動学習（OBD なし GPS 単体も対応）。`SharedArrayBuffer` + Skia 並列処理から FFmpeg へ直結。 |
| **5 テーマ＆5 言語 UI** | `零号機・改` / `初号機` / `弐号機` / `NERV 戦術` / `PRO GT` 同梱。`KM/H ↔ MPH`・`°C ↔ °F`・原作準拠の日本語 HUD 表記に対応。 |

</details>

<details>
<summary><strong>한국어</strong></summary>

<br />

서킷 온보드 영상을 **G포스 반응형 에반게리온 엔트리 플러그 콕핏 HUD**로 변환합니다. 60fps WebGL 곡면 프리뷰와 멀티스레드 Rust/Skia + FFmpeg 고속 내보내기(헤드리스 브라우저 불필요).

### 빠른 시작
**Node.js 20+** 및 **FFmpeg**(`brew install ffmpeg` / `winget install Gyan.FFmpeg` / `sudo apt install ffmpeg`) 설치 후:
```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install && npm start
```
**http://127.0.0.1:4000** 접속 시 내장 **TOKYO-3 데모**로 즉시 체험할 수 있으며, 우측 상단 **`+ 불러오기`**로 대용량 업로드 없이 로컬 영상을 바로 로드합니다.

### 핵심 기능
| 시스템 | 설명 |
| :--- | :--- |
| **Jerk 스프링-댐퍼 콕핏 물리** | 2차 스프링 감쇠 + 저크(가속도 변화율) 물리 모델로 급제동 쏠림과 연속 코너 반동을 3레이어 시차로 생생하게 표현. |
| **트레일 브레이킹 & 그립 한계 링** | 세션 상위 99% G값으로 타이어 한계를 자동 보정. 2초 궤적을 **빨강(제동)→노랑(전환)→청록(가속)**으로 표시하며 한계 근접 시 외곽 링이 탄성 발광. |
| **동기화율 `SYNC` 100% 돌파** | 엔진 출력과 타이어 그립 포화도를 결합해 한계 주행 시 `SYNC`가 `100%`를 돌파하며 화이트 오버드라이브 점멸. |
| **곡면 바이저 & 3D 자이로 맵** | 오목 캐노피 투영 + 방사형 색수차(WebGL↔FFmpeg 1:1 일치). 3D 홀로그램 서킷이 G포스에 맞춰 기울어지며 46개 서킷 내장 + 원클릭 결승선 지정. |
| **모든 차량 자동 학습 & 고속 큐** | `RPM / 속도`로 기어비와 레드라인 자동 학습(GPS 단독 로그 지원). `SharedArrayBuffer` + Skia 멀티스레드 → FFmpeg 직결. |
| **5개 테마 & 5개 언어 UI** | `EVA-00 KAI`, `EVA-01`, `EVA-02`, `NERV TACTICAL`, `PRO GT` 기본 제공. `KM/H ↔ MPH`, `°C ↔ °F`, 원작 일본어 HUD 전환 지원. |

</details>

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
