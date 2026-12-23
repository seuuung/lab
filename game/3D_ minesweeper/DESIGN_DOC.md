# 3D 지뢰찾기 (3D Minesweeper) — 종합 설계 문서

iOS 및 Android 크로스 플랫폼 애플리케이션으로 배포하기 위한 **3D 지뢰찾기** 프로젝트의 종합 설계서입니다.
이 문서는 게임의 규칙, 아키텍처, 내부 알고리즘, UI/UX 설계, 렌더링 최적화 등 모든 사항을 구체적으로 문서화하여 **Flutter 기반 모바일 네이티브 마이그레이션**의 지침으로 사용합니다.

---

## 1. 프로젝트 개요

현재 웹 버전의 기준은 [게임 화면](index.html), [보드 생성과 풀이 검증](board.js), [게임 로직](script.js), [화면 스타일](style.css)입니다. 4장의 Dart 모델과 9.3절 이후의 Flutter 프로젝트 구조·코드 예시는 모바일 이식 계획입니다. 웹 동작을 옮길 때는 [기능 명세 FT-06](../../docs/08_기능명세서/08-2_3D_퍼즐_및_탐험게임.md#ft-06)을 함께 참고합니다.

기존 2D 평면 지뢰찾기의 룰을 **3차원 공간(N × N × N 큐브 형태)**으로 확장한 퍼즐 게임입니다.
사용자는 입체적으로 배열된 큐브 블록을 회전시키고, 내부를 파고들며 숨겨진 지뢰를 찾아냅니다.

### 1.1. 타겟 플랫폼 및 확정 기술 스택

| 항목 | 현재 구현 (웹 프로토타입) | 모바일 앱 (확정) |
|---|---|---|
| **프레임워크** | Vanilla HTML/JS | **Flutter** |
| **언어** | JavaScript (ES6+) | **Dart** |
| **3D 렌더링** | Three.js r128 (CDN) | **`three_dart`** + **`flutter_gl`** |
| **3D 헬퍼** | 커스텀 Quaternion 카메라 (순수 JS) | **`three_dart_jsm`** (OrbitControls, Sprite 등) + 커스텀 Quaternion 카메라 |
| **UI 스타일링** | 순수 CSS (Glassmorphism) | **Flutter Widget** + **`ThemeData`** + 커스텀 스타일 시스템 |
| **상태 관리** | 글로벌 `CONFIG` / `STATE` 객체 | **Riverpod** (경량 반응형 전역 상태) |
| **타겟 OS** | 웹 브라우저 | **iOS 14.0+**, **Android 8.0+** |
| **빌드/배포** | 없음 | **Flutter CLI** (`flutter build`) → App Store / Play Store |

### 1.2. 핵심 Flutter 패키지

```yaml
# pubspec.yaml
dependencies:
  flutter:
    sdk: flutter
  three_dart: ^0.0.16          # Three.js의 Dart 포팅 (3D 렌더링 코어)
  three_dart_jsm: ^0.0.16      # Three.js 부가 모듈 (OrbitControls 등)
  flutter_gl: ^0.0.22          # OpenGL ES 바인딩 (네이티브 3D 렌더링)
  flutter_riverpod: ^2.x       # 반응형 전역 상태 관리
  go_router: ^14.x             # 선언적 라우팅
  shared_preferences: ^2.x     # 키-값 기반 로컬 데이터 저장
  wakelock_plus: ^1.x          # 화면 꺼짐 방지
  flutter_native_splash: ^2.x  # 네이티브 스플래시 스크린
  google_fonts: ^6.x           # Google Fonts 동적 로드
```

---

## 2. 게임 규칙 (Game Rules)

1. **목표**: N × N × N 3차원 격자 공간 내 숨겨진 지뢰를 모두 피하고, 안전한 모든 블록을 파내면(Revealed) 승리합니다.
2. **숫자의 의미**: 파낸 블록에 나타나는 숫자는 해당 블록을 감싸는 **면·모서리·꼭짓점이 닿는 최대 26개 블록**에 숨겨진 지뢰의 총개수를 의미합니다.
3. **첫 클릭 안전성**: 플레이어의 첫 번째 '파기' 동작은 무조건 안전합니다. 첫 파기 때 Fisher-Yates 방식으로 후보를 섞어 지뢰를 배치합니다. 그 전에 깃발을 꽂아도 배치가 확정되지 않습니다.
   - 공간이 충분하면 첫 칸과 주변 칸을 함께 보호합니다. 공간이 부족하면 첫 칸만 보호하되, 안전 칸이 두 개뿐이면 두 번째 안전 칸을 첫 칸의 이웃으로 정합니다.
   - 웹 게임은 숫자와 남은 지뢰 수로 풀이를 검증합니다. 추론이 막히면 다른 배치를 시도하고, 필요하면 시작 시 안전 칸을 더 열거나 지뢰를 표시합니다.
4. **패배 조건**: 지뢰가 숨어있는 블록을 '파기' 동작으로 열면 폭발과 함께 게임 오버.
5. **승리 조건**: `(전체 블록 수 - 지뢰 수)`만큼의 안전 블록을 모두 열면 즉시 클리어. 남은 지뢰 위치에 자동으로 깃발이 꽂힙니다.
6. **무제한 깃발**: 표시값은 전체 지뢰 수에서 자동·수동 깃발 수를 뺀 값입니다. 잘못 꽂은 깃발도 포함하므로 음수가 될 수 있습니다. 자동 깃발은 초록색, 직접 꽂은 깃발은 주황색 바탕입니다.
7. **플레이 시간**: 첫 파기부터 분:초로 표시합니다. 메뉴와 도움말에서는 일시 정지하며 승패가 결정되면 결과창과 복기 화면에 최종 시간을 유지합니다. 새 게임은 00:00부터 시작합니다.
8. **복기 모드 (Review)**: 게임 종료 후 실수한 부분과 지뢰 위치를 관찰할 수 있는 관전자 모드를 제공합니다.

### 2.1. 난이도 프리셋

| 난이도 | 격자 크기 | 지뢰 수 | 총 블록 수 |
|:---:|:---:|:---:|:---:|
| 초급 | 3 × 3 × 3 | 4 | 27 |
| 중급 | 5 × 5 × 5 | 15 | 125 |
| 고급 | 7 × 7 × 7 | 50 | 343 |
| 커스텀 | 3~20 | 1 ~ (N³-2) | 27 ~ 8,000 |

**랜덤 모양**은 한 변이 7인 격자에서 십자가·도넛·피라미드·구 중 현재 모양을 제외하고 하나를 고릅니다. 비어 있는 좌표는 이웃과 승리 조건에서 제외합니다. 랜덤 모양과 커스텀 자동 계산은 실제 블록 수의 15%에서 소수점을 버려 지뢰 수를 정합니다(최소 1개).

---

## 3. 조작 모드 및 터치 인터랙션 (Interactions & Modes)

### 3.1. 네 가지 모드와 연쇄 버튼

| 버튼 | 키 | 동작 |
|---|---|---|
| ✋ 이동 | `1` | 드래그로 보드를 평행이동합니다. 탭으로 블록을 열지 않습니다. |
| ⛏️ 파기 | `2` | 깃발이 없는 닫힌 블록을 엽니다. 지뢰가 없고 주변 숫자가 0이면 이웃도 열립니다. |
| 🚩 깃발 | `3` | 닫힌 블록에 깃발을 꽂거나 뺍니다. |
| 🔍 탐색 | `4` | 숫자를 탭해 이웃을 강조하거나 닫힌 블록을 길게 눌러 주변 숫자를 확인합니다. |
| ⚡ 연쇄 | `5` | 선택한 숫자의 조건이 맞으면 즉시 연쇄 파기를 실행합니다. 직전 모드의 활성 표시는 유지됩니다. |

탐색에서 선택한 숫자와 강조는 이동·파기·깃발로 전환해도 유지됩니다. 주변 블록이 열리면 해당 블록의 강조가 사라집니다. 복기에서는 이동과 탐색만 사용합니다.

### 3.2. 마우스·터치·키보드

- 누른 위치에서 8px를 초과해 움직이면 드래그로 처리합니다. 이동 모드에서는 평행이동하고 나머지 모드에서는 회전합니다. 방향키도 같은 방식으로 동작합니다.
- 두 손가락 핀치, 마우스 휠, `+` 또는 `=` 키와 `-` 키로 확대·축소합니다. 🎯 중앙 정렬은 시점과 확대 비율을 초기화합니다.
- 파기·깃발 모드에서 우클릭하면 깃발을 전환합니다. 0.3초 길게 누르기는 탐색 모드에서만 동작합니다.
- 탐색에서 숫자가 겹치면 첫 번째 닫힌 블록 앞에 보이는 숫자들을 가까운 순으로 반복 선택합니다. 단일 숫자를 다시 탭하거나 빈 곳을 탭하면 선택이 풀립니다. `Esc`로도 해제할 수 있습니다.

### 3.3. 연쇄 실행과 오입력 방지

숫자를 선택하면 요약 바에 숫자, 깃발 수, 깃발 없는 닫힌 칸 수가 표시됩니다. `=`는 숫자와 깃발 수가 같다는 뜻이며 깃발의 위치까지 검증하지 않습니다. 실행 조건은 5.5절에 정리했습니다.

첫 파기와 추가 시작 단서를 열 때는 입력 제한을 적용하지 않습니다. 이후 일반 파기나 연쇄 파기로 한 번에 두 칸 이상 열리면 500ms 동안 일반 파기 입력만 무시합니다. 이때도 깃발, 탐색, 연쇄 버튼은 사용할 수 있습니다.

---

## 4. 데이터 모델 및 상태 관리 (State Management)

### 4.1. GameConfig (게임 설정 - 불변)

```dart
class GameConfig {
  static const int gridSize = 5;          // 격자 크기 (N × N × N)
  static const int mineCount = 15;        // 지뢰 개수
  static const double blockSize = 1.0;    // 블록 물리적 크기
  static const double spacing = 1.05;     // 블록 간 간격 (1.0=밀착, 1.05=약간 틈)
  static const double dragThreshold = 8;  // 드래그 판정 임계값 (px)
  static const int longPressDuration = 300; // 꾹 누르기 판정 시간 (ms)
  static const int misclickPreventionDuration = 500; // 일반 파기 제한 시간 (ms)
  static const double highlightScale = 1.4; // 선택한 숫자의 스케일
  static const double autoMineRatio = 0.15; // 자동 지뢰 비율 (15%)
}
```

### 4.2. GameState (게임 상태 - 가변, Riverpod StateNotifier 관리)

```dart
@freezed
class GameState with _$GameState {
  const factory GameState({
    @Default([]) List<Cell> cells,             // Cell 목록 — 모든 셀의 선형 배열
    @Default([]) List<List<List<Cell?>>> cellGrid, // Cell 3D 인덱스 배열 (O(1) 좌표 접근)
    @Default(0) int safeCellsRemaining,         // 남은 안전 셀 카운터 (0이면 승리)
    @Default(true) bool isFirstClick,           // 첫 클릭 여부 (지뢰 배치 트리거)
    @Default(GameStatus.menu) GameStatus status, // menu | playing | won | lost | review
    @Default(GameStatus.playing) GameStatus prevStatus, // 메뉴에서 돌아올 때 복구용
    @Default(GameMode.dig) GameMode currentMode, // dig | flag | highlight | pan
    @Default(0) int minesLeft,                  // HUD 표시용 남은 지뢰 수
    Cell? activeCell,                           // 요약 바에서 선택한 숫자
    @Default('cube') String boardShape,
    @Default(Duration.zero) Duration elapsed,   // 일시 정지 전까지 누적한 시간
    Duration? startedAt,                        // 단조 시계 기준 측정 시작 시점
    Duration? inputLockUntil,                   // 일반 파기 제한 종료 시점
    Cell? hoveredCell,                           // 현재 호버된 셀 (PC 전용)
    @Default([]) List<Cell> highlightedCells,   // 강조 모드에서 밝게 표시된 셀 목록
  }) = _GameState;
}

enum GameStatus { menu, playing, won, lost, review }
enum GameMode { dig, flag, highlight, pan } // 연쇄는 performChording으로 즉시 실행
```

### 4.3. Cell 데이터 구조

```dart
class Cell {
  final int x;                    // 3D 좌표 X
  final int y;                    // 3D 좌표 Y
  final int z;                    // 3D 좌표 Z
  three.Mesh? mesh;               // three_dart 3D 블록 객체
  bool autoFlag;                  // 시작 단서로 표시한 깃발
  bool isMine;                    // 지뢰 여부
  int neighborMines;              // 주변 26칸의 지뢰 수 (0~26)
  CellState state;                // hidden | revealed | flagged

  Cell({
    required this.x,
    required this.y,
    required this.z,
    this.autoFlag = false,
    this.isMine = false,
    this.neighborMines = 0,
    this.state = CellState.hidden,
  });
}

enum CellState { hidden, revealed, flagged }
```

**역참조 관계**: `mesh.userData['cell'] = cell` 설정으로 Mesh → Cell 간 O(1) 접근 보장.

---

## 5. 핵심 알고리즘 (Core Algorithms)

### 5.1. 지뢰 배치와 풀이 검증

```
generateBoard(cells, first, mineCount, getNeighbors):
  1. 첫 칸을 보호하고 공간이 충분하면 이웃도 보호
  2. 나머지 칸을 Fisher-Yates 방식으로 섞어 지뢰를 배치하고 숫자를 계산
  3. 열린 숫자, 이웃 집합의 차이, 남은 지뢰 수로 안전 칸과 지뢰 추론
  4. 막히면 추가 시작 단서를 기록하고 풀이를 계속 진행
  5. 추가 안전 칸과 자동 깃발 수의 합이 가장 적은 후보를 사용
  6. 추가 단서가 없거나 후보 칸 수가 지뢰 수와 같으면 즉시 종료
```

시도 횟수의 상한은 `min(24, ceil(3000 / 실제 블록 수))`입니다. 추론이 막히면 안전 칸을 시작 단서에 추가합니다. 추론이 막힌 상태에서 안전 칸이 하나만 남으면 플레이어가 직접 열도록 지뢰에 깃발을 표시합니다.

### 5.2. 연쇄 오픈 — BFS 큐 기반 (스택 오버플로우 방지)

```
revealCell(startCell):
  if startCell.isMine → 패배 처리
  queue = Queue<Cell>()..add(startCell)
  while queue.isNotEmpty:
    cell = queue.removeFirst()
    if cell.state != CellState.hidden → continue
    cell.state = CellState.revealed, cell.mesh.visible = false
    safeCellsRemaining--
    if cell.neighborMines > 0 → 숫자 Sprite 생성
    else → 주변 26칸 중 hidden인 셀을 queue에 추가
  checkWinCondition()  // ← 전체 BFS 완료 후 단 1회만 호출
```

재귀(DFS) 대신 큐(BFS)를 사용하여 N=20 (8,000블록) 수준에서도 `Stack Overflow` 없이 안전하게 동작합니다.

### 5.3. 3D 인덱스 배열 — O(1) 좌표 접근

```dart
// cellGrid[x][y][z]로 즉시 접근 (선형 탐색 O(N³) 제거)
Cell? getCell(int x, int y, int z) {
  if (x < 0 || y < 0 || z < 0 ||
      x >= gridSize || y >= gridSize || z >= gridSize) return null;
  return state.cellGrid[x][y][z];
}

// 인접 26칸 탐색
List<Cell> getNeighbors(Cell cell) {
  final neighbors = <Cell>[];
  for (int dx = -1; dx <= 1; dx++) {
    for (int dy = -1; dy <= 1; dy++) {
      for (int dz = -1; dz <= 1; dz++) {
        if (dx == 0 && dy == 0 && dz == 0) continue;
        final n = getCell(cell.x + dx, cell.y + dy, cell.z + dz);
        if (n != null) neighbors.add(n);
      }
    }
  }
  return neighbors;
}
```

### 5.4. 승리 판정 — O(1) 카운터 기반

안전한 블록을 새로 열 때마다 `safeCellsRemaining`을 1씩 줄입니다. 한 번의 연쇄 열기가 끝나면 이 값이 0인지 확인해 승리를 판정합니다.

### 5.5. 연쇄 파기 (Chording)

플레이 중 열린 숫자를 선택하고, **주변 깃발 수가 그 숫자와 같고 깃발 없는 닫힌 칸이 하나 이상** 남아 있어야 합니다. 자동 깃발도 셉니다. 연쇄 버튼이나 요약 바를 누르거나 `5` 키를 누르면 해당 칸들을 엽니다. 잘못 꽂은 깃발 때문에 지뢰가 열리면 즉시 패배합니다. 연쇄 후 열 수 있는 이웃이 없으면 선택과 요약 바를 정리합니다.

---

## 6. 렌더링 및 비주얼 시스템 (Rendering & Visuals)

### 6.1. three_dart 렌더링 파이프라인

| 구성 요소 | 설정 | 목적 |
|---|---|---|
| **Renderer** | `three.WebGLRenderer` (`flutter_gl` 바인딩), `antialias: true` | 네이티브 OpenGL ES 고성능 렌더링 |
| **Pixel Ratio** | `math.min(devicePixelRatio, 2)` | 배터리/발열 최적화 |
| **Shadow** | `PCFSoftShadowMap`, 1024×1024 | 부드러운 그림자 |
| **Fog** | `FogExp2(0x1e293b, 0.015)` | 깊이감 연출 |
| **Camera** | `PerspectiveCamera(60°)` | 3D 시점 |
| **Controls** | 커스텀 Quaternion 카메라 (`applyCameraRotation()`) | 극점 제한 없는 360도 자유 회전 |

### 6.2. 텍스처 생성 시스템 — `createCanvasTexture()`

통합 헬퍼 함수로 256×256 Canvas에 배경색과 여러 이모지 레이어를 그려 three_dart 텍스처를 생성합니다.
Flutter에서는 `dart:ui`의 `Canvas`와 `PictureRecorder`를 활용하여 오프스크린 렌더링 후 텍스처로 변환합니다.

```dart
three.Texture createCanvasTexture(Color bgColor, List<TextureLayer> layers)
// layers: [TextureLayer(emoji: '🚩', fontSize: 140, x: 128, y: 128), ...]
```

| 텍스처 | 배경색 | 레이어 구성 |
|---|---|---|
| `texFlag` | `#f59e0b` (노랑) | 🚩 단일 |
| `texMine` | `#ef4444` (빨강) | 💣 단일 |
| `texFlagCorrect` | `#10b981` (초록) | 💣(배경) + 🚩(전경) 겹침 |
| `texFlagFalse` | `#fca5a5` (연빨강) | 🚩(중앙) + ❌(겹침) |

### 6.3. Material Registry 패턴 (`MaterialRegistry`)

기본(base)과 강조(highlight) 쌍을 구조화하여 관리합니다.

```dart
class MaterialRegistry {
  static final hidden = MaterialPair(
    base: three.MeshStandardMaterial({...}),
    highlight: three.MeshStandardMaterial({...}),
  );
  static final hovered = MaterialPair(
    base: three.MeshStandardMaterial({...}),
  );
  static final flagged = MaterialPair(
    base: /* texFlag 적용 */,
    highlight: /* texFlag + emissive */,
  );
  static final mine = MaterialPair(
    base: /* texMine 적용 */,
    highlight: /* texMine + emissive */,
  );
  static final flagCorrect = MaterialPair(
    base: /* texFlagCorrect 적용 */,
    highlight: /* texFlagCorrect + emissive */,
  );
  static final flagFalse = MaterialPair(
    base: /* texFlagFalse 적용 */,
    highlight: /* texFlagFalse + emissive */,
  );
}

class MaterialPair {
  final three.Material base;
  final three.Material? highlight;
  MaterialPair({required this.base, this.highlight});
}
```

`updateCellMaterial(cell)` 함수에서 `MaterialRegistry.xxx.base` / `.highlight`를 직접 참조하여 상태별 머티리얼을 결정합니다.

### 6.4. 게임 종료 시 시각적 피드백

| 상황 | 머티리얼 | 시각 효과 |
|---|---|---|
| **승리 시 자동 깃발** | `MaterialRegistry.flagCorrect.base` | 초록 바탕 + 지뢰 + 깃발 중첩 |
| **패배 시 찾은 지뢰** | `MaterialRegistry.flagCorrect.base` | 동일 (정답 확인) |
| **패배 시 못 찾은 지뢰** | `MaterialRegistry.mine.base` | 빨간 바탕 + 폭탄 노출 |
| **오답 깃발 (False Flag)** | `MaterialRegistry.flagFalse.base` | 연빨강 바탕 + 🚩 + ❌ 표시 |
| **탐색 강조 (일반)** | `MaterialRegistry.hidden.highlight` | 보라색 아우라 |
| **탐색 강조 (깃발)** | `MaterialRegistry.flagged.highlight` | 깃발 텍스처 + 보라색 발광 |
| **탐색 강조 (지뢰, 복기)** | `MaterialRegistry.mine.highlight` | 지뢰 텍스처 + 보라색 발광 |

### 6.5. 숫자 Sprite 시스템

열린 블록에 인접 지뢰 수를 Canvas 기반 Sprite로 표시합니다.

```
색상 팔레트: [없음, #60a5fa, #4ade80, #f87171, #c084fc, #fbbf24, #22d3ee, #f472b6, #e2e8f0]
                1(파랑)  2(초록)  3(빨강)  4(보라)  5(노랑)  6(시안)  7(핑크)  8(회색)
```

- `userData['cell']` 속성으로 Sprite ↔ Cell 양방향 추적
- 기본 스케일은 0.85입니다. 선택한 숫자는 1.4로 키우고 나머지 숫자는 불투명도 0.24로 낮춥니다. 투명 여백이 뒤쪽 숫자를 가리지 않도록 `SpriteMaterial.depthWrite`를 끕니다.

### 6.6. 커스텀 카메라 제어 시스템 (Quaternion 기반)

웹은 `OrbitControls` 스크립트를 CDN에서 불러오지만 인스턴스를 생성하지 않습니다. [카메라 구현](script.js)은 Three.js의 Quaternion과 벡터 연산을 사용합니다.

- `applyCameraRotation()`은 월드 Y축과 카메라의 오른쪽 축을 기준으로 회전합니다. 카메라가 뒤집히면 `camera.up.y` 부호로 좌우 방향을 보정합니다.
- `applyCameraPan()`은 카메라의 오른쪽·위쪽 벡터를 따라 시점을 옮깁니다. 렌더 루프는 중심점의 각 좌표를 `[-1.5N, (N-1) × spacing + 1.5N]` 범위로 제한합니다.
- `fitBoard()`는 화면에서 정보 패널과 조작 영역을 제외해 초기 거리 D를 계산합니다. 시작, 중앙 정렬, 화면 크기 변경 시 보드를 다시 맞춥니다.
- 확대·축소 거리는 최소 `0.8N`, 최대 `max(3.5N, 1.25D)`입니다. N은 격자 한 변의 길이입니다.

---

## 7. UI/UX 설계 (Interface Design)

### 7.1. 웹 화면 구성

| 영역 | 표시 내용과 동작 |
|---|---|
| 상단 | 남은 지뢰 수, 분·초 타이머, 격자 크기 또는 모양과 블록 수, 중앙 정렬, 메뉴 |
| 중앙 | Three.js 보드와 숫자. 탐색 선택에 따라 이웃 블록을 강조합니다. |
| 선택 요약 바 | 숫자, `=` 또는 `≠`, 깃발 수, 깃발 없는 닫힌 칸 수. 연쇄 가능 시 눌러 실행합니다. |
| 조작 영역 | 이동·파기·깃발·탐색 모드와 연쇄 버튼, 현재 조작 안내 또는 시작 단서 안내 |

### 7.2. 시각적 구분

[화면 스타일](style.css)은 어두운 배경 위에 반투명 패널을 표시합니다. 활성 모드는 이동 시 청록색, 파기 시 파란색, 깃발 시 노란색, 탐색 시 보라색입니다. 연쇄가 가능하면 주황색 버튼과 초록색 요약 바로 표시합니다.

### 7.3. 반응형 배치

기본 배치는 하단에 요약 바, 버튼 행, 안내문을 둡니다. 너비 640px 이하 또는 높이 540px 이하에서는 여백과 글자 크기를 줄입니다. 가로 화면에서 높이가 540px 이하이면 왼쪽에 상태와 메뉴, 오른쪽에 세로 버튼 열, 상단 중앙에 요약 바를 둡니다.

### 7.4. 결과와 복기

승리하면 초록색 결과창에 클리어 시간, 패배하면 빨간색 결과창에 플레이 시간을 표시합니다. **복기**는 최종 시간과 지뢰 위치를 유지한 채 보드를 살펴보는 기능입니다. **메뉴로**를 누르면 시작 메뉴가 열립니다.

### 7.5. 시작 메뉴

진행 중인 게임이 있을 때만 **이어서 플레이**가 나타납니다. 초급·중급·고급, 랜덤 모양, 접이식 커스텀 설정에서 새 게임을 시작할 수 있습니다. **게임 방법**에서는 일곱 개의 접이식 항목으로 규칙과 조작을 안내합니다. **실험실 홈**은 메인 페이지로 연결됩니다.

---

## 8. 메모리 관리 및 성능 최적화

### 8.1. Geometry 공유 및 재사용

- `blockGeo` (`BoxGeometry`): 모든 블록이 동일한 인스턴스를 공유
- `edgesGeo` (`EdgesGeometry`): 모든 테두리가 동일한 인스턴스를 공유
- `sharedGeometries = <three.BufferGeometry>{blockGeo, edgesGeo}`: initGame 시 dispose 보호

### 8.2. initGame() 메모리 해제 절차

```
1. Sprite의 material.map.dispose() → material.dispose()
2. Mesh의 자식(LineSegments) → geometry.dispose(공유 제외) → material.dispose()
3. Mesh.clear() (자식 객체 일괄 제거)
4. gridGroup.remove(child)
5. state.cells = [], state.cellGrid = [] (참조 해제)
```

### 8.3. Raycasting 최적화

| 기존 방식 | 개선된 방식 |
|---|---|
| `cells.where().map()` → 매번 Iterable 재생성 | `gridGroup.children` 직접 레이캐스트 |
| `cells.firstWhere(c => c.mesh == hit)` → O(N³) | `hit.userData['cell']` → O(1) |

`onPointerMove` 이벤트에서 특히 효과적이며, N=20 (8,000블록)에서도 GC 부하 없이 60fps를 유지합니다.

### 8.4. 공통 함수 추출로 코드 중복 제거

| 함수 | 역할 | 재사용 위치 |
|---|---|---|
| `createCanvasTexture()` | 이모지 텍스처 생성 | 깃발, 지뢰, 오답깃발, 정답깃발 |
| `highlightNeighbors(sprite)` | 숫자 주변 셀 강조 | 클릭 선택, 꾹 누르기 |
| `updateCellMaterial(cell)` | MaterialRegistry 기반 머티리얼 결정 | 모든 상태 변경 시 |

---

## 9. 파일 구조 및 의존성

### 9.1. 현재 파일 구조

```
game/3D_ minesweeper/
├── index.html       화면 구조, 게임 방법, 스크립트 로드 순서
├── style.css        화면 배치, 강조 색상, 반응형 스타일
├── board.js         지뢰 배치, 논리 풀이 검증, 추가 시작 단서 결정
├── script.js        보드 모양, 게임 진행, 타이머, 입력과 렌더링
└── DESIGN_DOC.md    웹 동작과 Flutter 이식 설계
```

[게임 화면](index.html)은 [보드 생성 모듈](board.js)을 [게임 로직](script.js)보다 먼저 불러옵니다. [보드 생성 검사](../../tests/minesweeper_generation.test.js)와 [조작 검사](../../tests/minesweeper_controls.test.js)에서 주요 규칙을 검증합니다.

### 9.2. 웹의 3D 관련 CDN 의존성

| 라이브러리 | 로드와 사용 여부 |
|---|---|
| Three.js r128 | cdnjs에서 로드하며 렌더링과 카메라 연산에 사용합니다. |
| OrbitControls r128 | jsDelivr에서 로드하지만 현재 카메라 조작에는 사용하지 않습니다. |

### 9.3. Flutter 프로젝트 구조 (마이그레이션 대상)

```
minesweeper_3d/
├── lib/
│   ├── main.dart                      # 앱 진입점 (MaterialApp, GoRouter, ProviderScope)
│   ├── app/                           # 화면 (페이지) 레이어
│   │   ├── menu_screen.dart          # 시작 메뉴 화면
│   │   └── game_screen.dart          # 게임 플레이 화면
│   ├── features/
│   │   └── game/
│   │       ├── models/               # 데이터 모델
│   │       │   ├── cell.dart         # Cell 데이터 클래스
│   │       │   ├── game_state.dart   # GameState (freezed 기반)
│   │       │   └── game_config.dart  # GameConfig 상수 클래스
│   │       ├── providers/            # Riverpod 상태 관리
│   │       │   └── game_provider.dart # GameNotifier (StateNotifier)
│   │       ├── logic/                # 순수 게임 로직 함수
│   │       │   ├── mine_placer.dart  # 지뢰 배치와 논리 풀이 검증
│   │       │   ├── cell_revealer.dart # revealCell (BFS 연쇄 오픈)
│   │       │   ├── chording.dart     # performChording (연쇄 파기)
│   │       │   └── neighbor_utils.dart # getCell, getNeighbors 유틸
│   │       └── rendering/           # 3D 렌더링 관련
│   │           ├── game_renderer.dart # three_dart 씬 초기화 및 렌더 루프
│   │           ├── block_builder.dart # 블록 Mesh 생성 및 배치
│   │           ├── sprite_builder.dart # 숫자 Sprite 생성
│   │           ├── material_registry.dart # Material 레지스트리
│   │           ├── texture_factory.dart # createCanvasTexture 구현
│   │           └── camera_controller.dart # 커스텀 Quaternion 카메라
│   ├── shared/                        # 공통 컴포넌트 및 유틸
│   │   ├── widgets/
│   │   │   ├── glass_panel.dart      # Glassmorphism 카드 위젯
│   │   │   ├── mode_button.dart      # 개별 모드 버튼 위젯
│   │   │   ├── difficulty_button.dart # 난이도 프리셋 버튼
│   │   │   └── game_modal.dart       # 승리/패배 토스트 모달
│   │   ├── theme/
│   │   │   └── app_theme.dart        # ThemeData 정의 (색상, 폰트, 글로벌 스타일)
│   │   └── utils/
│   │       └── haptic_utils.dart     # 햅틱 피드백 유틸 헬퍼
│   └── core/
│       ├── router.dart               # GoRouter 라우트 설정
│       └── constants.dart            # 앱 전역 상수
├── assets/                            # 앱 아이콘, 스플래시 등
├── pubspec.yaml                       # Flutter 패키지 설정
├── analysis_options.yaml              # Dart 린트 설정
└── android/ & ios/                    # 플랫폼별 네이티브 설정
```

---

## 10. Flutter 마이그레이션 상세 가이드

### 10.1. 웹 → Flutter 매핑 테이블

| 웹 프로토타입 | Flutter 대응 |
|---|---|
| `document.getElementById()` | `GlobalKey` / Riverpod 상태 (`ref.watch`) |
| `addEventListener('click')` | `GestureDetector` / three_dart Raycaster 직접 사용 |
| `classList.add/remove` | Widget 조건부 빌드 (`isActive ? activeStyle : defaultStyle`) |
| `innerHTML` / `textContent` | `Text()` 위젯 |
| CSS `backdrop-filter: blur()` | `BackdropFilter(filter: ImageFilter.blur())` (Flutter 내장) |
| Canvas 2D (텍스처 생성) | `dart:ui` Canvas + `PictureRecorder` → `Image` → three_dart Texture |
| `window.innerWidth/Height` | `MediaQuery.of(context).size` |
| `requestAnimationFrame` | `Ticker` / `Timer.periodic` 렌더 루프 |
| 커스텀 Quaternion 카메라 | Dart 기반 Quaternion 카메라 (three_dart의 `Quaternion`, `Vector3` 활용) |
| `THREE.Raycaster` | `three.Raycaster` (three_dart 내장, 동일 API) |
| 전역 `CONFIG` / `STATE` 객체 | `GameConfig` 클래스 + Riverpod `StateNotifier<GameState>` |
| CSS 미디어 쿼리 | `MediaQuery` + `LayoutBuilder` |
| `localStorage` | `shared_preferences` 패키지 |
| HTML `<canvas>` | `flutter_gl`의 `GLTexture` + `Texture` 위젯 |

### 10.2. Riverpod 스토어 설계 (`game_provider.dart`)

```dart
// Riverpod StateNotifier를 활용한 게임 상태 관리
final gameProvider = StateNotifierProvider<GameNotifier, GameState>((ref) {
  return GameNotifier();
});

class GameNotifier extends StateNotifier<GameState> {
  GameNotifier() : super(const GameState());

  // CONFIG (게임 시작 시 설정)
  int gridSize = 5;
  int mineCount = 15;

  // ACTIONS
  void startGame(int size, int mines) { /* ... */ }
  void revealCell(Cell cell) { /* ... */ }
  void toggleFlag(Cell cell) { /* ... */ }
  void performChording(Cell cell) { /* ... */ }
  void highlightNeighbors(Cell cell) { /* ... */ }
  void clearHighlight() { /* ... */ }
  void setMode(GameMode mode) {
    state = state.copyWith(currentMode: mode);
  }
}
```

### 10.3. three_dart 3D 렌더링 전략

```dart
// game_renderer.dart — 메인 3D 씬 초기화
class GameRenderer with TickerProviderStateMixin {
  late three.Scene scene;
  late three.PerspectiveCamera camera;
  late three.WebGLRenderer renderer;
  late three.Group gridGroup;

  void init(double width, double height) {
    scene = three.Scene();
    scene.fog = three.FogExp2(0x1e293b, 0.015);

    camera = three.PerspectiveCamera(60, width / height, 0.1, 1000);

    // 조명 설정
    scene.add(three.AmbientLight(0xffffff, 0.65));
    final dirLight = three.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(15, 25, 15);
    dirLight.castShadow = true;
    scene.add(dirLight);

    gridGroup = three.Group();
    scene.add(gridGroup);
  }

  void renderLoop() {
    // Ticker 기반 애니메이션 루프
    renderer.render(scene, camera);
  }
}

// block_builder.dart — 블록 Mesh 생성 (Geometry 공유)
class BlockBuilder {
  static final _blockGeo = three.BoxGeometry(1, 1, 1);
  static final _edgesGeo = three.EdgesGeometry(_blockGeo);

  static three.Mesh createBlock(Cell cell) {
    final mesh = three.Mesh(_blockGeo, MaterialRegistry.hidden.base);
    mesh.position.set(
      cell.x * GameConfig.spacing,
      cell.y * GameConfig.spacing,
      cell.z * GameConfig.spacing,
    );
    mesh.userData['cell'] = cell;

    // 테두리 와이어프레임
    final edges = three.LineSegments(
      _edgesGeo,
      three.LineBasicMaterial({'color': 0xffffff, 'opacity': 0.25, 'transparent': true}),
    );
    mesh.add(edges);

    return mesh;
  }
}
```

> **성능 핵심**: `three.Mesh` 생성 시 `BoxGeometry`와 `EdgesGeometry`를 정적 인스턴스로 공유하여 메모리 효율을 극대화합니다. N>10에서는 `InstancedMesh` 도입을 검토합니다.

### 10.4. 네이티브 API 연동

| 기능 | 패키지 / API | 적용 시점 |
|---|---|---|
| **진동 피드백** | `HapticFeedback` (`services.dart` 내장) | 게임 오버(`heavyImpact`) / 승리(`mediumImpact`) / 깃발 꽂기(`lightImpact`) |
| **데이터 저장** | `shared_preferences` | 하이스코어, 타임어택 기록, 마지막 난이도 설정 |
| **화면 잠금 방지** | `wakelock_plus` | 게임 플레이 중 (`status == GameStatus.playing`) |
| **세이프 에어리어** | `SafeArea` (Flutter 내장 위젯) | 노치, 홈 인디케이터, 펀치홀 대응 |
| **Glassmorphism** | `BackdropFilter` (Flutter 내장) | 유리 효과 패널 구현 (추가 패키지 불필요) |
| **스플래시 스크린** | `flutter_native_splash` | 앱 초기 로딩 화면 |
| **폰트** | `google_fonts` | 커스텀 타이포그래피 적용 |

### 10.5. 성능 목표

| 항목 | 기준 |
|---|---|
| 초기 로딩 (콜드 스타트) | < 2초 |
| 프레임 레이트 | 60fps (N ≤ 10), 30fps+ (N = 20) |
| APK / IPA 사이즈 | < 20MB (AOT 컴파일 최적화) |
| 메모리 사용 | < 150MB (N = 20) |
| 배터리 최적화 | Pixel Ratio 2 제한 + 렌더 루프 내 불필요한 연산 제거 |

---

## 11. 개발 로드맵 (Milestones)

1. **Phase 1: 웹 프로토타입 고도화** ✅ 완료
   - `DOMContentLoaded` 버그 수정, Tailwind CSS 제거 → Vanilla CSS
   - Material Registry 패턴, 텍스처 통합, 강조 로직 공통화
   - O(1) 역참조, 배열 재생성 제거, 매직 넘버 상수화
   - Quaternion 기반 카메라 구현. OrbitControls 로드 태그는 남아 있습니다.
   - 보드 회전, 이동, 거리 제한이 있는 핀치 줌과 화면 크기별 자동 정렬 지원

2. **Phase 2: Flutter 프로젝트 초기화** 🔄 진행 예정
   - `flutter create` → Dart 프로젝트 생성
   - `three_dart` + `flutter_gl` 기반 3D 씬 구성
   - Riverpod `StateNotifier` 설계 및 게임 로직(순수 함수) 이식
   - GoRouter 기반 화면 구조 (시작 메뉴 / 게임 플레이)

3. **Phase 3: UI 위젯 및 터치 UX 구현** 📋 계획
   - Flutter Widget 기반 Glassmorphism 디자인 시스템 이식 (`BackdropFilter`, `ClipRRect`, `ThemeData`)
   - `SafeArea` + 하단 모드 버튼 패널 (`Row` + `ModeButton` 위젯)
   - `GestureDetector` + three_dart Raycaster 기반 터치 제스처 분리 (탭/드래그/롱프레스/핀치)
   - 토스트 모달 (`AnimatedContainer` / `SlideTransition` 활용)

4. **Phase 4: 네이티브 기능 연동** 📋 계획
   - `HapticFeedback` 진동 피드백 (Flutter 내장 API)
   - `shared_preferences` 하이스코어/타임어택 저장
   - 앱 아이콘 (`flutter_launcher_icons`), 스플래시 스크린 (`flutter_native_splash`) 디자인

5. **Phase 5: 최적화 및 배포** 📋 계획
   - `const` 위젯 / `shouldRepaint` 최적화로 불필요한 리빌드 방지
   - `InstancedMesh` 도입 검토 (N > 10)
   - `flutter build ios` → TestFlight (iOS) / `flutter build appbundle` → Internal Testing (Android)
   - App Store / Play Store 제출 (메타데이터, 스크린샷, 심사 대응)
