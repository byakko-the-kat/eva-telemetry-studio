<p align="center">
  <img src="./banner-zh-Hans.svg" alt="EVA Telemetry Studio" width="100%" />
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

https://github.com/user-attachments/assets/47e8bfc9-ea8f-4e18-acea-c220d887256b

---

## 快速开始

确保已安装 **Node.js 20+** 与 **FFmpeg**（`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`）：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

浏览器打开 **http://127.0.0.1:4000** — 无需素材即可直接进入内置 **TOKYO-3 模拟赛道 Demo** 体验全部特效；点击右上角 **`+ 导入`** 即可读取本地视频与遥测文件（零大文件上传）。

---

## 核心特性

| 模块 | 效果说明 |
| :--- | :--- |
| **Jerk 弹簧阻尼座舱惯性** | 确定性二阶欠阻尼弹簧 + 瞬时加加速度（`ΔG/Δt`）驱动三层景深视差：重刹有安全带前顿回弹感，S 弯翻切有真实过冲，彻底告别静态贴纸。 |
| **循迹刹车雷达 & 胎极限光环** | 自动按本场 99% 分位总 G 标定轮胎极限；2 秒轨迹按 **红(刹)→黄(过渡)→青(油)** 分色绘制，逼近极限时外环沿受力方向弹性发光外鼓。 |
| **同步率 `SYNC` 突破 100%** | 将发动机输出与轮胎抓地力饱和度融合：直道巡航 ~75%，重刹切弯压榨极限时 `SYNC` 一路飙破 `100%` 泛白闪烁。 |
| **曲面头盔 & 3D 陀螺仪沙盘** | 凹面球形护目镜投影 + 径向光学色差（WebGL 与 FFmpeg 1:1 一致）；3D 全息赛道随 G 值动态俯仰/侧倾，内置全球 46 条赛道 + 一键设起终点。 |
| **不挑车型自动适配** | 自动聚类 `RPM / 车速` 学习任意车型的齿比与红线（5MT–10AT 或电车）；无 OBD 纯 GPS 文件同样自动优雅降级。 |
| **战斗特效 & PB 结算卡** | 全油门速度线、重刹红光隧道、高 G 离心光弧、升/降挡脉冲、过线 4 秒定格与新纪录激光、3.2 秒 MAGI 结算报告卡。 |
| **多线程 Skia 极速导出** | Node `worker_threads` + `@napi-rs/canvas` (Rust/Skia) + 零拷贝 `SharedArrayBuffer` 直连 FFmpeg（macOS VideoToolbox，Win/Linux 自动 x264/x265），内置 5 主题与 5 语言。 |

---

## 工作台界面

<p align="center">
  <img src="./studio-zh-Hans.jpg" alt="EVA Telemetry Studio — 实时曲面预览与 MAGI 控制台（简体中文）" width="100%" />
</p>

---

<details>
<summary><strong>相机与遥测数据兼容（GoPro / DJI / Insta360 / Dragy / RaceChrono）</strong></summary>

<br />

| 相机 / 数据源 | 同步方式 | 说明 |
| :--- | :--- | :--- |
| **GoPro Hero 11 / 12 / 13** | 内嵌 `gpmd` `GPS9` UTC | 开箱即用，毫秒级自动对齐 |
| **GoPro Hero 5–10** | 内嵌 `gpmd` `GPSU` UTC | 自动 UTC 对齐 |
| **DJI / Insta360 / 手机 / 行车记录仪** | 视频 `creation_time` + 偏移微调 | 粗调秒数 + `±2.0s` 滑块与 `±10ms`/`±50ms` 微调按钮 |

**支持遥测格式：** Dragy Lap (`.vbo`)、RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo`，含 `[laptiming]`)、RaceChrono v3 (`.csv`)。

</details>

<details>
<summary><strong>命令行批量导出与自定义主题</strong></summary>

<br />

```bash
# 导出最快单圈（零号机·改）
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# 导出指定区间（初号机 / 30fps）
node scripts/cli-export.js --start 245 --end 265 --fps 30 --theme eva01-awakened --out EVA01_Clip.mp4
```

将任意 `.theme.json` 放入 `themes/` 目录或在界面点击 **导入 JSON** 即可扩展新主题，完整规范见 [`THEME_SPEC.md`](../THEME_SPEC.md)。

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
