'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '../game/3D_ minesweeper', name), 'utf8');
const script = read('script.js');
assert.match(read('index.html'), /id="custom-size"[^>]*min="3"/);
assert.match(script, /size < 3 \|\| size > 20/);

let seed = 42;
const math = Object.create(Math);
math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
const { generateBoard, hasBoardCell, RANDOM_BOARD_SHAPES } = new Function('Math', `
    ${script.slice(0, script.indexOf('const STATE'))}
    ${read('board.js')}
    return { generateBoard, hasBoardCell, RANDOM_BOARD_SHAPES };
`)(math);

// Independently solve from visible clues, including the global mine count.
function solve(cells, neighbors, first, total, board) {
    const visible = new Set([first, ...board.extra]);
    const flags = new Set(board.flags);
    const remaining = cell => !visible.has(cell) && !flags.has(cell);
    while (visible.size < cells.length - total) {
        const before = visible.size + flags.size;
        const rules = [[cells.filter(remaining), total - flags.size]];
        for (const cell of visible) {
            const region = neighbors(cell);
            const unknown = region.filter(remaining);
            if (unknown.length) rules.push([unknown, board.counts.get(cell) - region.filter(n => flags.has(n)).length]);
        }
        function apply(group, count) {
            if (count === 0 || count === group.length) {
                for (const cell of group) (count ? flags : visible).add(cell);
            }
        }
        for (const [group, count] of rules) apply(group, count);
        if (before === visible.size + flags.size) {
            for (const [a, m] of rules) {
                for (const [b, n] of rules) {
                    if (a.length > b.length && b.every(x => a.includes(x))) {
                        apply(a.filter(x => !b.includes(x)), m - n);
                    }
                }
            }
        }
        assert.ok(visible.size + flags.size > before, 'no logical move left');
    }
    for (const cell of visible) assert.ok(!board.mines.has(cell));
}

function check(size, shape, count) {
    const cells = [];
    for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
            for (let z = 0; z < size; z++) {
                if (hasBoardCell(x, y, z, size, shape)) cells.push({ x, y, z });
            }
        }
    }
    const total = count ?? Math.floor(cells.length * 0.15);
    const grid = new Map(cells.map(c => [c, cells.filter(n => c !== n &&
        Math.max(Math.abs(c.x - n.x), Math.abs(c.y - n.y), Math.abs(c.z - n.z)) <= 1)]));
    const neighbors = c => grid.get(c);
    for (const first of size === 3 ? cells : [cells[0], cells[1], cells[Math.floor(cells.length / 2)]]) {
        const board = generateBoard(cells, first, total, neighbors);
        assert.equal(board.mines.size, total);
        assert.ok(!board.mines.has(first));
        for (const flag of board.flags) assert.ok(board.mines.has(flag));
        for (const cell of cells) {
            if (!board.mines.has(cell)) {
                assert.equal(board.counts.get(cell), neighbors(cell).filter(n => board.mines.has(n)).length);
            }
        }
        solve(cells, neighbors, first, total, board);
    }
}

for (const mines of [1, 4, 15, 25]) check(3, 'cube', mines);
check(5, 'cube', 15);
check(7, 'cube', 50);
for (const shape of RANDOM_BOARD_SHAPES) check(7, shape);
console.log('3D Minesweeper generation and logical playthroughs passed');
