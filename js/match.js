// One online game between host ('h') and guest ('g'), as plain data that can be saved and sent.
//
// The list of columns played is shared, but each player only ever adds discs of their own colour
// and checks the other player's discs against the rules before taking them. Everything else a
// player says (resigning, asking to undo, asking for a rematch) is a field only that player writes.
// Both sides send their whole public state and merge what they receive, so a lost or repeated
// message never breaks the game.
//
// The host decides the game number, the colours and who goes first. An undo or a rematch is a new
// game number carrying the columns to keep, which the guest follows; that keeps the two devices
// from ever disagreeing about which disc was taken back.
//
// Players keep their colour from game to game and take turns going first, since going first is a
// real advantage in Connect Four. Black goes first in the first game.
//
// Undo is only for the player who just dropped a disc, and only until the other player replies:
// on two devices nobody can take back the other player's disc for them.

import { COLS, Game, other } from './engine.js';

export { other };

export function turnAt(first, n) {
  return n % 2 === 0 ? first : other(first);
}

export function colorOf(g, role) {
  return role === 'h' ? g.host : other(g.host);
}

function blank() {
  return { resign: false, undo: null, again: false };
}

// gid 0 is the guest's placeholder until the host's game arrives.
export function newGame(gid, host, first, moves) {
  return Object.assign({ gid, host, first: first === 'w' ? 'w' : 'b', moves: moves ? moves.slice() : [] }, blank(), { peer: blank() });
}

// ---- positions -----------------------------------------------------------------------

const board = new Game('b');

// The position after `moves`. The board is shared: read it before the next call.
export function position(moves, first) {
  const same =
    board.first === first &&
    board.list.length <= moves.length &&
    board.list.every((m, i) => m.col === moves[i]);
  if (!same) board.reset(first);
  for (let i = board.list.length; i < moves.length; i++) if (!board.play(moves[i])) break;
  return board;
}

function legalNext(moves, first, col) {
  if (!Number.isInteger(col) || col < 0 || col >= COLS) return false;
  const b = position(moves, first);
  return b.list.length === moves.length && b.canPlay(col);
}

function cleanMoves(list, first) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const col of list) {
    if (!legalNext(out, first, col)) break;
    out.push(col);
  }
  return out;
}

// ---- reading a game -------------------------------------------------------------------

export function undoValid(at, by, first, n) {
  return at === n && n > 0 && turnAt(first, n) !== by;
}

// Everything the interface needs to know about a game, from one player's side.
export function info(g, role) {
  const b = position(g.moves, g.first);
  const n = g.moves.length;
  const me = colorOf(g, role);
  const them = other(me);
  let result = g.gid ? b.outcome() : null;
  if (g.gid && !result && (g.resign || g.peer.resign)) {
    // Both resigned at once: settle it the same way on both devices.
    const loser = (g.resign && me === 'b') || (g.peer.resign && them === 'b') ? 'b' : 'w';
    result = { winner: other(loser), reason: 'resign', loser };
  }
  const live = g.gid > 0 && !result;
  const turn = turnAt(g.first, n);
  return {
    me,
    them,
    n,
    turn,
    result,
    live,
    myTurn: live && turn === me,
    canUndo: live && undoValid(n, me, g.first, n),
    // I asked to undo, but the other player dropped a disc first
    undoLate: g.undo !== null && g.undo < n,
  };
}

// Has anything happened that would be lost by starting over?
export function inProgress(g) {
  return g.gid > 0 && g.moves.length > 0 && !info(g, 'h').result;
}

// ---- local actions: each changes only this player's fields and returns false if nothing changed

export function playMove(g, role, col) {
  const d = info(g, role);
  if (!d.myTurn || !legalNext(g.moves, g.first, col)) return false;
  g.moves.push(col);
  g.undo = null;
  return true;
}

export function askUndo(g, role) {
  const d = info(g, role);
  if (!d.canUndo || g.undo === d.n) return false;
  g.undo = d.n;
  return true;
}

export function resign(g, role) {
  if (!info(g, role).live || g.resign) return false;
  g.resign = true;
  return true;
}

export function askRematch(g, role) {
  if (!info(g, role).result || g.again) return false;
  g.again = true;
  return true;
}

// ---- sending and merging ----------------------------------------------------------------

// What this player tells the other.
export function publicState(g, role) {
  const out = { gid: g.gid, moves: g.moves, resign: g.resign, undo: g.undo, again: g.again };
  if (role === 'h') {
    out.host = g.host;
    out.first = g.first;
  }
  return out;
}

const ply = (x) => (Number.isInteger(x) && x >= 0 ? x : null);
const isColor = (c) => c === 'b' || c === 'w';

// Merge the other player's state into ours. Returns { game, changed, reset }.
export function applyPeer(game, role, msg) {
  let g = game;
  let changed = false;
  let reset = false;

  if (role === 'g') {
    if (!Number.isInteger(msg.gid) || msg.gid < 1 || !isColor(msg.host) || !isColor(msg.first)) return { game: g, changed, reset };
    if (msg.gid !== g.gid || msg.host !== g.host || msg.first !== g.first) {
      g = newGame(msg.gid, msg.host, msg.first, cleanMoves(msg.moves, msg.first));
      changed = true;
      reset = true;
    }
  }
  if (msg.gid !== g.gid) return { game: g, changed, reset };

  const peer = g.peer;
  const set = (key, value) => {
    if (peer[key] !== value) {
      peer[key] = value;
      changed = true;
    }
  };
  set('resign', msg.resign === true);
  set('undo', ply(msg.undo));
  set('again', msg.again === true);

  // Discs: take the other player's new ones, but never one of our colour and never an illegal
  // one. A disc that arrives after a resignation still goes in the list, so both devices keep the
  // same list; the result does not change.
  const me = colorOf(g, role);
  const theirs = Array.isArray(msg.moves) ? msg.moves : [];
  for (let i = 0; i < theirs.length; i++) {
    if (i < g.moves.length) {
      if (g.moves[i] !== theirs[i]) break;
      continue;
    }
    if (turnAt(g.first, i) === me || !legalNext(g.moves, g.first, theirs[i])) break;
    g.moves.push(theirs[i]);
    changed = true;
  }
  return { game: g, changed, reset };
}

// Host only, after every change: carry out an undo, or start the rematch both players asked for.
export function hostAdvance(g) {
  if (!g.gid) return g;
  const d = info(g, 'h');
  if (d.result) return g.again && g.peer.again ? newGame(g.gid + 1, g.host, other(g.first)) : g;
  if ((g.undo === d.n && undoValid(g.undo, d.me, g.first, d.n)) || (g.peer.undo === d.n && undoValid(g.peer.undo, d.them, g.first, d.n))) {
    return newGame(g.gid + 1, g.host, g.first, g.moves.slice(0, d.n - 1));
  }
  return g;
}
