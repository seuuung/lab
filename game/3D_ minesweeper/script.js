// --- 게임 설정 및 상태 관리 (Game Configuration & State) ---
const CONFIG = {
    gridSize: 5,            // 기본 격자 크기 (N x N x N)
    boardShape: 'cube',     // 블록들이 모여 이루는 전체 지뢰밭의 형태
    mineCount: 15,          // 기본 지뢰 개수
    blockSize: 1,           // 블록 하나의 물리적 크기
    spacing: 1.05,          // 블록 간의 간격 (1.0이면 밀착, 1.05면 약간의 틈 발생)
    dragThreshold: 8,       // 드래그로 간주되는 최소 이동 거리 (px)
    longPressDuration: 300, // 꾹 누르기 판정 시간 (ms)
    misclickPreventionDuration: 500, // 연쇄 오픈 직후 오입력 방지 시간 (ms)
    highlightScale: 1.4,    // 강조 시 숫자 확대 비율
    autoMineRatio: 0.15     // 자동 지뢰 비율 (15%)
};

// 하단 활성 셀 요약 바(InfoHud) 숫자별 색상 토큰 (Spatial Mine 기준)
const INFO_HUD_NUMBER_COLORS = {
    1: '#22d3ee',
    2: '#4ade80',
    3: '#f87171',
    4: '#c084fc',
    5: '#fbbf24',
    6: '#38bdf8',
    7: '#f472b6'
};

const BOARD_SHAPE_NAMES = {
    cube: '정육면체', cross: '십자가', torus: '도넛', pyramid: '피라미드', sphere: '구'
};
const RANDOM_BOARD_SHAPES = ['cross', 'torus', 'pyramid', 'sphere'];

function hasBoardCell(x, y, z, size, shape) {
    if (shape === 'cube') return true;
    const center = (size - 1) / 2;
    const dx = x - center;
    const dy = y - center;
    const dz = z - center;
    if (shape === 'cross') {
        const arm = Math.max(0.5, Math.floor(size / 5));
        return (Math.abs(dx) <= arm && Math.abs(dy) <= arm) ||
            (Math.abs(dx) <= arm && Math.abs(dz) <= arm) ||
            (Math.abs(dy) <= arm && Math.abs(dz) <= arm);
    }
    if (shape === 'torus') {
        const ring = Math.hypot(dx, dz) - size * 0.34;
        return ring * ring + dy * dy <= Math.pow(size * 0.16, 2);
    }
    if (shape === 'pyramid') {
        const radius = (size - 1 - y) / 2;
        return Math.abs(dx) <= radius && Math.abs(dz) <= radius;
    }
    if (shape === 'sphere') return dx * dx + dy * dy + dz * dz <= Math.pow(size * 0.48, 2);
    throw new Error(`Unknown board shape: ${shape}`);
}

function countBoardCells(size, shape) {
    let count = 0;
    for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
            for (let z = 0; z < size; z++) {
                if (hasBoardCell(x, y, z, size, shape)) count++;
            }
        }
    }
    return count;
}

const STATE = {
    cells: [],          // 전체 셀 데이터를 담는 선형 배열
    cellGrid: [],       // 💡 3D 인덱스 배열 — 좌표(x,y,z)로 셀에 즉시 접근하기 위함 (O(1))
    safeCellsRemaining: 0, // 💡 남은 안전 셀 카운터 — 0이 되면 승리 판정 (성능 최적화)
    isFirstClick: true, // 첫 클릭 시 지뢰를 배치하여 무조건 안전하게 시작하도록 함
    status: 'menu',     // 현재 상태: menu, playing, won, lost, review
    prevStatus: 'playing', // 메뉴에서 돌아올 때 이전 상태를 복구하기 위함
    currentMode: 'dig', // 현재 조작 모드: dig, flag, highlight, chord, pan
    previousMode: 'dig', // 연쇄 버튼 누르기 전의 직전 기본 모드 (캔버스 조작 시 자동 복구)
    minesLeft: 0,       // HUD에 표시될 남은 지뢰 개수 (깃발 수에 따라 변함)
    hoveredCell: null,  // 마우스/터치가 올려진 현재 셀
    activeCell: null,   // 탐색으로 선택된 숫자 셀 또는 롱프레스로 선택된 닫힌 셀
    highlightedCells: [], // 강조(투시) 모드에서 밝게 표시된 셀 목록
    activeSprite: null,  // 현재 상호작용 중인 숫자(Sprite) 객체 (단일)
    highlightedSprites: [], // 탐색 롱프레스 시 다중으로 강조된 숫자(Sprite) 객체 배열
    inputLockUntil: 0   // 연쇄 오픈 직후 오입력 방지 만료 시각 (performance.now 기준)
};

// --- Three.js 초기 설정 (Three.js Setup) ---
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x1e293b, 0.015); // 배경과 어우러지는 안개 효과

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // 성능을 위해 최대 픽셀비 2로 제한
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; // 부드러운 그림자 설정
document.body.appendChild(renderer.domElement);

// 💡 커스텀 카메라 컨트롤 상태 (OrbitControls 대체 - 순수 Quaternion 기반)
const CAM_STATE = {
    target: new THREE.Vector3(),
    distance: 15,

    minDistance: 5,
    maxDistance: 50
};

/**
 * 💡 카메라를 타겟 주위로 Quaternion 회전시킵니다.
 * Spherical 좌표계를 사용하지 않아 극점 제한이 없습니다.
 */
function applyCameraRotation(deltaTheta, deltaPhi) {
    const offset = camera.position.clone().sub(CAM_STATE.target);

    // 좌우 회전: 월드 Y축 기준 (카메라가 뒤집힌 경우 방향 보정)
    const ySign = camera.up.y >= 0 ? 1 : -1;
    const quatY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deltaTheta * ySign);
    offset.applyQuaternion(quatY);
    camera.up.applyQuaternion(quatY);

    // 상하 회전: 카메라의 로컬 Right 축 기준
    const right = new THREE.Vector3().crossVectors(camera.up, offset).normalize();
    const quatX = new THREE.Quaternion().setFromAxisAngle(right, deltaPhi);
    offset.applyQuaternion(quatX);
    camera.up.applyQuaternion(quatX);

    camera.position.copy(CAM_STATE.target).add(offset);
    camera.lookAt(CAM_STATE.target);
}

function applyCameraPan(deltaX, deltaY) {
    const camDist = camera.position.distanceTo(CAM_STATE.target);
    const panSpeed = 0.01 * (camDist / 10);
    const vRight = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
    const vUp = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
    const panVector = vRight.multiplyScalar(-deltaX * panSpeed)
        .add(vUp.multiplyScalar(deltaY * panSpeed));
    CAM_STATE.target.add(panVector);
    camera.position.add(panVector);
    camera.lookAt(CAM_STATE.target);
}

function applyCameraZoom(zoomFactor) {
    const offset = camera.position.clone().sub(CAM_STATE.target);
    const currentDist = offset.length();
    const newDist = THREE.MathUtils.clamp(currentDist * zoomFactor, CAM_STATE.minDistance, CAM_STATE.maxDistance);
    offset.normalize().multiplyScalar(newDist);
    camera.position.copy(CAM_STATE.target).add(offset);
    camera.lookAt(CAM_STATE.target);
}

/**
 * 카메라를 초기 위치로 재설정합니다. (Spherical 변환 없이 직접 포지션 설정)
 */
function resetCamera(center, distance) {
    CAM_STATE.target.copy(center);
    CAM_STATE.distance = distance;

    // 대각선 위쪽에서 아래를 내려다보는 초기 시점
    camera.position.set(
        center.x + distance * 0.5,
        center.y + distance * 0.6,
        center.z + distance * 0.7
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(CAM_STATE.target);
}

// 조명(Lighting) 설정
const ambientLight = new THREE.AmbientLight(0xffffff, 0.65); // 전체적으로 밝혀주는 은은한 빛
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.8); // 특정 방향에서 비추는 강한 빛 (그림자 생성)
dirLight.position.set(15, 25, 15);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 1024;
dirLight.shadow.mapSize.height = 1024;
dirLight.shadow.camera.near = 0.5;
dirLight.shadow.camera.far = 100;
scene.add(dirLight);

// 모든 블록을 담을 그룹 (한꺼번에 이동/회전 시 용이)
const gridGroup = new THREE.Group();
scene.add(gridGroup);

/**
 * 💡 통합 텍스처 생성 헬퍼: 256x256 Canvas에 배경색과 여러 이모지 레이어를 그립니다.
 * @param {string} bgColor - 배경색 (CSS 컬러 값)
 * @param {Array<{emoji: string, fontSize?: number, x?: number, y?: number}>} layers - 이모지 레이어 배열
 */
function createCanvasTexture(bgColor, layers) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, 256, 256);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 10;

    layers.forEach(({ emoji, fontSize = 140, x = 128, y = 140 }) => {
        ctx.font = `${fontSize}px "Segoe UI", Arial, sans-serif`;
        ctx.fillText(emoji, x, y);
    });

    return new THREE.CanvasTexture(canvas);
}

const texFlag = createCanvasTexture('#f59e0b', [{ emoji: '🚩' }]);
const texHint = createCanvasTexture('#10b981', [{ emoji: '🚩' }, { emoji: '✓', x: 200, y: 190, fontSize: 64 }]);
const texMine = createCanvasTexture('#ef4444', [{ emoji: '💣' }]);
const texFlagCorrect = createCanvasTexture('#10b981', [
    { emoji: '💣', fontSize: 110, y: 150 },     // 지뢰 (배경)
    { emoji: '🚩', fontSize: 110, x: 110, y: 110 } // 깃발 (전경)
]); // 💡 정답인 깃발 (초록색 배경 + 지뢰 + 깃발)
const texFlagFalse = createCanvasTexture('#fca5a5', [
    { emoji: '🚩', fontSize: 130 },  // 깃발 (중앙)
    { emoji: '❌', fontSize: 160 }    // ❌ 겹침
]); // 💡 ❌ 오답 깃발 표시용 (연빨강 바탕 + 깃발 + ❌)

// 💡 Material Registry 패턴: 기본(base)과 강조(highlight) 쌍을 구조화하여 관리
const MATERIALS = {
    hidden: {
        base: new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.2, metalness: 0.1 }),
        highlight: new THREE.MeshStandardMaterial({ color: 0xa78bfa, roughness: 0.1, metalness: 0.2, emissive: 0x3b0764 })
    },
    hovered: { base: new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.1, metalness: 0.2, emissive: 0x112244 }) },
    flagged: {
        base: new THREE.MeshStandardMaterial({ map: texFlag, color: 0xffffff, roughness: 0.4, emissive: 0x442200 }),
        highlight: new THREE.MeshStandardMaterial({ map: texFlag, color: 0xffffff, roughness: 0.1, metalness: 0.2, emissive: 0x4c1d95 })
    },
    hint: {
        base: new THREE.MeshStandardMaterial({ map: texHint, roughness: 0.4 }),
        highlight: new THREE.MeshStandardMaterial({ map: texHint, emissive: 0x4c1d95 })
    },
    mine: {
        base: new THREE.MeshStandardMaterial({ map: texMine, color: 0xffffff, roughness: 0.2, emissive: 0x330000 }),
        highlight: new THREE.MeshStandardMaterial({ map: texMine, color: 0xffffff, roughness: 0.1, metalness: 0.2, emissive: 0x4c1d95 })
    },
    flagCorrect: {
        base: new THREE.MeshStandardMaterial({ map: texFlagCorrect, color: 0xffffff, roughness: 0.2, emissive: 0x064e3b }),
        highlight: new THREE.MeshStandardMaterial({ map: texFlagCorrect, color: 0xffffff, roughness: 0.1, metalness: 0.2, emissive: 0x4c1d95 })
    },
    flagFalse: {
        base: new THREE.MeshStandardMaterial({ map: texFlagFalse, color: 0xffffff, roughness: 0.2, emissive: 0x4c0519 }),
        highlight: new THREE.MeshStandardMaterial({ map: texFlagFalse, color: 0xffffff, roughness: 0.1, metalness: 0.2, emissive: 0x4c1d95 })
    },
};
const lineMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, opacity: 0.25, transparent: true });


// Geometry
const blockGeo = new THREE.BoxGeometry(CONFIG.blockSize, CONFIG.blockSize, CONFIG.blockSize);
const edgesGeo = new THREE.EdgesGeometry(blockGeo);

// 💡 공유 Geometry 참조 — initGame에서 dispose하지 않도록 보호하기 위한 집합
const sharedGeometries = new Set([blockGeo, edgesGeo]);

// UI Elements (DOMContentLoaded 이후에 초기화해야 하므로 let으로 선언)
let elMineCount, elGridDisplay, btnModeDig, btnModeFlag, btnModeHighlight, btnModeChord, btnModePan, btnResume, modal, modalTitle, modalDesc, startMenuOverlay, gameHelpOverlay, elModeDesc;
let elInfoHud, elInfoMines, elInfoEq, elInfoFlags, elInfoHidden;


document.addEventListener('DOMContentLoaded', () => {
    elMineCount = document.getElementById('mine-count');
    elGridDisplay = document.getElementById('grid-size-display');
    btnModeDig = document.getElementById('btn-mode-dig');
    btnModeFlag = document.getElementById('btn-mode-flag');
    btnModeHighlight = document.getElementById('btn-mode-highlight'); // 💡 강조 버튼 추가
    btnModeChord = document.getElementById('btn-mode-chord'); // 💡 즉시 실행 연쇄 액션 버튼
    btnModePan = document.getElementById('btn-mode-pan'); // 💡 이동 모드 버튼 (상단 let에 통합)
    btnResume = document.getElementById('btn-resume'); // 💡 돌아가기 버튼 추가
    const btnRecenter = document.getElementById('btn-recenter'); // 💡 중앙 정렬 버튼 추가
    modal = document.getElementById('message-modal');
    modalTitle = document.getElementById('message-title');
    modalDesc = document.getElementById('message-desc');
    startMenuOverlay = document.getElementById('start-menu-overlay');
    gameHelpOverlay = document.getElementById('game-help-overlay');
    elModeDesc = document.getElementById('mode-desc-text'); // 💡 하단 동적 설명 컴포넌트 추가
    elInfoHud = document.getElementById('info-hud');
    elInfoMines = document.getElementById('info-mines');
    elInfoEq = document.getElementById('info-eq');
    elInfoFlags = document.getElementById('info-flags');
    elInfoHidden = document.getElementById('info-hidden');
    const btnModalReview = document.getElementById('btn-modal-review'); // 💡 복기 버튼 변수 추가


    const gameTime = document.getElementById('game-time');
    const resultTime = document.getElementById('result-time');
    let elapsed = 0;
    let startedAt = null;
    let displayedSeconds = -1;
    let hintTimeout;

    function displayTime() {
        const ms = elapsed + (startedAt === null ? 0 : performance.now() - startedAt);
        const seconds = Math.floor(ms / 1000);
        if (displayedSeconds === seconds) return;
        displayedSeconds = seconds;
        const pad = n => String(n).padStart(2, '0');
        gameTime.textContent = pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
    }

    function pauseTimer() {
        if (startedAt === null) return;
        elapsed += performance.now() - startedAt;
        startedAt = null;
        displayTime();
    }

    // HUD가 차지하는 영역을 제외한 공간에 회전 중에도 큐브가 들어오도록 맞춘다.
    function fitBoard() {
        const top = document.getElementById('hud-top').getBoundingClientRect();
        const modes = document.getElementById('mode-bar').getBoundingClientRect();
        const hint = elModeDesc.getBoundingClientRect();
        const side = modes.top < top.bottom;
        const left = side ? top.right : 0;
        const right = side ? modes.left : window.innerWidth;
        const upper = side ? 0 : top.bottom;
        const lower = Math.min(hint.top, side ? window.innerHeight : modes.top);
        const span = Math.max(1, Math.min(right - left, lower - upper) - 24);
        const { innerWidth: w, innerHeight: h } = window;
        camera.setViewOffset(w, h, (w - left - right) / 2, (h - upper - lower) / 2, w, h);
        const size = CONFIG.gridSize;
        const center = (size - 1) * CONFIG.spacing / 2;
        const radius = Math.sqrt(3) * (center + CONFIG.blockSize / 2);
        const halfAngle = Math.atan(Math.tan(camera.fov * Math.PI / 360) * span / h);
        const distance = radius / Math.sin(halfAngle);
        CAM_STATE.maxDistance = Math.max(size * 3.5, distance * 1.25);
        resetCamera(new THREE.Vector3(center, center, center), distance);
    }

    document.getElementById('custom-options').addEventListener('toggle', event => {
        if (event.target.open) event.target.scrollIntoView({ block: 'nearest' });
    });

    // UI Listeners setup
    document.getElementById('btn-restart').addEventListener('click', showStartMenu);
    document.getElementById('btn-modal-restart').addEventListener('click', showStartMenu);
    btnResume.addEventListener('click', resumeGame); // 💡 돌아가기 이벤트 연결

    // 💡 복기용 이벤트 연결 (완료된 게임을 관찰하기 위한 리뷰 모드로 변환)
    btnModalReview.addEventListener('click', () => {
        modal.classList.add('hidden');
        STATE.status = 'review';
        STATE.currentMode = 'highlight'; // 💡 기본값을 탐색으로 설정
        STATE.previousMode = 'highlight';

        // 파기, 깃발, 연쇄파기 조작 숨김 (탐색과 이동만 허용)
        btnModeDig.style.display = 'none';
        btnModeFlag.style.display = 'none';
        btnModeChord.style.display = 'none';

        updateUI();
    });

    // 💡 게임 설명 열기/닫기 이벤트 연결
    document.getElementById('btn-game-help').addEventListener('click', () => {
        gameHelpOverlay.classList.remove('hidden');
    });
    document.getElementById('btn-close-help').addEventListener('click', () => {
        gameHelpOverlay.classList.add('hidden');
    });

    /**
     * 조작 모드 전환 및 즉시 연쇄 실행 (Spatial Mine 규칙)
     * - 이동/파기/깃발/탐색 전환 시 기존 탐색 강조와 활성 셀 요약 바를 유지합니다.
     * - 연쇄는 모드 고정이 아니라 즉시 실행 액션이며, 조건 미충족 시 하단 안내만 표시하고 직전 모드를 보존합니다.
     */
    function setMode(mode) {
        clearTimeout(hintTimeout);
        if (mode === 'chord') {
            STATE.currentMode = 'chord';
            const status = getChordStatus(STATE.activeCell);
            if (status.canChord) {
                performChording(STATE.activeCell);
                return;
            }
            updateUI();
            return;
        }
        STATE.currentMode = mode;
        STATE.previousMode = mode;
        updateUI();
    }

    function revertFromChord() {
        if (STATE.currentMode !== 'chord') return;
        STATE.currentMode = STATE.previousMode;
        updateUI();
    }

    // 💡 각 모드 버튼 클릭 시 탐색 강조를 유지한 채 모드만 전환
    btnModeDig.addEventListener('click', () => setMode('dig'));
    btnModeFlag.addEventListener('click', () => setMode('flag'));
    btnModeHighlight.addEventListener('click', () => setMode('highlight'));
    btnModePan.addEventListener('click', () => setMode('pan'));
    btnModeChord.addEventListener('click', () => setMode('chord'));

    // 💡 하단 활성 셀 요약 바 클릭 시 연쇄 조건 충족이면 즉시 연쇄 파기
    if (elInfoHud) {
        elInfoHud.addEventListener('click', () => {
            if (STATE.status !== 'playing') return;
            const status = getChordStatus(STATE.activeCell);
            if (status.canChord) {
                performChording(STATE.activeCell);
            }
        });
    }

    btnRecenter.addEventListener('click', fitBoard);

    document.querySelectorAll('.diff-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const size = parseInt(e.currentTarget.dataset.size);
            const mines = parseInt(e.currentTarget.dataset.mines);
            startGame(size, mines);
        });
    });

    document.getElementById('btn-random-shape').addEventListener('click', () => {
        const choices = RANDOM_BOARD_SHAPES.filter(shape => shape !== CONFIG.boardShape);
        const shape = choices[Math.floor(Math.random() * choices.length)];
        const size = 7;
        const mines = Math.max(1, Math.floor(countBoardCells(size, shape) * CONFIG.autoMineRatio));
        startGame(size, mines, shape);
    });

    const checkAutoMines = document.getElementById('custom-auto-mines');
    const inputCustomSize = document.getElementById('custom-size');
    const inputCustomMines = document.getElementById('custom-mines');
    const displayTotalBlocks = document.getElementById('custom-total-blocks');
    const valCustomSize = document.getElementById('custom-size-val'); // 💡 크기 라벨 변수 추가

    function updateTotalBlocks() {
        if (!displayTotalBlocks) return;
        const size = parseInt(inputCustomSize.value) || 4;
        const total = Math.pow(size, 3);

        if (valCustomSize) valCustomSize.textContent = size; // 💡 슬라이더 값에 맞춰 텍스트 업데이트

        displayTotalBlocks.textContent = `(총 ${total}개 블록)`;

        const displayMinesRange = document.getElementById('custom-mines-range');
        if (displayMinesRange) {
            const maxMines = Math.max(1, total - 2);
            inputCustomMines.max = maxMines; // 💡 최대 가능 지뢰수 동적으로 슬라이더 max 속성에 덮어쓰기
            displayMinesRange.textContent = `(최대 허용: ${maxMines})`;

            // 💡 수동 모드에서 사이즈가 줄어들어 현재 지뢰 개수가 최대 허용치를 넘었을 때 지뢰 개수를 최대값으로 제한(Clamp)
            if (!checkAutoMines.checked && parseInt(inputCustomMines.value) > maxMines) {
                inputCustomMines.value = maxMines;
            }
        }
    }

    function calculateAutoMines() {
        if (checkAutoMines.checked) {
            const size = parseInt(inputCustomSize.value) || 4;
            // 게임성에 맞는 15% 정도의 쾌적한 지뢰 비율
            let autoMines = Math.floor(Math.pow(size, 3) * CONFIG.autoMineRatio);
            if (autoMines < 1) autoMines = 1;
            inputCustomMines.value = autoMines;
            inputCustomMines.disabled = true;
            inputCustomMines.readOnly = true;
            inputCustomMines.style.pointerEvents = 'none';
        } else {
            inputCustomMines.disabled = false;
            inputCustomMines.readOnly = false;
            inputCustomMines.style.pointerEvents = 'auto';
        }
    }

    // 💡 사용자가 수동으로 지뢰 개수를 타이핑 시 허용 범위를 넘지 않게 실시간 치환
    inputCustomMines.addEventListener('input', () => {
        const maxMines = parseInt(inputCustomMines.max);
        if (parseInt(inputCustomMines.value) > maxMines) {
            inputCustomMines.value = maxMines;
        }
    });

    // 초기 상태 반영
    updateTotalBlocks();
    calculateAutoMines();

    const triggerAutoCalc = () => {
        updateTotalBlocks();
        if (checkAutoMines.checked) {
            calculateAutoMines();
        }
    };

    ['input', 'change', 'keyup', 'click'].forEach(evt => {
        inputCustomSize.addEventListener(evt, triggerAutoCalc);
    });

    checkAutoMines.addEventListener('change', calculateAutoMines);

    document.getElementById('btn-custom-start').addEventListener('click', () => {
        const size = parseInt(document.getElementById('custom-size').value);
        const mines = parseInt(document.getElementById('custom-mines').value);
        const errObj = document.getElementById('custom-error');

        if (isNaN(size) || size < 3 || size > 20) {
            errObj.textContent = "크기는 3에서 20 사이로 입력해주세요.";
            errObj.classList.remove('hidden');
            return;
        }

        // 💡 최소 2개의 안전 셀을 보장하여 게임 플레이 가능하도록 제한
        const maxMines = Math.pow(size, 3) - 2;
        if (isNaN(mines) || mines < 1 || mines > maxMines) {
            errObj.textContent = `지뢰 개수는 1개에서 ${maxMines}개 사이여야 합니다.`;
            errObj.classList.remove('hidden');
            return;
        }

        startGame(size, mines);
    });


    function updateCellMaterial(cell) {
        // 💡 열려있는 블럭 중에서도 지뢰 블럭(밟아서 터진 폭탄)은 예외적으로 지나가도록 허용합니다.
        if (cell.state === 'revealed' && !cell.isMine) return;

        let baseMat = MATERIALS.hidden.base;
        const isGameEnded = STATE.status === 'lost' || STATE.status === 'won' || STATE.status === 'review';

        // 💡 게임 종료 후(복기 포함)에는 노출된 지뢰와 오답 깃발의 시각적 정보를 덮어쓰지 않고 보존
        if (isGameEnded) {
            if (cell.isMine) {
                baseMat = (cell.state === 'flagged') ? MATERIALS.flagCorrect.base : MATERIALS.mine.base;
            } else if (cell.state === 'flagged') {
                baseMat = MATERIALS.flagFalse.base;
            } else {
                baseMat = MATERIALS.hidden.base;
            }
        } else {
            const flag = cell.autoFlag ? MATERIALS.hint : MATERIALS.flagged;
            baseMat = cell.state === 'flagged' ? flag.base : MATERIALS.hidden.base;
        }

        if (STATE.highlightedCells.includes(cell)) {
            // 💡 게임 종료(복기) 후에는 지뢰나 오답 깃발, 정답 깃발 등 중요 상태의 시각적 보존을 위해 색상을 섞어(Emissive + texture) 표시함
            if (isGameEnded && baseMat !== MATERIALS.hidden.base) {
                if (baseMat === MATERIALS.mine.base) cell.mesh.material = MATERIALS.mine.highlight;
                else if (baseMat === MATERIALS.flagCorrect.base) cell.mesh.material = MATERIALS.flagCorrect.highlight;
                else if (baseMat === MATERIALS.flagFalse.base) cell.mesh.material = MATERIALS.flagFalse.highlight;
                else cell.mesh.material = baseMat; // 예비용 폴백
            } else if (cell.state === 'flagged' || baseMat === MATERIALS.flagCorrect.base) {
                cell.mesh.material = cell.autoFlag ? MATERIALS.hint.highlight : MATERIALS.flagged.highlight;
            } else {
                cell.mesh.material = MATERIALS.hidden.highlight;
            }
            return;
        }

        if (STATE.hoveredCell === cell && baseMat === MATERIALS.hidden.base) {
            cell.mesh.material = MATERIALS.hovered.base;
            return;
        }

        cell.mesh.material = baseMat;
    }

    function focusNumbers(selected) {
        const hasSelection = selected.length > 0;
        for (const cell of STATE.cells) {
            if (!cell.sprite) continue;
            const isSelected = hasSelection && selected.includes(cell.sprite);
            const dim = hasSelection && !isSelected;
            cell.sprite.material.opacity = dim ? 0.24 : 1;
            cell.sprite.renderOrder = isSelected ? 1 : 0;
        }
    }

    function clearHighlight(skipUI = false) {
        if (STATE.activeSprite || STATE.highlightedSprites.length) focusNumbers([]);
        if (STATE.highlightedCells && STATE.highlightedCells.length > 0) {
            const cellsToUpdate = [...STATE.highlightedCells];
            STATE.highlightedCells = [];
            cellsToUpdate.forEach(n => updateCellMaterial(n));
        }
        // 💡 강조되었던 단일 숫자(Sprite)가 있다면 원래 크기 및 색상으로 복구
        if (STATE.activeSprite) {
            STATE.activeSprite.scale.setScalar(0.85);
            STATE.activeSprite.material.color.setHex(0xffffff);
            STATE.activeSprite = null;
        }
        // 💡 롱프레스로 다중 강조되었던 숫자(Sprite) 배열 복구
        if (STATE.highlightedSprites && STATE.highlightedSprites.length > 0) {
            STATE.highlightedSprites.forEach(s => {
                s.scale.setScalar(0.85);
                s.material.color.setHex(0xffffff);
            });
            STATE.highlightedSprites = [];
        }
        STATE.activeCell = null;
        if (!skipUI) updateUI();
    }

    /**
     * 💡 공통 강조 함수: 숫자(Sprite)를 선택하여 주변 셀을 강조 표시하고 하단 요약 바를 갱신합니다.
     */
    function highlightNeighbors(sprite) {
        if (sprite === STATE.activeSprite) return false;
        clearHighlight(true);
        STATE.activeSprite = sprite;
        const cell = sprite.userData.cell;
        STATE.activeCell = cell;
        focusNumbers([sprite]);
        sprite.scale.set(CONFIG.highlightScale, CONFIG.highlightScale, CONFIG.highlightScale);
        sprite.material.color.setHex(0xd8b4fe); // 💡 기본색에 보라색(퍼플 틴트) 혼합
        const neighbors = getNeighbors(cell);
        STATE.highlightedCells = neighbors.filter(n => n.state === 'hidden' || n.state === 'flagged' || n.isMine);
        STATE.highlightedCells.forEach(n => updateCellMaterial(n));
        updateUI();
        return true;
    }

    // --- Game Setup Logic ---

    function startGame(size, mines, shape = 'cube') {
        CONFIG.gridSize = size;
        CONFIG.mineCount = mines;
        CONFIG.boardShape = shape;

        const d = size * 1.5;
        dirLight.shadow.camera.left = -d;
        dirLight.shadow.camera.right = d;
        dirLight.shadow.camera.top = d;
        dirLight.shadow.camera.bottom = -d;
        dirLight.shadow.camera.updateProjectionMatrix();

        CAM_STATE.minDistance = size * 0.8;
        document.getElementById('ui-layer').inert = false;

        startMenuOverlay.style.display = 'none';
        elGridDisplay.textContent = shape === 'cube'
            ? `정육면체 · ${size} × ${size} × ${size}`
            : `${BOARD_SHAPE_NAMES[shape]} · ${countBoardCells(size, shape)}칸`;

        initGame();
        fitBoard();
    }

    function showStartMenu() {
        pauseTimer();
        clearTimeout(longPressTimer);
        document.getElementById('ui-layer').inert = true;
        if (STATE.status !== 'menu') {
            STATE.prevStatus = STATE.status; // 💡 현재 상태 저장 (playing, won, lost)
        }
        STATE.status = 'menu';
        startMenuOverlay.style.display = 'flex';
        document.getElementById('custom-options').open = false;
        startMenuOverlay.firstElementChild.scrollTop = 0;
        modal.classList.add('hidden');

        const elCustomSize = document.getElementById('custom-size');
        elCustomSize.value = CONFIG.gridSize;
        elCustomSize.dispatchEvent(new Event('input')); // 💡 초기 렌더링 시 값 동기화 트리거

        if (!checkAutoMines.checked) inputCustomMines.value = CONFIG.mineCount;
        document.getElementById('custom-error').classList.add('hidden');

        // 💡 진행 중인 게임이 있고, 아직 플레이 중일 때만 돌아가기 버튼 표시
        if (STATE.cells.length && STATE.prevStatus === 'playing') {
            btnResume.classList.remove('hidden');
        } else {
            btnResume.classList.add('hidden');
        }
    }

    /**
     * 일시 정지(메뉴) 상태에서 다시 게임으로 돌아갑니다.
     */
    function resumeGame() {
        startMenuOverlay.style.display = 'none';
        STATE.status = STATE.prevStatus;
        document.getElementById('ui-layer').inert = false;
        if (!STATE.isFirstClick) startedAt = performance.now();
    }

    /**
     * 배경과 격자를 초기화하고 새로운 게임을 준비합니다.
     */
    function initGame() {
        clearTimeout(hintTimeout);
        clearHighlight(true);
        elapsed = 0;
        startedAt = null;
        displayTime();
        STATE.isFirstClick = true;
        STATE.status = 'playing';
        STATE.minesLeft = CONFIG.mineCount;
        STATE.safeCellsRemaining = 0;
        STATE.hoveredCell = null;
        STATE.activeCell = null;
        STATE.highlightedCells = [];
        STATE.inputLockUntil = 0;
        document.body.style.cursor = 'default';
        STATE.currentMode = 'dig'; // 초기 모드 명시적 설정
        STATE.previousMode = 'dig';

        // 버튼 디스플레이 복구 (복기 모드에서 숨겨졌을 수 있음)
        btnModeDig.style.display = '';
        btnModeFlag.style.display = '';
        btnModeChord.style.display = '';

        updateUI();
        modal.classList.add('hidden');

        // 기존에 생성된 격자 및 숫자(Sprite) 객체들을 메모리에서 해제하고 제거
        while (gridGroup.children.length > 0) {
            const child = gridGroup.children[0];
            if (child.type === 'Sprite' && child.material) {
                if (child.material.map) child.material.map.dispose();
                child.material.dispose();
            }
            // 💡 Mesh 자식(LineSegments 등)도 정리하여 메모리 누수 방지
            if (child.type === 'Mesh') {
                child.children.forEach(sub => {
                    if (sub.geometry && !sharedGeometries.has(sub.geometry)) sub.geometry.dispose();
                    if (sub.material && sub.material !== lineMaterial) sub.material.dispose();
                });
                child.clear(); // 모든 자식 제거
            }
            gridGroup.remove(child);
        }
        STATE.cells = [];
        STATE.cellGrid = [];

        // 3D 인덱스 배열 초기화 및 셀(Mesh) 생성
        for (let x = 0; x < CONFIG.gridSize; x++) {
            STATE.cellGrid[x] = [];
            for (let y = 0; y < CONFIG.gridSize; y++) {
                STATE.cellGrid[x][y] = [];
                for (let z = 0; z < CONFIG.gridSize; z++) {
                    if (!hasBoardCell(x, y, z, CONFIG.gridSize, CONFIG.boardShape)) continue;
                    const mesh = new THREE.Mesh(blockGeo, MATERIALS.hidden.base);
                    mesh.position.set(x * CONFIG.spacing, y * CONFIG.spacing, z * CONFIG.spacing);
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;

                    // 블록의 테두리(Edges) 추가
                    const edges = new THREE.LineSegments(edgesGeo, lineMaterial);
                    mesh.add(edges);
                    gridGroup.add(mesh);

                    const cell = {
                        x, y, z, mesh,
                        isMine: false, neighborMines: 0, state: 'hidden'
                    };
                    mesh.userData.cell = cell; // 💡 역참조: mesh에서 cell로 O(1) 접근
                    STATE.cells.push(cell);
                    STATE.cellGrid[x][y][z] = cell;
                }
            }
        }
        STATE.safeCellsRemaining = STATE.cells.length - CONFIG.mineCount;
    }

    /**
     * 💡 3D 인덱스 배열을 활용한 O(1) 셀 접근 함수.
     * 격자 범위를 벗어나는 경우 null을 반환합니다.
     */
    function getCell(x, y, z) {
        if (x < 0 || x >= CONFIG.gridSize || y < 0 || y >= CONFIG.gridSize || z < 0 || z >= CONFIG.gridSize) return null;
        return STATE.cellGrid[x][y][z] || null;
    }

    /**
     * 특정 셀의 인접한 26개(3x3x3 - 자신) 셀 목록을 가져옵니다.
     */
    function getNeighbors(cell) {
        const neighbors = [];
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    if (dx === 0 && dy === 0 && dz === 0) continue;
                    const n = getCell(cell.x + dx, cell.y + dy, cell.z + dz);
                    if (n) neighbors.push(n);
                }
            }
        }
        return neighbors;
    }

    function openBoard(first) {
        const { mines, counts, extra, flags } = generateBoard(STATE.cells, first, CONFIG.mineCount, getNeighbors);
        for (const cell of STATE.cells) {
            cell.isMine = mines.has(cell);
            cell.neighborMines = counts.get(cell) ?? 0;
        }
        STATE.isFirstClick = false;
        startedAt = performance.now();
        updateUI();
        for (const cell of flags) {
            cell.autoFlag = true;
            if (cell.state === 'hidden') toggleFlag(cell);
            else updateCellMaterial(cell);
        }
        revealCell(first, { bypassLock: true });
        for (const cell of extra) {
            if (cell.state === 'flagged') toggleFlag(cell);
            revealCell(cell, { bypassLock: true });
        }
        if (STATE.status === 'playing' && (flags.length || extra.length)) {
            const hints = [];
            if (extra.length) hints.push('안전한 칸 ' + extra.length + '개 열림');
            if (flags.length) hints.push('초록 깃발 ' + flags.length + '개 표시');
            elModeDesc.textContent = '시작 단서 · ' + hints.join(' · ');
            hintTimeout = setTimeout(updateUI, 4000);
        }
    }

    /**
     * 셀 안에 표시될 숫자(1~8 등) 애니메이션 스프라이트를 생성합니다.
     */
    function createTextSprite(number) {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext('2d');

        // 숫자에 따른 색상 팔레트 (전통적인 지뢰찾기 스타일 + 모던)
        const colors = ['#ffffff', '#60a5fa', '#4ade80', '#f87171', '#c084fc', '#fbbf24', '#22d3ee', '#f472b6', '#e2e8f0'];

        ctx.font = '900 80px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // 텍스트 테두리(stroke) 추가로 가독성 확보
        ctx.lineWidth = 12;
        ctx.strokeStyle = '#0f172a';
        ctx.strokeText(number.toString(), 64, 66);

        ctx.fillStyle = colors[number] || '#ffffff';
        ctx.fillText(number.toString(), 64, 66);

        const texture = new THREE.CanvasTexture(canvas);
        // 투명 여백이 Depth Buffer에 기록되어 뒤쪽(또는 선택 강조된) 숫자를 사각형으로 잘라먹지 않도록 depthWrite 비활성화
        const spriteMat = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthWrite: false
        });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.scale.set(0.85, 0.85, 0.85); // 기본 크기 설정
        return sprite;
    }

    /**
     * 💡 BFS 기반 셀 열기 로직.
     * 빈 칸 클릭 시 주변 칸들을 연쇄적으로 탐색하여 엽니다. (재귀 대신 큐 사용으로 스택 오버플로우 방지)
     * 탐색 중 다른 블록을 파더라도 기존 탐색 강조는 유지하며, 열린 블록만 강조 목록에서 제거합니다.
     */
    function revealCell(startCell, options = {}) {
        const { bypassLock = false, skipPostSync = false } = options;
        if (startCell.state !== 'hidden' || STATE.status !== 'playing') return 0;
        if (!bypassLock && performance.now() < STATE.inputLockUntil) return 0;

        // 지뢰를 밟은 경우 즉시 패배 처리
        if (startCell.isMine) {
            startCell.state = 'revealed';
            startCell.mesh.material = MATERIALS.mine.base;
            gameOver(false);
            return 0;
        }

        // BFS 탐색 큐 시작
        const queue = [startCell];
        let actuallyRevealed = 0;
        while (queue.length > 0) {
            const cell = queue.shift();
            if (cell.state !== 'hidden') continue;

            cell.state = 'revealed';
            cell.mesh.visible = false; // 격자 큐브를 숨겨 내부를 보이게 함
            STATE.safeCellsRemaining--;
            actuallyRevealed++;

            if (cell.neighborMines > 0) {
                // 숫자가 있는 칸이면 스프라이트 생성하여 배치
                const sprite = createTextSprite(cell.neighborMines);
                sprite.position.copy(cell.mesh.position);
                sprite.userData = { cell: cell };
                cell.sprite = sprite; // 💡 O(1) 역참조: cell을 통해 언제든 sprite 접근 가능
                gridGroup.add(sprite);
            } else {
                // 인접 지뢰가 없는 빈 칸(0)이면 주변 26개 칸을 모두 큐에 추가 (BFS 연쇄 오픈)
                getNeighbors(cell).forEach(n => {
                    if (n.state === 'hidden') queue.push(n);
                });
            }
        }

        if (actuallyRevealed > 0) {
            // 기존 탐색 강조에서 이미 열린 셀만 제거 (선택된 숫자와 남은 닫힌/깃발 이웃 강조는 유지)
            if (STATE.highlightedCells.length > 0) {
                STATE.highlightedCells = STATE.highlightedCells.filter(c => c.state !== 'revealed' || c.isMine);
            }
            // 닫힌 블록을 롱프레스해 탐색 중이었는데 그 블록이 열렸다면 강조 해제
            if (STATE.activeCell && !STATE.activeSprite && STATE.activeCell.state === 'revealed') {
                clearHighlight(true);
            }
            // 새로 생긴 숫자 스프라이트에도 현재 탐색 포커스 투명도 반영
            if (STATE.activeSprite) {
                focusNumbers([STATE.activeSprite]);
            } else if (STATE.highlightedSprites.length > 0) {
                focusNumbers(STATE.highlightedSprites);
            }
            if (!bypassLock && actuallyRevealed > 1) {
                STATE.inputLockUntil = performance.now() + CONFIG.misclickPreventionDuration;
            }
        }

        checkWinCondition();
        if (STATE.status === 'playing' && !skipPostSync) {
            updateUI();
        }
        return actuallyRevealed;
    }

    /**
     * 특정 셀에 깃발을 꽂거나 뽑습니다.
     */
    function toggleFlag(cell) {
        if (STATE.status !== 'playing') return;
        if (cell.state === 'revealed') return;

        if (cell.state === 'hidden') {
            // 💡 클래식 룰: 무제한으로 깃발을 꽂을 수 있어도(음수 허용) 제지하지 않음
            cell.state = 'flagged';
            STATE.minesLeft--;
        } else if (cell.state === 'flagged') {
            cell.state = 'hidden';
            cell.autoFlag = false;
            STATE.minesLeft++;
        }
        updateCellMaterial(cell); // 머티리얼 업데이트 (🚩 텍스처 적용 등)
        updateUI();
    }

    /**
     * 선택된 셀의 요약 정보 및 연쇄 파기(Chording) 가능 여부를 계산합니다.
     */
    function getChordStatus(cell) {
        if (!cell || cell.state !== 'revealed' || cell.neighborMines <= 0) {
            return { visible: false, canChord: false, neighborMines: 0, flaggedCount: 0, hiddenCount: 0 };
        }
        const neighbors = getNeighbors(cell);
        let flaggedCount = 0;
        let hiddenCount = 0;
        for (const n of neighbors) {
            if (n.state === 'flagged') flaggedCount++;
            else if (n.state === 'hidden') hiddenCount++;
        }
        const canChord = STATE.status === 'playing' && flaggedCount === cell.neighborMines && hiddenCount > 0;
        return {
            visible: true,
            canChord,
            neighborMines: cell.neighborMines,
            flaggedCount,
            hiddenCount
        };
    }

    /**
     * 💡 Chording(연쇄 파기) 기능:
     * 열려 있는 숫자 칸 주변에 숫자만큼의 깃발이 꽂혀 있고 닫힌 칸이 남아 있으면 한꺼번에 엽니다.
     */
    function performChording(cell) {
        const status = getChordStatus(cell);
        if (!status.canChord) return false;

        const neighbors = getNeighbors(cell);
        let totalRevealed = 0;
        for (const n of neighbors) {
            if (STATE.status !== 'playing') break;
            if (n.state === 'hidden') {
                // 🚨 잘못된 깃발이 꽂혀 있었다면 여기서 지뢰를 밟아 게임 오버될 수 있습니다.
                totalRevealed += revealCell(n, { bypassLock: true, skipPostSync: true });
            }
        }

        if (STATE.status !== 'playing') return true;

        if (totalRevealed > 1) {
            STATE.inputLockUntil = performance.now() + CONFIG.misclickPreventionDuration;
        }

        // 연쇄 후 열린 셀 주변에 더 이상 닫힌 이웃이 없으면 강조와 요약 바를 정리
        const after = getChordStatus(cell);
        if (STATE.activeCell === cell && after.hiddenCount === 0) {
            clearHighlight(true);
        }
        updateUI();
        return true;
    }

    /**
     * 게임 종료(승리 또는 패배)를 처리합니다.
     */
    function gameOver(isWin) {
        pauseTimer();
        clearTimeout(hintTimeout);
        clearHighlight();
        resultTime.textContent = (isWin ? '클리어 시간 ' : '플레이 시간 ') + gameTime.textContent;
        STATE.status = isWin ? 'won' : 'lost';

        // 💡 클래식 지뢰찾기 디테일: 승리/패배 시의 시각적 피드백 강화
        STATE.cells.forEach(c => {
            if (isWin) {
                // 승리 시: 찾지 못하고 남겨둔 지뢰에도 자동으로 깃발이 꼽히게 함
                if (c.isMine) {
                    c.state = 'flagged';
                    c.mesh.material = MATERIALS.flagCorrect.base;
                    c.mesh.visible = true;
                }
            } else {
                // 패배 시
                if (c.isMine) {
                    if (c.state === 'flagged') {
                        // 성공적으로 찾은 지뢰: 깃발과 지뢰 아이콘이 겹쳐진 녹색 머티리얼 적용
                        c.mesh.material = MATERIALS.flagCorrect.base;
                    } else {
                        // 발견하지 못한 지뢰: 빨간색 지뢰 노출
                        c.mesh.material = MATERIALS.mine.base;
                    }
                    c.mesh.visible = true; // 가려졌던 지뢰 블록을 노출
                } else if (!c.isMine && c.state === 'flagged') {
                    // 💡 오답 깃발 (False Flag): 깃발 위에 X 표시가 겹쳐진 머티리얼 적용
                    c.mesh.material = MATERIALS.flagFalse.base;
                }
            }
        });

        if (isWin) {
            STATE.minesLeft = 0; // 모든 지뢰를 찾은 것으로 간주해 남은 갯수를 0으로 강제 교정
            updateUI();
        }

        // 결과에 따른 토스트 모달 스타일 및 메시지 설정
        modal.classList.remove('toast-lost', 'toast-won');
        if (!isWin) {
            modal.classList.add('toast-lost');
            modalTitle.textContent = "게임 오버!";
            modalTitle.className = "font-black text-gradient status-lost";
            modalDesc.textContent = "지뢰를 건드렸습니다 💥";
        } else {
            modal.classList.add('toast-won');
            modalTitle.textContent = "승리!";
            modalTitle.className = "font-black text-gradient status-won";
            modalDesc.textContent = "모든 지뢰를 찾아냈습니다 🎉";
        }

        modal.classList.remove('hidden'); // 모달 표시
    }

    /**
     * 💡 승리 조건을 체크합니다 (남은 안전한 칸이 0이면 승리).
     * O(1) 성능의 카운터 기반 체크 방식을 사용하여 매 클릭 시 부하를 최소화했습니다.
     */
    function checkWinCondition() {
        if (STATE.safeCellsRemaining === 0) {
            gameOver(true);
        }
    }

    /**
     * 하단 활성 셀 요약 바(#info-hud)와 연쇄 버튼(#btn-mode-chord) 상태를 동기화합니다.
     */
    function updateInfoHud() {
        const status = getChordStatus(STATE.activeCell);

        if (btnModeChord) {
            btnModeChord.classList.remove('chord-ready', 'chord-disabled', 'active-chord');
            btnModeChord.classList.add(status.canChord ? 'chord-ready' : 'chord-disabled');
            btnModeChord.setAttribute?.('aria-disabled', status.canChord ? 'false' : 'true');
        }

        if (!elInfoHud) return;
        if (!status.visible) {
            elInfoHud.classList.add('hidden');
            elInfoHud.classList.remove('can-chord');
            return;
        }

        elInfoHud.classList.remove('hidden');
        if (elInfoMines) {
            elInfoMines.textContent = String(status.neighborMines);
            elInfoMines.style.color = INFO_HUD_NUMBER_COLORS[status.neighborMines] || '#e2e8f0';
        }
        if (elInfoEq) {
            const isMatch = status.flaggedCount === status.neighborMines;
            elInfoEq.textContent = isMatch ? '=' : '≠';
            elInfoEq.classList.remove('info-eq-match', 'info-eq-mismatch');
            elInfoEq.classList.add(isMatch ? 'info-eq-match' : 'info-eq-mismatch');
        }
        if (elInfoFlags) elInfoFlags.textContent = String(status.flaggedCount);
        if (elInfoHidden) elInfoHidden.textContent = String(status.hiddenCount);

        if (status.canChord) elInfoHud.classList.add('can-chord');
        else elInfoHud.classList.remove('can-chord');

        const summaryLabel = `숫자 ${status.neighborMines}, 주변 깃발 ${status.flaggedCount}, 닫힌 칸 ${status.hiddenCount}`;
        elInfoHud.setAttribute?.('aria-label', status.canChord ? `${summaryLabel} — 눌러서 연쇄 파기` : summaryLabel);
    }

    /**
     * 현재 게임 모드(이동, 파기, 깃발, 탐색) 및 연쇄 가능 상태에 따라 하단 UI를 갱신합니다.
     */
    function updateUI() {
        elMineCount.textContent = STATE.minesLeft;

        // 모든 기본 모드 버튼에서 활성화 스타일(active-*) 제거
        [btnModeDig, btnModeFlag, btnModeHighlight, btnModePan].forEach(btn => {
            btn.classList.remove('active-dig', 'active-flag', 'active-highlight', 'active-pan');
        });

        // 연쇄 버튼은 모드 고정이 아니므로 직전 기본 모드(previousMode)를 시각적 활성 상태로 유지
        const visualMode = STATE.currentMode === 'chord' ? STATE.previousMode : STATE.currentMode;
        if (visualMode === 'dig') btnModeDig.classList.add('active-dig');
        else if (visualMode === 'flag') btnModeFlag.classList.add('active-flag');
        else if (visualMode === 'highlight') btnModeHighlight.classList.add('active-highlight');
        else if (visualMode === 'pan') btnModePan.classList.add('active-pan');

        updateInfoHud();

        // 💡 하단 모드 가이드 설명 동적 갱신 (Spatial Mine 안내 문구)
        const descriptions = {
            dig: STATE.isFirstClick ? '아무 블록이나 눌러 시작하세요' : '블록을 눌러 열기',
            flag: '블록에 깃발 표시/해제',
            pan: '드래그로 화면 이동',
            highlight: '숫자 탭 또는 블록 길게 누르기 (겹친 숫자는 반복 탭)',
            chord: '탐색으로 숫자를 선택하고 깃발을 맞춘 뒤 눌러 연쇄 파기'
        };
        elModeDesc.textContent = descriptions[STATE.currentMode] || '';
    }

    // --- 사용자 조작 및 상호작용 (Interaction Logic) ---
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    let mouseDownPos = { x: 0, y: 0 };
    let longPressTimer = null;
    let isLongPressing = false;
    let activePointers = 0;
    let isMultiTouch = false;
    let pointerCache = []; // 멀티터치(핀치 줌) 포인터 추적용
    let prevPinchDist = -1;
    let mouseDown = false;    // 💡 마우스/터치 누름 상태 추적 (관성 처리용)
    let isDragging = false;   // 💡 드래그 중 여부
    let lastPosX = 0;         // 💡 마지막 포인터 X 위치
    let lastPosY = 0;         // 💡 마지막 포인터 Y 위치

    // 우클릭 시 브라우저 기본 컨텍스트 메뉴 차단
    document.addEventListener('contextmenu', e => e.preventDefault());

    /**
     * 클릭/터치 좌표를 기반으로 3D 공간 내의 객체와 상호작용을 처리합니다.
     */
    function handleInteraction(clientX, clientY, isRightClick) {
        revertFromChord();

        // 정규화된 디바이스 좌표(NDC) 계산
        mouse.x = (clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);

        // 💡 팬(Pan) 모드 중 캔버스를 단순 클릭하거나 터치하면 어떠한 블록 상호작용 및 모드 전환도 발생하지 않음
        if (STATE.currentMode === 'pan') {
            return;
        }

        // 💡 탐색(Highlight) 모드: 첫 번째 닫힌/깃발 블록 앞의 숫자들을 가까운 순서대로 순환 선택
        if (STATE.currentMode === 'highlight') {
            const allHits = raycaster.intersectObjects(gridGroup.children, false);

            let firstBlockDist = Infinity;
            for (const hit of allHits) {
                if (hit.object.type === 'Mesh' && hit.object.visible) {
                    const c = hit.object.userData && hit.object.userData.cell;
                    if (c && (c.state === 'hidden' || c.state === 'flagged' || c.isMine)) {
                        firstBlockDist = typeof hit.distance === 'number' ? hit.distance : 0;
                        break;
                    }
                }
            }

            const visibleSprites = [];
            for (const hit of allHits) {
                const hitDist = typeof hit.distance === 'number' ? hit.distance : 0;
                if (hitDist >= firstBlockDist) break;
                if (hit.object.type === 'Sprite') {
                    const c = hit.object.userData && hit.object.userData.cell;
                    if (c && c.state === 'revealed' && c.neighborMines > 0) {
                        visibleSprites.push(hit.object);
                    }
                }
            }

            if (visibleSprites.length > 0) {
                const currentIdx = visibleSprites.indexOf(STATE.activeSprite);
                // 겹친 숫자가 1개뿐이고 이미 선택 중이면 토글 해제
                if (visibleSprites.length === 1 && currentIdx === 0) {
                    clearHighlight();
                    return;
                }
                const nextIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % visibleSprites.length;
                highlightNeighbors(visibleSprites[nextIdx]);
                return;
            }

            // 빈 공간 또는 숫자가 없는 블록 탭 시 선택 해제
            clearHighlight();
            return;
        }

        // --- 파기/깃발 모드: 일반 블록(Cube Mesh)과의 상호작용 ---
        // 빈 공간을 탭해도 기존 탐색 강조는 해제하지 않음 (Spatial Mine 규칙)
        const intersects = raycaster.intersectObjects(gridGroup.children, false)
            .filter(hit => hit.object.type === 'Mesh' && hit.object.visible && hit.object.userData.cell && hit.object.userData.cell.state !== 'revealed');

        if (intersects.length > 0) {
            const clickedMesh = intersects[0].object;
            const cell = clickedMesh.userData.cell; // 💡 O(1) 역참조 (기존 find() 제거)

            // 💡 복기 모드 시 실제 블록 파기/깃발 등 지뢰 상호작용은 차단
            if (cell && STATE.status !== 'review') {
                const actionIsFlag = isRightClick || STATE.currentMode === 'flag';

                if (actionIsFlag) {
                    toggleFlag(cell);
                } else {
                    if (cell.state !== 'hidden') return;
                    if (STATE.isFirstClick) openBoard(cell);
                    else revealCell(cell);
                }
            }
        }
    }

    renderer.domElement.addEventListener('pointerdown', (e) => {
        pointerCache.push({ id: e.pointerId, x: e.clientX, y: e.clientY });
        activePointers = pointerCache.length;
        if (activePointers > 1) {
            isMultiTouch = true;
            clearTimeout(longPressTimer);
        }
        mouseDown = true;     // 💡 마우스 누름 상태 활성화
        isDragging = false;
        lastPosX = e.clientX;
        lastPosY = e.clientY;

        if (STATE.status !== 'playing' && STATE.status !== 'review') return;
        revertFromChord();
        mouseDownPos = { x: e.clientX, y: e.clientY };
        isLongPressing = false;

        // 💡 꾹 누르기(Long Press) 탐색 지원: 0.3초간 누르고 있으면 닫힌 블록 주변 숫자를 역탐색
        if (!isMultiTouch && STATE.currentMode === 'highlight') {
            longPressTimer = setTimeout(() => {
                if (STATE.currentMode !== 'highlight' || isMultiTouch || !mouseDown) return;
                if (STATE.status !== 'playing' && STATE.status !== 'review') return;
                isLongPressing = true;
                mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
                mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
                raycaster.setFromCamera(mouse, camera);

                // 💡 탐색 모드 롱프레스: 숫자 뒤에 위치한 닫힌/깃발 블록이라도 우선 선택
                const intersects = raycaster.intersectObjects(gridGroup.children, false);
                let targetBlockHit = null;
                let targetSpriteHit = null;

                for (const hit of intersects) {
                    if (!targetBlockHit && hit.object.type === 'Mesh' && hit.object.visible) {
                        const c = hit.object.userData.cell;
                        if (c && (c.state === 'hidden' || c.state === 'flagged')) {
                            targetBlockHit = hit;
                        }
                    }
                    if (!targetSpriteHit && hit.object.type === 'Sprite') {
                        if (hit.object !== STATE.activeSprite) {
                            targetSpriteHit = hit;
                        }
                    }
                }

                if (targetBlockHit) {
                    const cell = targetBlockHit.object.userData.cell;
                    clearHighlight(true);
                    STATE.activeCell = cell;
                    const neighbors = getNeighbors(cell);
                    const numberNeighbors = neighbors.filter(n => n.state === 'revealed' && n.neighborMines > 0 && n.sprite);

                    STATE.highlightedSprites = [];
                    numberNeighbors.forEach(n => {
                        n.sprite.scale.set(CONFIG.highlightScale, CONFIG.highlightScale, CONFIG.highlightScale);
                        n.sprite.material.color.setHex(0xd8b4fe); // 퍼플 틴트
                        STATE.highlightedSprites.push(n.sprite);
                    });

                    focusNumbers(STATE.highlightedSprites);
                    // 💡 선택된 기준(안 풀린 블록) 시각적 하이라이트 적용
                    STATE.highlightedCells = [cell];
                    updateCellMaterial(cell);
                    updateUI();
                } else if (targetSpriteHit) {
                    const sprite = targetSpriteHit.object;
                    if (sprite.userData && sprite.userData.cell) {
                        highlightNeighbors(sprite);
                    }
                }
            }, CONFIG.longPressDuration);
        }
    });

    renderer.domElement.addEventListener('pointermove', (e) => {
        // 포인터 위치 갱신
        const index = pointerCache.findIndex(p => p.id === e.pointerId);
        if (index !== -1) {
            pointerCache[index].x = e.clientX;
            pointerCache[index].y = e.clientY;
        }

        // 💡 핀치 줌 (모바일 터치 확대/축소) - 충돌 제한 없이 무제한 관통
        if (pointerCache.length === 2) {
            const dx = pointerCache[0].x - pointerCache[1].x;
            const dy = pointerCache[0].y - pointerCache[1].y;
            const curPinchDist = Math.hypot(dx, dy);

            if (prevPinchDist > 0) {
                // 거리가 멀어지면 zoomFactor < 1 (확대), 가까워지면 > 1 (축소)
                applyCameraZoom(prevPinchDist / curPinchDist);
            }
            prevPinchDist = curPinchDist;
            return; // 핀치 줌 중에는 다른 회전/이동 무시
        }

        // 💡 카메라 회전/이동 처리 (mouseDown 상태일 때만)
        if (mouseDown && pointerCache.length === 1) { // 터치가 하나일 때만 이동/회전
            const dist = Math.hypot(e.clientX - mouseDownPos.x, e.clientY - mouseDownPos.y);

            if (dist > CONFIG.dragThreshold) {
                isDragging = true;

                const moveX = e.clientX - lastPosX;
                const moveY = e.clientY - lastPosY;

                if (STATE.currentMode === 'pan') {
                    // ✋ 상하좌우 이동 (Panning)
                    applyCameraPan(moveX, moveY);
                } else {
                    // 🔄 회전 (Rotation) - 관성 없이 즉각적으로 반영
                    const rotateSpeed = 0.005;
                    applyCameraRotation(-moveX * rotateSpeed, -moveY * rotateSpeed);
                }

                lastPosX = e.clientX;
                lastPosY = e.clientY;
            }
        }

        if (STATE.status !== 'playing' && STATE.status !== 'review') return;

        // 터치/클릭 후 일정 거리 이상 움직이면 꾹 누르기 타이머 취소
        const dist = Math.hypot(e.clientX - mouseDownPos.x, e.clientY - mouseDownPos.y);
        if (dist > CONFIG.dragThreshold) {
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
            if (isLongPressing) {
                clearHighlight();
                isLongPressing = false;
            }
        }

        // 마우스 호버 효과 (PC 전용, 드래그 중이 아닐 때만)
        if (e.pointerType === 'mouse' && !isDragging) {
            mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
            mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
            raycaster.setFromCamera(mouse, camera);

            // 💡 gridGroup의 모든 자식에 대해 레이캐스트 후 userData.cell로 직접 접근 (배열 재생성 제거)
            const intersects = raycaster.intersectObjects(gridGroup.children, false)
                .filter(hit => hit.object.type === 'Mesh' && hit.object.userData.cell && hit.object.userData.cell.state !== 'revealed');

            if (intersects.length > 0) {
                const cell = intersects[0].object.userData.cell;
                if (cell !== STATE.hoveredCell) {
                    const oldHovered = STATE.hoveredCell;
                    STATE.hoveredCell = cell;
                    if (oldHovered) updateCellMaterial(oldHovered);
                    if (STATE.hoveredCell) updateCellMaterial(STATE.hoveredCell);
                    document.body.style.cursor = 'pointer';
                }
            } else {
                // 호버 중인 셀이 없으면 커서와 머티리얼 복구
                if (STATE.hoveredCell && STATE.hoveredCell.state !== 'revealed') {
                    const oldHovered = STATE.hoveredCell;
                    STATE.hoveredCell = null;
                    updateCellMaterial(oldHovered);
                }
                document.body.style.cursor = 'default';
            }
        }
    });

    function handlePointerRemove(e) {
        pointerCache = pointerCache.filter(p => p.id !== e.pointerId);
        activePointers = pointerCache.length;
        if (activePointers < 2) prevPinchDist = -1;
        if (activePointers === 0) isMultiTouch = false;
    }

    renderer.domElement.addEventListener('pointerup', (e) => {
        handlePointerRemove(e);
        mouseDown = false;    // 💡 마우스 놓음 상태
        isDragging = false;

        if (longPressTimer) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }

        if (STATE.status !== 'playing' && STATE.status !== 'review') {
            if (activePointers === 0) isMultiTouch = false;
            return;
        }

        // 멀티터치(줌/회전) 종료 시 터치 동작 무시
        if (isMultiTouch) {
            if (activePointers === 0) isMultiTouch = false;
            return;
        }

        // 꾹 누르고 있었다면 터치 무시 및 표시 해제 (단, 탐색 모드일 때는 유지)
        if (isLongPressing) {
            if (STATE.currentMode !== 'highlight') {
                clearHighlight();
            }
            isLongPressing = false;
            return;
        }

        // 클릭으로 간주하기 위한 이동 거리 임계값 체크
        const dist = Math.hypot(e.clientX - mouseDownPos.x, e.clientY - mouseDownPos.y);
        if (dist > CONFIG.dragThreshold) return;

        const isRightClick = e.button === 2;
        handleInteraction(e.clientX, e.clientY, isRightClick);

        if (activePointers === 0) isMultiTouch = false;
    });

    renderer.domElement.addEventListener('pointercancel', (e) => {
        handlePointerRemove(e);
        if (activePointers === 0) isMultiTouch = false;

        if (longPressTimer) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }
        isLongPressing = false;
    });

    // 💡 마우스 휠을 이용한 확대/축소 (Zoom)
    window.addEventListener('wheel', (e) => {
        // 휠 방향에 따라 거리 조절 (부드러운 비율 기반)
        applyCameraZoom(e.deltaY > 0 ? 1.1 : 0.9);
    }, { passive: true });

    // 💡 키보드 조작 지원 (Spatial Mine 기준: 숫자키 1~5 모드/연쇄, 방향키 회전/이동, =/- 줌, Esc 선택 해제)
    window.addEventListener('keydown', (e) => {
        if (STATE.status !== 'playing' && STATE.status !== 'review') return;
        if (gameHelpOverlay && !gameHelpOverlay.classList.contains('hidden')) return;
        if (modal && !modal.classList.contains('hidden')) return;

        const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        if (e.key === '1') {
            setMode('pan');
        } else if (e.key === '2' && STATE.status === 'playing') {
            setMode('dig');
        } else if (e.key === '3' && STATE.status === 'playing') {
            setMode('flag');
        } else if (e.key === '4') {
            setMode('highlight');
        } else if (e.key === '5' && STATE.status === 'playing') {
            setMode('chord');
        } else if (e.key === 'Escape') {
            if (STATE.activeCell || STATE.activeSprite || STATE.highlightedCells.length > 0) {
                clearHighlight();
            }
        } else if (e.key === '=' || e.key === '+') {
            e.preventDefault();
            applyCameraZoom(0.9);
        } else if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            applyCameraZoom(1.1);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            revertFromChord();
            const isPan = STATE.currentMode === 'pan';
            if (isPan) {
                const panStep = 28;
                if (e.key === 'ArrowLeft') applyCameraPan(panStep, 0);
                else if (e.key === 'ArrowRight') applyCameraPan(-panStep, 0);
                else if (e.key === 'ArrowUp') applyCameraPan(0, panStep);
                else if (e.key === 'ArrowDown') applyCameraPan(0, -panStep);
            } else {
                const rotStep = 0.12;
                if (e.key === 'ArrowLeft') applyCameraRotation(rotStep, 0);
                else if (e.key === 'ArrowRight') applyCameraRotation(-rotStep, 0);
                else if (e.key === 'ArrowUp') applyCameraRotation(0, rotStep);
                else if (e.key === 'ArrowDown') applyCameraRotation(0, -rotStep);
            }
        }
    });

    // 화면 크기 변경 시 대응
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        if (STATE.cells.length) fitBoard();
    });

    /**
     * 프레임별 실시간 애니메이션 및 렌더링 루프
     */
    function animate() {
        requestAnimationFrame(animate);
        if (startedAt !== null) displayTime();

        // 💡 카메라 타겟(시점 중심)을 격자 범위 내로 부드럽게 제한
        const margin = CONFIG.gridSize * 1.5;
        const maxBound = (CONFIG.gridSize - 1) * CONFIG.spacing + margin;
        const minBound = -margin;

        CAM_STATE.target.x = THREE.MathUtils.clamp(CAM_STATE.target.x, minBound, maxBound);
        CAM_STATE.target.y = THREE.MathUtils.clamp(CAM_STATE.target.y, minBound, maxBound);
        CAM_STATE.target.z = THREE.MathUtils.clamp(CAM_STATE.target.z, minBound, maxBound);

        renderer.render(scene, camera); // Three.js 렌더링 실행
    }

    showStartMenu(); // 시작 메뉴 표시
    animate(); // 애니메이션 루프 시작

    // ==========================================
    // 💡 모바일 브라우저 전용 터치 및 스와이프 차단 로직
    // ==========================================
    document.addEventListener('touchmove', function (e) {
        const startMenu = document.getElementById('start-menu-overlay');
        const gameHelp = document.getElementById('game-help-overlay');
        const modalEl = modal;

        const isStartMenuOpen = startMenu && (startMenu.style.display !== 'none' && window.getComputedStyle(startMenu).display !== 'none');
        const isHelpOpen = gameHelp && !gameHelp.classList.contains('hidden');
        const isModalOpen = modalEl && !modalEl.classList.contains('hidden');

        // 시작 메뉴, 도움말, 모달 등이 열려 있는 경우 모달 내부 스크롤 허용
        if (isStartMenuOpen || isHelpOpen || isModalOpen) {
            return;
        }

        // 게임을 플레이 중이거나 캔버스를 터치/드래그하는 상태에서는
        // 스와이프(뒤로가기, 앞으로가기) 및 상하 드래그(당겨서 새로고침, 인앱 브라우저 닫기)를 차단.
        if (e.cancelable) {
            e.preventDefault();
        }
    }, { passive: false }); // passive: false를 주어야 preventDefault 적용이 가능합니다.
});
