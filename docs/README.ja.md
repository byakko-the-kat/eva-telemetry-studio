<p align="center">
  <img src="./banner-ja.jpg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md">English</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hans.md">简体中文</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hant.md">繁體中文</a> &nbsp;|&nbsp;
  <strong>日本語</strong> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  サーキット車載映像を <strong>G慣性連動のエヴァ・エントリープラグ風コックピット HUD</strong> へ。<br />
  60fps WebGL 曲面プレビュー · マルチスレッド Skia + FFmpeg 高速書き出し · ヘッドレスブラウザ不要。
</p>

<p align="center">
  <code>10 内蔵テーマ</code> &nbsp;·&nbsp;
  <code>16:9 &amp; 9:16 縦型対応</code> &nbsp;·&nbsp;
  <code>右ハンドル RHD 対応</code> &nbsp;·&nbsp;
  <code>GoPro 単体 GPS+IMU</code> &nbsp;·&nbsp;
  <code>76 サーキット</code>
</p>

https://github.com/user-attachments/assets/ef7fd208-c2b2-4140-90df-648074ba8ec4

---

## ダウンロード（セットアップ不要・おすすめ）

**Node.js や FFmpeg の事前インストールは不要** — すべて同梱済みです！

> **[最新リリースをダウンロード（Windows / macOS）](https://github.com/byakko-the-kat/eva-telemetry-studio/releases/latest)**

| プラットフォーム | パッケージ | 起動方法 |
| :--- | :--- | :--- |
| **Windows 10 / 11 (x64)** | `EVA-Telemetry-Studio-v*-Windows-x64.zip` | ZIP をすべて展開 → **`EVA Telemetry Studio.exe`** をダブルクリック *（初回 SmartScreen 警告時：**詳細情報 → 実行**）* |
| **macOS Apple Silicon (M1–M4)** | `EVA-Telemetry-Studio-v*-macOS-AppleSilicon.dmg` | **`EVA Telemetry Studio.app`** を **アプリケーション** にドラッグ → 起動 *（macOS 15+ 初回：**システム設定 → プライバシーとセキュリティ → このまま開く**）* |
| **macOS Intel (x64)** | `EVA-Telemetry-Studio-v*-macOS-Intel.dmg` | 同上 |

書き出した動画は **`Videos\EVA Telemetry Studio`**（Windows）または **`~/Movies/EVA Telemetry Studio`**（macOS）に自動保存されます。内蔵 **3D NERV シミュレーターデモ**ですぐに全 10 テーマを試せ、右上の **`+ 読込`** から GoPro 動画単体（外部ログ不要！）も読み込めます。

<details>
<summary><strong>ソースコードから起動（開発者 / Linux 向け）</strong></summary>

**Node.js 20+** と **FFmpeg**（`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`）を用意：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

**http://127.0.0.1:4000** を開くか、**`Start EVA Studio.command`**（macOS）／**`Start EVA Studio.bat`**（Windows）をダブルクリックしてください。

</details>

---

## スタジオ画面

<p align="center">
  <img src="./studio-ja.jpg" alt="EVA Telemetry Studio — リアルタイム曲面プレビュー＆MAGI 操作コンソール（日本語）" width="100%" />
</p>

<details>
<summary><strong>全 10 内蔵 HUD テーマギャラリーを見る（クリックで展開）</strong></summary>

<br />

色替えだけでなく、レブバー形状・シフト表示シルエット・データプレート構造・逆光対策コントラストまでテーマごとに個別設計。ワンクリックで即時切替でき、[`THEME_SPEC.md`](../THEME_SPEC.md) に沿って独自 JSON テーマも追加できます。

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva00-kai.jpg" alt="EVA-00 KAI テーマ" width="100%" /><br />
      <strong>EVA-00 KAI · 零號機・改</strong> &nbsp;<code>eva00-kai</code><br />
      <sub>零号機のアイスシアン＆コバルトブルーを基調とした定番エントリープラグ HUD。八角形 MAGI パネル＆全戦闘演出を搭載。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva01-awakened.jpg" alt="EVA-01 テーマ" width="100%" /><br />
      <strong>EVA-01 TEST TYPE · 初號機・覺醒</strong> &nbsp;<code>eva01-awakened</code><br />
      <sub>ネオングリーン＆初号機パープルの高コントラスト仕様。ナイト・デイともに強烈な存在感。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva02-beast.jpg" alt="EVA-02 テーマ" width="100%" /><br />
      <strong>EVA-02 PRODUCTION · 貳號機・突擊</strong> &nbsp;<code>eva02-beast</code><br />
      <sub>スカーレット＆アンバーの突撃戦闘カラー。高視認レッドライン警告を備えたアグレッシブ仕様。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva08-mari.jpg" alt="EVA-08β マリ テーマ" width="100%" /><br />
      <strong>EVA-08β MARI · 捌號機・狙擊</strong> &nbsp;<code>eva08-mari</code><br />
      <sub>マゼンタ＆ミントシアンの狙撃光学 HUD。<strong>中央収束ツインブレード RPM</strong> と円形照準ギアリングを採用。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/nerv-tactical.jpg" alt="NERV クラシックアンバー テーマ" width="100%" /><br />
      <strong>NERV TACTICAL · NERV 經典琥珀</strong> &nbsp;<code>nerv-tactical</code><br />
      <sub>TV 版発令所モニターにインスパイアされたクラシックアンバー＆クリムゾンの戦術表示。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/seele-monolith.jpg" alt="SEELE モノリス テーマ" width="100%" /><br />
      <strong>SEELE // SOUND ONLY · 黑曜石碑</strong> &nbsp;<code>seele-monolith</code><br />
      <sub>漆黒のモノリス柱・真鍮ダブルライン・CRT 細目盛タコメーター。通常時は端正、警告時は鮮烈な赤が際立つ構成。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/wille-wunder.jpg" alt="WILLE デイライト テーマ" width="100%" /><br />
      <strong>WILLE // AAA WUNDER · 白晝艦橋 (DAY)</strong> &nbsp;<code>wille-wunder</code><br />
      <sub>新劇場版 AAA ヴンダーの白＆コバルト艦橋プレート＋ネオンイエロー大型ギアブロック。晴天逆光下で最強の視認性。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/n-performance.jpg" alt="Hyundai N トラックモード テーマ" width="100%" /><br />
      <strong>HYUNDAI N // TRACK MODE</strong> &nbsp;<code>n-performance</code><br />
      <sub>パフォーマンスブルー＆アクティブレッドの TCR 放送風オーバーレイ。斜切ギアプレート＆シェブロン RPM（非エヴァ仕様）。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/jdm-90s-vfd.jpg" alt="90s JDM VFD テーマ" width="100%" /><br />
      <strong>90s JDM // VFD CLUSTER · 復古螢光</strong> &nbsp;<code>jdm-90s-vfd</code><br />
      <sub>AE86 / S2000 風スモーク VFD 蛍光管メーター。エメラルド→アンバー→レッドの細目盛＆走査線テクスチャ。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/track-clean.jpg" alt="プロ GT テレメトリ テーマ" width="100%" /><br />
      <strong>PRO GT TELEMETRY · 賽道極簡</strong> &nbsp;<code>track-clean</code><br />
      <sub>装飾を排したモノクロ＆シアンの純モータースポーツ解析用クリーン HUD。</sub>
    </td>
  </tr>
</table>

</details>

---

## 主な特徴

| システム | 内容 |
| :--- | :--- |
| **Jerk スプリング減衰コックピット** | 2次ばね減衰＋加加速度（`ΔG/Δt`）物理で 3 層パララックスを駆動。急制動の突っ込みや切り返しの慣性揺れをリアルに再現。 |
| **トレイルブレーキング＆グリップ限界** | セッション上位 99% からタイヤ限界 G を自動校正。2秒軌跡を **赤(制動)→黄(移行)→青(加速)** で色分けし、限界付近で外周リングが弾性発光。 |
| **シンクロ率 `SYNC` 100% 突破** | エンジン負荷とタイヤグリップ飽和度を統合し、限界コーナリング時に `SYNC` が `100%` を超えて白熱点滅。 |
| **曲面バイザー＆3D ジャイロマップ** | 凹面キャノピー投影＋放射状色収差（WebGL↔FFmpeg 1:1 一致）。3D コース図が G に応じて傾き、世界 76 サーキット内蔵（日本11・大中華19・北米27・欧州12 等）＋ワンクリック S/F 設定対応。 |
| **NERV 戦術テレメトリタイムライン** | ラップ区切り・F1 パープル PB 表示・速度スパークライン・急制動/エイペックス/高温イベントピン自動クラスタリング・マグネット式 `IN / OUT` 範囲選択。 |
| **全車種自動学習** | `RPM / 車速` からギア比・レッドラインを自動学習（5MT–10AT / EV 対応）。OBD なし GPS 単体ログでも破綻なく動作。 |
| **戦闘演出＆3D パープル PB レーザー** | 全開スピード線・急制動レッドトンネル・高G旋回アーク・シフト衝撃波に加え、自己ベスト更新時にタイマーが F1 パープル点滅＆3D 立体レーザーを放射。 |
| **右ハンドル RHD ＆ 9:16 縦型対応** | ワンクリックで **左/右ハンドル反転**＆モジュール別左/中央/右配置に対応（右ハンドル車のステアリング干渉を解消）。さらに全 10 テーマ専用の `1080×1920` 縦型レイアウトを内蔵。 |
| **GoPro 単体 GPMF ゼロ設定モード** | 外部ロガーなしで GoPro Hero 5–13 の `.MP4` 単体から内蔵 `GPS9`/`GPS5`＋200Hz `ACCL` 加速度センサーを直接抽出し、取付角度を自動校正（`0.00s` 同期）。 |
| **高速マルチスレッド＋自動 GPU 加速** | Node `worker_threads` + `@napi-rs/canvas` + `SharedArrayBuffer` 並列 LUT 処理 → FFmpeg 直結（macOS VideoToolbox / Windows NVENC・AMF・QSV / Linux VA-API を自動検出＆CPU 自動フォールバック）、ラップ別一括出力＆PNG スクショ対応。 |

---

<details>
<summary><strong>対応カメラ＆テレメトリ同期（GoPro 単体 / DJI / Insta360 / Dragy / RaceChrono / AiM / GPX）</strong></summary>

<br />

| ソース | 同期方式 | 備考 |
| :--- | :--- | :--- |
| **GoPro Hero 5–13（動画単体・ログ不要）** | 内蔵 `gpmd` `GPS9`/`GPS5` + `ACCL` IMU | テレメトリ欄空欄でOK！3軸回帰でカメラ取付角を自動校正（`0.00s` 同期） |
| **GoPro Hero 11 / 12 / 13 + 外部ログ** | 内蔵 `gpmd` `GPS9` UTC | ミリ秒精度で自動同期 |
| **GoPro Hero 5–10 + 外部ログ** | 内蔵 `gpmd` `GPSU` UTC | UTC 自動同期 |
| **DJI / Insta360 / iPhone / ドラレコ** | `creation_time` 粗同期＋手動補正 | 秒単位の粗調整＋`±2.0s` スライダー＆`±10ms`/`±50ms` 微調整 |

**対応ログ形式：** Dragy Lap (`.vbo`)、RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo` / `[laptiming]` 対応)、RaceChrono v3 (`.csv`)、AiM Race Studio / Solo / MyChron (`.csv`)、RaceBox / TrackAddict / 汎用 (`.csv`)、GPX 1.0/1.1 (`.gpx`)。

</details>

<details>
<summary><strong>CLI バッチ書き出し＆カスタムテーマ</strong></summary>

<br />

```bash
# ベストラップを零号機・改テーマで書き出し
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# GoPro 動画単体から 9:16 縦型ショートを直接書き出し（外部ログ不要！）
node scripts/cli-export.js --mp4 /path/to/GX010034.MP4 --best-lap --aspect 9:16 --theme eva00-kai --out Reels_GoPro.mp4
```

`themes/` に `.theme.json` を追加（または UI の **JSON読込**）するだけで独自テーマを作成可能です。スキーマ詳細は [`THEME_SPEC.md`](../THEME_SPEC.md) を参照してください。

</details>

<details>
<summary><strong>フォント・謝辞・ロードマップ・ライセンス</strong></summary>

<br />

- **フォント：** システムに `FOT-Matisse Pro` がある場合は自動使用（商用フォント非同梱）。無料代替には [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho) がおすすめです。
- **インスピレーション：** エヴァンゲリオンのエントリープラグ / NERV / MAGI UI、および [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD)。
- **今後の予定：** 走行距離同期による 2 ラップ並列比較（Side-by-Side + リアルタイム Delta）、任意合成コックピット SFX ミックス（v2）。[`lib/tracks-db.js`](../lib/tracks-db.js) へのコース追加 PR も歓迎します。
- **免責事項：** 本プロジェクトは非営利の個人ファン制作ツールであり、株式会社カラーおよび『新世紀エヴァンゲリオン』公式とは一切関係ありません。
- **ライセンス：** [MIT License](../LICENSE)。

</details>
