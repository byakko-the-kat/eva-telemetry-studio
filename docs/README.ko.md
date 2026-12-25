<p align="center">
  <img src="./banner-ko.svg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md">English</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hans.md">简体中文</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hant.md">繁體中文</a> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <strong>한국어</strong>
</p>

<p align="center">
  서킷 온보드 영상을 <strong>G포스 반응형 에반게리온 엔트리 플러그 콕핏 HUD</strong>로 변환합니다.<br />
  60fps WebGL 곡면 프리뷰 · 멀티스레드 Skia + FFmpeg 고속 내보내기 · 헤드리스 브라우저 불필요.
</p>

https://github.com/user-attachments/assets/47e8bfc9-ea8f-4e18-acea-c220d887256b

---

## 빠른 시작

**Node.js 20+** 와 **FFmpeg**(`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`) 설치 후 실행합니다:

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

**http://127.0.0.1:4000** 접속 시 내장 **TOKYO-3 데모**로 즉시 모든 HUD와 효과를 체험할 수 있으며, 우측 상단 **`+ 불러오기`**로 대용량 복사 없이 로컬 영상을 바로 로드합니다.

---

## 핵심 기능

| 시스템 | 설명 |
| :--- | :--- |
| **Jerk 스프링-댐퍼 콕핏 물리** | 2차 스프링 감쇠 + 저크(`ΔG/Δt`) 물리 모델로 3레이어 시차를 구동 — 급제동 쏠림과 연속 코너 반동을 생생하게 구현. |
| **트레일 브레이킹 & 그립 한계 링** | 세션 상위 99% G값으로 타이어 한계를 자동 보정. 2초 궤적을 **빨강(제동)→노랑(전환)→청록(가속)**으로 표시하며 한계 근접 시 외곽 링이 탄성 발광. |
| **동기화율 `SYNC` 100% 돌파** | 엔진 출력과 타이어 그립 포화도를 결합해 한계 주행 시 `SYNC`가 `100%`를 돌파하며 화이트 오버드라이브 점멸. |
| **곡면 바이저 & 3D 자이로 맵** | 오목 캐노피 투영 + 방사형 색수차(WebGL↔FFmpeg 1:1 일치). 3D 홀로그램 서킷이 G포스에 맞춰 기울어지며 46개 서킷 내장 + 원클릭 결승선 지정. |
| **모든 차량 자동 학습** | `RPM / 속도`로 기어비와 레드라인 자동 학습(5MT–10AT / EV 지원). OBD 없는 GPS 단독 로그도 깔끔하게 표시. |
| **전투 연출 & MAGI 결과 카드** | 풀스로틀 속도선, 급제동 레드 터널, 고G 아크, 업/다운시프트 펄스, 피니시 4초 고정 & 신기록 레이저, 3.2초 MAGI 결과 리포트 카드. |
| **멀티스레드 Skia 고속 내보내기** | Node `worker_threads` + `@napi-rs/canvas` (Rust/Skia) + 제로카피 `SharedArrayBuffer` → FFmpeg 직결(macOS VideoToolbox / Win·Linux x264·x265), 5 테마 & 5 언어 내장. |

---

## 스튜디오 인터페이스

<p align="center">
  <img src="./studio-ko.jpg" alt="EVA Telemetry Studio — 실시간 곡면 프리뷰 및 MAGI 콘솔 (한국어)" width="100%" />
</p>

---

<details>
<summary><strong>카메라 및 텔레메트리 동기화 지원（GoPro / DJI / Insta360 / Dragy / RaceChrono）</strong></summary>

<br />

| 소스 | 자동 동기화 방식 | 비고 |
| :--- | :--- | :--- |
| **GoPro Hero 11 / 12 / 13** | 내장 `gpmd` `GPS9` UTC | 별도 설정 없이 밀리초 단위 자동 동기화 |
| **GoPro Hero 5–10** | 내장 `gpmd` `GPSU` UTC | 자동 UTC 정렬 |
| **DJI / Insta360 / iPhone / 블랙박스** | `creation_time` + 오프셋 미세 조정 | 초 단위 오프셋 + `±2.0s` 슬라이더 & `±10ms`/`±50ms` 버튼 |

**지원 포맷:** Dragy Lap (`.vbo`), RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo`, `[laptiming]` 지원), RaceChrono v3 (`.csv`).

</details>

<details>
<summary><strong>CLI 배치 내보내기 및 커스텀 테마</strong></summary>

<br />

```bash
# 베스트 랩을 EVA-00 KAI 테마로 내보내기
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# 지정 구간을 EVA-01 테마 · 30fps로 내보내기
node scripts/cli-export.js --start 245 --end 265 --fps 30 --theme eva01-awakened --out EVA01_Clip.mp4
```

`themes/` 폴더에 `.theme.json` 파일을 넣거나 UI의 **JSON 가져오기**를 눌러 나만의 테마를 추가하세요. 전체 스키마는 [`THEME_SPEC.md`](../THEME_SPEC.md)에서 확인할 수 있습니다.

</details>

<details>
<summary><strong>폰트, 크레딧, 로드맵 및 라이선스</strong></summary>

<br />

- **폰트:** 시스템에 `FOT-Matisse Pro`가 설치되어 있으면 자동 적용됩니다 (상용 폰트 미포함). 무료 오픈소스 대안으로는 [**Shippori Mincho**](https://fonts.google.com/specimen/Shippori+Mincho)를 권장합니다.
- **영감:** 에반게리온 엔트리 플러그 / NERV / MAGI UI 및 [`idrive7-EVAHUD`](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD).
- **로드맵:** 트랙 거리(`lapDistM`) 기준 2랩 동시 비교(Side-by-Side + 실시간 델타), 선택형 EVA 콕핏 마이크로 SFX 믹스(v2). [`lib/tracks-db.js`](../lib/tracks-db.js) 서킷 추가 PR도 환영합니다.
- **면책 조항:** 본 프로젝트는 비영리 팬 메이드 모터스포츠 텔레메트리 도구이며 khara, Inc. 또는 *신세기 에반게리온*과 공식적인 관련이 없습니다.
- **라이선스:** [MIT License](../LICENSE).

</details>
