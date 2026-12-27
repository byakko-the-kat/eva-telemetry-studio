<p align="center">
  <img src="./banner-zh-Hans.jpg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md">English</a> &nbsp;|&nbsp;
  <strong>简体中文</strong> &nbsp;|&nbsp;
  <a href="./README.zh-Hant.md">繁體中文</a> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  把赛道日车载视频变成 <strong>G 值驱动的 EVA 插入栓第一人称机甲座舱 HUD</strong>。<br />
  浏览器 60fps 实时曲面预览 · 原生多线程 Skia + FFmpeg 极速导出 · 无需无头浏览器。
</p>

<p align="center">
  <code>10 款内置主题</code> &nbsp;·&nbsp;
  <code>16:9 &amp; 9:16 竖屏</code> &nbsp;·&nbsp;
  <code>左舵 / 右舵摆位</code> &nbsp;·&nbsp;
  <code>纯 GoPro 零遥测模式</code> &nbsp;·&nbsp;
  <code>76 条赛道</code>
</p>

https://github.com/user-attachments/assets/ef7fd208-c2b2-4140-90df-648074ba8ec4

---

## 下载安装包（免配置推荐）

**无需安装 Node.js 或 FFmpeg** — 运行时与 FFmpeg 均已内置打包！

> **[前往 GitHub Releases 下载最新版本（Windows / macOS）](https://github.com/byakko-the-kat/eva-telemetry-studio/releases/latest)**

| 平台 | 安装包 | 运行方式 |
| :--- | :--- | :--- |
| **Windows 10 / 11 (x64)** | `EVA-Telemetry-Studio-v*-Windows-x64.zip` | 完整解压 ZIP → 双击 **`EVA Telemetry Studio.exe`** *（首次若弹 SmartScreen：点 **更多信息 → 仍要运行**）* |
| **macOS Apple Silicon (M1–M4)** | `EVA-Telemetry-Studio-v*-macOS-AppleSilicon.dmg` | 将 **`EVA Telemetry Studio.app`** 拖入 **应用程序** → 打开 *（macOS 15+ 首次拦阻：前往 **系统设置 → 隐私与安全性 → 仍要打开**）* |
| **macOS Intel (x64)** | `EVA-Telemetry-Studio-v*-macOS-Intel.dmg` | 同上 |

导出的视频会自动保存到 **`Videos\EVA Telemetry Studio`**（Windows）或 **`~/Movies/EVA Telemetry Studio`**（macOS）。打开即可体验内置 **3D NERV 模拟赛道 Demo**，点击右上角 **`+ 导入`** 读取本地视频（纯 GoPro `.MP4` 无需外部遥测文件即可直出！）。

<details>
<summary><strong>从源码运行（开发者 / Linux）</strong></summary>

确保已安装 **Node.js 20+** 与 **FFmpeg**（`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`）：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

浏览器打开 **http://127.0.0.1:4000** — 也可双击 **`Start EVA Studio.command`**（macOS）或 **`Start EVA Studio.bat`**（Windows）。

</details>

---

## 工作台界面

<p align="center">
  <img src="./studio-zh-Hans.jpg" alt="EVA Telemetry Studio — 实时曲面预览与 MAGI 控制台（简体中文）" width="100%" />
</p>

<details>
<summary><strong>展开查看全部 10 款内置 HUD 主题高清截图</strong></summary>

<br />

每款主题不仅拥有独立配色与字体，更具备不同的转速条几何形态、档位造型、数据卡结构与强光可读底衬 —— 一键实时切换，也可按 [`THEME_SPEC.md`](../THEME_SPEC.md) 扩展自定义 JSON 主题。

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva00-kai.jpg" alt="零号机·改主题" width="100%" /><br />
      <strong>EVA-00 KAI · 零號機・改</strong> &nbsp;<code>eva00-kai</code><br />
      <sub>标志性零号机冰青 + 钴蓝插入栓界面，经典八角形 MAGI 状态卡与全套 NERV 战斗特效。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva01-awakened.jpg" alt="初号机·觉醒主题" width="100%" /><br />
      <strong>EVA-01 TEST TYPE · 初號機・覺醒</strong> &nbsp;<code>eva01-awakened</code><br />
      <sub>高饱和初号机荧光绿与觉醒紫撞色座舱 HUD，暗夜与日间赛道同样极具压迫感。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva02-beast.jpg" alt="贰号机·突击主题" width="100%" /><br />
      <strong>EVA-02 PRODUCTION · 貳號機・突擊</strong> &nbsp;<code>eva02-beast</code><br />
      <sub>突击赤红与琥珀警戒配色，高反差红线警示与战斗风战术边框。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva08-mari.jpg" alt="捌号机·狙击主题" width="100%" /><br />
      <strong>EVA-08β MARI · 捌號機・狙擊</strong> &nbsp;<code>eva08-mari</code><br />
      <sub>酸樱桃粉 + 薄荷青狙击光学界面，独有 <strong>F1 双向中央汇聚转速条</strong> 与狙击准星圆环档位。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/nerv-tactical.jpg" alt="NERV 经典琥珀主题" width="100%" /><br />
      <strong>NERV TACTICAL · NERV 經典琥珀</strong> &nbsp;<code>nerv-tactical</code><br />
      <sub>致敬 TVA 原作第 3 新东京市发令所的经典琥珀橙与猩红战术监控界面。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/seele-monolith.jpg" alt="SEELE 黑曜石碑主题" width="100%" /><br />
      <strong>SEELE // SOUND ONLY · 黑曜石碑</strong> &nbsp;<code>seele-monolith</code><br />
      <sub>粗野主义黑曜石碑卡片 + 仪式黄铜双横线 + CRT 细刻度转速条，常态极简、警报戏剧张力拉满。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/wille-wunder.jpg" alt="WILLE 白昼舰桥主题" width="100%" /><br />
      <strong>WILLE // AAA WUNDER · 白晝艦橋 (DAY)</strong> &nbsp;<code>wille-wunder</code><br />
      <sub>终剧场版 AAA Wunder 亮色舰桥实体白卡 + 荧光酸黄高反差档位块，大晴天蓝天白云下可读性拉满。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/n-performance.jpg" alt="Hyundai N 赛道模式主题" width="100%" /><br />
      <strong>HYUNDAI N // TRACK MODE</strong> &nbsp;<code>n-performance</code><br />
      <sub>现代 N 性能蓝 + 竞技红厂队 TCR 转播风格，-8° 斜切红杠档位板与箭头转速条，零 EVA 元素。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/jdm-90s-vfd.jpg" alt="90s JDM 复古荧光主题" width="100%" /><br />
      <strong>90s JDM // VFD CLUSTER · 復古螢光</strong> &nbsp;<code>jdm-90s-vfd</code><br />
      <sub>AE86 / S2000 熏黑亚克力真空荧光屏，翠绿→琥珀→珊瑚红 CRT 细刻度与统一扫描线质感。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/track-clean.jpg" alt="赛道极简主题" width="100%" /><br />
      <strong>PRO GT TELEMETRY · 賽道極簡</strong> &nbsp;<code>track-clean</code><br />
      <sub>无干扰极简黑白青专业赛车遥测卡片，专注圈速复盘与走线分析。</sub>
    </td>
  </tr>
</table>

</details>

---

## 核心特性

| 模块 | 效果说明 |
| :--- | :--- |
| **Jerk 弹簧阻尼座舱惯性** | 确定性二阶欠阻尼弹簧 + 瞬时加加速度（`ΔG/Δt`）驱动三层景深视差：重刹有安全带前顿回弹感，S 弯翻切有真实过冲，彻底告别静态贴纸。 |
| **循迹刹车雷达 & 胎极限光环** | 自动按本场 99% 分位总 G 标定轮胎极限；2 秒轨迹按 **红(刹)→黄(过渡)→青(油)** 分色绘制，逼近极限时外环沿受力方向弹性发光外鼓。 |
| **同步率 `SYNC` 突破 100%** | 将发动机输出与轮胎抓地力饱和度融合：直道巡航 ~75%，重刹切弯压榨极限时 `SYNC` 一路飙破 `100%` 泛白闪烁。 |
| **曲面头盔 & 3D 陀螺仪沙盘** | 凹面球形护目镜投影 + 径向光学色差（WebGL 与 FFmpeg 1:1 一致）；3D 全息赛道随 G 值动态俯仰/侧倾，内置全球 76 条赛道（含上赛/天马/浙赛/GIC/株洲/天府/金港/锐思等 19 条大中华赛道）+ 一键设起终点。 |
| **NERV 战术遥测时间轴** | 分圈区间段、F1 紫色 PB 标记、车速地形微图、自动聚类高能事件钉（重刹/弯心/超温）、悬浮实时读数与磁吸拖拽 `IN / OUT` 截取手柄。 |
| **不挑车型自动适配** | 自动聚类 `RPM / 车速` 学习任意车型的齿比与红线（5MT–10AT 或电车）；无 OBD 纯 GPS 文件同样自动优雅降级。 |
| **战斗特效 & 3D 紫圈 PB 雷射** | 全油门速度线、重刹红光隧道、高 G 离心光弧、升/降挡脉冲，以及过线 4 秒定格 + 计时器闪烁 F1 紫圈数码管与 3D 空间光束雷射庆祝。 |
| **左/右舵摆位 &amp; 9:16 竖屏模式** | 支持一键切换 **左舵 LHD / 右舵 RHD** 及每块 HUD 独立左/中/右摆位（右舵车轻松避开方向盘）；全部 10 款主题另配专属 `1080×1920` 竖屏排版，适配抖音/小红书/Reels/Shorts。 |
| **纯 GoPro GPMF 零门槛模式** | 只需丢进 GoPro Hero 5–13 原片 `.MP4`（无需 Dragy/OBD 文件），自动提取内嵌 `GPS9`/`GPS5` + 200Hz 三轴 `ACCL` 陀螺仪并自动标定安装姿态（`0.00s` 精准同步）。 |
| **多线程 Skia + 跨平台 GPU 加速** | Node `worker_threads` + `@napi-rs/canvas` + 共享内存 LUT 并行渲染直连 FFmpeg，**自动探测并启用硬件 GPU 加速（macOS VideoToolbox / Windows NVENC·AMF·QSV / Linux VA-API，异常自动回退 CPU）**，支持逐圈批量入队与高清 PNG 截图。 |

---

<details>
<summary><strong>相机与遥测数据兼容（纯 GoPro / DJI / Insta360 / Dragy / RaceChrono / AiM / GPX）</strong></summary>

<br />

| 相机 / 数据源 | 同步方式 | 说明 |
| :--- | :--- | :--- |
| **GoPro Hero 5–13（纯视频，零外部遥测）** | 内嵌 `gpmd` `GPS9`/`GPS5` + `ACCL` 陀螺仪 | 遥测栏留空即可！三轴回归自动标定安装角度，无需外置设备（`0.00s` 对齐） |
| **GoPro Hero 11 / 12 / 13 + 外置遥测** | 内嵌 `gpmd` `GPS9` UTC | 开箱即用，毫秒级自动对齐 OBD/Dragy/RaceChrono |
| **GoPro Hero 5–10 + 外置遥测** | 内嵌 `gpmd` `GPSU` UTC | 自动 UTC 对齐 |
| **DJI / Insta360 / 手机 / 行车记录仪** | 视频 `creation_time` + 偏移微调 | 粗调秒数 + `±2.0s` 滑块与 `±10ms`/`±50ms` 微调按钮 |

**支持遥测格式：** Dragy Lap (`.vbo`)、RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo`，含 `[laptiming]`)、RaceChrono v3 (`.csv`)、AiM Race Studio / Solo / MyChron (`.csv`)、RaceBox / TrackAddict / 通用 (`.csv`)、GPX 1.0/1.1 (`.gpx`)。

</details>

<details>
<summary><strong>命令行批量导出与自定义主题</strong></summary>

<br />

```bash
# 导出最快单圈（零号机·改）
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# 纯 GoPro 视频直出 9:16 竖屏短视频（无需 .vbo 文件！）
node scripts/cli-export.js --mp4 /path/to/GX010034.MP4 --best-lap --aspect 9:16 --theme eva00-kai --out Reels_GoPro.mp4
```

将任意 `.theme.json` 放入 `themes/` 目录或在界面点击 **导入 JSON** 即可扩展新主题，完整规范与结构参数见 [`THEME_SPEC.md`](../THEME_SPEC.md)。

</details>

<details>
<summary><strong>字体、致谢、路线图与开源协议</strong></summary>

<br />

- **字体：** 若本机已安装 `FOT-Matisse Pro` 将自动调用（仓库不含任何商业字体）；免费开源替代推荐 [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho)。
- **灵感致谢：** Evangelion 插入栓 / NERV / MAGI 战术界面，以及 [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD)。
- **后续计划：** 按赛道距离同步的双圈视频同屏对比（Side-by-Side + 实时 Delta）、可选 EVA 座舱微音效混音（v2），欢迎 PR 补充 [`lib/tracks-db.js`](../lib/tracks-db.js) 赛道库。
- **免责声明：** 本项目为独立非商业赛道遥测同人开源工具，与 khara, Inc. 及《新世纪福音战士》官方无任何关联。
- **协议：** [MIT License](../LICENSE)。

</details>
