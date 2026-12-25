<p align="center">
  <img src="./banner-zh-Hant.svg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md">English</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hans.md">简体中文</a> &nbsp;|&nbsp;
  <strong>繁體中文</strong> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  將賽道日車載影片化為 <strong>G 值驅動的 EVA 插入栓第一人稱機甲座艙 HUD</strong>。<br />
  瀏覽器 60fps 即時曲面預覽 · 原生多執行緒 Skia + FFmpeg 極速導出 · 免無頭瀏覽器。
</p>

https://github.com/user-attachments/assets/47e8bfc9-ea8f-4e18-acea-c220d887256b

---

## 快速開始

請先安裝 **Node.js 20+** 與 **FFmpeg**（`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`）：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

開啟 **http://127.0.0.1:4000** — 無需準備素材即可直接體驗內建 **TOKYO-3 模擬賽道 Demo**；點擊右上角 **`+ 匯入`** 即可讀取本機影片與遙測檔（不複製大檔）。

---

## 核心特色

| 模組 | 功能亮點 |
| :--- | :--- |
| **Jerk 彈簧阻尼座艙慣性** | 確定性二階欠阻尼彈簧 + 瞬時加加速度（`ΔG/Δt`）驅動三層景深視差：重煞有安全帶前頓回彈感，S 彎翻切有真實過衝，告別靜態貼圖。 |
| **循跡煞車雷達 & 胎極限光環** | 自動依本場 99% 分位總 G 標定輪胎極限；2 秒軌跡依 **紅(煞)→黃(過渡)→青(油)** 分色繪製，逼近極限時外環沿受力方向彈性發光外鼓。 |
| **同步率 `SYNC` 突破 100%** | 融合引擎輸出與輪胎抓地力飽和度：直道巡航 ~75%，重煞切彎壓榨極限時 `SYNC` 飆破 `100%` 泛白閃爍。 |
| **曲面頭盔 & 3D 陀螺儀沙盤** | 凹面球形護目鏡投影 + 徑向光學色差（WebGL 與 FFmpeg 1:1 一致）；3D 全息賽道隨 G 值動態俯仰/側傾，內建全球 46 條賽道 + 一鍵設起終點。 |
| **跨車型自動適配** | 自動聚類 `RPM / 車速` 學習任意車款齒比與紅線（5MT–10AT 或電車）；無 OBD 純 GPS 檔案同樣優雅降級。 |
| **戰鬥特效 & PB 結算卡** | 全油門速度線、重煞紅光隧道、高 G 離心光弧、升/降檔脈衝、過線 4 秒定格與新紀錄雷射、3.2 秒 MAGI 結算報告卡。 |
| **多執行緒 Skia 極速導出** | Node `worker_threads` + `@napi-rs/canvas` (Rust/Skia) + 零拷貝 `SharedArrayBuffer` 直連 FFmpeg（macOS VideoToolbox，Win/Linux 自動 x264/x265），內建 5 主題與 5 語言。 |

---

## 工作台介面

<p align="center">
  <img src="./studio-zh-Hant.jpg" alt="EVA Telemetry Studio — 即時曲面預覽與 MAGI 控制台（繁體中文）" width="100%" />
</p>

---

<details>
<summary><strong>攝影機與遙測檔案相容性（GoPro / DJI / Insta360 / Dragy / RaceChrono）</strong></summary>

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

- **字體：** 若本機已安裝 `FOT-Matisse Pro` 會自動啟用（專案不包含任何商業字體）；免費開源替代推薦 [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho)。
- **靈感致謝：** Evangelion 插入栓 / NERV / MAGI 戰術顯示介面，以及 [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD)。
- **後續路線：** 依賽道距離同步的雙圈影片同框對比（Side-by-Side + 即時 Delta）、可選 EVA 座艙微音效混音（v2），歡迎 PR 擴充 [`lib/tracks-db.js`](../lib/tracks-db.js) 賽道資料庫。
- **免責聲明：** 本專案為獨立非商業賽道遙測同人開源工具，與 khara, Inc. 及《新世紀福音戰士》官方無關。
- **授權：** [MIT License](../LICENSE)。

</details>
