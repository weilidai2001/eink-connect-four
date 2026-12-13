// Measures the computer friends: each one against the next, and against model players.
//
//   node tools/ladder.mjs            every comparison, 200 games each
//   node tools/ladder.mjs 400        more games, less noise
//
// Players take turns going first. A score is wins plus half the draws, for the first player named.
// The model players stand in for the people the levels are made for:
//   child5   a five-year-old beginner: drops discs nearly anywhere, finishes some rows of four,
//            rarely blocks
//   child8   an eight-year-old beginner: takes wins, blocks about half the time, no lookahead
//   child8i  an eight-year-old who has played a lot: blocks most threats, some care about traps
//   adult    a grown-up intermediate player: always wins and blocks, looks a few moves ahead
//   strong   a deep, noiseless search: far beyond what any friend is meant to be

import { Game } from '../js/engine.js';
import { LEVELS, chooseWith } from '../js/ai.js';

export const MODELS = {
  child5: { win: 0.5, block: 0.15, safe: 0, depth: 0, noise: 300, slip: 0 },
  child8: { win: 0.9, block: 0.5, safe: 0.2, depth: 0, noise: 60, slip: 0 },
  child8i: { win: 1, block: 0.85, safe: 0.6, depth: 0, noise: 25, slip: 0 },
  adult: { win: 1, block: 1, safe: 1, depth: 3, noise: 15, slip: 0.05 },
  strong: { win: 1, block: 1, safe: 1, depth: 8, noise: 0, slip: 0 },
};

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Plays `games` games between settings a and b. Returns a's score as a fraction.
export function match(a, b, games, seed) {
  const rand = rng(seed || 1);
  let score = 0;
  const g = new Game('b');
  for (let i = 0; i < games; i++) {
    // a is black; black goes first in even games
    g.reset(i % 2 === 0 ? 'b' : 'w');
    while (!g.result) {
      const play = g.turn === 'b' ? a : b;
      g.play(chooseWith(g, play, rand));
    }
    if (g.result.winner === 'b') score += 1;
    else if (g.result.winner === null) score += 0.5;
  }
  return score / games;
}

const level = (n) => LEVELS[n - 1].play;

if (import.meta.url === `file://${process.argv[1]}`) {
  const games = Number(process.argv[2]) || 200;
  const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);
  const started = Date.now();
  console.log(`${games} games each, players take turns going first\n`);
  console.log('Each friend against the one before:');
  for (let n = 2; n <= LEVELS.length; n++) {
    console.log(`  ${String(n).padStart(2)} vs ${String(n - 1).padStart(2)}  ${pct(match(level(n), level(n - 1), games, n))}`);
  }
  console.log('\nModel players against each friend (the model\'s score):');
  const names = Object.keys(MODELS);
  console.log('  level  ' + names.map((m) => m.padStart(8)).join(''));
  for (let n = 1; n <= LEVELS.length; n++) {
    const row = names.map((m) => {
      const many = m === 'strong' ? Math.max(20, games / 5) : games;
      return pct(match(MODELS[m], level(n), many, 100 + n)).padStart(8);
    });
    console.log(`  ${String(n).padStart(5)}  ${row.join('')}`);
  }
  console.log(`\n${((Date.now() - started) / 1000).toFixed(0)} s`);
}
