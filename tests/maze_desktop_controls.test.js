const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../game/maze_escape/game.js'), 'utf8');
const controlsSource = source.slice(source.indexOf('function setupDesktopControls('), source.indexOf('function onKeyDown('));

function setup(requestPointerLock) {
    const canvas = new EventTarget();
    canvas.setPointerCapture = () => {};
    const document = new EventTarget();
    const hint = {}, timer = {};
    document.body = { requestPointerLock };
    document.getElementById = id => id === 'drag-hint' ? hint : timer;
    const button = Object.assign(new EventTarget(), { blur() {}, firstChild: {} });
    const state = {
        document, controls: new EventTarget(), renderer: { domElement: canvas },
        button, blocker: { style: {} }, crosshair: { style: {} }, hint, timer,
        gameStarted: false, gameEnded: false, startTime: null,
        now: 1000, Date: { now: () => state.now },
        setInterval(callback) { state.tick = callback; },
        beginRound() { state.gameStarted = true; state.startTimer(); },
        rotations: [], rotateView(...args) { state.rotations.push(args); },
        marks: 0, handleMarkerAction() { state.marks++; },
        pointer(type, x) {
            canvas.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: 1, clientX: x, clientY: 0 }));
        }
    };
    vm.runInNewContext(controlsSource + '\nsetupDesktopControls(button, blocker, crosshair);', state);
    button.dispatchEvent(new Event('click'));
    return state;
}

test('잠금 거부 후 드래그와 표식 클릭을 구별하고 일시정지 시간을 제외한다', async () => {
    const s = setup(() => Promise.reject(new Error('denied')));
    await Promise.resolve();
    s.document.dispatchEvent(new Event('pointerlockerror'));
    assert.equal(s.hint.hidden, false);
    assert.equal(s.blocker.style.display, 'none');
    s.pointer('pointerdown', 10);
    s.pointer('pointermove', 30);
    s.pointer('pointerup', 30);
    assert.equal(s.rotations.length, 1);
    assert.equal(s.marks, 0);
    s.pointer('pointerdown', 30);
    s.pointer('pointerup', 30);
    assert.equal(s.marks, 1);
    s.now = 3000;
    s.tick();
    s.document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    s.now = 13000;
    s.tick();
    assert.equal(s.timer.innerText, '00:02');
    assert.equal(s.gameStarted, false);
    s.button.dispatchEvent(new Event('click'));
    s.now += 1000;
    s.tick();
    assert.equal(s.timer.innerText, '00:03');
});

test('잠금 API가 없거나 오류 이벤트만 발생해도 시작한다', () => {
    assert.equal(setup().gameStarted, true);
    const s = setup(() => {});
    s.document.dispatchEvent(new Event('pointerlockerror'));
    assert.equal(s.gameStarted, true);
});

test('잠금 성공 시 드래그 안내를 숨기고 잠금 해제 시 메뉴를 연다', () => {
    const s = setup(() => {});
    assert.equal(s.gameStarted, false);
    s.controls.dispatchEvent(new Event('lock'));
    assert.equal(s.gameStarted, true);
    assert.equal(s.hint.hidden, true);
    s.controls.dispatchEvent(new Event('unlock'));
    assert.equal(s.blocker.style.display, 'flex');
    assert.equal(s.gameStarted, false);
});
