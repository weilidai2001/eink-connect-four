// Two sessions playing whole games over a simulated relay that drops, repeats and reorders
// messages. Both sides must end with the same discs and the same result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askRematch, askUndo, info, newGame, playMove, position, resign } from '../js/match.js';
import { Session } from '../js/session.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function world(seed, opts) {
  const o = Object.assign({ drop: 0.25, dup: 0.2, delay: 400, host: 'b' }, opts);
  const rand = rng(seed);
  let now = 0;
  const queue = [];
  const players = {};
  const clock = () => now;
  const sendFrom = (from) => (msg) => {
    const to = from === 'h' ? 'g' : 'h';
    const copies = rand() < o.dup ? 2 : 1;
    for (let k = 0; k < copies; k++) {
      if (rand() < o.drop) continue;
      queue.push({ at: now + Math.floor(rand() * o.delay), to, msg: JSON.parse(JSON.stringify(msg)) });
    }
  };
  players.h = new Session({ role: 'h', game: newGame(1, o.host, 'b'), send: sendFrom('h'), now: clock });
  players.g = new Session({ role: 'g', game: newGame(0, 'b', 'b'), send: sendFrom('g'), now: clock });
  // What the app does when a relay connects.
  players.h.push();
  players.g.tick();

  function step(ms) {
    now += ms;
    queue.sort((a, b) => a.at - b.at);
    while (queue.length && queue[0].at <= now) {
      const m = queue.shift();
      if (players[m.to]) players[m.to].handle(m.msg);
    }
    if (now % 3000 < ms) {
      players.h.tick();
      players.g.tick();
    }
  }
  const settle = (ms) => {
    for (let t = 0; t < (ms || 20000); t += 50) step(50);
  };
  return { players, step, settle, rand, sendFrom, clock, set: (role, s) => (players[role] = s) };
}

const d = (w, role) => info(w.players[role].game, role);

// On your turn, drop a disc in a random column that has room.
function act(w, role) {
  const s = w.players[role];
  const g = s.game;
  const di = info(g, role);
  if (!di.myTurn) return;
  const cols = position(g.moves, g.first).moves();
  const col = cols[Math.floor(w.rand() * cols.length)];
  s.update((gg) => (playMove(gg, role, col) ? undefined : false));
}

const same = (w) => {
  const h = w.players.h.game;
  const g = w.players.g.game;
  return (
    h.gid === g.gid && h.first === g.first && h.moves.join() === g.moves.join() &&
    JSON.stringify(d(w, 'h').result) === JSON.stringify(d(w, 'g').result)
  );
};

function runGame(w, maxMs) {
  for (let t = 0; t < maxMs; t += 50) {
    w.step(50);
    act(w, 'h');
    act(w, 'g');
    if (d(w, 'h').result && d(w, 'g').result && same(w)) return true;
  }
  return false;
}

test('full games converge over a lossy relay', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const w = world(seed, { host: seed % 2 ? 'b' : 'w' });
    assert.ok(runGame(w, 60 * 60 * 1000), 'game finished, seed ' + seed);
    w.settle();
    assert.ok(same(w), 'same discs and result, seed ' + seed);
    // The host's colour reached the guest, and every disc was legal.
    assert.equal(d(w, 'g').me, seed % 2 ? 'w' : 'b');
    assert.equal(position(w.players.g.game.moves, 'b').list.length, w.players.g.game.moves.length);
  }
});

test('the guest plays the colour the host leaves, and black goes first', () => {
  const w = world(3, { host: 'w', drop: 0, dup: 0 });
  w.settle(1000);
  assert.equal(d(w, 'g').me, 'b');
  assert.ok(d(w, 'g').myTurn);
  assert.equal(d(w, 'h').myTurn, false);
  assert.equal(playMove(w.players.h.game, 'h', 3), false, 'the host cannot drop for black');
  w.players.g.update((g) => (playMove(g, 'g', 3) ? undefined : false));
  w.settle(1000);
  assert.deepEqual(w.players.h.game.moves, [3]);
});

test('a player cannot drop for the other side, out of turn, or in a full column', () => {
  const w = world(5, { drop: 0, dup: 0 });
  w.settle(1000);
  const h = w.players.h.game;
  assert.equal(playMove(h, 'h', 7), false, 'no column 8');
  assert.equal(playMove(h, 'h', '3'), false, 'not a number');
  assert.ok(w.players.h.update((g) => (playMove(g, 'h', 0) ? undefined : false)));
  assert.equal(playMove(w.players.h.game, 'h', 1), false, 'twice in a row');
  // Fill column 0 to the top, then neither may drop there.
  for (let k = 0; k < 5; k++) {
    const role = d(w, 'h').myTurn ? 'h' : 'g';
    w.settle(500);
    w.players[role].update((g) => (playMove(g, role, 0) ? undefined : false));
    w.settle(500);
  }
  assert.equal(w.players.h.game.moves.length, 6);
  const next = d(w, 'h').myTurn ? 'h' : 'g';
  assert.equal(playMove(w.players[next].game, next, 0), false, 'column 1 is full');
});

test('forged discs from the other device are ignored', () => {
  const w = world(13, { drop: 0, dup: 0 });
  w.settle(1000);
  const victim = w.players.h; // black
  const g = victim.game;
  // The guest (white) tries to slip in a black disc.
  victim.handle({ t: 'st', inst: 'evil', rev: 999, seen: 0, gid: g.gid, moves: [3] });
  assert.deepEqual(victim.game.moves, []);
  victim.update((gg) => (playMove(gg, 'h', 3) ? undefined : false));
  // A disc in a column that does not exist, then a different history.
  victim.handle({ t: 'st', inst: 'evil', rev: 1000, seen: 0, gid: g.gid, moves: [3, 9] });
  assert.deepEqual(victim.game.moves, [3]);
  victim.handle({ t: 'st', inst: 'evil', rev: 1001, seen: 0, gid: g.gid, moves: [2, 3] });
  assert.deepEqual(victim.game.moves, [3], 'a different history is not merged');
});

function playLine(w, line) {
  for (const col of line) {
    const role = d(w, 'h').turn === d(w, 'h').me ? 'h' : 'g';
    assert.ok(w.players[role].update((g) => (playMove(g, role, col) ? undefined : false)), 'column ' + col);
    for (let t = 0; t < 60000 && !same(w); t += 50) w.step(50);
    assert.ok(same(w), 'synced after ' + col);
  }
}

test('undo: only the player who just dropped, and only before the reply', () => {
  const w = world(21);
  w.settle(1000);
  playLine(w, [3, 3, 2]);
  // Black (host) just dropped: black may undo, white may not.
  assert.ok(d(w, 'h').canUndo);
  assert.equal(d(w, 'g').canUndo, false);
  assert.equal(askUndo(w.players.g.game, 'g'), false);
  w.players.h.update((g) => (askUndo(g, 'h') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(w.players.g.game.moves, [3, 3]);
  assert.equal(w.players.g.game.gid, 2);
  assert.ok(d(w, 'h').myTurn, 'black to drop again');

  // Now the guest drops and takes it back.
  playLine(w, [4, 4]);
  assert.ok(d(w, 'g').canUndo);
  w.players.g.update((g) => (askUndo(g, 'g') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(w.players.h.game.moves, [3, 3, 4]);
  assert.equal(d(w, 'g').myTurn, true);
});

test('undo is too late once the other player has dropped', () => {
  const w = world(23, { drop: 0, dup: 0, delay: 1 });
  w.settle(1000);
  playLine(w, [3, 3]);
  // The guest asks to undo while the host's reply is already on its way.
  w.players.h.update((g) => (playMove(g, 'h', 2) ? undefined : false));
  w.players.g.update((g) => (askUndo(g, 'g') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(w.players.g.game.moves, [3, 3, 2]);
  assert.ok(d(w, 'g').undoLate);
  assert.equal(w.players.g.game.gid, 1);
});

test('rematch: both ask, colours stay, and the other player goes first', () => {
  const w = world(42);
  assert.ok(runGame(w, 60 * 60 * 1000));
  const hostColor = d(w, 'h').me;
  w.players.h.update((g) => (askRematch(g, 'h') ? undefined : false));
  w.settle(3000);
  assert.equal(w.players.g.game.gid, 1, 'one vote is not enough');
  w.players.g.update((g) => (askRematch(g, 'g') ? undefined : false));
  for (let k = 0; k < 400 && w.players.g.game.gid !== 2; k++) w.step(50);
  assert.equal(w.players.h.game.gid, 2);
  assert.equal(w.players.g.game.gid, 2);
  assert.equal(d(w, 'h').me, hostColor, 'colours stay');
  assert.equal(w.players.g.game.first, 'w', 'white goes first in game 2');
  assert.equal(d(w, 'h').turn, 'w');
  assert.deepEqual(w.players.g.game.moves, []);
  assert.ok(runGame(w, 60 * 60 * 1000));
});

test('resigning ends the game for both, even with a disc in flight', () => {
  const w = world(9, { drop: 0, dup: 0, delay: 1 });
  w.settle(1000);
  playLine(w, [3, 3]);
  // Black drops while white resigns: both devices still agree.
  w.players.h.update((g) => (playMove(g, 'h', 2) ? undefined : false));
  w.players.g.update((g) => (resign(g, 'g') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(d(w, 'h').result, { winner: 'b', reason: 'resign', loser: 'w' });
});

test('a page reload mid-game resumes from saved state', () => {
  const w = world(7);
  for (let t = 0; t < 10 * 60 * 1000 && w.players.h.game.moves.length < 8; t += 50) {
    w.step(50);
    act(w, 'h');
    act(w, 'g');
  }
  if (d(w, 'h').result) return; // a quick win; the other tests cover the rest
  assert.ok(w.players.h.game.moves.length >= 8);
  const saved = JSON.parse(JSON.stringify({ game: w.players.g.game, rev: w.players.g.rev }));
  w.set('g', new Session({ role: 'g', game: saved.game, rev: saved.rev, send: w.sendFrom('g'), now: w.clock }));
  assert.ok(runGame(w, 60 * 60 * 1000));
  w.settle();
  assert.ok(same(w));
});

test('four in a row is seen on both devices', () => {
  const w = world(11, { drop: 0.3 });
  w.settle(1000);
  playLine(w, [0, 1, 0, 1, 0, 1, 0]);
  assert.equal(d(w, 'h').result.winner, 'b');
  assert.equal(d(w, 'g').result.winner, 'b');
  assert.equal(d(w, 'g').result.reason, 'four');
  assert.equal(playMove(w.players.g.game, 'g', 2), false, 'no discs after the game ends');
});
