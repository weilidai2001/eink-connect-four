import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLS, ROWS, Game } from '../js/engine.js';

const play = (cols, first) => new Game(first).load(cols, first);

test('discs fall to the lowest empty space and players take turns', () => {
  const g = new Game('b');
  assert.equal(g.turn, 'b');
  assert.deepEqual(g.play(3), { col: 3, row: 0, color: 'b', n: 0 });
  assert.deepEqual(g.play(3), { col: 3, row: 1, color: 'w', n: 1 });
  assert.equal(g.get(3, 0), 'b');
  assert.equal(g.get(3, 1), 'w');
  assert.equal(g.get(3, 2), '');
  assert.equal(g.turn, 'b');
  assert.equal(new Game('w').turn, 'w', 'white can go first');
});

test('a full column and a bad column are refused', () => {
  const g = new Game('b');
  for (let i = 0; i < ROWS; i++) assert.ok(g.play(0));
  assert.equal(g.play(0), null);
  assert.equal(g.play(-1), null);
  assert.equal(g.play(COLS), null);
  assert.equal(g.play(1.5), null);
  assert.equal(g.play('2'), null);
  assert.deepEqual(g.moves(), [1, 2, 3, 4, 5, 6]);
});

test('four across, up and down, and slanting both ways win', () => {
  const across = play([0, 0, 1, 1, 2, 2, 3]);
  assert.equal(across.outcome().winner, 'b');
  assert.deepEqual(across.outcome().lines, [[[0, 0], [3, 0]]]);

  const up = play([4, 5, 4, 5, 4, 5, 4]);
  assert.equal(up.outcome().winner, 'b');
  assert.deepEqual(up.outcome().cells.length, 4);

  // Slanting up: b at (0,0) (1,1) (2,2) (3,3)
  const rising = play([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]);
  assert.equal(rising.outcome().winner, 'b');
  assert.deepEqual(rising.outcome().lines, [[[0, 0], [3, 3]]]);

  // Slanting down: w at (3,0) (2,1) (1,2) (0,3)
  const falling = play([6, 3, 2, 2, 1, 1, 0, 1, 0, 0, 5, 0], 'b');
  assert.equal(falling.outcome().winner, 'w');
  assert.deepEqual(falling.outcome().lines, [[[0, 3], [3, 0]]]);
  assert.equal(falling.play(4), null, 'no more discs after a win');
});

test('a disc that completes two lines marks both, and six in a row is one line', () => {
  // Bottom row: b b b _ b b, then the middle disc makes six in a row.
  const g = play([0, 0, 1, 1, 2, 2, 4, 4, 5, 5, 3]);
  const r = g.outcome();
  assert.equal(r.winner, 'b');
  assert.deepEqual(r.lines, [[[0, 0], [5, 0]]]);
  assert.equal(r.cells.length, 6);

  // Black has three up column 3 and three across row 3; a disc at (3, 3) completes both.
  const two = new Game('b');
  two.grid = [['w', 'w', 'w', 'b'], ['w', 'w', 'w', 'b'], ['w', 'w', 'w', 'b'], ['b', 'b', 'b'], [], [], []];
  two.grid[3].push('b');
  const both = two.fourAt(3, 3, 'b');
  assert.deepEqual(both.lines, [[[0, 3], [3, 3]], [[3, 0], [3, 3]]]);
  assert.equal(both.cells.length, 7);
});

// A full board with no four in a row: pairs of columns alternate colour, and so do rows.
const DRAWN = (c, r) => ((Math.floor(c / 2) + r) % 2 === 0 ? 'b' : 'w');

// An order of play that fills the board with DRAWN, black first.
function drawnOrder() {
  const h = new Array(COLS).fill(0);
  const out = [];
  const go = (turn) => {
    if (out.length === COLS * ROWS) return true;
    for (let c = 0; c < COLS; c++) {
      if (h[c] < ROWS && DRAWN(c, h[c]) === turn) {
        h[c]++;
        out.push(c);
        if (go(turn === 'b' ? 'w' : 'b')) return true;
        out.pop();
        h[c]--;
      }
    }
    return false;
  };
  return go('b') ? out : null;
}

test('a full board with no four is a draw', () => {
  const order = drawnOrder();
  assert.ok(order, 'found an order of play');
  const g = new Game('b');
  for (let i = 0; i < order.length; i++) {
    assert.equal(g.outcome(), null, 'no result before the board is full');
    assert.ok(g.play(order[i]));
  }
  assert.deepEqual(g.outcome(), { winner: null, reason: 'full' });
  assert.equal(brute(g), null);
  assert.deepEqual(g.moves(), []);
});

test('undo takes back the last disc and clears the result', () => {
  const g = play([0, 0, 1, 1, 2, 2, 3]);
  assert.ok(g.outcome());
  assert.deepEqual(g.undo(), { col: 3, row: 0, color: 'b', n: 6 });
  assert.equal(g.outcome(), null);
  assert.equal(g.turn, 'b');
  assert.equal(g.get(3, 0), '');
});

// Any four in a row on the board, found the slow way.
function brute(g) {
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      const v = g.get(c, r);
      if (!v) continue;
      for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        let k = 1;
        while (k < 4 && g.get(c + dc * k, r + dr * k) === v) k++;
        if (k === 4) return v;
      }
    }
  }
  return null;
}

test('random games: the result always matches a brute-force check', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let draws = 0;
  for (let n = 0; n < 2000; n++) {
    const g = new Game(n % 2 ? 'w' : 'b');
    while (!g.outcome()) {
      const moves = g.moves();
      g.play(moves[Math.floor(rand() * moves.length)]);
      const r = g.outcome();
      const b = brute(g);
      if (b) assert.equal(r && r.winner, b);
      else if (g.list.length === COLS * ROWS) assert.deepEqual(r, { winner: null, reason: 'full' });
      else assert.equal(r, null);
    }
    if (!g.outcome().winner) draws++;
  }
  assert.ok(draws < 2000);
});
