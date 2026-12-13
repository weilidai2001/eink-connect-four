// Connect Four rules: seven columns of six spaces, a disc drops to the lowest empty space in its
// column, four in a row (across, up and down, or slanting) wins, and a full board is a draw.
//
// Columns are numbered 0-6 from the left and rows 0-5 from the bottom. A game is the list of
// columns in the order they were played; the first disc belongs to `first` ('b' black or 'w' white).

export const COLS = 7;
export const ROWS = 6;
export const other = (c) => (c === 'b' ? 'w' : 'b');

const DIRS = [
  [1, 0], // across
  [0, 1], // up and down
  [1, 1], // slanting up
  [1, -1], // slanting down
];

export class Game {
  constructor(first) {
    this.reset(first);
  }

  reset(first) {
    this.first = first === 'w' ? 'w' : 'b';
    this.grid = [];
    for (let c = 0; c < COLS; c++) this.grid.push([]);
    this.list = [];
    this.result = null;
  }

  get turn() {
    return this.list.length % 2 === 0 ? this.first : other(this.first);
  }

  // '' for an empty space (or one off the board), otherwise 'b' or 'w'.
  get(col, row) {
    const column = this.grid[col];
    return (column && column[row]) || '';
  }

  height(col) {
    return this.grid[col].length;
  }

  canPlay(col) {
    return !this.result && Number.isInteger(col) && col >= 0 && col < COLS && this.grid[col].length < ROWS;
  }

  // Columns that still have room, left to right; none once the game is over.
  moves() {
    const out = [];
    for (let c = 0; c < COLS; c++) if (this.canPlay(c)) out.push(c);
    return out;
  }

  // Drops a disc for the player to move. Returns { col, row, color, n } or null if not allowed.
  play(col) {
    if (!this.canPlay(col)) return null;
    const color = this.turn;
    const row = this.grid[col].length;
    this.grid[col].push(color);
    const move = { col, row, color, n: this.list.length };
    this.list.push(move);
    this.result = this.fourAt(col, row, color) || (this.list.length === COLS * ROWS ? { winner: null, reason: 'full' } : null);
    return move;
  }

  undo() {
    const m = this.list.pop();
    if (!m) return null;
    this.grid[m.col].pop();
    // Play stops at the first four in a row or a full board, so every earlier position was live.
    this.result = null;
    return m;
  }

  // Every run of four or more through (col, row): { winner, reason: 'four', cells, lines } or null.
  // `lines` holds each run's two end cells, for drawing a line through it.
  fourAt(col, row, color) {
    const cells = [];
    const lines = [];
    for (const [dc, dr] of DIRS) {
      const run = [[col, row]];
      for (const s of [1, -1]) {
        let c = col + dc * s;
        let r = row + dr * s;
        while (c >= 0 && c < COLS && r >= 0 && r < ROWS && this.grid[c][r] === color) {
          if (s > 0) run.push([c, r]);
          else run.unshift([c, r]);
          c += dc * s;
          r += dr * s;
        }
      }
      if (run.length >= 4) {
        lines.push([run[0], run[run.length - 1]]);
        for (const cell of run) if (!cells.some((x) => x[0] === cell[0] && x[1] === cell[1])) cells.push(cell);
      }
    }
    return lines.length ? { winner: color, reason: 'four', cells, lines } : null;
  }

  outcome() {
    return this.result;
  }

  history() {
    return this.list.slice();
  }

  columns() {
    return this.list.map((m) => m.col);
  }

  last() {
    return this.list.length ? this.list[this.list.length - 1] : null;
  }

  // Replays `cols` from an empty board. Stops at the first column that cannot be played.
  load(cols, first) {
    this.reset(first);
    for (const c of cols || []) if (!this.play(c)) break;
    return this;
  }
}
