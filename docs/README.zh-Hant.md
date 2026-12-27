<p align="center">
  <img src="./banner-zh-Hant.jpg" alt="EVA Telemetry Studio" width="100%" />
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

<p align="center">
  <code>10 款內建主題</code> &nbsp;·&nbsp;
  <code>16:9 &amp; 9:16 直式短影音</code> &nbsp;·&nbsp;
  <code>左舵 / 右舵擺位</code> &nbsp;·&nbsp;
  <code>純 GoPro 零遙測模式</code> &nbsp;·&nbsp;
  <code>76 條賽道</code>
</p>

https://github.com/user-attachments/assets/ef7fd208-c2b2-4140-90df-648074ba8ec4

---

## 下載安裝包（免設定推薦）

**無需安裝 Node.js 或 FFmpeg** — 執行環境與 FFmpeg 均已內建打包！

> **[前往 GitHub Releases 下載最新版本（Windows / macOS）](https://github.com/byakko-the-kat/eva-telemetry-studio/releases/latest)**

| 平台 | 安裝包 | 執行方式 |
| :--- | :--- | :--- |
| **Windows 10 / 11 (x64)** | `EVA-Telemetry-Studio-v*-Windows-x64.zip` | 完整解壓 ZIP → 雙擊 **`EVA Telemetry Studio.exe`** *（首次若跳出 SmartScreen：點 **其他資訊 → 仍要執行**）* |
| **macOS Apple Silicon (M1–M4)** | `EVA-Telemetry-Studio-v*-macOS-AppleSilicon.dmg` | 將 **`EVA Telemetry Studio.app`** 拖入 **應用程式** → 開啟 *（macOS 15+ 首次攔阻：前往 **系統設定 → 隱私權與安全性 → 強制打開**）* |
| **macOS Intel (x64)** | `EVA-Telemetry-Studio-v*-macOS-Intel.dmg` | 同上 |

導出的影片會自動儲存在 **`Videos\EVA Telemetry Studio`**（Windows）或 **`~/Movies/EVA Telemetry Studio`**（macOS）。開啟即可體驗內建 **3D NERV 模擬賽道 Demo**，點擊右上角 **`+ 匯入`** 讀取本機影片（純 GoPro `.MP4` 無需外部遙測檔即可直出！）。

<details>
<summary><strong>從原始碼執行（開發者 / Linux）</strong></summary>

請先安裝 **Node.js 20+** 與 **FFmpeg**（`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`）：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

開啟 **http://127.0.0.1:4000** — 亦可雙擊 **`Start EVA Studio.command`**（macOS）或 **`Start EVA Studio.bat`**（Windows）。

</details>

---

## 工作台介面

<p align="center">
  <img src="./studio-zh-Hant.jpg" alt="EVA Telemetry Studio — 即時曲面預覽與 MAGI 控制台（繁體中文）" width="100%" />
</p>

<details>
<summary><strong>展開查看全部 10 款內建 HUD 主題高畫質截圖</strong></summary>

<br />

每款主題不僅具備獨立配色與字體，更擁有專屬的轉速條幾何結構、檔位造型、資料卡外框與強光防洗白底襯 —— 一鍵即時切換，亦支援透過 [`THEME_SPEC.md`](../THEME_SPEC.md) 撰寫自訂 JSON 主題。

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva00-kai.jpg" alt="零號機・改主題" width="100%" /><br />
      <strong>EVA-00 KAI · 零號機・改</strong> &nbsp;<code>eva00-kai</code><br />
      <sub>經典零號機冰青與鈷藍插入栓座艙介面，八角形 MAGI 監控卡與全套 NERV 戰鬥特效。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva01-awakened.jpg" alt="初號機・覺醒主題" width="100%" /><br />
      <strong>EVA-01 TEST TYPE · 初號機・覺醒</strong> &nbsp;<code>eva01-awakened</code><br />
      <sub>高飽和初號機螢光綠與覺醒紫撞色座艙 HUD，日夜賽道同樣張力十足。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva02-beast.jpg" alt="貳號機・突擊主題" width="100%" /><br />
      <strong>EVA-02 PRODUCTION · 貳號機・突擊</strong> &nbsp;<code>eva02-beast</code><br />
      <sub>突擊赤紅與琥珀警戒配色，高反差紅線警示與戰鬥戰術外框。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva08-mari.jpg" alt="捌號機・狙擊主題" width="100%" /><br />
      <strong>EVA-08β MARI · 捌號機・狙擊</strong> &nbsp;<code>eva08-mari</code><br />
      <sub>酸櫻桃粉 + 薄荷青狙擊光學介面，獨有 <strong>F1 雙向中央匯聚轉速條</strong> 與狙擊準星圓環檔位。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/nerv-tactical.jpg" alt="NERV 經典琥珀主題" width="100%" /><br />
      <strong>NERV TACTICAL · NERV 經典琥珀</strong> &nbsp;<code>nerv-tactical</code><br />
      <sub>致敬 TVA 原作第 3 新東京市發令所的經典琥珀橙與猩紅戰術監控螢幕。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/seele-monolith.jpg" alt="SEELE 黑曜石碑主題" width="100%" /><br />
      <strong>SEELE // SOUND ONLY · 黑曜石碑</strong> &nbsp;<code>seele-monolith</code><br />
      <sub>粗野主義黑曜石碑卡片 + 儀式黃銅雙橫線 + CRT 細刻度轉速條，常態極簡、警報極具戲劇張力。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/wille-wunder.jpg" alt="WILLE 白晝艦橋主題" width="100%" /><br />
      <strong>WILLE // AAA WUNDER · 白晝艦橋 (DAY)</strong> &nbsp;<code>wille-wunder</code><br />
      <sub>終劇場版 AAA Wunder 亮色艦橋實體白卡 + 螢光酸黃高反差檔位塊，大晴天藍天白雲下可讀性最強。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/n-performance.jpg" alt="Hyundai N 賽道模式主題" width="100%" /><br />
      <strong>HYUNDAI N // TRACK MODE</strong> &nbsp;<code>n-performance</code><br />
      <sub>現代 N 性能藍 + 競技紅廠隊 TCR 轉播風格，-8° 斜切紅槓檔位板與箭頭轉速條，零 EVA 元素。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/jdm-90s-vfd.jpg" alt="90s JDM 復古螢光主題" width="100%" /><br />
      <strong>90s JDM // VFD CLUSTER · 復古螢光</strong> &nbsp;<code>jdm-90s-vfd</code><br />
      <sub>AE86 / S2000 燻黑壓克力真空螢光螢幕，翠綠→琥珀→珊瑚紅 CRT 細刻度與統一掃描線質感。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/track-clean.jpg" alt="賽道極簡主題" width="100%" /><br />
      <strong>PRO GT TELEMETRY · 賽道極簡</strong> &nbsp;<code>track-clean</code><br />
      <sub>零干擾極簡黑白青專業賽車遙測卡片，專注單圈復盤與走線分析。</sub>
    </td>
  </tr>
</table>

</details>

---

## 核心特色

| 模組 | 功能亮點 |
| :--- | :--- |
| **Jerk 彈簧阻尼座艙慣性** | 確定性二階欠阻尼彈簧 + 瞬時加加速度（`ΔG/Δt`）驅動三層景深視差：重煞有安全帶前頓回彈感，S 彎翻切有真實過衝，告別靜態貼圖。 |
| **循跡煞車雷達 & 胎極限光環** | 自動依本場 99% 分位總 G 標定輪胎極限；2 秒軌跡依 **紅(煞)→黃(過渡)→青(油)** 分色繪製，逼近極限時外環沿受力方向彈性發光外鼓。 |
| **同步率 `SYNC` 突破 100%** | 融合引擎輸出與輪胎抓地力飽和度：直道巡航 ~75%，重煞切彎壓榨極限時 `SYNC` 飆破 `100%` 泛白閃爍。 |
| **曲面頭盔 & 3D 陀螺儀沙盤** | 凹面球形護目鏡投影 + 徑向光學色差（WebGL 與 FFmpeg 1:1 一致）；3D 全息賽道隨 G 值動態俯仰/側傾，內建全球 76 條賽道（含上賽/天馬/浙賽/麗寶/GIC 等 19 條大中華賽道）+ 一鍵設起終點。 |
| **NERV 戰術遙測時間軸** | 分圈區間段、F1 紫色 PB 標記、車速波形微圖、自動聚類高能事件釘（重煞/彎心/超溫）、懸停即時讀數與磁吸拖曳 `IN / OUT` 擷取手柄。 |
| **跨車型自動適配** | 自動聚類 `RPM / 車速` 學習任意車款齒比與紅線（5MT–10AT 或電車）；無 OBD 純 GPS 檔案同樣優雅降級。 |
| **戰鬥特效 & 3D 紫圈 PB 雷射** | 全油門速度線、重煞紅光隧道、高 G 離心光弧、升/降檔脈衝，以及過線 4 秒定格 + 計時器閃爍 F1 紫圈數碼管與 3D 空間光束雷射慶祝。 |
| **左/右舵擺位 &amp; 9:16 直式模式** | 支援一鍵切換 **左舵 LHD / 右舵 RHD** 與每塊 HUD 獨立左/中/右擺位（右舵車輕鬆避開方向盤）；全部 10 款主題另配專屬 `1080×1920` 直式排版，適配 Reels / Shorts / TikTok。 |
| **純 GoPro GPMF 零門檻模式** | 只需匯入 GoPro Hero 5–13 原片 `.MP4`（無需 Dragy/OBD 檔案），自動提取內嵌 `GPS9`/`GPS5` + 200Hz 三軸 `ACCL` 並自動標定安裝姿態（`0.00s` 精準對齊）。 |
| **多執行緒 Skia + 跨平台 GPU 加速** | Node `worker_threads` + `@napi-rs/canvas` + 共享記憶體 LUT 並行算圖直連 FFmpeg，**自動偵測並啟用硬體 GPU 加速（macOS VideoToolbox / Windows NVENC·AMF·QSV / Linux VA-API，異常自動回退 CPU）**，支援逐圈批次入隊與高畫質 PNG 截圖。 |

---

<details>
<summary><strong>攝影機與遙測檔案相容性（純 GoPro / DJI / Insta360 / Dragy / RaceChrono / AiM / GPX）</strong></summary>

<br />

| 裝置 / 來源 | 同步方式 | 說明 |
| :--- | :--- | :--- |
| **GoPro Hero 5–13（純影片，免外部遙測）** | 內嵌 `gpmd` `GPS9`/`GPS5` + `ACCL` 陀螺儀 | 遙測欄留空即可！三軸回歸自動標定安裝角度，無需外接設備（`0.00s` 對齊） |
| **GoPro Hero 11 / 12 / 13 + 外接遙測** | 內嵌 `gpmd` `GPS9` UTC | 開箱即用，毫秒級自動同步 OBD/Dragy/RaceChrono |
| **GoPro Hero 5–10 + 外接遙測** | 內嵌 `gpmd` `GPSU` UTC | 自動 UTC 對齊 |
| **DJI / Insta360 / iPhone / 行車記錄器** | 檔案 `creation_time` + 偏移微調 | 粗調秒數 + `±2.0s` 滑桿與 `±10ms`/`±50ms` 微調鍵 |

**支援遙測格式：** Dragy Lap (`.vbo`)、RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo`，支援 `[laptiming]`)、RaceChrono v3 (`.csv`)、AiM Race Studio / Solo / MyChron (`.csv`)、RaceBox / TrackAddict / 通用 (`.csv`)、GPX 1.0/1.1 (`.gpx`)。

</details>

<details>
<summary><strong>CLI 批次導出與自訂主題</strong></summary>

<br />

```bash
# 導出最佳單圈（零號機・改）
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# 純 GoPro 影片直出 9:16 直式短影音（無需 .vbo 檔案！）
node scripts/cli-export.js --mp4 /path/to/GX010034.MP4 --best-lap --aspect 9:16 --theme eva00-kai --out Reels_GoPro.mp4
```

將任意 `.theme.json` 放入 `themes/` 資料夾或在介面點擊 **匯入 JSON** 即可新增主題，完整規格與結構參數請見 [`THEME_SPEC.md`](../THEME_SPEC.md)。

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
