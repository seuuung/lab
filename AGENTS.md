# AGENTS.md — 승민의 실험실 (`lab`)

이 문서는 **승민의 실험실 (`lab`)** 저장소에서 작업하는 AI 에이전트와 개발자를 위한 핸드오버·개발·검증·문서화·커밋 기준 문서입니다.

---

## 1. 프로젝트 개요 및 핵심 목표

- **프로젝트명**: 승민의 실험실 (`lab`)
- **배포 형태**: 별도 번들러 없는 정적 멀티페이지 웹 사이트 (GitHub Pages: `https://seuuung.github.io/lab/`)
- **핵심 구성**:
  - **메인 포털**: 카테고리 필터(전체·게임·웹·모바일 앱), 실사 PBR 3D 귤나무(`tree3d.js`) 및 WebGL 미지원 환경용 SVG 벡터 나무(`sculpture.js`), 14개 프로젝트 쇼케이스
  - **웹 게임 10종 (`game/`)**: 3D 퍼즐·탐험(Shadow Puzzle, 3D 지뢰찾기, Maze Runner), 2D 아케이드·퍼즐(Neon Slime Jump, Little Loop Bus, Magnetic Orbit), 시뮬레이션·밈 게임(Linux Hacker CTF, 지옥의 회원가입, 최원형, 로봇 인증)
  - **웹 앱 1종 (`game/sejong_lab/`)**: 한글 프로그래밍 언어 Web Worker 샌드박스 IDE (**세종 개발실**)
  - **모바일 앱 링크 3종**: Google Play 스토어 연결(온식, Spatial Mine, SelPick)
- **핵심 목표**: 외부 서버 없이 브라우저에서 바로 실행되는 가볍고 접근 가능한 정적 웹 경험 유지, 모바일·데스크톱 반응형 안정성 확보, Obsidian 호환 문서화 체계(`docs/`) 지속 유지.

---

## 2. 최우선 준수 규칙

1. **한국어 작성**: 모든 답변, 설계서, 기능명세서, 변경 이력, 커밋 설명은 한국어로 작성합니다(코드 심볼·식별자·CLI 명령·스펙 원문 키워드 제외).
2. **모호 시 선질문**: 요구사항, 디자인 변경 범위, 데이터 안전성이 모호하면 추측하지 말고 먼저 사용자에게 질문합니다.
3. **임의 추가 금지**: 사용자가 요청하지 않은 신규 기능·UI·외부 의존성·API를 임의로 추가하지 않습니다.
4. **더미 데이터 금지**: 명시적 요청이 없는 한 더미 데이터나 가짜 성공 알림(시뮬레이션 가정)을 넣지 않습니다.
5. **과장·단정 표현 금지**: 근거 없는 완전성 수치나 과장된 단정 표현을 코드 주석, 문서, 보고서에 적지 않습니다.
6. **설정·상수 분리**: 반복되는 색상 토큰, 게임 규칙 상수, 외부 자산 메타데이터는 CSS 커스텀 프로퍼티나 상수 객체·JSON 파일로 분리하고 불필요한 하드코딩을 피합니다.
7. **삭제 잔여물 정리**: 기능을 삭제하거나 교체할 때 미사용 코드, 죽은 CSS, 깨진 문서 링크를 남기지 않고 함께 정리합니다.
8. **원인 파악 우선**: 수정 전 관련 코드·테스트·브라우저 동작 원인을 먼저 확인하고 최소 범위의 완전한 계획을 세웁니다.
9. **검증 및 수동 확인 절차 안내**: 자동 테스트 실행 결과(실행 명령·통과 건수·미실행 범위)와 함께 사용자가 브라우저에서 직접 확인할 수 있는 수동 검증 시나리오를 안내합니다.

---

## 3. 로컬 환경, 빌드·단위 테스트·정적 검사·실행 명령

### 3.1. 로컬 실행

저장소 루트에서 정적 서버를 띄운 뒤 `http://127.0.0.1:8000/`에 접속합니다.

```bash
python -m http.server 8000 --bind 127.0.0.1
```

- `game/sejong_lab/`은 Web Worker를 사용하므로 `file://` 대신 로컬 HTTP 서버 실행을 권장합니다.

### 3.2. 빌드 (세종 개발실 단일 파일 HTML 생성)

메인 포털과 대부분 게임은 별도 빌드 없이 정적 파일을 직접 제공합니다. `game/sejong_lab/`의 템플릿·스크립트·문서를 수정한 경우에만 단일 HTML 빌드를 실행합니다.

```bash
python game/sejong_lab/build.py
```

### 3.3. 정적 구문 검사 및 전체 테스트 명령

**통합 검증 명령 (POSIX/Bash 기준):**

```bash
node --check home.js && node --check tree3d.js && node --check sculpture.js && node tests/run_all_tests.js && node --test tests/*.test.js && node tests/verify_ga_events.js && node game/sejong_lab/engine.test.js && node game/sejong_lab/worker.test.js && node game/sejong_lab/static.test.js && node game/sejong_lab/docs.test.js && node game/sejong_lab/editor.test.js
```

**개별 스위트 실행:**

- 4-Tier 통합 회귀 러너: `node tests/run_all_tests.js` (`tier1_feature_test.js` ~ `tier4_realworld_test.js`)
- 메인 화면 인터랙션: `node --test tests/home_interactions.test.js`
- GA4 계측 태그·이벤트 검증: `node tests/verify_ga_events.js`
- 게임별 단위·플레이스루 테스트: `node --test tests/hacking_playthrough.test.js tests/magnetic_orbit_controls.test.js tests/maze_chase_flow.test.js tests/maze_chase_rules.test.js tests/maze_generation.test.js tests/maze_mobile_controls.test.js tests/minesweeper_generation.test.js tests/signal_room_playthrough.test.js tests/slime_jump_responsive.test.js`
- 세종 개발실 테스트: `game/sejong_lab/` 디렉터리 내 `engine.test.js`, `worker.test.js`, `static.test.js`, `docs.test.js`, `editor.test.js`

---

## 4. 아키텍처 및 핵심 디렉터리·모듈 맵

| 경로 | 역할 | 비고 |
| --- | --- | --- |
| [`index.html`](index.html), [`home.css`](home.css), [`home.js`](home.js) | 메인 포털 마크업·스타일·필터/오디오/모션/진행 바 로직 | Vanilla HTML/CSS/JS, 반응형 AVIF/WebP |
| [`tree3d.js`](tree3d.js), [`sculpture.js`](sculpture.js) | 실사 PBR 3D 귤나무(Three.js r128) 및 SVG 벡터 폴백 | WebGL/CDN 실패·컨텍스트 손실 시 SVG 자동 전환 |
| `assets/thumbnails/` | 게임 아트워크(AVIF/WebP/PNG/SVG) 및 모바일 앱 로컬 폴백 아이콘 | 메타데이터는 [`docs/외부자산_및_CDN_목록.json`](docs/외부자산_및_CDN_목록.json) 참고 |
| `game/shadow_puzzle/` | 3D 그림자 퍼즐 + SPTI 결과 카드·인앱 이미지 뷰어 | Three.js r128 + Tailwind CDN |
| `game/3D_ minesweeper/` | N×N×N 3D 지뢰찾기 (`board.js` 생성/풀이 + `script.js` 렌더링) | 경로에 공백 포함(`3D_%20minesweeper`) 주의 |
| `game/maze_escape/` | 3D 미로 탐험 + 추격 규칙(`chase_rules.js`) + 가상 조이스틱 | Three.js r128 + PointerLockControls |
| `game/slime_jump/` | 2D Canvas 수직 점프 아케이드 | 외부 CDN 없음 |
| `game/signal_room/` | 한 바퀴 버스 (`Little Loop Bus`) 2D Canvas 순환 퍼즐 (`rules.js`, `game.js`) | 외부 CDN 없음 |
| `game/Magnetic_Orbit/` | 2D Canvas 자기장 궤도 생존 게임 | Tailwind CDN |
| `game/hacking/` | Linux 터미널 기반 해커 CTF 시뮬레이션 | MathJax CDN |
| `game/sign_up_for_hell/` | 밈 퍼즐 — 지옥의 회원가입 | Tailwind CDN + MathJax |
| `game/choi_circle/` | 밈 인터랙션 — 최원형 | 단일 `index.html`, Tailwind + MathJax |
| `game/robot/` | 밈 퍼즐 — 로봇 인증 (`html2canvas` 수료증 포함) | `readme.md`에 개발자 단축키 주의사항 기재 |
| `game/sejong_lab/` | 한글 코딩 웹 IDE (Lexer/Parser/AST + Web Worker + Canvas) | `build.py`로 단일 HTML 빌드 |
| `tests/` | 4-Tier 회귀 러너, GA4 검증, 게임별 단위/플레이스루 테스트 | Node.js 내장 테스트 러너 및 커스텀 러너 혼용 |
| `work/` | 썸네일 캡처·홈 리빌드용 일회성 보조 스크립트 및 캡처 아티팩트 | 런타임 미포함 |
| [`docs/`](docs/01_제품요구사항정의서.md) | Obsidian 볼트 호환 설계서·기능명세서(RTM)·변경 이력 | `docs/`를 Vault 루트로 열어도 모든 링크 동작 |

---

## 5. 핵심 동작·성능·보안·호환성 유의사항 (회귀 방지 체크리스트)

1. **WebGL 및 외부 CDN 장애 내성**: `three.min.js` 로드 실패 또는 `webglcontextlost` 발생 시 `#citrus-tree` SVG 귤나무가 즉시 대체 동작해야 하며, 14개 프로젝트 카드는 JavaScript 없이도 탐색 가능해야 합니다.
2. **외부 리소스 보안 (SRI · Referrer · DOM Sink)**: 버전 고정 CDN 스크립트(`three.min.js`)에는 `integrity`, `crossorigin="anonymous"`, `referrerpolicy="no-referrer"`를 유지합니다. UI 동적 갱신 시 `innerHTML` 대신 `textContent` / `replaceChildren()`을 사용합니다.
3. **모바일 뷰포트·터치·Safe-Area**: 모든 화면은 `viewport-fit=cover`와 `env(safe-area-inset-*)`를 준수하고, 주요 컨트롤은 최소 44×44 CSS px 터치 타겟을 확보합니다. 3D 캔버스는 `touch-action: pan-y`로 세로 페이지 스크롤을 방해하지 않아야 합니다.
4. **DPR 상한선**: 3D WebGL 렌더러는 모바일 과부하 방지를 위해 `Math.min(window.devicePixelRatio || 1, 2)` 상한을 유지합니다.
5. **접근성 및 모션 설정**:
   - 일반 텍스트는 배경 대비 4.5:1 이상을 유지하고 `@media (forced-colors: active)`에서 활성 탭·포커스 링이 식별되어야 합니다.
   - 토글 버튼의 `aria-pressed`와 동적 라벨이 충돌하지 않도록 관리하며, `prefers-reduced-motion: reduce` 및 `#motion-toggle` 정지 상태를 모든 애니메이션과 3D 셰이더가 존중해야 합니다.
   - 카드 제목 계층(`h1` → `h2` → `h3` 그룹 → `h4` 카드)과 `#top` 앵커 이동 시 선택 필터 유지 동작을 깨뜨리지 않습니다.
6. **하위 프로젝트 경로 및 홈 복귀**: `game/3D_ minesweeper/` 폴더명의 공백을 임의로 변경하면 기존 링크·테스트가 깨지므로 링크 표기 시 `3D_%20minesweeper` 인코딩을 유지합니다. 모든 하위 게임은 메인 포털로 복귀하는 홈 링크를 유지해야 합니다.
7. **GA4 계측 일관성**: `index.html`과 기존 9개 게임의 GA4 태그(`G-T0XQB053HX`) 및 메인 포털 이벤트(`game_enter`, `category_filter`, `profile_click`) 계약을 유지합니다.

---

## 6. 문서화(`docs/`) 및 Git 형상관리 규칙

### 문서화(`docs/`) 및 변경 이력 유지 상세 규칙
1. 모든 신규 문서와 `docs/` 하위 파일명은 한국어로 작성하고, 모든 코드·테스트·문서 참조는 Obsidian·GitHub·IDE 모두에서 동작하는 정확한 상대경로 마크다운 링크(`[표시명](상대경로)`)로 연결한다. (`docs/.obsidian/` 작업 공간 파일은 `.gitignore`의 `.obsidian/` 규칙으로 커밋에서 제외한다.)
2. 기능 추가·수정·삭제 후에는 커밋 전에 관련 설계서(`01`, `02`, `04-*`), 기능명세서 RTM(`08-0` 및 `08-1`~`08-N`), 그리고 `docs/05_변경이력/YYYY-MM-DD.md`를 함께 갱신한다.
3. 삭제한 기능이나 폐기된 파일·상수는 관련 명세와 RTM 및 `related`/푸터 링크에서도 즉시 제거하거나 상태를 정리해 고아 문서나 깨진 링크를 남기지 않는다.
4. `docs/05_변경이력/YYYY-MM-DD.md` 각 항목에는 반드시 **[변경 배경 / 수정 파일 및 동작 / 직접 실행한 빌드·테스트 결과(스위트·건수·미실행 범위) / 사용자 수동 확인 시나리오]** 를 사실대로 기록한다.
5. 과장되거나 단정적인 표현이나 근거 없는 수치를 문서에 적지 않는다.

### Git 커밋 컨벤션 (Conventional Commits)
- `docs:` 문서 생성 및 갱신
- `feat:` 새로운 기능 구현
- `perf:` 처리 속도·응답 시간·렌더링·메모리 등 성능 최적화
- `fix:` 버그 및 예외 처리 수정
- `refactor:` 동작 변경 없는 구조·코드 개선
- `test:` 테스트 코드 추가 및 보완
- `chore:` 빌드 설정·의존성·CI·도구 환경 정비
- 커밋 제목은 `<타입>: <한국어 요약>` 형식으로 작성하며(필요 시 `<타입>(<범위>): <한국어 요약>` 선택 사용), 관련 없는 변경을 하나의 커밋에 섞지 않는다.
- 작업 단위 완료 시 반드시 `node tests/run_all_tests.js && node --test tests/*.test.js && node tests/verify_ga_events.js` (및 세종 개발실 수정 시 `game/sejong_lab/*.test.js`) 통과 확인 후 `docs/` 갱신과 함께 커밋한다. (원격 저장소 `push`는 명시적 요청 시에만 수행한다.)
