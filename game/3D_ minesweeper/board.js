// 실제 블록이나 깃발을 건드리지 않고 첫 파기부터 풀이를 재현한다.
function findOpeningClues(neighbors, first, mines, counts) {
    const opened = new Set();
    const marked = new Set();
    const pending = new Set();
    const extra = [];

    function resolve(cell, mine) {
        if (opened.has(cell) || marked.has(cell)) return;
        if (mine) marked.add(cell);
        else {
            opened.add(cell);
            pending.add(cell);
        }
        for (const n of neighbors.get(cell)) {
            if (opened.has(n)) pending.add(n);
        }
    }

    function constraint(cell) {
        let left = counts.get(cell);
        const unknown = [];
        for (const n of neighbors.get(cell)) {
            if (marked.has(n)) left--;
            else if (!opened.has(n)) unknown.push(n);
        }
        return { left, unknown };
    }

    function deduce({ left, unknown }) {
        if (left !== 0 && left !== unknown.length) return false;
        for (const n of unknown) resolve(n, left > 0);
        return unknown.length > 0;
    }

    // 두 숫자의 미확정 칸이 포함 관계이면 차집합에도 같은 규칙을 적용한다.
    function compareClues(cell, clue) {
        for (const other of neighbors.get(cell)) {
            if (!opened.has(other) || !counts.get(other)) continue;
            const second = constraint(other);
            const [small, large] = clue.unknown.length < second.unknown.length
                ? [clue, second] : [second, clue];
            if (!small.unknown.length || small.unknown.length === large.unknown.length) continue;
            if (!small.unknown.every(n => large.unknown.includes(n))) continue;
            const unknown = large.unknown.filter(n => !small.unknown.includes(n));
            if (deduce({ left: large.left - small.left, unknown })) break;
        }
    }

    resolve(first, false);
    const safeCells = counts.keys();
    while (opened.size < counts.size && marked.size < mines.size) {
        for (const cell of pending) {
            pending.delete(cell);
            const clue = constraint(cell);
            if (!deduce(clue) && clue.unknown.length) compareClues(cell, clue);
        }
        // 남은 지뢰를 전부 확정하면 나머지는 모두 안전하다.
        if (marked.size === mines.size || opened.size === counts.size) break;

        // 추론이 멈춘 경우에만 정답을 참조해 시작 단서를 추가한다.
        let next;
        do { next = safeCells.next().value; } while (opened.has(next));
        if (opened.size + 1 === counts.size) {
            // 마지막 안전 칸은 직접 파도록 인접 숫자 하나를 완성한다.
            const clue = neighbors.get(next).find(n => opened.has(n));
            const region = clue === undefined ? mines : neighbors.get(clue);
            return { extra, flags: [...region].filter(n => mines.has(n) && !marked.has(n)) };
        }
        extra.push(next);
        resolve(next, false);
    }
    return { extra, flags: [] };
}

function generateBoard(cells, first, mineCount, getNeighbors) {
    const neighbors = new Map(cells.map(cell => [cell, getNeighbors(cell)]));
    const protectedCells = new Set([first, ...neighbors.get(first)]);
    if (cells.length - protectedCells.size < mineCount) {
        protectedCells.clear();
        protectedCells.add(first);
        // 안전 칸이 두 개뿐이면 두 번째 칸도 첫 숫자로 찾을 수 있는 곳에 둔다.
        if (cells.length - mineCount === 2) {
            const adjacent = neighbors.get(first);
            protectedCells.add(adjacent[Math.floor(Math.random() * adjacent.length)]);
        }
    }
    const candidates = cells.filter(cell => !protectedCells.has(cell));
    // 큰 보드의 첫 파기 지연을 제한한다.
    const attempts = Math.min(24, Math.ceil(3000 / cells.length));
    let best;
    for (let attempt = 0; attempt < attempts; attempt++) {
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
        const mines = new Set(candidates.slice(0, mineCount));
        const counts = new Map();
        for (const [cell, adjacent] of neighbors) {
            if (mines.has(cell)) continue;
            let count = 0;
            for (const n of adjacent) if (mines.has(n)) count++;
            counts.set(cell, count);
        }
        const { extra, flags } = findOpeningClues(neighbors, first, mines, counts);
        const cost = extra.length + flags.length;
        if (!best || cost < best.cost) best = { mines, counts, extra, flags, cost };
        if (!cost || candidates.length === mineCount) break;
    }
    return best;
}
