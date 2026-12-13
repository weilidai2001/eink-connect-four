import { COLS, ROWS, Game, other } from './engine.js';
import { LEVELS, chooseMove, hint as findHint, levelInfo } from './ai.js';
import { avatarSVG, discSVG } from './art.js';
import * as match from './match.js';
import { Session } from './session.js';
import { Relay } from './net.js';

const params = new URLSearchParams(location.search);
// ?seat=b keeps a second copy of everything apart, so two tabs on one computer can play each other.
const SEAT = (params.get('seat') || '').replace(/\W/g, '');
const SUFFIX = SEAT ? ':' + SEAT : '';
const STORAGE_KEY = 'eink-connect-four:v1' + SUFFIX;
const ONLINE_KEY = 'eink-connect-four:online:v1' + SUFFIX;
const FRIENDS_KEY = 'eink-connect-four:friends:v1' + SUFFIX;
const NAME = { b: 'Black', w: 'White' };
// A laptop gets a smooth fall; a touch screen (likely the e-ink tablet) a few still frames.
const FINE_POINTER = Boolean(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
const DEFAULTS = { drop: 'one', anim: FINE_POINTER ? 'smooth' : 'steps', board: 'hatch', numbers: true, starts: 'turns' };
const HEAD = 0.72; // height of the row above the board, in cells

const $ = (sel, root) => (root || document).querySelector(sel);
const now = () => performance.now();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const game = new Game('b');
let settings = Object.assign({}, DEFAULTS);
let mode = 'local'; // 'local' (two players, one device) or 'ai'; an online game is when `session` is set
let level = 1;
let human = 'b'; // the player's colour in the game against the computer
let aiColor = 'b'; // the colour picked for the next game against the computer
let aiFirst = 'turns'; // who goes first against the computer: 'me', 'ai' or 'turns'
let score = { b: 0, w: 0, d: 0 }; // games won on this device, two players
let scored = null; // what the finished game on the board added to a score, so undo can take it off
let progress = loadProgress(); // results against each computer friend: { level: { won, lost, drawn } }

let selected = -1; // column picked by the first of two taps
let hover = -1; // column under the mouse
let hintCol = -1;
let notice = '';
let thinking = null; // the computer's move, waiting to be played
let cells = [];
let cellSig = [];
let heads = [];
let headSig = [];
let cellSize = 64;
let wakeLock = null;
let anim = null; // a disc on its way down: { el, timers, raf, hide, done }
let resultTimer = 0;

// Online play. `net` is what is saved: { room, game, rev, pick, wins }.
let net = loadOnline();
let session = null;
let relay = null;
let beat = null;
let screen = null; // 'join' or 'friends' while that screen is open
let joinCode = '';
let openedAt = 0;
let seen = null; // the online game as last shown: { gid, host, first, moves }
let shownEnd = '';

// ---- small DOM helpers: only touch the DOM when something changed, so the
// e-ink panel repaints as little as possible.

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function setHTML(el, html) {
  if (el.dataset.html !== html) {
    el.innerHTML = html;
    el.dataset.html = html;
  }
}

function toggle(el, cls, on) {
  if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

function show(el, on) {
  if (el.hidden === on) el.hidden = !on;
}

// ---- layout ---------------------------------------------------------------

function layout() {
  const app = $('#app');
  const W = window.innerWidth;
  const H = window.innerHeight;
  document.documentElement.style.setProperty('--app-h', H + 'px');
  const landscape = W > H * 1.15;
  toggle(app, 'landscape', landscape);
  toggle(app, 'portrait', !landscape);
  toggle(app, 'narrow', !landscape && W < 500);

  const pad = 8;
  const gap = 6;
  const frame = 6;
  let byW;
  let byH;
  if (landscape) {
    byW = (W - 2 * pad - gap - 300 - frame) / COLS;
    byH = (H - 2 * pad - frame) / (ROWS + HEAD);
  } else {
    const h = (sel) => $(sel).getBoundingClientRect().height;
    const reserved = h('#player-top') + h('#player-bottom') + h('#info') + h('#controls') + 4 * gap + 2 * pad;
    byW = (W - 2 * pad - frame) / COLS;
    byH = (H - reserved - frame) / (ROWS + HEAD);
  }
  cellSize = Math.max(36, Math.floor(Math.min(byW, byH)));
  app.style.setProperty('--cell', cellSize + 'px');
  app.style.setProperty('--head', Math.round(cellSize * HEAD) + 'px');
  render();
}

// ---- who is who -----------------------------------------------------------

function role() {
  return net.room ? net.room.role : 'h';
}

// The online game from this player's side, or null when playing on one device.
function online() {
  return session ? match.info(session.game, role()) : null;
}

function result() {
  const d = online();
  return d ? d.result : game.outcome();
}

function computer() {
  return other(human);
}

function friend() {
  return levelInfo(level);
}

// Colours shown at the bottom and top of the screen.
function bottomColor() {
  if (session) return online().me;
  if (mode === 'ai') return human;
  return 'b';
}

function playerName(color) {
  const d = online();
  if (d) return NAME[color] + (color === d.me ? ' (you)' : '');
  if (mode === 'ai') return color === human ? 'You' : level + '. ' + friend().name;
  return NAME[color];
}

// The name used in sentences: "You", "Busy Bee", "Black".
function who(color) {
  const d = online();
  if (d) return color === d.me ? 'You' : NAME[color];
  if (mode === 'ai') return color === human ? 'You' : friend().name;
  return NAME[color];
}

// Can the person at this screen drop a disc now?
function canTap() {
  if (isModalOpen() || screenName() || result()) return false;
  const d = online();
  if (d) return d.myTurn;
  if (mode === 'ai') return game.turn === human && !thinking;
  return true;
}

// ---- board ----------------------------------------------------------------

function buildBoard() {
  const board = $('#board');
  board.textContent = '';
  cells = [];
  cellSig = [];
  for (let row = ROWS - 1; row >= 0; row--) {
    for (let col = 0; col < COLS; col++) {
      const el = document.createElement('div');
      el.dataset.col = col;
      el.setAttribute('role', 'gridcell');
      cells[col * ROWS + row] = el;
      board.appendChild(el);
    }
  }
  const top = $('#heads');
  top.textContent = '';
  heads = [];
  headSig = [];
  for (let col = 0; col < COLS; col++) {
    const el = document.createElement('div');
    el.dataset.col = col;
    heads.push(el);
    top.appendChild(el);
  }
}

// The column whose landing spot is shown: picked, hinted, or under the mouse.
function previewCol() {
  if (!canTap() || anim) return -1;
  let col = selected >= 0 ? selected : hintCol >= 0 ? hintCol : FINE_POINTER ? hover : -1;
  return col >= 0 && game.canPlay(col) ? col : -1;
}

function renderBoard() {
  const r = result();
  const board = $('#board');
  toggle(board, 'hatch', settings.board === 'hatch');
  const last = game.last();
  const win = r && r.cells && !anim ? r.cells.map((c) => c[0] * ROWS + c[1]) : [];
  const pcol = previewCol();
  const prow = pcol >= 0 ? game.height(pcol) : -1;
  const turn = game.turn;

  for (let col = 0; col < COLS; col++) {
    for (let row = 0; row < ROWS; row++) {
      const i = col * ROWS + row;
      let color = game.get(col, row);
      if (anim && anim.hide === i) color = '';
      const marks = [];
      if (color) marks.push(color);
      if (color && last && last.col === col && last.row === row && !anim) marks.push('last');
      if (color && win.indexOf(i) >= 0) marks.push('win');
      if (col === pcol && row === prow) marks.push('ghost', 'g' + turn);
      const sig = marks.join(' ');
      if (cellSig[i] === sig) continue;
      cellSig[i] = sig;
      const el = cells[i];
      el.className = 'cell ' + sig;
      el.setAttribute('aria-label', `Column ${col + 1}, row ${row + 1}: ${color ? NAME[color] : 'empty'}`);
    }
  }

  for (let col = 0; col < COLS; col++) {
    const holding = col === pcol;
    const sig = (holding ? turn : '') + (holding && col === hintCol ? ' hint' : '') + '|' + (settings.numbers && !holding ? col + 1 : '');
    if (headSig[col] === sig) continue;
    headSig[col] = sig;
    const el = heads[col];
    el.className = 'head' + (holding ? ' ' + turn : '') + (holding && col === hintCol ? ' hint' : '');
    setText(el, settings.numbers && !holding ? String(col + 1) : '');
  }

  // A line through every four in a row.
  let lines = '';
  if (r && r.lines && !anim) {
    const xy = (c) => [(c[0] + 0.5) * cellSize, (ROWS - 0.5 - c[1]) * cellSize];
    for (const [a, b] of r.lines) {
      const p = xy(a);
      const q = xy(b);
      const at = `x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke-linecap="round"`;
      lines += `<line ${at} stroke="#fff" stroke-width="${Math.round(cellSize * 0.3)}"/><line ${at} stroke="#000" stroke-width="${Math.round(cellSize * 0.13)}"/>`;
    }
  }
  const svg = $('#lines');
  const size = `${COLS * cellSize} ${ROWS * cellSize}`;
  if (svg.getAttribute('viewBox') !== '0 0 ' + size) svg.setAttribute('viewBox', '0 0 ' + size);
  setHTML(svg, lines);
}

// ---- falling discs and replay -------------------------------------------------------
// E-ink ghosts on every repaint, so "steps" drops the disc in three still frames instead of a
// smooth fall; "smooth" is for laptop screens. Replay works even with animation off: it shows the
// board before the disc for a moment, then the disc.

function animateDrop(m, replay, done) {
  cancelAnim();
  const style = settings.anim;
  if (!m || (style === 'off' && !replay)) {
    if (done) done();
    return;
  }
  const el = document.createElement('div');
  el.className = 'float ' + m.color;
  const head = Math.round(cellSize * HEAD);
  const x = 3 + m.col * cellSize;
  const y0 = 0;
  const y1 = head + 3 + (ROWS - 1 - m.row) * cellSize;
  const place = (y) => {
    el.style.top = Math.round(y) + 'px';
  };
  el.style.left = x + 'px';
  anim = { el, timers: [], raf: 0, hide: m.col * ROWS + m.row, done };
  const later = (fn, ms) => anim.timers.push(setTimeout(fn, ms));
  const hold = replay ? 700 : 0;
  if (style === 'off') {
    later(() => stopAnim(), 900);
    render();
    return;
  }
  place(y0);
  if (replay) el.hidden = true;
  $('#stage').appendChild(el);
  render();
  if (replay) later(() => (el.hidden = false), hold);
  if (style === 'steps') {
    // Two in-between frames, then the disc in its place: three repaints in all.
    const rows = ROWS - m.row; // spaces it falls through, counting the one it lands in
    const step = (k) => head + 3 + Math.max(0, Math.round((rows * k) / 3) - 1) * cellSize;
    if (rows > 2) {
      later(() => place(step(1)), hold + 150);
      later(() => place(step(2)), hold + 300);
      later(() => stopAnim(), hold + 450);
    } else {
      later(() => place(head + 3 + (ROWS - 1 - m.row) * cellSize), hold + 150);
      later(() => stopAnim(), hold + 300);
    }
  } else {
    const duration = 180 + 45 * (ROWS - m.row);
    later(() => {
      const start = now();
      const frame = () => {
        if (!anim) return;
        const t = Math.min(1, (now() - start) / duration);
        place(y0 + (y1 - y0) * t * t);
        if (t < 1) anim.raf = requestAnimationFrame(frame);
        else stopAnim();
      };
      anim.raf = requestAnimationFrame(frame);
    }, hold);
  }
}

// Finish the disc's fall now and run what was waiting for it.
function stopAnim(quiet) {
  if (!anim) return;
  const a = anim;
  a.timers.forEach(clearTimeout);
  cancelAnimationFrame(a.raf);
  a.el.remove();
  anim = null;
  if (!quiet) render();
  if (a.done) a.done();
}

// Drop the disc's fall and what was waiting for it.
function cancelAnim() {
  if (anim) anim.done = null;
  stopAnim(true);
}

function replayLast() {
  const last = game.last();
  if (!last || isModalOpen()) return;
  selected = -1;
  animateDrop(last, true);
}

// "Black dropped in column 4" — words a child can follow.
function describeMove(m, r) {
  const name = who(m.color);
  let text = `${name} dropped in column ${m.col + 1}`;
  if (r && r.reason === 'four' && r.winner === m.color) text += ': four in a row!';
  else if (r && r.reason === 'full') text += ': the board is full';
  return text;
}

// ---- players --------------------------------------------------------------

function playerStatus(color) {
  const r = result();
  if (r) {
    if (r.winner === color) return 'wins!';
    if (r.winner === null) return 'draw';
    return r.reason === 'resign' ? 'resigned' : '';
  }
  const d = online();
  if (d && color === d.them && !session.peerOnline()) return net.room.peerId ? 'away' : 'not here yet';
  if (game.turn !== color) return '';
  if (d) return color === d.me ? 'your turn' : 'their turn';
  if (mode === 'ai' && color === computer()) return 'thinking…';
  return 'your turn';
}

function wins(color) {
  if (session) return net.wins ? net.wins[color] || 0 : 0;
  if (mode === 'ai') {
    const rec = progress[level] || {};
    return (color === human ? rec.won : rec.lost) || 0;
  }
  return score[color] || 0;
}

function renderPlayer(el, color) {
  const r = result();
  toggle(el, 'active', !r && game.turn === color);
  const icon = mode === 'ai' && !session && color === computer() ? avatarSVG(level, 'face') : '';
  setHTML($('.player-icon', el), discSVG(color) + icon);
  setText($('.player-name', el), playerName(color));
  setText($('.player-status', el), playerStatus(color));
  setText($('.player-score', el), 'Wins: ' + wins(color));
}

function renderPlayers() {
  const bottom = bottomColor();
  renderPlayer($('#player-top'), other(bottom));
  renderPlayer($('#player-bottom'), bottom);
}

// ---- the strip under the board and the buttons --------------------------------------------

// What the strip says when it is not showing the last move: something to answer, a hint, or
// something that just happened.
function infoView(d) {
  if (d) {
    const g = session.game;
    if (d.result) {
      if (g.peer.again && !g.again) return { text: `${NAME[d.them]} wants to play again`, alert: true, buttons: [['again', 'Play again', true]] };
      if (g.again && !g.peer.again) return { text: `Waiting for ${NAME[d.them]} to play again`, buttons: [['replay', 'Replay']] };
      return null;
    }
    if (!relay || relay.up() === 0) return { text: 'Connecting to the other device…', buttons: [] };
    if (d.undoLate) return { text: `Too late to undo: ${NAME[d.them]} already dropped a disc`, buttons: [] };
    if (g.undo !== null && g.undo === d.n) return { text: 'Taking your disc back…', buttons: [] };
  }
  if (notice) return { text: notice, alert: hintCol >= 0, buttons: [] };
  return null;
}

function firstHint(d) {
  if (d) return d.turn === d.me ? `You are ${NAME[d.me]}: you go first` : `You are ${NAME[d.me]}: ${NAME[d.them]} goes first`;
  if (mode === 'ai') return game.turn === human ? 'You go first: tap a column to drop a disc' : `${friend().name} goes first`;
  return `${NAME[game.turn]} goes first: tap a column to drop a disc`;
}

function renderInfo(d) {
  const view = infoView(d);
  const replay = $('#replay');
  const text = $('#info-text');
  show(replay, !view);
  show(text, Boolean(view));
  toggle($('#info'), 'alert', Boolean(view && view.alert));
  if (view) {
    setText(text, view.text);
    setHTML(
      $('#info-buttons'),
      view.buttons.map((b) => `<button type="button" data-info="${b[0]}"${b[2] ? ' class="primary"' : ''}>${b[1]}</button>`).join(''),
    );
    return;
  }
  setHTML($('#info-buttons'), '');
  const last = game.last();
  setText($('#last-move'), last ? describeMove(last, result()) : firstHint(d));
  if (replay.disabled !== !last) replay.disabled = !last;
}

function humanMoves() {
  return game.list.filter((m) => m.color === human).length;
}

function renderControls(d) {
  const btn = (action) => $(`#controls [data-action="${action}"]`);
  const set = (action, disabled) => {
    if (btn(action).disabled !== disabled) btn(action).disabled = disabled;
  };
  show(btn('hint'), !d);
  show(btn('resign'), Boolean(d));
  if (d) {
    // On two devices only the player who just dropped a disc may take it back.
    set('undo', !d.canUndo || session.game.undo === d.n);
    set('resign', !d.live);
    return;
  }
  set('undo', mode === 'ai' ? humanMoves() === 0 : game.list.length === 0);
  set('hint', !canTap());
}

function render() {
  const d = online();
  toggle($('#app'), 'online', Boolean(d));
  renderBoard();
  renderPlayers();
  renderInfo(d);
  renderControls(d);
  renderScreens();
  // A dot in the tab title when it is your turn, for a laptop player in another tab.
  document.title = (d && d.myTurn && !screenName() ? '● ' : '') + 'E-ink Connect Four';
}

// ---- playing ----------------------------------------------------------------

function clearPicks() {
  selected = -1;
  hintCol = -1;
}

function tapColumn(col) {
  if (!canTap()) {
    if (selected >= 0) {
      selected = -1;
      render();
    }
    return;
  }
  if (!game.canPlay(col)) {
    notice = `Column ${col + 1} is full: pick another`;
    hintCol = -1;
    render();
    return;
  }
  if (settings.drop === 'two' && selected !== col) {
    selected = col;
    if (hintCol !== col) {
      hintCol = -1;
      notice = '';
    }
    render();
    return;
  }
  dropDisc(col);
}

function dropDisc(col) {
  clearPicks();
  notice = '';
  if (session) {
    if (!session.update((g) => (match.playMove(g, role(), col) ? undefined : false))) render();
    return;
  }
  const m = game.play(col);
  if (m) afterMove(m);
}

function afterMove(m) {
  const r = game.outcome();
  if (r) recordResult(r);
  save();
  animateDrop(m, false, () => {
    if (r) showResultSoon();
    else computerTurn();
  });
  render();
}

// The computer plays after a pause, so a child sees their own disc land first.
function computerTurn() {
  clearTimeout(thinking);
  thinking = null;
  if (session || mode !== 'ai' || game.outcome() || game.turn !== computer() || anim) {
    render();
    return;
  }
  thinking = setTimeout(() => {
    const col = chooseMove(game, level);
    thinking = null;
    notice = '';
    const m = game.play(col);
    if (m) afterMove(m);
    else render();
  }, 500 + Math.floor(Math.random() * 500));
  render();
}

function stopComputer() {
  clearTimeout(thinking);
  thinking = null;
}

function recordResult(r) {
  if (mode === 'ai') {
    const rec = progress[level] || (progress[level] = { won: 0, lost: 0, drawn: 0 });
    scored = r.winner === human ? 'won' : r.winner ? 'lost' : 'drawn';
    rec[scored]++;
    saveProgress();
  } else {
    scored = r.winner || 'd';
    score[scored]++;
  }
}

function unrecordResult() {
  if (!scored) return;
  if (mode === 'ai') {
    const rec = progress[level];
    if (rec && rec[scored] > 0) rec[scored]--;
    saveProgress();
  } else if (score[scored] > 0) score[scored]--;
  scored = null;
}

// Show the result after the four in a row has been on screen for a moment.
function showResultSoon() {
  clearTimeout(resultTimer);
  resultTimer = setTimeout(() => {
    if (result() && !isModalOpen() && !screenName()) showResult();
  }, 900);
}

function resultText() {
  const r = result();
  const d = online();
  if (r.winner === null) return { title: 'Draw', line: 'The board is full, and nobody got four in a row.' };
  if (d) {
    const why = r.reason === 'resign' ? `${NAME[r.loser]} resigned.` : 'Four in a row.';
    return r.winner === d.me ? { title: 'You win!', line: `${why} Well played!` } : { title: `${NAME[r.winner]} wins`, line: `${why} Good game!` };
  }
  if (mode === 'ai') {
    const f = friend();
    if (r.winner === human) {
      const next = level < LEVELS.length ? ` Ready for ${levelInfo(level + 1).name}?` : ' That is the top level: well done!';
      return { title: 'You win!', line: `You beat ${f.name} with four in a row.${next}` };
    }
    return { title: `${f.name} wins`, line: `${f.name} got four in a row. Try again!` };
  }
  return { title: `${NAME[r.winner]} wins!`, line: 'Four in a row.' };
}

function showResult() {
  const r = result();
  if (!r) return;
  const { title, line } = resultText();
  const buttons = [];
  if (session) {
    buttons.push({ label: 'Play again', value: 'again', primary: true });
  } else if (mode === 'ai') {
    if (r.winner === human && level < LEVELS.length) {
      buttons.push({ label: `Next: ${levelInfo(level + 1).name}`, value: 'next', primary: true });
      buttons.push({ label: 'Play again', value: 'friend' });
    } else {
      buttons.push({ label: r.winner === human ? 'Play again' : 'Try again', value: 'friend', primary: true });
      if (r.winner === computer() && level > 1) buttons.push({ label: `Easier: ${levelInfo(level - 1).name}`, value: 'easier' });
    }
  } else {
    buttons.push({ label: 'New game', value: 'local', primary: true });
  }
  buttons.push({ label: 'View board', value: null });
  const face = mode === 'ai' && !session ? `<div class="result-face">${avatarSVG(level, 'result-avatar')}</div>` : '';
  openModal({ title, body: `${face}<p>${esc(line)}</p>`, buttons }).then((value) => {
    if (value === 'again') rematch();
    else if (value === 'local') startLocal();
    else if (value === 'friend') startFriend(level);
    else if (value === 'next') startFriend(level + 1);
    else if (value === 'easier') startFriend(level - 1);
  });
}

function showHint() {
  if (!canTap()) return;
  const h = findHint(game);
  if (!h) return;
  hintCol = h.col;
  selected = settings.drop === 'two' ? h.col : -1;
  const turn = game.turn;
  const you = mode === 'ai' ? 'You' : NAME[turn];
  if (h.kind === 'win') notice = `${you} can get four in a row in column ${h.col + 1}!`;
  else if (h.kind === 'block') notice = `Block column ${h.col + 1}, or ${who(other(turn))} gets four in a row!`;
  else notice = `Try column ${h.col + 1}`;
  render();
}

// Two players on this device. With "take turns", whoever went second last game goes first.
function startLocal() {
  stopComputer();
  cancelAnim();
  const keepTurns = mode === 'local' && game.list.length > 0;
  let first = 'b';
  if (settings.starts === 'turns' && keepTurns) first = other(game.first);
  mode = 'local';
  game.reset(first);
  scored = null;
  clearPicks();
  notice = '';
  save();
  render();
}

function startFriend(lv) {
  stopComputer();
  cancelAnim();
  const same = mode === 'ai' && lv === level && game.list.length > 0 && human === aiColor;
  human = aiColor;
  let first = human;
  if (aiFirst === 'ai') first = computer();
  else if (aiFirst === 'turns' && same) first = other(game.first);
  mode = 'ai';
  level = Math.max(1, Math.min(LEVELS.length, lv));
  game.reset(first);
  scored = null;
  clearPicks();
  notice = `${friend().name}: “${friend().says}”` + (first === human ? ' You go first.' : '');
  screen = null;
  save();
  render();
  computerTurn();
}

function undo() {
  stopComputer();
  cancelAnim();
  clearTimeout(resultTimer);
  clearPicks();
  notice = '';
  if (mode === 'ai') {
    if (!humanMoves()) return;
    unrecordResult();
    // Take back the computer's reply too, back to your turn before your last disc.
    while (game.list.length) {
      const m = game.undo();
      if (m.color === human) break;
    }
  } else {
    if (!game.list.length) return;
    unrecordResult();
    game.undo();
  }
  scored = null;
  save();
  render();
}

// ---- persistence ------------------------------------------------------------------

function save() {
  if (session) {
    // The game on this device waits, untouched, until the room is left.
    saveOnline();
    saveSettings();
    return;
  }
  try {
    const data = { mode, level, human, aiColor, aiFirst, first: game.first, moves: game.columns(), score, scored, settings };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    // Private mode or storage full: the game still works, it just is not kept.
  }
}

function saveSettings() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    data.settings = settings;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    // as above
  }
}

function restore() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch (err) {
    data = null;
  }
  if (!data || typeof data !== 'object') return;
  settings = Object.assign({}, DEFAULTS, data.settings);
  mode = data.mode === 'ai' ? 'ai' : 'local';
  level = Math.max(1, Math.min(LEVELS.length, Number(data.level) || 1));
  human = data.human === 'w' ? 'w' : 'b';
  aiColor = data.aiColor === 'w' || data.aiColor === 'b' ? data.aiColor : human;
  aiFirst = ['me', 'ai', 'turns'].indexOf(data.aiFirst) >= 0 ? data.aiFirst : 'turns';
  if (data.score && typeof data.score === 'object') {
    score = { b: Number(data.score.b) || 0, w: Number(data.score.w) || 0, d: Number(data.score.d) || 0 };
  }
  game.load(Array.isArray(data.moves) ? data.moves : [], data.first);
  scored = game.outcome() ? data.scored || null : null;
}

function loadProgress() {
  try {
    const d = JSON.parse(localStorage.getItem(FRIENDS_KEY));
    return d && typeof d === 'object' ? d : {};
  } catch (err) {
    return {};
  }
}

function saveProgress() {
  try {
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(progress));
  } catch (err) {
    // as above
  }
}

function beaten(lv) {
  return Boolean(progress[lv] && progress[lv].won > 0);
}

// The friend to try next: the one after the hardest you have beaten.
function suggestedLevel() {
  let best = 0;
  for (let lv = 1; lv <= LEVELS.length; lv++) if (beaten(lv)) best = lv;
  return Math.min(LEVELS.length, best + 1);
}

function loadOnline() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(ONLINE_KEY));
  } catch (err) {
    d = null;
  }
  const out = { room: null, game: null, rev: 0, pick: 'r', wins: { b: 0, w: 0 } };
  if (!d || typeof d !== 'object') return out;
  if (d.pick === 'b' || d.pick === 'w') out.pick = d.pick;
  const room = d.room;
  const g = d.game;
  if (
    room && /^\d{4}$/.test(room.code) && (room.role === 'h' || room.role === 'g') && typeof room.id === 'string' &&
    g && Number.isInteger(g.gid) && Array.isArray(g.moves) && g.peer && (g.first === 'b' || g.first === 'w')
  ) {
    out.room = room;
    out.game = g;
    out.rev = Number(d.rev) || 0;
    if (d.wins && typeof d.wins === 'object') out.wins = { b: Number(d.wins.b) || 0, w: Number(d.wins.w) || 0, seen: d.wins.seen };
  }
  return out;
}

function saveOnline() {
  if (session) {
    net.game = session.game;
    net.rev = session.rev;
  }
  try {
    localStorage.setItem(ONLINE_KEY, JSON.stringify(net));
  } catch (err) {
    // as above
  }
}

// ---- online room -----------------------------------------------------------------
// Two devices meet through public MQTT relays with a four-digit room code (see net.js), and
// session.js keeps their games in step even when messages are lost.

function randomId() {
  return Math.random().toString(36).slice(2, 10);
}

function resolvePick(pick) {
  if (pick === 'b' || pick === 'w') return pick;
  return Math.random() < 0.5 ? 'b' : 'w';
}

// Park the game on this device; it comes back when the room is left.
function parkLocalGame() {
  stopComputer();
  if (session) {
    closeRoom();
    return;
  }
  save();
}

function hostGame() {
  parkLocalGame();
  const code = String(1000 + Math.floor(Math.random() * 9000));
  net.room = { code, role: 'h', id: 'h' + randomId(), peerId: null };
  net.game = match.newGame(1, resolvePick(net.pick), 'b');
  net.rev = 0;
  net.wins = { b: 0, w: 0 };
  saveOnline();
  openRoom();
}

function joinGame(code) {
  parkLocalGame();
  net.room = { code, role: 'g', id: 'g' + randomId(), peerId: null };
  net.game = match.newGame(0, 'b', 'b'); // game 0: waiting to hear from the host
  net.rev = 0;
  net.wins = { b: 0, w: 0 };
  screen = null;
  saveOnline();
  openRoom();
}

function openRoom() {
  closeRoom();
  cancelAnim();
  const room = net.room;
  notice = '';
  clearPicks();
  game.reset('b');
  openedAt = Date.now();
  session = new Session({
    role: room.role,
    game: net.game,
    rev: net.rev,
    send: (msg) => {
      if (relay) relay.send(msg);
    },
    onChange: onSessionChange,
  });
  relay = new Relay({
    code: room.code,
    role: room.role,
    id: room.id,
    onMessage: onNet,
    onStatus: () => render(),
    onUp: () => {
      if (!session) return;
      session.tick();
      session.push();
    },
  });
  syncOnline();
  const g = session.game;
  const d = online();
  seen = { gid: g.gid, host: g.host, first: g.first, moves: g.moves.slice() };
  shownEnd = d.result ? g.gid + ':' + d.result.reason : '';
  relay.start();
  beat = setInterval(() => {
    if (!session) return;
    session.tick();
    render();
  }, 3000);
  requestWakeLock();
  render();
}

function closeRoom() {
  if (beat) clearInterval(beat);
  beat = null;
  if (relay) relay.stop();
  relay = null;
  session = null;
}

function leaveRoom(sayBye) {
  const r = relay;
  if (r && sayBye !== false) r.send({ t: 'bye' });
  relay = null;
  closeRoom();
  if (r) setTimeout(() => r.stop(), 500);
  net.room = null;
  net.game = null;
  net.rev = 0;
  saveOnline();
  if (params.get('join')) history.replaceState(null, '', location.pathname + (SEAT ? '?seat=' + SEAT : ''));
  // Back to the game on this device.
  cancelAnim();
  screen = null;
  notice = '';
  clearPicks();
  game.reset('b');
  restore();
  releaseWakeLock();
  render();
  computerTurn();
}

// Bring the board in line with the online game. Returns the disc just added, if exactly one was.
function syncOnline() {
  const g = session.game;
  const list = game.list;
  let keep = 0;
  if (game.first === g.first) {
    while (keep < list.length && keep < g.moves.length && list[keep].col === g.moves[keep]) keep++;
  } else {
    game.reset(g.first);
  }
  const before = game.list.length;
  while (game.list.length > keep) game.undo();
  let added = null;
  for (let i = keep; i < g.moves.length; i++) {
    added = game.play(g.moves[i]);
    if (!added) break;
  }
  return keep === before && g.moves.length === keep + 1 ? added : null;
}

function newGameNote(prev, g, d) {
  if (!prev.gid) return '';
  if (g.first === prev.first && g.moves.length === prev.moves.length - 1 && g.moves.every((c, i) => c === prev.moves[i])) {
    const by = match.turnAt(g.first, g.moves.length);
    return by === d.me ? 'Your disc was taken back' : `${NAME[by]} took back their disc`;
  }
  if (g.host !== prev.host) return `New game: you are ${NAME[d.me]}`;
  return `New game: ${d.turn === d.me ? 'you go' : NAME[d.them] + ' goes'} first`;
}

function countWin(g, d) {
  if (!d.result || !net.wins || net.wins.seen === g.gid) return;
  net.wins.seen = g.gid;
  if (d.result.winner) net.wins[d.result.winner] = (net.wins[d.result.winner] || 0) + 1;
}

function onSessionChange(e) {
  const g = session.game;
  const fresh = g.gid !== seen.gid;
  const added = syncOnline();
  const d = online();
  countWin(g, d);
  if (!e || !e.presence) saveOnline();
  if (fresh) {
    cancelAnim();
    notice = newGameNote(seen, g, d);
    clearPicks();
  } else if (g.moves.length !== seen.moves.length) {
    notice = '';
  }
  seen = { gid: g.gid, host: g.host, first: g.first, moves: g.moves.slice() };
  const end = d.result ? g.gid + ':' + d.result.reason : '';
  const ended = end && end !== shownEnd;
  if (ended) shownEnd = end;
  else if (!end) shownEnd = '';
  if (!fresh && added) animateDrop(added, false, ended ? showResultSoon : null);
  else if (ended) showResultSoon();
  render();
}

function onNet(msg) {
  if (!session || !net.room) return;
  const room = net.room;
  if (msg.to && msg.to !== room.id) return;
  if (msg.t === 'full') {
    if (room.role === 'g' && !room.peerId) {
      const code = room.code;
      leaveRoom(false);
      openModal({
        title: 'Room is full',
        body: `<p>Room ${code} already has two players. Check the code on the other device.</p>`,
        buttons: [{ label: 'OK', value: true, primary: true }],
      });
    }
    return;
  }
  if (msg.t === 'bye') {
    if (msg.from === room.peerId) {
      session.lastSeen = 0;
      render();
    }
    return;
  }
  let arrived = false;
  if (room.role === 'h') {
    if (!room.peerId) {
      room.peerId = msg.from;
      arrived = true;
      saveOnline();
    } else if (room.peerId !== msg.from) {
      if (session.peerOnline()) {
        relay.send({ t: 'full', to: msg.from });
        return;
      }
      // Someone else took the empty seat: start them on a fresh game.
      room.peerId = msg.from;
      arrived = true;
      session.peerInst = null;
      session.peerRev = -1;
      const g = session.game;
      if (match.inProgress(g)) session.update(() => match.newGame(g.gid + 1, g.host, g.first));
      saveOnline();
    }
  } else if (room.peerId !== msg.from) {
    room.peerId = msg.from;
    saveOnline();
  }
  session.handle(msg);
  if (arrived) render();
}

function wake() {
  if (relay) relay.wake();
  if (session) {
    session.tick();
    session.push();
  }
}

// Keep the screen awake while an online game is open.
function requestWakeLock() {
  if (wakeLock || !('wakeLock' in navigator) || document.hidden) return;
  navigator.wakeLock
    .request('screen')
    .then((lock) => {
      wakeLock = lock;
      lock.addEventListener('release', () => {
        wakeLock = null;
      });
    })
    .catch(() => {
      wakeLock = null;
    });
}

function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

// ---- screens: computer friends, join keypad and waiting room ---------------------------

function screenName() {
  if (!net.room) return screen === 'join' || screen === 'friends' ? screen : null;
  if (!session) return null;
  if (net.room.role === 'h' && !net.room.peerId) return 'lobby';
  if (net.room.role === 'g' && session.game.gid === 0) return 'lobby';
  return null;
}

function renderScreens() {
  const name = screenName();
  show($('#join'), name === 'join');
  show($('#lobby'), name === 'lobby');
  show($('#friends'), name === 'friends');
  if (name === 'join') renderJoin();
  if (name === 'lobby') renderLobby();
  if (name === 'friends') renderFriends();
}

function segHTML(attr, options, value) {
  return options
    .map(([v, label]) => `<button type="button" ${attr}="${v}" aria-pressed="${value === v}"${value === v ? ' class="on"' : ''}>${label}</button>`)
    .join('');
}

function renderFriends() {
  setHTML(
    $('#first-pick'),
    segHTML(
      'data-ai-first',
      [
        ['me', 'Me'],
        ['ai', 'Computer'],
        ['turns', 'Take turns'],
      ],
      aiFirst,
    ),
  );
  setHTML(
    $('#color-pick'),
    segHTML(
      'data-ai-color',
      [
        ['b', 'Black'],
        ['w', 'White'],
      ],
      aiColor,
    ),
  );
  const next = suggestedLevel();
  const html = LEVELS.map((f) => {
    const rec = progress[f.level];
    const badge = f.level === next ? '<span class="badge">Try me next!</span>' : beaten(f.level) ? '<span class="badge plain">Beaten</span>' : '';
    const record = rec && rec.won + rec.lost + rec.drawn > 0 ? `<span class="card-record">You won ${rec.won} · lost ${rec.lost}${rec.drawn ? ' · drew ' + rec.drawn : ''}</span>` : '';
    return (
      `<button type="button" class="card${f.level === next ? ' next' : ''}" data-level="${f.level}">${avatarSVG(f.level, 'card-avatar')}` +
      `<span class="card-text"><span class="card-title">${f.level}. ${esc(f.name)} ${badge}</span>` +
      `<span class="card-sub">${esc(f.blurb)}</span>${record}</span></button>`
    );
  }).join('');
  setHTML($('#friend-list'), html);
}

function renderJoin() {
  let boxes = '';
  for (let k = 0; k < 4; k++) boxes += `<span class="digit">${joinCode[k] || ''}</span>`;
  setHTML($('#code-boxes'), boxes);
  const go = $('[data-key="join"]');
  if (go) go.disabled = joinCode.length !== 4;
}

function renderLobby() {
  const room = net.room;
  const host = room.role === 'h';
  show($('#lobby-host'), host);
  show($('#lobby-guest'), !host);
  const up = relay && relay.up() > 0;
  if (host) {
    setText($('#lobby-url'), location.host + location.pathname.replace(/index\.html$/, ''));
    setText($('#lobby-code'), room.code);
    setHTML(
      $('#lobby-pick'),
      segHTML(
        'data-pick-color',
        [
          ['b', 'Black'],
          ['w', 'White'],
          ['r', 'Random'],
        ],
        net.pick,
      ),
    );
    setText($('#lobby-status'), up ? 'Waiting for the other player…' : 'Opening the room…');
    return;
  }
  setText($('#guest-code'), room.code);
  const slow = Date.now() - openedAt > 12000;
  setText(
    $('#lobby-status'),
    !up ? 'Connecting…' : slow ? `Nobody is hosting room ${room.code} yet. Check the code on the other device.` : 'Looking for the other player…',
  );
}

function pickColor(pick) {
  if (!session || role() !== 'h') return;
  net.pick = pick;
  const host = resolvePick(pick);
  session.update((g) => match.newGame(g.gid, host, 'b'));
}

function buildKeypad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'join'];
  $('#keypad').innerHTML = keys
    .map((k) => {
      const label = k === 'del' ? 'Delete' : k === 'join' ? 'Join' : k;
      return `<button type="button" data-key="${k}"${k === 'join' ? ' class="primary"' : ''}>${label}</button>`;
    })
    .join('');
}

function pressKey(k) {
  if (k === 'del') joinCode = joinCode.slice(0, -1);
  else if (k === 'join') {
    if (joinCode.length === 4) {
      const code = joinCode;
      joinCode = '';
      joinGame(code);
      return;
    }
  } else if (joinCode.length < 4) joinCode += k;
  render();
}

// ---- online actions -----------------------------------------------------------------

function act(fn) {
  if (session) session.update((g) => (fn(g, role()) ? undefined : false));
}

function rematch() {
  act(match.askRematch);
}

async function onlineResign() {
  const d = online();
  const ok = await openModal({
    title: 'Resign?',
    body: `<p>${NAME[d.them]} wins this game.</p>`,
    buttons: [
      { label: 'Resign', value: true, primary: true },
      { label: 'Keep playing', value: false },
    ],
  });
  if (ok) act(match.resign);
}

async function onlineNew() {
  const d = online();
  const code = net.room.code;
  const buttons = [];
  if (d.result) buttons.push({ label: 'Play again', value: 'again', primary: true });
  buttons.push({ label: 'Leave room', value: 'leave' });
  buttons.push({ label: 'Cancel', value: null });
  const body = d.result
    ? `<p>Play ${NAME[d.them]} again (the other player goes first), or leave room ${code} to play on this device.</p>`
    : `<p>This game is still going. Finish it first (or resign) to play again, or leave room ${code}.</p>`;
  const value = await openModal({ title: 'New game', body, buttons });
  if (value === 'again') rematch();
  else if (value === 'leave') confirmLeave();
}

async function confirmLeave() {
  const d = online();
  if (d && d.live && d.n > 0) {
    const ok = await openModal({
      title: `Leave room ${net.room.code}?`,
      body: '<p>The game is not finished. You can’t come back to it after leaving.</p>',
      buttons: [
        { label: 'Leave', value: true, primary: true },
        { label: 'Stay', value: false },
      ],
    });
    if (!ok) return;
  }
  leaveRoom();
}

function onInfoButton(action) {
  if (action === 'again') rematch();
  else if (action === 'replay') replayLast();
}

// ---- modal --------------------------------------------------------------------------

let modalDone = null;

function isModalOpen() {
  return !$('#modal').hidden;
}

function openModal(opts) {
  const title = opts.title;
  const body = opts.body || '';
  const buttons = opts.buttons || [];
  if (modalDone) closeModal(null);
  const modal = $('#modal');
  setText($('#modal-title'), title);
  $('.modal-body', modal).innerHTML = body;
  $('.modal-buttons', modal).innerHTML = buttons
    .map((b, i) => `<button type="button" data-index="${i}"${b.primary ? ' class="primary"' : ''}>${esc(b.label)}</button>`)
    .join('');
  modal.hidden = false;
  render();
  return new Promise((resolve) => {
    modalDone = { resolve, buttons, onClick: opts.onClick || null };
  });
}

function closeModal(value) {
  const modal = $('#modal');
  modal.hidden = true;
  $('.modal-body', modal).innerHTML = '';
  const done = modalDone;
  modalDone = null;
  render();
  if (done) done.resolve(value);
}

function onModalClick(event) {
  if (!modalDone) return;
  if (event.target === $('#modal')) {
    closeModal(null);
    return;
  }
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.index !== undefined) {
    closeModal(modalDone.buttons[Number(button.dataset.index)].value);
    return;
  }
  if (modalDone.onClick) modalDone.onClick(button);
}

async function chooseNewGame() {
  const items = [];
  if (mode === 'ai') items.push(['friend', `Play ${friend().name} again`]);
  items.push(['local', 'Two players on this device'], ['ai', 'Play the computer'], ['host', 'Host an online game'], ['join', 'Join an online game']);
  const busy = game.list.length > 0 && !result();
  const pick = await openModal({
    title: 'New game',
    body:
      '<div class="menu-list">' +
      items.map(([v, label]) => `<button type="button" data-pick="${v}">${esc(label)}</button>`).join('') +
      '</div>' +
      (busy ? '<p class="setting-note">A new game on this device clears this one. An online game keeps it until you leave the room.</p>' : ''),
    buttons: [{ label: 'Cancel', value: null }],
    onClick: (button) => {
      if (button.dataset.pick) closeModal(button.dataset.pick);
    },
  });
  if (pick === 'local') startLocal();
  else if (pick === 'friend') startFriend(level);
  else if (pick === 'ai') {
    screen = 'friends';
    render();
    const list = $('#friends');
    list.scrollTop = 0;
  } else if (pick === 'host') hostGame();
  else if (pick === 'join') {
    screen = 'join';
    joinCode = '';
    render();
  }
}

function howToPlay() {
  openModal({
    title: 'How to play',
    body:
      '<ul class="rules">' +
      '<li>Take turns to drop a disc into a column. It falls to the lowest empty space.</li>' +
      '<li>Get four of your discs in a row to win: across, up and down, or slanting.</li>' +
      '<li>If the board fills up first, it is a draw.</li>' +
      '<li>Watch out: when the other player has three in a row, block the fourth space!</li>' +
      '<li><b>Hint</b> shows a good column. <b>Undo</b> takes your last disc back.</li>' +
      '</ul>',
    buttons: [{ label: 'Close', value: null, primary: true }],
  });
}

// ---- menu ----------------------------------------------------------------------

const MENU = [
  {
    key: 'drop',
    label: 'Dropping a disc',
    options: [
      ['one', 'One tap'],
      ['two', 'Tap twice'],
    ],
    note: 'Tap twice: the first tap shows where the disc will land, the second drops it. Good for small fingers.',
  },
  {
    key: 'anim',
    label: 'Falling discs',
    options: [
      ['steps', 'Step by step'],
      ['smooth', 'Slide'],
      ['off', 'Jump'],
    ],
    note: 'Step by step leaves the least ghosting on e-ink. Slide suits a laptop screen.',
  },
  {
    key: 'board',
    label: 'Board',
    options: [
      ['hatch', 'Hatched'],
      ['plain', 'Plain'],
    ],
  },
  {
    key: 'numbers',
    label: 'Column numbers',
    options: [
      [true, 'On'],
      [false, 'Off'],
    ],
  },
  {
    key: 'starts',
    label: 'Two players on this device: who goes first',
    local: true,
    options: [
      ['turns', 'Take turns'],
      ['black', 'Black always'],
    ],
  },
];

function menuHTML() {
  let html = '';
  if (session) {
    const d = online();
    html +=
      `<div class="setting"><span class="setting-label">Online · room ${net.room.code} · you are ${NAME[d.me]}</span>` +
      '<div class="seg"><button type="button" data-menu="leave">Leave room</button></div></div>';
  }
  const groups = MENU.filter((m) => !(session && m.local)).map((m) => {
    const buttons = m.options
      .map(([value, text]) => {
        const on = settings[m.key] === value;
        return `<button type="button" data-setting="${m.key}" data-value="${value}" aria-pressed="${on}"${on ? ' class="on"' : ''}>${text}</button>`;
      })
      .join('');
    const note = m.note ? `<span class="setting-note">${m.note}</span>` : '';
    return `<div class="setting"><span class="setting-label">${m.label}</span><div class="seg">${buttons}</div>${note}</div>`;
  });
  return (
    html +
    groups.join('') +
    '<div class="menu-actions">' +
    '<button type="button" data-menu="rules">How to play</button>' +
    '<button type="button" data-menu="flash">Clear ghosting</button>' +
    (session ? '' : '<button type="button" data-menu="reset">Reset scores</button>') +
    '</div>'
  );
}

function openMenu() {
  openModal({
    title: 'Menu',
    body: menuHTML(),
    buttons: [{ label: 'Close', value: null, primary: true }],
    onClick: (button) => {
      const item = button.dataset.menu;
      if (item === 'rules') {
        howToPlay();
        return;
      }
      if (item === 'flash') {
        closeModal(null);
        flashScreen();
        return;
      }
      if (item === 'leave') {
        closeModal(null);
        confirmLeave();
        return;
      }
      if (item === 'reset') {
        closeModal(null);
        confirmReset();
        return;
      }
      const key = button.dataset.setting;
      if (!key) return;
      const raw = button.dataset.value;
      settings[key] = raw === 'true' ? true : raw === 'false' ? false : raw;
      if (key === 'drop') selected = -1;
      save();
      render();
      $('#modal .modal-body').innerHTML = menuHTML();
    },
  });
}

async function confirmReset() {
  const ok = await openModal({
    title: 'Reset scores?',
    body: '<p>This clears the wins on this device and your results against every computer friend.</p>',
    buttons: [
      { label: 'Reset', value: true, primary: true },
      { label: 'Cancel', value: false },
    ],
  });
  if (!ok) return;
  score = { b: 0, w: 0, d: 0 };
  progress = {};
  scored = null;
  saveProgress();
  save();
  render();
}

// Briefly paint the screen black then white so the e-ink panel does a full
// refresh and drops ghost images.
function flashScreen() {
  const flash = $('#flash');
  flash.className = '';
  flash.hidden = false;
  setTimeout(() => {
    flash.className = 'white';
    setTimeout(() => {
      flash.hidden = true;
    }, 250);
  }, 250);
}

// ---- wiring ---------------------------------------------------------------------

function onControl(action) {
  if (isModalOpen()) return;
  switch (action) {
    case 'undo':
      if (session) act(match.askUndo);
      else undo();
      break;
    case 'hint':
      showHint();
      break;
    case 'resign':
      if (session) onlineResign();
      break;
    case 'new':
      if (session) onlineNew();
      else chooseNewGame();
      break;
    case 'menu':
      openMenu();
      break;
  }
}

function columnFromEvent(e) {
  const el = e.target.closest('[data-col]');
  return el ? Number(el.dataset.col) : -1;
}

function onKey(e) {
  if (e.key === 'Escape' && isModalOpen()) {
    closeModal(null);
    return;
  }
  if (isModalOpen()) return;
  const name = screenName();
  if (name === 'join') {
    if (/^\d$/.test(e.key)) pressKey(e.key);
    else if (e.key === 'Backspace') pressKey('del');
    else if (e.key === 'Enter') pressKey('join');
    else if (e.key === 'Escape') {
      screen = null;
      render();
    }
    return;
  }
  if (name === 'friends' && e.key === 'Escape') {
    screen = null;
    render();
    return;
  }
  if (name) return;
  // On a laptop: 1-7 picks a column, arrows move along, Enter or Down drops.
  if (/^[1-7]$/.test(e.key)) {
    tapColumn(Number(e.key) - 1);
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && canTap()) {
    e.preventDefault();
    const from = selected >= 0 ? selected : hover >= 0 ? hover : 3;
    let col = from;
    for (let k = 0; k < COLS; k++) {
      col = (col + (e.key === 'ArrowLeft' ? COLS - 1 : 1)) % COLS;
      if (game.canPlay(col)) break;
    }
    selected = col;
    render();
  } else if ((e.key === 'Enter' || e.key === 'ArrowDown' || e.key === ' ') && selected >= 0 && canTap()) {
    e.preventDefault();
    dropDisc(selected);
  }
}

function init() {
  buildKeypad();
  buildBoard();
  restore();

  $('#stage').addEventListener('click', (e) => {
    const col = columnFromEvent(e);
    if (col >= 0) tapColumn(col);
  });
  if (FINE_POINTER) {
    $('#stage').addEventListener('mousemove', (e) => {
      const col = columnFromEvent(e);
      if (col !== hover) {
        hover = col;
        renderBoard();
      }
    });
    $('#stage').addEventListener('mouseleave', () => {
      hover = -1;
      renderBoard();
    });
  }
  $('#controls').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) onControl(btn.dataset.action);
  });
  $('#info').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || isModalOpen()) return;
    if (btn.id === 'replay') replayLast();
    else if (btn.dataset.info) onInfoButton(btn.dataset.info);
  });
  for (const el of document.querySelectorAll('.screen')) {
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn || isModalOpen()) return;
      if (btn.dataset.key) pressKey(btn.dataset.key);
      else if (btn.dataset.pickColor) pickColor(btn.dataset.pickColor);
      else if (btn.dataset.level) startFriend(Number(btn.dataset.level));
      else if (btn.dataset.aiFirst) {
        aiFirst = btn.dataset.aiFirst;
        save();
        render();
      } else if (btn.dataset.aiColor) {
        aiColor = btn.dataset.aiColor;
        save();
        render();
      } else if (btn.dataset.go === 'back') {
        screen = null;
        render();
      } else if (btn.dataset.go === 'leave') leaveRoom();
    });
  }
  $('#modal').addEventListener('click', onModalClick);
  document.addEventListener('keydown', onKey);

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      stopAnim(true);
      layout();
    }, 120);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      save();
    } else if (session) {
      wake();
      requestWakeLock();
      render();
    }
  });
  window.addEventListener('pagehide', save);
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', wake);

  const join = (params.get('join') || '').replace(/\D/g, '').slice(0, 4);
  if (net.room) {
    if (join.length === 4 && join !== net.room.code && net.room.role === 'g') joinGame(join);
    else openRoom();
  } else if (join.length === 4) joinGame(join);
  layout();
  layout();
  if (!session) computerTurn();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
