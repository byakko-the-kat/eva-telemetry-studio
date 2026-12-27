<p align="center">
  <img src="./banner-ko.jpg" alt="EVA Telemetry Studio" width="100%" />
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

<p align="center">
  <code>10가지 내장 테마</code> &nbsp;·&nbsp;
  <code>16:9 &amp; 9:16 릴스</code> &nbsp;·&nbsp;
  <code>좌/우핸들 배치</code> &nbsp;·&nbsp;
  <code>GoPro 단독 GPS+IMU</code> &nbsp;·&nbsp;
  <code>76개 서킷</code>
</p>

https://github.com/user-attachments/assets/ef7fd208-c2b2-4140-90df-648074ba8ec4

---

## 다운로드 (설치/설정 불필요 · 추천)

**Node.js나 FFmpeg를 따로 설치할 필요가 없습니다** — 모든 런타임이 기본 내장되어 있습니다!

> **[최신 릴리스 다운로드 (Windows / macOS)](https://github.com/byakko-the-kat/eva-telemetry-studio/releases/latest)**

| 플랫폼 | 패키지 | 실행 방법 |
| :--- | :--- | :--- |
| **Windows 10 / 11 (x64)** | `EVA-Telemetry-Studio-v*-Windows-x64.zip` | ZIP 압축 해제 → **`EVA Telemetry Studio.exe`** 더블클릭 *(최초 SmartScreen 경고 시: **추가 정보 → 실행**)* |
| **macOS Apple Silicon (M1–M4)** | `EVA-Telemetry-Studio-v*-macOS-AppleSilicon.dmg` | **`EVA Telemetry Studio.app`** 을 **응용 프로그램**으로 드래그 → 실행 *(macOS 15+ 최초: **시스템 설정 → 개인정보 보호 및 보안 → 확인 없이 열기**)* |
| **macOS Intel (x64)** | `EVA-Telemetry-Studio-v*-macOS-Intel.dmg` | 동일 |

출력된 영상은 **`Videos\EVA Telemetry Studio`**(Windows) 또는 **`~/Movies/EVA Telemetry Studio`**(macOS)에 자동 저장됩니다. 내장 **3D NERV 시뮬레이터 데모**로 즉시 10가지 테마를 체험하고, **`+ 불러오기`**로 GoPro 단독 영상(외부 로거 불필요!)을 바로 불러올 수 있습니다.

<details>
<summary><strong>소스 코드로 직접 실행 (개발자 / Linux)</strong></summary>

**Node.js 20+** 와 **FFmpeg**(`brew install ffmpeg` · `winget install Gyan.FFmpeg` · `sudo apt install ffmpeg`) 설치 후 실행합니다:

```bash
git clone https://github.com/byakko-the-kat/eva-telemetry-studio.git
cd eva-telemetry-studio
npm install
npm start
```

**http://127.0.0.1:4000** 접속 또는 **`Start EVA Studio.command`**(macOS) / **`Start EVA Studio.bat`**(Windows)을 더블클릭하세요.

</details>

---

## 스튜디오 인터페이스

<p align="center">
  <img src="./studio-ko.jpg" alt="EVA Telemetry Studio — 실시간 곡면 프리뷰 및 MAGI 콘솔 (한국어)" width="100%" />
</p>

<details>
<summary><strong>10가지 내장 HUD 테마 갤러리 보기 (클릭하여 펼치기)</strong></summary>

<br />

단순 색상 변경을 넘어 RPM 바 형태, 기어 표시 실루엣, 데이터 카드 구조, 주간 시인성 보호 레이어까지 테마별로 설계되었습니다. 원클릭으로 즉시 전환하거나 [`THEME_SPEC.md`](../THEME_SPEC.md) 가이드로 나만의 JSON 테마를 제작할 수 있습니다.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva00-kai.jpg" alt="EVA-00 KAI 테마" width="100%" /><br />
      <strong>EVA-00 KAI · 零號機・改</strong> &nbsp;<code>eva00-kai</code><br />
      <sub>0호기 시그니처 아이스 시안 &amp; 코발트 엔트리 플러그 HUD. 팔각형 MAGI 상태 카드와 풀 NERV 전투 이펙트.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva01-awakened.jpg" alt="EVA-01 테마" width="100%" /><br />
      <strong>EVA-01 TEST TYPE · 初號機・覺醒</strong> &nbsp;<code>eva01-awakened</code><br />
      <sub>초호기 네온 그린과 퍼플의 고대비 콕핏 디스플레이. 주·야간 서킷 영상 모두에서 강렬한 존재감.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/eva02-beast.jpg" alt="EVA-02 테마" width="100%" /><br />
      <strong>EVA-02 PRODUCTION · 貳號機・突擊</strong> &nbsp;<code>eva02-beast</code><br />
      <sub>돌격 스칼렛 &amp; 앰버 전투 팔레트. 고대비 레드라인 경고와 공격적인 전술 프레임.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/eva08-mari.jpg" alt="EVA-08β 마리 테마" width="100%" /><br />
      <strong>EVA-08β MARI · 捌號機・狙擊</strong> &nbsp;<code>eva08-mari</code><br />
      <sub>마젠타 &amp; 민트 시안 스나이퍼 광학 HUD. <strong>중앙 수렴 트윈 블레이드 RPM</strong>과 원형 조준선 기어 링 적용.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/nerv-tactical.jpg" alt="NERV 클래식 앰버 테마" width="100%" /><br />
      <strong>NERV TACTICAL · NERV 經典琥珀</strong> &nbsp;<code>nerv-tactical</code><br />
      <sub>TVA 원작 NERV 지령실 모니터에서 영감을 얻은 클래식 앰버 &amp; 크림슨 전술 디스플레이.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/seele-monolith.jpg" alt="SEELE 모노리스 테마" width="100%" /><br />
      <strong>SEELE // SOUND ONLY · 黑曜石碑</strong> &nbsp;<code>seele-monolith</code><br />
      <sub>브루탈리즘 흑요석 모노리스 카드, 브라스 더블 라인, CRT 세밀 눈금 RPM — 절제된 미니멀리즘과 강렬한 경고 대비.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/wille-wunder.jpg" alt="WILLE 주간 브리지 테마" width="100%" /><br />
      <strong>WILLE // AAA WUNDER · 白晝艦橋 (DAY)</strong> &nbsp;<code>wille-wunder</code><br />
      <sub>신극장판 AAA 분더의 화이트 &amp; 코발트 브리지 카드 + 네온 옐로우 스텐실 기어 블록. 강한 햇빛 아래 최강 가독성.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/n-performance.jpg" alt="Hyundai N 트랙 모드 테마" width="100%" /><br />
      <strong>HYUNDAI N // TRACK MODE</strong> &nbsp;<code>n-performance</code><br />
      <sub>현대 N 퍼포먼스 블루 &amp; 액티브 레드 TCR 중계 스타일. 사선 슬래시 기어 플레이트와 셰브론 RPM (비-에바 전용).</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./themes/jdm-90s-vfd.jpg" alt="90s JDM VFD 테마" width="100%" /><br />
      <strong>90s JDM // VFD CLUSTER · 復古螢光</strong> &nbsp;<code>jdm-90s-vfd</code><br />
      <sub>AE86 / S2000 감성의 스모크드 VFD 형광 계기판. 에메랄드→앰버→코랄 CRT 눈금과 스캔라인 질감.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./themes/track-clean.jpg" alt="프로 GT 텔레메트리 테마" width="100%" /><br />
      <strong>PRO GT TELEMETRY · 賽道極簡</strong> &nbsp;<code>track-clean</code><br />
      <sub>불필요한 장식을 배제한 모노크롬 &amp; 시안 순수 모터스포츠 분석용 클린 HUD.</sub>
    </td>
  </tr>
</table>

</details>

---

## 핵심 기능

| 시스템 | 설명 |
| :--- | :--- |
| **Jerk 스프링-댐퍼 콕핏 물리** | 2차 스프링 감쇠 + 저크(`ΔG/Δt`) 물리 모델로 3레이어 시차를 구동 — 급제동 쏠림과 연속 코너 반동을 생생하게 구현. |
| **트레일 브레이킹 & 그립 한계 링** | 세션 상위 99% G값으로 타이어 한계를 자동 보정. 2초 궤적을 **빨강(제동)→노랑(전환)→청록(가속)**으로 표시하며 한계 근접 시 외곽 링이 탄성 발광. |
| **동기화율 `SYNC` 100% 돌파** | 엔진 출력과 타이어 그립 포화도를 결합해 한계 주행 시 `SYNC`가 `100%`를 돌파하며 화이트 오버드라이브 점멸. |
| **곡면 바이저 & 3D 자이로 맵** | 오목 캐노피 투영 + 방사형 색수차(WebGL↔FFmpeg 1:1 일치). 3D 홀로그램 서킷이 G포스에 맞춰 기울어지며 전 세계 76개 서킷 내장(인제·영암·용인 포함) + 원클릭 결승선 지정. |
| **NERV 전술 텔레메트리 타임라인** | 랩별 구간 표시, F1 퍼플 PB 배지, 속도 스파크라인, 급제동/에이펙스/과열 이벤트 핀 자동 군집화, 호버 실시간 수치 및 자석식 `IN / OUT` 구간 핸들. |
| **모든 차량 자동 학습** | `RPM / 속도`로 기어비와 레드라인 자동 학습(5MT–10AT / EV 지원). OBD 없는 GPS 단독 로그도 깔끔하게 표시. |
| **전투 연출 & 3D 퍼플 PB 레이저** | 풀스로틀 속도선, 급제동 레드 터널, 고G 아크, 업/다운시프트 펄스, 베스트 랩 경신 시 4초 고정 F1 퍼플 점멸 타이머 & 3D 입체 레이저 세리머니. |
| **좌/우핸들 배치 &amp; 9:16 릴스 모드** | 원클릭 **좌핸들 LHD / 우핸들 RHD** 반전 및 모듈별 좌/중앙/우 자유 배치 지원(우핸들 차량 스티어링 간섭 회피), 10가지 테마 모두 전용 `1080×1920` 세로 릴스 레이아웃 포함. |
| **GoPro 단독 GPMF 제로 로거 모드** | 외부 텔레메트리 없이 GoPro Hero 5–13 `.MP4`에서 내장 `GPS9`/`GPS5` + 200Hz `ACCL` IMU를 추출하고 3축 회귀로 거치 각도를 자동 보정(`0.00s` 동기화). |
| **멀티스레드 Skia + 자동 GPU 가속** | Node `worker_threads` + `@napi-rs/canvas` + `SharedArrayBuffer` 병렬 LUT → FFmpeg 직결(**macOS VideoToolbox / Windows NVENC·AMF·QSV / Linux VA-API 자동 감지 및 CPU 안전 폴백**), 전체 랩 일괄 큐 및 PNG 스크린샷 지원. |

---

<details>
<summary><strong>카메라 및 텔레메트리 동기화 지원（GoPro 단독 / DJI / Insta360 / Dragy / RaceChrono / AiM / GPX）</strong></summary>

<br />

| 소스 | 자동 동기화 방식 | 비고 |
| :--- | :--- | :--- |
| **GoPro Hero 5–13 (단독 영상, 로거 불필요)** | 내장 `gpmd` `GPS9`/`GPS5` + `ACCL` IMU | 텔레메트리 칸을 비우세요! 3축 회귀로 장착 각도 자동 보정(`0.00s` 정렬) |
| **GoPro Hero 11 / 12 / 13 + 외부 로거** | 내장 `gpmd` `GPS9` UTC | 별도 설정 없이 밀리초 단위 자동 동기화 |
| **GoPro Hero 5–10 + 외부 로거** | 내장 `gpmd` `GPSU` UTC | 자동 UTC 정렬 |
| **DJI / Insta360 / iPhone / 블랙박스** | `creation_time` + 오프셋 미세 조정 | 초 단위 오프셋 + `±2.0s` 슬라이더 & `±10ms`/`±50ms` 버튼 |

**지원 포맷:** Dragy Lap (`.vbo`), RaceLogic VBOX / Harry's LapTimer / TrackAddict (`.vbo`, `[laptiming]` 지원), RaceChrono v3 (`.csv`), AiM Race Studio / Solo / MyChron (`.csv`), RaceBox / TrackAddict / 일반 (`.csv`), GPX 1.0/1.1 (`.gpx`).

</details>

<details>
<summary><strong>CLI 배치 내보내기 및 커스텀 테마</strong></summary>

<br />

```bash
# 베스트 랩을 EVA-00 KAI 테마로 내보내기
node scripts/cli-export.js --best-lap --theme eva00-kai --out EVA00_BestLap.mp4

# GoPro 단독 영상으로 9:16 릴스 바로 내보내기 (외부 텔레메트리 불필요!)
node scripts/cli-export.js --mp4 /path/to/GX010034.MP4 --best-lap --aspect 9:16 --theme eva00-kai --out Reels_GoPro.mp4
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
