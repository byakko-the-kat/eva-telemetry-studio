<p align="center">
  <img src="./banner.svg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md">English</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hans.md">简体中文</a> &nbsp;|&nbsp;
  <strong>繁體中文</strong> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  將賽道日車載影片化為 <strong>EVA 插入栓第一人稱機甲座艙 HUD</strong>。<br />
  瀏覽器 60fps 即時曲面預覽 · 原生多執行緒 Skia + FFmpeg 極速導出 · 免無頭瀏覽器。
</p>

<p align="center">
  <img src="./hero-cockpit.jpg" alt="零號機改曲面頭盔座艙 HUD" width="100%" />
</p>

<p align="center">
  <img src="./hard-braking.jpg" alt="重煞紅光戰鬥特效與高溫非常事態" width="49.4%" />
  <img src="./magi-outro.jpg" alt="PB 單圈 MAGI 結算報告卡" width="49.4%" />
</p>

---

## 快速開始

請先安裝 **Node.js 20+** 與 **FFmpeg**（macOS `brew install ffmpeg` / Windows `winget install Gyan.FFmpeg` / Linux `sudo apt install ffmpeg`）：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

開啟瀏覽器前往 **http://127.0.0.1:4000** — 無需準備素材即可直接體驗內建 **TOKYO-3 模擬賽道 Demo**；點擊右上角 **`+ 匯入`** 即可直接讀取本機影片與遙測檔（不複製大檔）。

---

## 核心特色

| 模組 | 功能亮點 |
| :--- | :--- |
| **曲面頭盔與光學色散** | 凹面球形護目鏡投影 + 徑向光學色差，WebGL 即時預覽與 FFmpeg 導出 1:1 完全一致。 |
| **G 值座艙慣性晃動** | 過彎側傾、重煞前傾縮放、加速後仰與高轉微震動，驅動三層景深視差，告別靜態貼圖。 |
| **3D 全息賽道沙盤** | 任意賽道 GPS 自動生成 3D 透視軌跡、速度熱力色與 4 秒光尾；內建全球 46 條賽道，支援一鍵自訂起終點。 |
| **跨車型自動適配** | 自動聚類 `RPM / 車速` 學習任意車款齒比與紅線；無 OBD 純 GPS 檔案同樣優雅降級。 |
| **戰鬥與單圈特效** | 全油門速度線、重煞紅光隧道、高 G 離心光弧、升/降檔脈衝、過線 4 秒定格與新紀錄雷射、3.2 秒 MAGI 結算卡。 |
| **多執行緒背景佇列** | Node `worker_threads` + Rust/Skia + 零拷貝 `SharedArrayBuffer` 直連 FFmpeg（macOS VideoToolbox 硬體加速，Win/Linux 自動切換 x264/x265）。 |
| **5 套主題與五語言** | 內建 `零號機・改`、`初號機`、`貳號機`、`NERV 戰術` 與 `賽道極簡`；支援 `KM/H ↔ MPH`、`°C ↔ °F` 及原作日文 HUD 切換。 |

---

<details>
<summary><strong>攝影機與遙測檔案相容性</strong></summary>

<br />

| 裝置 / 來源 | 同步方式 | 說明 |
| :--- | :--- | :--- |
| **GoPro Hero 11 / 12 / 13** | 內嵌 `gpmd` `GPS9` UTC | 開箱即用，毫秒級自動同步 |
| **GoPro Hero 5–10** | 內嵌 `gpmd` `GPSU` UTC | 自動 UTC 對齊 |
| **DJI / Insta360 / iPhone / 行車記錄器** | 檔案 `creation_time` + 偏移微調 | 粗調秒數 + `±2.0s` 滑桿與 `±10ms`/`±50ms` 微調鍵 |

**支援遙測格式：** Dragy Lap (`.vbo`)、RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo`，支援 `[laptiming]`)、RaceChrono v3 (`.csv`)。

</details>

<details>
<summary><strong>CLI 批次導出與自訂主題</strong></summary>

<br />

不需開啟瀏覽器即可由終端機直接導出：

```bash
# 導出最佳單圈（零號機・改）
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# 導出指定區間（初號機 / 30fps）
node scripts/cli-export.js --start 245 --end 265 --fps 30 --theme eva01-awakened --out EVA01_Clip.mp4
```

將任意 `.theme.json` 放入 `themes/` 資料夾或在介面點擊 **匯入 JSON** 即可新增主題，完整規格請見 [`THEME_SPEC.md`](../THEME_SPEC.md)。

</details>

<details>
<summary><strong>字體、致謝、開發路線與授權</strong></summary>

<br />

- **字體：** 若本機已安裝 `FOT-Matisse Pro` 會自動啟用（專案不包含任何商業字體）；免費開源替代推薦 [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho)，或自動回退系統明朝/宋體。
- **靈感致謝：** Evangelion 插入栓 / NERV / MAGI 戰術顯示介面，以及 [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD)。
- **後續路線：** 依賽道距離同步的雙圈影片同框對比（Side-by-Side + 即時 Delta），歡迎透過 PR 擴充 [`lib/tracks-db.js`](../lib/tracks-db.js) 賽道資料庫。
- **免責聲明：** 本專案為獨立非商業賽道遙測同人開源工具，與 khara, Inc. 及《新世紀福音戰士》官方無關。
- **授權：** [MIT License](../LICENSE)。

</details>
