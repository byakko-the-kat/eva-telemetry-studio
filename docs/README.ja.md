<p align="center">
  <img src="./banner.svg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md">English</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hans.md">简体中文</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hant.md">繁體中文</a> &nbsp;|&nbsp;
  <strong>日本語</strong> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p align="center">
  サーキット車載映像を、曲面バイザー越しに見る <strong>エヴァ・エントリープラグ風コックピット HUD</strong> へ。<br />
  60fps WebGL リアルタイムプレビュー・マルチスレッド Skia + FFmpeg 高速書き出し（ヘッドレスブラウザ不要）。
</p>

<p align="center">
  <img src="./hero-cockpit.jpg" alt="EVA-00 KAI 曲面バイザー HUD" width="100%" />
</p>

<p align="center">
  <img src="./hard-braking.jpg" alt="急制動レッド演出と非常事態アラート" width="49.4%" />
  <img src="./magi-outro.jpg" alt="ベストラップ MAGI 作戦結果報告カード" width="49.4%" />
</p>

---

## クイックスタート

**Node.js 20+** と **FFmpeg**（macOS `brew install ffmpeg` / Windows `winget install Gyan.FFmpeg` / Linux `sudo apt install ffmpeg`）を用意して実行します：

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

ブラウザで **http://127.0.0.1:4000** を開くと、内蔵の **TOKYO-3 デモ走行データ** ですぐに全エフェクトを試せます。自分の映像を読み込む際は右上の **`+ 読込`** からローカルパスを指定するだけ（大容量ファイルのコピー不要）。

---

## 主な特徴

| システム | 内容 |
| :--- | :--- |
| **曲面バイザー＆光学色収差** | 凹面キャノピー投影と放射状の色収差を WebGL プレビューと FFmpeg 書き出しで 1:1 完全再現。 |
| **G慣性コックピット揺れ** | 横Gロール・ブレーキングダイブ・加速プルバック・高回転微振動が 3 層パララックスで連動。 |
| **3D ホログラムコース図** | 世界中のあらゆるサーキットを GPS から 3D 投影（速度ヒート色・4 秒軌跡・世界 46 コース内蔵・ワンクリック S/F ライン設定）。 |
| **車種を問わず自動学習** | `RPM / 車速` からギア比とレッドラインを自動推定。OBD なしの GPS 単体ログでも破綻なく動作。 |
| **戦闘＆ラップ演出** | 全開スピード線・急制動レッドトンネル・高G旋回アーク・シフト衝撃波・コントロールライン 4 秒固定＆記録更新レーザー・末尾 3.2 秒 MAGI リザルトカード。 |
| **高速バックグラウンド出力** | Node `worker_threads` + Rust/Skia + ゼロコピー `SharedArrayBuffer` から FFmpeg へ直結（macOS VideoToolbox / Win・Linux x264・x265 自動対応）。 |
| **5 テーマ＆5 言語 UI** | `零号機・改` / `初号機` / `弐号機` / `NERV 戦術` / `PRO GT` を同梱。`KM/H ↔ MPH`・`°C ↔ °F`・原作準拠の日本語 HUD 表記に対応。 |

---

<details>
<summary><strong>対応カメラ＆テレメトリ同期</strong></summary>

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

ブラウザを開かずにターミナルから直接書き出せます：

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

- **フォント：** システムに `FOT-Matisse Pro` がある場合は自動使用します（商用フォントは同梱していません）。無料の代替フォントには [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho) がおすすめです。
- **インスピレーション：** エヴァンゲリオンのエントリープラグ / NERV / MAGI UI、および [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD)。
- **今後の予定：** 走行距離同期による 2 ラップ並列比較（Side-by-Side + リアルタイム Delta）。[`lib/tracks-db.js`](../lib/tracks-db.js) へのコース追加 PR も歓迎します。
- **免責事項：** 本プロジェクトは非営利の個人ファン制作ツールであり、株式会社カラーおよび『新世紀エヴァンゲリオン』公式とは一切関係ありません。
- **ライセンス：** [MIT License](../LICENSE)。

</details>
