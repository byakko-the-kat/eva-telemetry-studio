<p align="center">
  <img src="./banner.svg" alt="EVA Telemetry Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md">English</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hans.md">简体中文</a> &nbsp;|&nbsp;
  <a href="./README.zh-Hant.md">繁體中文</a> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <strong>한국어</strong>
</p>

<p align="center">
  서킷 온보드 영상을 곡면 바이저 <strong>에반게리온 엔트리 플러그 콕핏 HUD</strong>로 바꿔 보세요.<br />
  브라우저 60fps 실시간 WebGL 프리뷰 · 멀티스레드 Skia + FFmpeg 고속 내보내기 · 헤드리스 브라우저 불필요.
</p>

<p align="center">
  <img src="./hero-cockpit.jpg" alt="EVA-00 KAI 곡면 바이저 콕핏 HUD" width="100%" />
</p>

<p align="center">
  <img src="./hard-braking.jpg" alt="급제동 레드 효과 및 고온 비상경보" width="49.4%" />
  <img src="./magi-outro.jpg" alt="베스트 랩 MAGI 결과 리포트 카드" width="49.4%" />
</p>

---

## 빠른 시작

**Node.js 20+** 와 **FFmpeg**(macOS `brew install ffmpeg` / Windows `winget install Gyan.FFmpeg` / Linux `sudo apt install ffmpeg`)를 설치한 뒤 실행합니다:

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

브라우저에서 **http://127.0.0.1:4000** 을 열면 내장 **TOKYO-3 시뮬레이션 데모**로 즉시 모든 HUD와 효과를 체험할 수 있습니다. 내 영상은 우측 상단 **`+ 불러오기`**로 대용량 복사 없이 바로 로드합니다.

---

## 핵심 기능

| 시스템 | 설명 |
| :--- | :--- |
| **곡면 바이저 & 광학 색수차** | 오목 캐노피 렌즈 왜곡과 방사형 색수차를 실시간 WebGL 프리뷰와 FFmpeg 내보내기에서 1:1 동일하게 구현. |
| **G포스 콕핏 관성 흔들림** | 코너링 롤, 급제동 다이브, 가속 반동, 고RPM 미세 진동이 3레이어 깊이 시차로 자연스럽게 반응. |
| **3D 홀로그램 서킷 맵** | 전 세계 어느 서킷이든 GPS로 3D 맵·속도 히트맵·4초 궤적을 자동 생성 (46개 서킷 내장 + 원클릭 결승선 설정). |
| **모든 차량 자동 학습** | `RPM / 속도` 분포를 자동 클러스터링해 기어비와 레드라인을 학습. OBD 없는 GPS 단독 로그도 깔끔하게 표시. |
| **전투 & 랩타임 연출** | 풀스로틀 속도선, 급제동 레드 터널, 고G 아크, 업/다운시프트 펄스, 피니시 4초 고정 & 신기록 레이저, 3.2초 MAGI 결과 카드. |
| **고속 백그라운드 큐** | Node `worker_threads` + Rust/Skia + 제로카피 `SharedArrayBuffer` → FFmpeg 직결 (macOS VideoToolbox / Win·Linux x264·x265 자동 전환). |
| **5개 테마 & 5개 언어** | `EVA-00 KAI`, `EVA-01`, `EVA-02`, `NERV TACTICAL`, `PRO GT` 기본 제공. `KM/H ↔ MPH`, `°C ↔ °F`, 원작 일본어 HUD 표기 지원. |

---

<details>
<summary><strong>카메라 및 텔레메트리 동기화 지원</strong></summary>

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

브라우저 없이 터미널에서 바로 렌더링할 수 있습니다:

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
- **로드맵:** 트랙 거리(`lapDistM`) 기준 2랩 동시 비교(Side-by-Side + 실시간 델타). [`lib/tracks-db.js`](../lib/tracks-db.js) 서킷 추가 PR도 환영합니다.
- **면책 조항:** 본 프로젝트는 비영리 팬 메이드 모터스포츠 텔레메트리 도구이며 khara, Inc. 또는 *신세기 에반게리온*과 공식적인 관련이 없습니다.
- **라이선스:** [MIT License](../LICENSE).

</details>
