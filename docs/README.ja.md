<p align="center">
  <img src="./banner-ja.svg" alt="EVA Telemetry Studio" width="100%" />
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

https://github.com/user-attachments/assets/47e8bfc9-ea8f-4e18-acea-c220d887256b

---

## クイックスタート

**Node.js 20+** と **FFmpeg**（`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`）を用意：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

**http://127.0.0.1:4000** を開くと内蔵 **TOKYO-3 デモ** ですぐ全エフェクトを体験可能。右上の **`+ 読込`** から大容量コピーなしで自分の映像を読み込めます。

---

## 主な特徴

| システム | 内容 |
| :--- | :--- |
| **Jerk スプリング減衰コックピット** | 2次ばね減衰＋加加速度（`ΔG/Δt`）物理で 3 層パララックスを駆動。急制動の突っ込みや切り返しの慣性揺れをリアルに再現。 |
| **トレイルブレーキング＆グリップ限界** | セッション上位 99% からタイヤ限界 G を自動校正。2秒軌跡を **赤(制動)→黄(移行)→青(加速)** で色分けし、限界付近で外周リングが弾性発光。 |
| **シンクロ率 `SYNC` 100% 突破** | エンジン負荷とタイヤグリップ飽和度を統合し、限界コーナリング時に `SYNC` が `100%` を超えて白熱点滅。 |
| **曲面バイザー＆3D ジャイロマップ** | 凹面キャノピー投影＋放射状色収差（WebGL↔FFmpeg 1:1 一致）。3D コース図が G に応じて傾き、世界 46 サーキット内蔵＋ワンクリック S/F 設定対応。 |
| **全車種自動学習** | `RPM / 車速` からギア比・レッドラインを自動学習（5MT–10AT / EV 対応）。OBD なし GPS 単体ログでも破綻なく動作。 |
| **戦闘演出＆リザルトカード** | 全開スピード線・急制動レッドトンネル・高G旋回アーク・シフト衝撃波・コントロールライン 4 秒固定＆記録更新レーザー・末尾 3.2 秒 MAGI リザルトカード。 |
| **高速マルチスレッド出力** | Node `worker_threads` + `@napi-rs/canvas` (Rust/Skia) + ゼロコピー `SharedArrayBuffer` → FFmpeg 直結（macOS VideoToolbox / Win・Linux x264・x265）、5 テーマ＆5 言語同梱。 |

---

## スタジオ画面

<p align="center">
  <img src="./studio-ja.jpg" alt="EVA Telemetry Studio — リアルタイム曲面プレビュー＆MAGI 操作コンソール（日本語）" width="100%" />
</p>

---

<details>
<summary><strong>対応カメラ＆テレメトリ同期（GoPro / DJI / Insta360 / Dragy / RaceChrono）</strong></summary>

<br />

| ソース | 同期方式 | 備考 |
| :--- | :--- | :--- |
| **GoPro Hero 11 / 12 / 13** | 内蔵 `gpmd` `GPS9` UTC | そのままミリ秒精度で自動同期 |
| **GoPro Hero 5–10** | 内蔵 `gpmd` `GPSU` UTC | UTC 自動同期 |
| **DJI / Insta360 / iPhone / ドラレコ** | `creation_time` 粗同期＋手動補正 | 秒単位の粗調整＋`±2.0s` スライダー＆`±10ms`/`±50ms` 微調整 |

**対応ログ形式：** Dragy Lap (`.vbo`)、RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo` / `[laptiming]` 対応)、RaceChrono v3 (`.csv`)。

</details>

<details>
<summary><strong>CLI バッチ書き出し＆カスタムテーマ</strong></summary>

<br />

```bash
# ベストラップを零号機・改テーマで書き出し
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# 任意区間を初号機テーマ・30fps で書き出し
node scripts/cli-export.js --start 245 --end 265 --fps 30 --theme eva01-awakened --out EVA01_Clip.mp4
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
