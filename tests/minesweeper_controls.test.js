'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const GAME_DIR = path.join(__dirname, '../game/3D_ minesweeper');
const SCRIPT_SRC = fs.readFileSync(path.join(GAME_DIR, 'script.js'), 'utf8');

function createHarness(customGenerateBoard) {
    class MockVector3 {
        constructor(x = 0, y = 0, z = 0) {
            this.x = x;
            this.y = y;
            this.z = z;
        }
        set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
        setScalar(s) { this.x = s; this.y = s; this.z = s; return this; }
        copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
        clone() { return new MockVector3(this.x, this.y, this.z); }
        add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
        sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
        multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
        length() { return Math.hypot(this.x, this.y, this.z); }
        normalize() { const l = this.length() || 1; return this.multiplyScalar(1 / l); }
        distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
        crossVectors(a, b) {
            this.x = a.y * b.z - a.z * b.y;
            this.y = a.z * b.x - a.x * b.z;
            this.z = a.x * b.y - a.y * b.x;
            return this;
        }
        applyQuaternion() { return this; }
        setFromMatrixColumn(_m, col) {
            if (col === 0) return this.set(1, 0, 0);
            if (col === 1) return this.set(0, 1, 0);
            return this.set(0, 0, 1);
        }
    }

    class MockQuaternion {
        setFromAxisAngle() { return this; }
    }

    class MockColor {
        constructor(hex = 0xffffff) { this.hex = hex; }
        setHex(hex) { this.hex = hex; return this; }
    }

    class MockMesh {
        constructor(geo, mat) {
            this.geometry = geo;
            this.material = mat;
            this.position = new MockVector3();
            this.quaternion = new MockQuaternion();
            this.scale = new MockVector3(1, 1, 1);
            this.userData = {};
            this.visible = true;
            this.children = [];
            this.type = 'Mesh';
        }
        add(c) { this.children.push(c); }
        clear() { this.children = []; }
    }

    class MockSprite {
        constructor(mat) {
            this.material = mat;
            this.position = new MockVector3();
            this.scale = new MockVector3(1, 1, 1);
            this.userData = {};
            this.visible = true;
            this.type = 'Sprite';
            this.renderOrder = 0;
        }
    }

    let nextHits = [];
    const mockThree = {
        Scene: class {
            constructor() { this.fog = null; this.children = []; }
            add(c) { this.children.push(c); }
        },
        FogExp2: class {},
        PerspectiveCamera: class {
            constructor(fov, aspect, near, far) {
                this.fov = fov; this.aspect = aspect; this.near = near; this.far = far;
                this.position = new MockVector3();
                this.up = new MockVector3(0, 1, 0);
                this.matrix = {};
            }
            setViewOffset(w, h) { this.aspect = w / h; }
            updateProjectionMatrix() {}
            lookAt() {}
        },
        WebGLRenderer: class {
            constructor() {
                this.domElement = {
                    handlers: {},
                    addEventListener(event, handler) {
                        if (!this.handlers[event]) this.handlers[event] = [];
                        this.handlers[event].push(handler);
                    },
                    style: {}
                };
                this.shadowMap = {};
                this.pixelRatio = 1;
            }
            setSize(w, h) { this.width = w; this.height = h; }
            setPixelRatio(r) { this.pixelRatio = r; }
            render() {}
        },
        Vector3: MockVector3,
        Vector2: class { constructor(x = 0, y = 0) { this.x = x; this.y = y; } },
        Quaternion: MockQuaternion,
        AmbientLight: class { constructor() { this.position = new MockVector3(); } },
        DirectionalLight: class {
            constructor() {
                this.position = new MockVector3();
                this.shadow = { mapSize: {}, camera: { updateProjectionMatrix: () => {} } };
            }
        },
        Group: class {
            constructor() { this.children = []; }
            add(c) { this.children.push(c); }
            remove(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); }
        },
        BoxGeometry: class { dispose() {} },
        EdgesGeometry: class { dispose() {} },
        MeshStandardMaterial: class { dispose() {} },
        LineBasicMaterial: class { dispose() {} },
        CanvasTexture: class { dispose() {} },
        SpriteMaterial: class {
            constructor({ map, transparent = true, depthWrite = true } = {}) {
                this.map = map;
                this.transparent = transparent;
                this.depthWrite = depthWrite;
                this.opacity = 1;
                this.color = new MockColor(0xffffff);
            }
            dispose() {}
        },
        Sprite: MockSprite,
        Mesh: MockMesh,
        LineSegments: MockMesh,
        Raycaster: class {
            setFromCamera() {}
            intersectObjects() { return nextHits.slice(); }
        },
        MathUtils: {
            clamp: (v, min, max) => Math.max(min, Math.min(max, v))
        },
        PCFSoftShadowMap: 2
    };

    const windowListeners = {};
    const docListeners = {};

    function createClassList(initial = []) {
        const set = new Set(initial);
        return {
            add: (...cls) => cls.forEach(c => set.add(c)),
            remove: (...cls) => cls.forEach(c => set.delete(c)),
            contains: c => set.has(c)
        };
    }

    const elements = {};
    function makeElement(id) {
        const initHidden = id === 'info-hud' || id === 'message-modal' || id === 'game-help-overlay' || id === 'btn-resume' || id === 'custom-error';
        const el = {
            id,
            firstElementChild: { scrollTop: 0 },
            style: {},
            classList: createClassList(initHidden ? ['hidden'] : []),
            attrs: {},
            handlers: {},
            setAttribute(k, v) { this.attrs[k] = String(v); },
            getAttribute(k) { return this.attrs[k] ?? null; },
            getBoundingClientRect() {
                if (id === 'hud-top') return { top: 10, bottom: 60, left: 10, right: 990 };
                if (id === 'mode-bar') return { top: 700, bottom: 740, left: 10, right: 990 };
                return { top: 750, bottom: 770, left: 10, right: 990 };
            },
            addEventListener(event, handler) {
                if (!this.handlers[event]) this.handlers[event] = [];
                this.handlers[event].push(handler);
            },
            click() { (this.handlers.click || []).forEach(fn => fn({ currentTarget: el })); },
            dispatchEvent: () => {},
            textContent: '',
            innerHTML: '',
            appendChild: () => {},
            value: '3',
            max: '25',
            checked: false
        };
        return el;
    }

    const mockWindow = {
        innerWidth: 1000,
        innerHeight: 800,
        devicePixelRatio: 2,
        addEventListener(event, handler) {
            if (!windowListeners[event]) windowListeners[event] = [];
            windowListeners[event].push(handler);
        },
        removeEventListener() {},
        getComputedStyle: () => ({ display: 'none' })
    };

    const mockDocument = {
        getElementById(id) {
            if (!elements[id]) elements[id] = makeElement(id);
            return elements[id];
        },
        querySelectorAll: () => [],
        addEventListener(event, handler) {
            if (!docListeners[event]) docListeners[event] = [];
            docListeners[event].push(handler);
        },
        body: { appendChild: () => {}, style: {} },
        createElement: () => ({
            width: 256,
            height: 256,
            getContext: () => ({
                fillRect() {},
                fillText() {},
                strokeText() {},
                shadowColor: '',
                shadowBlur: 0,
                font: '',
                textAlign: '',
                textBaseline: '',
                fillStyle: '',
                strokeStyle: '',
                lineWidth: 1
            })
        })
    };

    let now = 1000;
    let timerSeq = 1;
    const timers = new Map();
    const sandbox = {
        performance: { now: () => now },
        THREE: mockThree,
        window: mockWindow,
        document: mockDocument,
        console,
        Math,
        Date,
        Event: class {},
        requestAnimationFrame: () => 1,
        setTimeout(fn, delay) {
            const id = timerSeq++;
            timers.set(id, { fn, runAt: now + (delay || 0) });
            return id;
        },
        clearTimeout(id) {
            timers.delete(id);
        },
        generateBoard: customGenerateBoard
    };

    vm.createContext(sandbox);
    vm.runInContext(SCRIPT_SRC, sandbox);
    (docListeners.DOMContentLoaded || []).forEach(fn => fn());

    const canvas = vm.runInContext('renderer.domElement', sandbox);

    function emitCanvas(event, payload) {
        (canvas.handlers[event] || []).forEach(fn => fn(payload));
    }

    function tapCanvas(hits, { clientX = 400, clientY = 300, button = 0, pointerType = 'touch' } = {}) {
        nextHits = hits;
        const ev = { pointerId: 1, clientX, clientY, button, pointerType };
        emitCanvas('pointerdown', ev);
        emitCanvas('pointerup', ev);
    }

    function advanceTime(ms) {
        now += ms;
        for (const [id, item] of [...timers.entries()]) {
            if (item.runAt <= now) {
                timers.delete(id);
                item.fn();
            }
        }
    }

    function pressKey(key, extra = {}) {
        const ev = { key, target: { tagName: 'BODY' }, preventDefault() {}, ...extra };
        (windowListeners.keydown || []).forEach(fn => fn(ev));
    }

    function evalCtx(expr) {
        return vm.runInContext(expr, sandbox);
    }

    return {
        elements,
        evalCtx,
        setHits: hits => { nextHits = hits; },
        emitCanvas,
        tapCanvas,
        advanceTime,
        pressKey,
        getNow: () => now
    };
}

function makeDeterministicBoard(mineCoords) {
    const mineKeySet = new Set(mineCoords.map(([x, y, z]) => `${x},${y},${z}`));
    return (cells, _first, _mineCount, getNeighbors) => {
        const mines = new Set(cells.filter(c => mineKeySet.has(`${c.x},${c.y},${c.z}`)));
        const counts = new Map();
        for (const c of cells) {
            const count = getNeighbors(c).filter(n => mines.has(n)).length;
            counts.set(c, count);
        }
        return { mines, counts, extra: [], flags: [] };
    };
}

test('탐색 선택 → 모드 전환 시 강조 유지 → 깃발 일치 시 즉시 연쇄 활성화 → 원클릭 연쇄 실행', () => {
    // 3x3x3 보드에서 (0,0,0)만 지뢰로 배치 → (1,0,0)은 neighborMines === 1
    const h = createHarness(makeDeterministicBoard([[0, 0, 0]]));
    h.elements['custom-size'].value = '3';
    h.elements['custom-mines'].value = '1';
    h.elements['btn-custom-start'].click();

    // 첫 파기로 (1,0,0) 오픈 → neighborMines=1 숫자 스프라이트 생성
    const cell100 = h.evalCtx('STATE.cellGrid[1][0][0]');
    h.tapCanvas([{ object: cell100.mesh, distance: 3 }]);
    assert.equal(cell100.state, 'revealed');
    assert.equal(cell100.neighborMines, 1);
    assert.ok(cell100.sprite, '숫자 스프라이트가 생성되어야 함');

    // 탐색 모드로 전환 후 숫자 탭
    h.elements['btn-mode-highlight'].click();
    assert.equal(h.evalCtx('STATE.currentMode'), 'highlight');
    h.tapCanvas([{ object: cell100.sprite, distance: 2 }]);

    assert.equal(h.evalCtx('STATE.activeCell'), cell100);
    assert.equal(h.elements['info-hud'].classList.contains('hidden'), false, '요약 바가 표시되어야 함');
    assert.equal(h.elements['info-mines'].textContent, '1');
    assert.equal(h.elements['info-eq'].textContent, '≠');
    assert.equal(h.elements['info-eq'].classList.contains('info-eq-mismatch'), true);
    assert.equal(h.elements['info-flags'].textContent, '0');
    assert.equal(h.elements['btn-mode-chord'].classList.contains('chord-disabled'), true);
    assert.equal(h.elements['info-hud'].classList.contains('can-chord'), false);

    // 깃발 모드로 전환해도 탐색 선택과 요약 바가 유지됨
    h.elements['btn-mode-flag'].click();
    assert.equal(h.evalCtx('STATE.activeCell'), cell100);
    assert.equal(h.elements['info-hud'].classList.contains('hidden'), false);
    assert.ok(h.evalCtx('STATE.highlightedCells.length > 0'));

    // 지뢰 (0,0,0)에 깃발 설치 → 즉시 '=' 및 연쇄 활성화
    const mineCell = h.evalCtx('STATE.cellGrid[0][0][0]');
    h.tapCanvas([{ object: mineCell.mesh, distance: 3 }]);
    assert.equal(mineCell.state, 'flagged');
    assert.equal(h.elements['info-eq'].textContent, '=');
    assert.equal(h.elements['info-eq'].classList.contains('info-eq-match'), true);
    assert.equal(h.elements['info-flags'].textContent, '1');
    assert.equal(h.elements['btn-mode-chord'].classList.contains('chord-ready'), true);
    assert.equal(h.elements['info-hud'].classList.contains('can-chord'), true);

    // 파기 모드로 전환 + 빈 공간 탭해도 탐색 강조가 해제되지 않음
    h.elements['btn-mode-dig'].click();
    h.tapCanvas([]);
    assert.equal(h.evalCtx('STATE.activeCell'), cell100);
    assert.equal(h.elements['info-hud'].classList.contains('hidden'), false);

    // 이웃 안전 셀 (0,1,0) 하나만 개별 파기 → 파여진 블록만 강조 목록에서 제거, 요약 바 hidden 수 감소
    const beforeHidden = Number(h.elements['info-hidden'].textContent);
    const safeNeighbor = h.evalCtx('STATE.cellGrid[0][1][0]');
    h.tapCanvas([{ object: safeNeighbor.mesh, distance: 3 }]);
    assert.equal(safeNeighbor.state, 'revealed');
    assert.equal(h.evalCtx('STATE.activeCell'), cell100);
    assert.equal(h.evalCtx('STATE.highlightedCells.includes(STATE.cellGrid[0][1][0])'), false);
    assert.equal(Number(h.elements['info-hidden'].textContent), beforeHidden - 1);

    // 연쇄 버튼 원클릭 → 남은 닫힌 이웃이 한꺼번에 열림
    h.elements['btn-mode-chord'].click();
    const remainingHiddenNeighbors = h.evalCtx(`(() => {
        const c = STATE.cellGrid[1][0][0];
        const res = [];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
            if (!dx && !dy && !dz) continue;
            const n = STATE.cellGrid[c.x + dx]?.[c.y + dy]?.[c.z + dz];
            if (n && n.state === 'hidden') res.push(n);
        }
        return res.length;
    })()`);
    assert.equal(remainingHiddenNeighbors, 0, '연쇄 파기 후 남은 닫힌 이웃이 없어야 함');
});

test('하단 요약 바(#info-hud) 클릭 시 연쇄 조건 충족이면 즉시 연쇄 파기', () => {
    const h = createHarness(makeDeterministicBoard([[0, 0, 0], [2, 2, 2]]));
    h.elements['custom-size'].value = '3';
    h.elements['custom-mines'].value = '2';
    h.elements['btn-custom-start'].click();

    const cell100 = h.evalCtx('STATE.cellGrid[1][0][0]');
    h.tapCanvas([{ object: cell100.mesh, distance: 3 }]);

    // 탐색으로 선택 (아직 깃발 0개 → info-hud 클릭해도 무시)
    h.elements['btn-mode-highlight'].click();
    h.tapCanvas([{ object: cell100.sprite, distance: 2 }]);
    const beforeSafe = h.evalCtx('STATE.safeCellsRemaining');
    h.elements['info-hud'].click();
    assert.equal(h.evalCtx('STATE.safeCellsRemaining'), beforeSafe, '깃발 미일치 시 요약 바 클릭은 무시되어야 함');

    // 지뢰에 깃발 설치 후 요약 바 클릭 → 즉시 연쇄 실행
    h.elements['btn-mode-flag'].click();
    h.tapCanvas([{ object: h.evalCtx('STATE.cellGrid[0][0][0]').mesh, distance: 3 }]);
    assert.equal(h.elements['info-hud'].classList.contains('can-chord'), true);

    h.elements['info-hud'].click();
    assert.ok(h.evalCtx('STATE.safeCellsRemaining') < beforeSafe, '요약 바 클릭으로 주변 블록이 열려야 함');
    assert.equal(h.evalCtx('STATE.activeCell'), null, '모든 닫힌 이웃이 열리면 강조가 정리되어야 함');
    assert.equal(h.elements['info-hud'].classList.contains('hidden'), true);
});

test('연쇄 비활성 상태에서 연쇄 버튼 클릭 시 직전 모드 활성 유지 및 캔버스 터치 시 자동 복귀', () => {
    const h = createHarness(makeDeterministicBoard([[0, 0, 0]]));
    h.elements['custom-size'].value = '3';
    h.elements['custom-mines'].value = '1';
    h.elements['btn-custom-start'].click();

    h.elements['btn-mode-flag'].click();
    assert.equal(h.evalCtx('STATE.currentMode'), 'flag');
    assert.equal(h.elements['btn-mode-flag'].classList.contains('active-flag'), true);

    // 연쇄 조건 미충족 상태에서 연쇄 버튼 클릭
    h.elements['btn-mode-chord'].click();
    assert.equal(h.evalCtx('STATE.currentMode'), 'chord');
    assert.equal(h.evalCtx('STATE.previousMode'), 'flag');
    assert.equal(h.elements['btn-mode-flag'].classList.contains('active-flag'), true, '직전 모드가 시각적으로 유지되어야 함');
    assert.match(h.elements['mode-desc-text'].textContent, /연쇄 파기/);

    // 캔버스 터치 시 직전 모드(flag)로 즉시 복귀
    h.emitCanvas('pointerdown', { pointerId: 1, clientX: 200, clientY: 200, button: 0, pointerType: 'touch' });
    assert.equal(h.evalCtx('STATE.currentMode'), 'flag');
});

test('탐색 모드 겹친 숫자 순환 선택 및 첫 닫힌 블록 뒤 숫자 제외', () => {
    const h = createHarness(makeDeterministicBoard([[0, 0, 0], [2, 2, 2]]));
    h.elements['custom-size'].value = '3';
    h.elements['custom-mines'].value = '2';
    h.elements['btn-custom-start'].click();

    const c1 = h.evalCtx('STATE.cellGrid[1][0][0]');
    const c2 = h.evalCtx('STATE.cellGrid[0][1][0]');
    const c3 = h.evalCtx('STATE.cellGrid[2][1][2]');
    const blocker = h.evalCtx('STATE.cellGrid[0][0][0]');
    h.tapCanvas([{ object: c1.mesh, distance: 3 }]);
    h.tapCanvas([{ object: c2.mesh, distance: 3 }]);
    h.tapCanvas([{ object: c3.mesh, distance: 3 }]);

    h.elements['btn-mode-highlight'].click();
    const stackedHits = [
        { object: c1.sprite, distance: 2 },
        { object: c2.sprite, distance: 4 },
        { object: blocker.mesh, distance: 5 },
        { object: c3.sprite, distance: 7 }
    ];

    // 1회 → c1, 2회 → c2, 3회 → c1 (닫힌 블록 뒤 c3은 제외)
    h.tapCanvas(stackedHits);
    assert.equal(h.evalCtx('STATE.activeCell'), c1);
    assert.equal(c1.sprite.material.depthWrite, false, '숫자 스프라이트는 depthWrite=false로 다른 숫자를 잘라먹지 않아야 함');
    assert.equal(c2.sprite.material.depthWrite, false);
    assert.equal(c1.sprite.renderOrder, 1, '선택된 숫자는 renderOrder=1로 흐려진 숫자 위에 그려져야 함');
    assert.equal(c2.sprite.renderOrder, 0, '비선택 흐려진 숫자는 renderOrder=0이어야 함');
    h.tapCanvas(stackedHits);
    assert.equal(h.evalCtx('STATE.activeCell'), c2);
    assert.equal(c2.sprite.renderOrder, 1);
    assert.equal(c1.sprite.renderOrder, 0);
    h.tapCanvas(stackedHits);
    assert.equal(h.evalCtx('STATE.activeCell'), c1);

    // 단일 숫자만 있을 때 같은 숫자를 다시 탭하면 선택 해제
    h.tapCanvas([{ object: c1.sprite, distance: 2 }]);
    assert.equal(h.evalCtx('STATE.activeCell'), null);
    assert.equal(c1.sprite.renderOrder, 0, '선택 해제 시 renderOrder는 0으로 복구되어야 함');
    assert.equal(h.elements['info-hud'].classList.contains('hidden'), true);
});

test('탐색 모드 0.3초 롱프레스로 닫힌 블록 역탐색 및 파기 시 해제', () => {
    const h = createHarness(makeDeterministicBoard([[2, 2, 2]]));
    h.elements['custom-size'].value = '3';
    h.elements['custom-mines'].value = '1';
    h.elements['btn-custom-start'].click();

    // (1,1,1)은 (2,2,2) 지뢰와 인접해 neighborMines === 1
    const c111 = h.evalCtx('STATE.cellGrid[1][1][1]');
    h.tapCanvas([{ object: c111.mesh, distance: 3 }]);
    assert.equal(c111.neighborMines, 1);

    const targetHidden = h.evalCtx('STATE.cellGrid[1][1][2]');
    h.elements['btn-mode-highlight'].click();
    h.setHits([{ object: targetHidden.mesh, distance: 3 }]);
    h.emitCanvas('pointerdown', { pointerId: 1, clientX: 300, clientY: 300, button: 0, pointerType: 'touch' });
    h.advanceTime(320);

    assert.equal(h.evalCtx('STATE.activeCell'), targetHidden);
    assert.equal(h.evalCtx('STATE.highlightedSprites.includes(STATE.cellGrid[1][1][1].sprite)'), true);
    assert.equal(h.elements['info-hud'].classList.contains('hidden'), true, '닫힌 블록 선택 시 요약 바는 숨김 유지');

    // 손을 떼어도 탐색 모드에서는 강조 유지
    h.emitCanvas('pointerup', { pointerId: 1, clientX: 300, clientY: 300, button: 0, pointerType: 'touch' });
    assert.equal(h.evalCtx('STATE.activeCell'), targetHidden);

    // 파기 모드로 전환해 해당 닫힌 블록을 열면 롱프레스 강조 정리
    h.elements['btn-mode-dig'].click();
    h.tapCanvas([{ object: targetHidden.mesh, distance: 3 }]);
    assert.equal(targetHidden.state, 'revealed');
    assert.equal(h.evalCtx('STATE.activeCell'), null);
});

test('연쇄 오픈(2칸 이상) 직후 500ms 오입력 방지 쿨다운 동작', () => {
    // (2,2,2)만 지뢰 → (0,0,0)은 neighborMines === 0 이므로 2칸 이상 연쇄 오픈
    // 첫 클릭은 bypassLock이므로, 먼저 (1,1,1)을 열어 첫 클릭을 소비한 뒤 두 번째 클릭으로 (0,0,0)을 연다.
    const h = createHarness(makeDeterministicBoard([[2, 2, 2], [2, 2, 1]]));
    h.elements['custom-size'].value = '3';
    h.elements['custom-mines'].value = '2';
    h.elements['btn-custom-start'].click();

    // 첫 클릭: (1,1,1)만 오픈 (neighborMines = 2)
    h.tapCanvas([{ object: h.evalCtx('STATE.cellGrid[1][1][1]').mesh, distance: 3 }]);
    // 두 번째 클릭: (0,0,0) 오픈 (neighborMines = 0 → 다수 칸 연쇄 오픈 → 500ms 쿨다운 설정)
    h.tapCanvas([{ object: h.evalCtx('STATE.cellGrid[0][0][0]').mesh, distance: 3 }]);

    const stillHidden = h.evalCtx('STATE.cells.find(c => !c.isMine && c.state === "hidden")');
    assert.ok(stillHidden, '쿨다운 테스트용 남은 안전 셀이 있어야 함');

    // 100ms 경과: 쿨다운 중이므로 파기 무시
    h.advanceTime(100);
    h.tapCanvas([{ object: stillHidden.mesh, distance: 3 }]);
    assert.equal(stillHidden.state, 'hidden', '500ms 이내 클릭은 오입력 방지로 무시되어야 함');

    // 500ms 추가 경과(총 600ms): 정상 파기
    h.advanceTime(500);
    h.tapCanvas([{ object: stillHidden.mesh, distance: 3 }]);
    assert.equal(stillHidden.state, 'revealed', '쿨다운 해제 후 클릭은 정상 열려야 함');
});

test('키보드 단축키(1~5, Esc) 및 복기 모드에서 연쇄 차단 검증', () => {
    // (0,0,0) 외에 y=2, z=2 경계에 지뢰를 두어 (1,0,0)의 neighborMines=1 유지 + 연쇄 후에도 미개방 안전 칸 보존
    const h = createHarness(makeDeterministicBoard([
        [0, 0, 0],
        [2, 2, 2],
        [2, 0, 2],
        [0, 2, 2],
        [2, 2, 0],
        [0, 2, 0]
    ]));
    h.elements['custom-size'].value = '3';
    h.elements['custom-mines'].value = '6';
    h.elements['btn-custom-start'].click();

    h.pressKey('1');
    assert.equal(h.evalCtx('STATE.currentMode'), 'pan');
    h.pressKey('2');
    assert.equal(h.evalCtx('STATE.currentMode'), 'dig');
    h.pressKey('3');
    assert.equal(h.evalCtx('STATE.currentMode'), 'flag');
    h.pressKey('4');
    assert.equal(h.evalCtx('STATE.currentMode'), 'highlight');

    // 숫자 오픈 후 선택 → 깃발 → 5번 키로 즉시 연쇄 파기
    h.pressKey('2');
    const c100 = h.evalCtx('STATE.cellGrid[1][0][0]');
    h.tapCanvas([{ object: c100.mesh, distance: 3 }]);
    h.pressKey('4');
    h.tapCanvas([{ object: c100.sprite, distance: 2 }]);
    assert.equal(h.evalCtx('STATE.activeCell'), c100);

    // Esc로 탐색 선택 해제
    h.pressKey('Escape');
    assert.equal(h.evalCtx('STATE.activeCell'), null);

    // 다시 선택 → 깃발 설치 → 5번 키로 연쇄 실행
    h.tapCanvas([{ object: c100.sprite, distance: 2 }]);
    h.pressKey('3');
    h.tapCanvas([{ object: h.evalCtx('STATE.cellGrid[0][0][0]').mesh, distance: 3 }]);
    const beforeSafe = h.evalCtx('STATE.safeCellsRemaining');
    h.pressKey('5');
    assert.ok(h.evalCtx('STATE.safeCellsRemaining') < beforeSafe, '숫자키 5로 즉시 연쇄 파기가 실행되어야 함');

    // 지뢰를 밟아 패배 후 복기 모드 진입 → 탐색 시 요약 바는 보이지만 연쇄는 비활성
    h.pressKey('2');
    h.advanceTime(600);
    h.tapCanvas([{ object: h.evalCtx('STATE.cellGrid[2][2][2]').mesh, distance: 3 }]);
    assert.equal(h.evalCtx('STATE.status'), 'lost');

    h.elements['btn-modal-review'].click();
    assert.equal(h.evalCtx('STATE.status'), 'review');
    assert.equal(h.evalCtx('STATE.currentMode'), 'highlight');

    h.pressKey('2');
    assert.equal(h.evalCtx('STATE.currentMode'), 'highlight', '복기 모드에서 파기 단축키는 무시되어야 함');

    h.tapCanvas([{ object: c100.sprite, distance: 2 }]);
    assert.equal(h.elements['info-hud'].classList.contains('hidden'), false, '복기 모드에서도 요약 바 표시');
    assert.equal(h.elements['info-hud'].classList.contains('can-chord'), false, '복기 모드에서는 연쇄 비활성');
    assert.equal(h.elements['btn-mode-chord'].classList.contains('chord-disabled'), true);
});
