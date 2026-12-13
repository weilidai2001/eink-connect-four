// The computer friends: always a legal column, wins and blocks seen at the levels that should see
// them, and each level stronger than the one before. tools/ladder.mjs runs the long measurements;
// these are short versions that still catch a level put in the wrong place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/engine.js';
import { LEVELS, chooseMove, chooseWith, hint } from '../js/ai.js';
import { MODELS, match, rng } from '../tools/ladder.mjs';

const at = (cols, first) => new Game(first).load(cols, first || 'b');

test('there are ten friends, each with a name, a greeting and a blurb', () => {
  assert.equal(LEVELS.length, 10);
  LEVELS.forEach((f, i) => {
    assert.equal(f.level, i + 1);
    assert.ok(f.name && f.says && f.blurb);
  });
});

test('every level plays only legal columns, whole games through', () => {
  const rand = rng(3);
  for (let level = 1; level <= 10; level++) {
    for (let n = 0; n < 6; n++) {
      const g = new Game(n % 2 ? 'w' : 'b');
      while (!g.outcome()) {
        const col = chooseMove(g, level, rand);
        assert.ok(g.canPlay(col), `level ${level} chose ${col}`);
        g.play(col);
      }
    }
  }
  assert.equal(chooseMove(at([0, 0, 1, 1, 2, 2, 3]), 10), -1, 'no move once the game is over');
});

test('from level 6 up, a friend always takes a win and always blocks one', () => {
  // Black to move with three across the bottom: 0 1 2 (3 is open).
  const win = at([0, 0, 1, 1, 2, 2]);
  // White to move: black threatens 3 on the bottom; white must block.
  const block = at([0, 6, 1, 6, 2]);
  const rand = rng(11);
  for (let level = 6; level <= 10; level++) {
    for (let k = 0; k < 20; k++) {
      assert.equal(chooseMove(win, level, rand), 3, `level ${level} wins`);
      assert.equal(chooseMove(block, level, rand), 3, `level ${level} blocks`);
    }
  }
});

test('the lowest levels miss wins and blocks often enough for a small child', () => {
  const win = at([0, 0, 1, 1, 2, 2]);
  const block = at([0, 6, 1, 6, 2]);
  const rand = rng(5);
  let wins = 0;
  let blocks = 0;
  for (let k = 0; k < 400; k++) {
    if (chooseMove(win, 1, rand) === 3) wins++;
    if (chooseMove(block, 1, rand) === 3) blocks++;
  }
  assert.ok(wins < 0.4 * 400, `level 1 took ${wins} of 400 wins`);
  assert.ok(blocks < 0.25 * 400, `level 1 blocked ${blocks} of 400`);
});

test('the deeper levels do not drop a disc that lets the other player win on top', () => {
  // White to move. Black has (1,1) (2,1) (3,1) waiting on (0,1) or (4,1): a white disc in column 0
  // or column 4 lets Black win on top of it. Nobody can win straight away.
  const g = at([2, 1, 1, 3, 3, 6, 2], 'b');
  assert.equal(g.turn, 'w');
  assert.equal(hint(g).kind, 'good');
  const rand = rng(9);
  for (let level = 7; level <= 10; level++) {
    for (let k = 0; k < 10; k++) {
      const col = chooseMove(g, level, rand);
      assert.ok(col !== 0 && col !== 4, `level ${level} played ${col}`);
    }
  }
});

test('the hint finds the win, then the block', () => {
  assert.deepEqual(hint(at([0, 0, 1, 1, 2, 2])), { col: 3, kind: 'win' });
  assert.deepEqual(hint(at([0, 6, 1, 6, 2])), { col: 3, kind: 'block' });
  const opening = hint(new Game('b'));
  assert.equal(opening.kind, 'good');
  assert.equal(opening.col, 3, 'the middle column to start');
  assert.equal(hint(at([0, 0, 1, 1, 2, 2, 3])), null);
});

test('each level beats the one before it', () => {
  for (let n = 2; n <= 10; n++) {
    const games = n >= 8 ? 60 : 120;
    const score = match(LEVELS[n - 1].play, LEVELS[n - 2].play, games, 40 + n);
    assert.ok(score > 0.5, `level ${n} scored ${Math.round(score * 100)}% against level ${n - 1}`);
  }
});

test('the top level is beatable: a deep search beats it', () => {
  const score = match(MODELS.strong, LEVELS[9].play, 30, 77);
  assert.ok(score > 0.6, `the deep search scored ${Math.round(score * 100)}%`);
  assert.ok(score < 1, 'but level 10 still wins or draws a few');
});

test('a five-year-old model beats level 1 most of the time', () => {
  const score = match(MODELS.child5, LEVELS[0].play, 200, 5);
  assert.ok(score > 0.65, `child5 scored ${Math.round(score * 100)}% against level 1`);
});

test('chooseWith works with any settings', () => {
  const g = new Game('b');
  const col = chooseWith(g, { win: 1, block: 1, safe: 1, depth: 0, noise: 0, slip: 0 }, rng(1));
  assert.equal(col, 3, 'with no noise, the middle is best on an empty board');
});
