// The ten computer friends and how they choose a column.
//
// Every friend runs the same recipe with different settings:
//   1. take a four in a row that is there for the taking, if it notices it (`win`);
//   2. block the other player's four in a row, if it notices it (`block`);
//   3. otherwise score every column and play the best, where
//      - `depth` 0 scores the board just after its own disc lands (the lines it makes and spoils),
//        and with chance `safe` it avoids a column that lets the other player win on top;
//      - `depth` 1 or more looks that many discs ahead (both players) with alpha-beta search, so it
//        always blocks and never hands over a win it can see;
//      - `noise` adds a random amount to every score, so low levels play loosely and no two games
//        are the same;
//      - `slip` is the chance of settling for the second-best column.
//
// The levels are tuned with tools/ladder.mjs against model players: levels 1-3 suit a five-year-old
// beginner, 3-6 an eight-year-old, and 8-10 grown-ups. The top friend looks four discs ahead with
// some noise, about even with a grown-up intermediate player and far from a perfect solver.

import { COLS, ROWS } from './engine.js';

export const LEVELS = [
  {
    level: 1,
    name: 'Sleepy Snail',
    says: 'Mmm… is it my turn?',
    blurb: 'Drops its discs almost anywhere, and often misses its own four in a row.',
    play: { win: 0.2, block: 0.03, safe: 0, depth: 0, noise: 1000, slip: 0 },
  },
  {
    level: 2,
    name: 'Little Ladybug',
    says: 'Dot, dot, drop!',
    blurb: 'Sometimes finishes a row of four, but hardly ever stops yours.',
    play: { win: 0.4, block: 0.06, safe: 0, depth: 0, noise: 350, slip: 0 },
  },
  {
    level: 3,
    name: 'Busy Bee',
    says: 'Buzz! Let’s play!',
    blurb: 'Takes most of its wins, and blocks you now and then.',
    play: { win: 0.7, block: 0.25, safe: 0.05, depth: 0, noise: 150, slip: 0 },
  },
  {
    level: 4,
    name: 'Happy Hedgehog',
    says: 'Spiky and ready!',
    blurb: 'Builds its own rows, and blocks you about half the time.',
    play: { win: 0.9, block: 0.45, safe: 0.2, depth: 0, noise: 70, slip: 0 },
  },
  {
    level: 5,
    name: 'Bouncy Rabbit',
    says: 'Hop, hop, here I come!',
    blurb: 'Blocks more than half of your rows, but walks into traps.',
    play: { win: 1, block: 0.6, safe: 0.4, depth: 0, noise: 45, slip: 0 },
  },
  {
    level: 6,
    name: 'Curious Cat',
    says: 'Purr… I’m watching you.',
    blurb: 'Almost always blocks you, and keeps out of most traps.',
    play: { win: 1, block: 0.9, safe: 0.8, depth: 0, noise: 25, slip: 0 },
  },
  {
    level: 7,
    name: 'Sly Fox',
    says: 'I have a plan…',
    blurb: 'Never misses a block, and looks one move ahead.',
    play: { win: 1, block: 1, safe: 1, depth: 1, noise: 40, slip: 0.1 },
  },
  {
    level: 8,
    name: 'Brave Bear',
    says: 'Roar! Let’s go!',
    blurb: 'Looks two moves ahead, and likes to set little traps.',
    play: { win: 1, block: 1, safe: 1, depth: 2, noise: 20, slip: 0.06 },
  },
  {
    level: 9,
    name: 'Tricky Raccoon',
    says: 'Hee hee, watch this.',
    blurb: 'Looks three moves ahead. A good game for grown-ups.',
    play: { win: 1, block: 1, safe: 1, depth: 3, noise: 20, slip: 0.06 },
  },
  {
    level: 10,
    name: 'Wise Owl',
    says: 'Hoo! Show me your best.',
    blurb: 'Looks four moves ahead and sets up double threats. Strong, but it can be beaten.',
    play: { win: 1, block: 1, safe: 1, depth: 4, noise: 20, slip: 0.08 },
  },
];

export function levelInfo(level) {
  return LEVELS[Math.max(1, Math.min(LEVELS.length, level | 0)) - 1];
}

// ---- a fast board for searching ---------------------------------------------------------------
// Cells are numbered col * ROWS + row and hold 0 (empty), 1 (black) or 2 (white).

const SIZE = COLS * ROWS;
const at = (c, r) => c * ROWS + r;
const WINDOWS = []; // every run of four cells
const WINDOWS_AT = []; // for each cell, the runs through it
const ORDER = [3, 2, 4, 1, 5, 0, 6]; // middle first: better moves first makes the search faster
const CENTRE = [0, 1, 2, 4, 2, 1, 0];

(function build() {
  for (let i = 0; i < SIZE; i++) WINDOWS_AT.push([]);
  const dirs = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      for (const [dc, dr] of dirs) {
        const ec = c + 3 * dc;
        const er = r + 3 * dr;
        if (ec < 0 || ec >= COLS || er < 0 || er >= ROWS) continue;
        const w = [at(c, r), at(c + dc, r + dr), at(c + 2 * dc, r + 2 * dr), at(ec, er)];
        for (const cell of w) WINDOWS_AT[cell].push(WINDOWS.length);
        WINDOWS.push(w);
      }
    }
  }
})();

const code = (color) => (color === 'b' ? 1 : 2);

function fromGame(game) {
  const cells = new Int8Array(SIZE);
  const h = new Int8Array(COLS);
  for (let c = 0; c < COLS; c++) {
    h[c] = game.height(c);
    for (let r = 0; r < h[c]; r++) cells[at(c, r)] = code(game.get(c, r));
  }
  return { cells, h, n: game.list.length, nodes: 0 };
}

function fourThrough(pos, cell, p) {
  const cells = pos.cells;
  const list = WINDOWS_AT[cell];
  for (let i = 0; i < list.length; i++) {
    const w = WINDOWS[list[i]];
    if (cells[w[0]] === p && cells[w[1]] === p && cells[w[2]] === p && cells[w[3]] === p) return true;
  }
  return false;
}

// Would player p get four in a row by dropping in col?
function winsAt(pos, col, p) {
  const r = pos.h[col];
  if (r >= ROWS) return false;
  const cell = at(col, r);
  pos.cells[cell] = p;
  const win = fourThrough(pos, cell, p);
  pos.cells[cell] = 0;
  return win;
}

// After p drops in col, could the other player win by dropping on top of it?
function givesWin(pos, col, p) {
  const r = pos.h[col];
  if (r + 1 >= ROWS) return false;
  pos.cells[at(col, r)] = p;
  pos.h[col]++;
  const bad = winsAt(pos, col, 3 - p);
  pos.h[col]--;
  pos.cells[at(col, r)] = 0;
  return bad;
}

function drop(pos, col, p) {
  pos.cells[at(col, pos.h[col])] = p;
  pos.h[col]++;
  pos.n++;
}

function lift(pos, col) {
  pos.h[col]--;
  pos.cells[at(col, pos.h[col])] = 0;
  pos.n--;
}

// How good the board looks for p: open lines of two and three, and discs near the middle.
function evaluate(pos, p) {
  const cells = pos.cells;
  const q = 3 - p;
  let s = 0;
  for (let i = 0; i < WINDOWS.length; i++) {
    const w = WINDOWS[i];
    let mine = 0;
    let theirs = 0;
    for (let k = 0; k < 4; k++) {
      const v = cells[w[k]];
      if (v === p) mine++;
      else if (v === q) theirs++;
    }
    if (mine && theirs) continue;
    if (mine === 3) s += 40;
    else if (mine === 2) s += 6;
    else if (mine === 1) s += 1;
    else if (theirs === 3) s -= 44;
    else if (theirs === 2) s -= 6;
    else if (theirs === 1) s -= 1;
  }
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < pos.h[c]; r++) s += (cells[at(c, r)] === p ? 3 : -3) * CENTRE[c];
  }
  return s;
}

const WIN = 1000000;

// Score for p, the player to move, looking `depth` discs ahead. An immediate win is always seen.
function negamax(pos, depth, alpha, beta, p, ply) {
  pos.nodes++;
  if (pos.n === SIZE) return 0;
  for (let i = 0; i < COLS; i++) if (winsAt(pos, ORDER[i], p)) return WIN - ply;
  if (depth <= 0) return evaluate(pos, p);
  let best = -Infinity;
  for (let i = 0; i < COLS; i++) {
    const c = ORDER[i];
    if (pos.h[c] >= ROWS) continue;
    drop(pos, c, p);
    const s = -negamax(pos, depth - 1, -beta, -alpha, 3 - p, ply + 1);
    lift(pos, c);
    if (s > best) best = s;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function legal(pos) {
  return ORDER.filter((c) => pos.h[c] < ROWS);
}

function pickOne(list, rand) {
  return list[Math.floor(rand() * list.length)];
}

// Scores for each candidate column from p's side, before noise.
function scoreColumns(pos, cands, p, depth) {
  return cands.map((c) => {
    if (winsAt(pos, c, p)) return WIN;
    drop(pos, c, p);
    const s = depth > 0 ? -negamax(pos, depth, -Infinity, Infinity, 3 - p, 1) : evaluate(pos, p);
    lift(pos, c);
    return s;
  });
}

/**
 * The column a player with settings `play` drops in. `game` is an engine Game with the friend to
 * move; `rand` returns numbers in [0, 1). Returns -1 when the game is over.
 */
export function chooseWith(game, play, rand) {
  const random = rand || Math.random;
  const pos = fromGame(game);
  const p = code(game.turn);
  const q = 3 - p;
  const moves = legal(pos);
  if (!moves.length || game.result) return -1;

  const wins = moves.filter((c) => winsAt(pos, c, p));
  if (wins.length && random() < play.win) return pickOne(wins, random);
  const blocks = moves.filter((c) => winsAt(pos, c, q));
  if (blocks.length && random() < play.block) return pickOne(blocks, random);

  let cands = moves;
  if (play.depth === 0 && random() < play.safe) {
    const safe = cands.filter((c) => !givesWin(pos, c, p));
    if (safe.length) cands = safe;
  }
  // A friend that did not notice a win does not stumble into it through the score either.
  if (wins.length && cands.length > wins.length) cands = cands.filter((c) => wins.indexOf(c) < 0);

  const base = scoreColumns(pos, cands, p, play.depth);
  const scored = cands.map((c, i) => ({ c, s: base[i] + (base[i] >= WIN - 100 ? 0 : (random() * 2 - 1) * play.noise) }));
  scored.sort((a, b) => b.s - a.s);
  // A slip never throws away a win or walks into a loss the friend has already seen.
  if (scored.length > 1 && random() < play.slip && scored[1].s > -WIN + 100 && scored[0].s < WIN - 100) return scored[1].c;
  return scored[0].c;
}

export function chooseMove(game, level, rand) {
  return chooseWith(game, levelInfo(level).play, rand);
}

/**
 * Help for the player to move: { col, kind } where kind is 'win' (four in a row right now),
 * 'block' (the other player wins there next), or 'good'. Null when the game is over.
 */
export function hint(game) {
  const pos = fromGame(game);
  const p = code(game.turn);
  const moves = legal(pos);
  if (!moves.length || game.result) return null;
  const win = moves.find((c) => winsAt(pos, c, p));
  if (win !== undefined) return { col: win, kind: 'win' };
  const block = moves.find((c) => winsAt(pos, c, 3 - p));
  if (block !== undefined) return { col: block, kind: 'block' };
  const scores = scoreColumns(pos, moves, p, 5);
  let best = 0;
  for (let i = 1; i < moves.length; i++) if (scores[i] > scores[best]) best = i;
  return { col: moves[best], kind: 'good' };
}

// For tests and tools/ladder.mjs.
export const _internal = { fromGame, negamax, evaluate, winsAt, givesWin, WIN };
