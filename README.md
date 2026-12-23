# 승민의 실험실 (`lab`)

브라우저에서 바로 실행하는 웹 게임 10종, 한글 코딩 웹 IDE(**세종 개발실**) 1종, Android 앱 3종을 모아 소개하는 정적 멀티페이지 웹 프로젝트입니다. 별도 백엔드 없이 GitHub Pages로 제공합니다.

- **운영 사이트**: [seuuung.github.io/lab](https://seuuung.github.io/lab/)
- **에이전트·개발 기준서**: [AGENTS.md](AGENTS.md)

---

## 핵심 기능 및 추적성 매핑 (`FT-01` ~ `FT-17`)

| 기능 ID | 영역 | 요약 | 상세 명세 |
| --- | --- | --- | --- |
| `FT-01` ~ `FT-04` | 메인 포털 (`SCR-01`) | 4단계 카테고리 필터·해시 라우팅, 실사 PBR 3D 귤나무 및 SVG 폴백, WCAG 접근성·AVIF/WebP 최적화, Android 쇼케이스·GA4 | [08-1 메인포털 및 3D귤나무](docs/08_기능명세서/08-1_메인포털_및_3D귤나무.md) |
| `FT-05` ~ `FT-07` | 3D 퍼즐·탐험 (`SCR-02`~`04`) | Shadow Puzzle(+SPTI 인앱 뷰어), 3D 지뢰찾기(4개 모드·즉시 연쇄), Maze Runner(추격·모바일 조이스틱) | [08-2 3D 퍼즐 및 탐험게임](docs/08_기능명세서/08-2_3D_퍼즐_및_탐험게임.md) |
| `FT-08` ~ `FT-10` | 2D 아케이드·퍼즐 (`SCR-05`~`07`) | Neon Slime Jump, Little Loop Bus(한 바퀴 버스), Magnetic Orbit | [08-3 2D 아케이드 및 퍼즐게임](docs/08_기능명세서/08-3_2D_아케이드_및_퍼즐게임.md) |
| `FT-11` ~ `FT-14` | 시뮬레이션·밈 (`SCR-08`~`11`) | Linux Hacker CTF, 지옥의 회원가입, 최원형, 로봇 인증(+수료증) | [08-4 웹시뮬레이션 및 밈게임](docs/08_기능명세서/08-4_웹시뮬레이션_및_밈게임.md) |
| `FT-15` ~ `FT-17` | 세종 개발실 (`SCR-12`) | 한글 언어 AST 해석기·Web Worker 샌드박스, 변수 자동완성·Python 비교·Canvas 그래픽, 플로팅 문서·단일 HTML 빌드 | [08-5 세종개발실 한글웹IDE](docs/08_기능명세서/08-5_세종개발실_한글웹IDE.md) |

---

## 기술 스택

| 계층 | 기술 / 도구 | 비고 |
| --- | --- | --- |
| 마크업·스타일 | HTML5, Modern CSS (`rem`/`clamp`, Scroll-Driven Animation, `forced-colors`) | 프레임워크 없는 정적 구성 (일부 게임은 Tailwind CDN 사용) |
| 클라이언트 로직 | Vanilla JavaScript (ES6+), Web Audio API, Web Worker | 세종 개발실은 자체 한글 Lexer/Parser/AST 해석기 내장 |
| 3D / 2D 그래픽 | Three.js `r128` (PBR·PMREM IBL·`InstancedMesh`·커스텀 셰이더), HTML5 2D Canvas, SVG | 메인 3D 귤나무는 WebGL 실패 시 SVG 폴백 |
| 이미지 최적화 | 반응형 AVIF / WebP (`<picture>`, `srcset`, `sizes`) + 로컬 PNG 폴백 | 메타데이터는 [`docs/외부자산_및_CDN_목록.json`](docs/외부자산_및_CDN_목록.json) 참고 |
| 테스트·검증 | Node.js 내장 `node:test`, 4-Tier 통합 회귀 러너, GA4 검증 스크립트 | Python은 정적 서버 및 세종 개발실 단일 HTML 빌드에 사용 |

---

## 디렉터리 맵

| 경로 | 설명 |
| --- | --- |
| [`index.html`](index.html), [`home.css`](home.css), [`home.js`](home.js) | 메인 포털 화면, 스타일, 필터·접근성·오디오·모션·스크롤 폴백 로직 |
| [`tree3d.js`](tree3d.js), [`sculpture.js`](sculpture.js) | 실사 PBR 3D 귤나무 엔진 및 WebGL 미지원 환경용 SVG 벡터 나무 |
| `assets/thumbnails/` | 게임 썸네일(AVIF/WebP/PNG/SVG) 및 모바일 앱 로컬 폴백 아이콘 |
| `game/` | 웹 게임 10종 및 한글 웹 IDE(`sejong_lab/`) 디렉터리 |
| `tests/` | 4-Tier 회귀 러너, GA4 태그 검증, 메인 및 게임별 단위/플레이스루 테스트 |
| `work/` | 썸네일 캡처·홈 리빌드용 보조 스크립트 및 캡처 파일(런타임 미포함) |
| `docs/` | Obsidian 볼트 호환 설계서·기능명세서(RTM)·변경 이력 |

---

## 로컬 실행·빌드·검증

### 로컬 정적 서버 실행

저장소 루트에서 실행한 뒤 `http://127.0.0.1:8000/`을 엽니다.

```bash
python -m http.server 8000 --bind 127.0.0.1
```

### 세종 개발실 단일 HTML 빌드 (`game/sejong_lab/` 수정 시)

```bash
python game/sejong_lab/build.py
```

### 테스트 및 정적 구문 검사

```bash
node --check home.js && node --check tree3d.js && node --check sculpture.js
node tests/run_all_tests.js
node --test tests/*.test.js
node tests/verify_ga_events.js
node game/sejong_lab/engine.test.js && node game/sejong_lab/worker.test.js && node game/sejong_lab/static.test.js && node game/sejong_lab/docs.test.js && node game/sejong_lab/editor.test.js
```

자동 검사는 실제 모바일 인앱 브라우저의 파일 저장 동작이나 다양한 기기의 WebGL 출력을 대신하지 않으므로, 주요 변경 후에는 실제 브라우저에서 직접 확인합니다.

---

## 문서 목차 (`docs/` — Obsidian 볼트 호환)

`docs/` 폴더를 Obsidian Vault 루트로 열면 모든 문서와 링크를 그래프 뷰·백링크와 함께 탐색할 수 있습니다.

- [AGENTS.md](AGENTS.md) — AI 에이전트 핸드오버·준수 규칙·검증·커밋 컨벤션
- [01. 제품요구사항정의서](docs/01_제품요구사항정의서.md)
- [02. 아키텍처 설계서](docs/02_아키텍처_설계서.md)
- [03. 3D 그래픽 및 성능 명세서](docs/03_3D_그래픽_및_성능_명세서.md)
- [04-0. UI/UX 설계서 개요](docs/04_UI_UX_설계서/04-0_UI_UX_설계서_개요.md)
  - [04-1. 디자인시스템 및 공통 레이아웃](docs/04_UI_UX_설계서/04-1_디자인시스템_및_공통레이아웃.md)
  - [04-2. 하위 프로젝트 화면 및 조작 UX](docs/04_UI_UX_설계서/04-2_하위프로젝트_화면_및_조작UX.md)
- [08-0. 기능명세서 개요 및 전체 RTM](docs/08_기능명세서/08-0_기능명세서_개요.md)
  - [08-1. 메인 포털 및 3D 귤나무](docs/08_기능명세서/08-1_메인포털_및_3D귤나무.md)
  - [08-2. 3D 퍼즐 및 탐험 게임](docs/08_기능명세서/08-2_3D_퍼즐_및_탐험게임.md)
  - [08-3. 2D 아케이드 및 퍼즐 게임](docs/08_기능명세서/08-3_2D_아케이드_및_퍼즐게임.md)
  - [08-4. 웹 시뮬레이션 및 밈 게임](docs/08_기능명세서/08-4_웹시뮬레이션_및_밈게임.md)
  - [08-5. 세종 개발실 한글 웹 IDE](docs/08_기능명세서/08-5_세종개발실_한글웹IDE.md)
- [05. 변경 이력 — 2026-12-23](docs/05_변경이력/2026-12-23.md)
- [외부자산 및 CDN 목록 (JSON)](docs/외부자산_및_CDN_목록.json)
