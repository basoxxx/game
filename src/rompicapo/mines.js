// Rompicapo · Campo minato — pure logic: sizes, the no-guess generator, the constraint solver and the
// game engine (reveal, flag, chord). No DOM: also used by the node tests.
//
// No-guess = starting from the first opening, a player who only applies the two classic rules can always
// finish the board with certainty:
//   1. a number with exactly as many hidden neighbours as it still needs: they are all mines;
//      a number that already has all its mines: its other neighbours are safe;
//   2. subset rule: if the hidden neighbours of number A are all hidden neighbours of number B, the
//      cells of B outside A hold exactly (need_B - need_A) mines — all safe or all mines when that is 0
//      or equal to their count;
//   plus the global mine count at the end. The generator keeps rolling boards until the solver, which
//   knows nothing but those rules, clears the whole board.
import { mulberry32, hashStr } from './util.js';

export const SIZES = [
  { id: 'piccolo', name: 'Piccolo', cols: 9, rows: 9, mines: 10, reward: 20, color: '#2fd3a0' },
  { id: 'medio', name: 'Medio', cols: 16, rows: 16, mines: 40, reward: 45, color: '#ffb02e' },
  { id: 'grande', name: 'Grande', cols: 16, rows: 24, mines: 78, reward: 90, color: '#ff4d6d' },
];
export const SIZE = Object.fromEntries(SIZES.map((s) => [s.id, s]));

export function neighbours(cols, rows) {
  const out = new Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    const r = Math.floor(i / cols), c = i % cols, l = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { if (!dr && !dc) continue; const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) l.push(rr * cols + cc); }
    out[i] = l;
  }
  return out;
}
const NB_CACHE = new Map();
export const nbOf = (cols, rows) => { const k = `${cols}x${rows}`; let n = NB_CACHE.get(k); if (!n) NB_CACHE.set(k, (n = neighbours(cols, rows))); return n; };

export function countsOf(mines, cols, rows) {
  const nb = nbOf(cols, rows), num = new Uint8Array(cols * rows);
  for (let i = 0; i < num.length; i++) { if (mines[i]) continue; let n = 0; for (const j of nb[i]) n += mines[j]; num[i] = n; }
  return num;
}

// ------------------------------------------------------------------ the solver
// known: 0 hidden, 1 revealed, 2 deduced mine. One pass of both rules over the current frontier;
// returns the cells newly proven safe / mine (it does not reveal anything itself).
export function deduce(cols, rows, known, numAt, totalMines) {
  const nb = nbOf(cols, rows), safe = new Set(), mine = new Set();
  const cons = [];
  let hiddenCount = 0, minesKnown = 0;
  for (let i = 0; i < known.length; i++) { if (known[i] === 0) hiddenCount++; else if (known[i] === 2) minesKnown++; }
  for (let i = 0; i < known.length; i++) {
    if (known[i] !== 1) continue;
    const n = numAt(i); if (n < 0) continue;
    const cells = []; let m = 0;
    for (const j of nb[i]) { if (known[j] === 0) cells.push(j); else if (known[j] === 2) m++; }
    if (!cells.length) continue;
    const need = n - m;
    if (need === 0) { for (const j of cells) safe.add(j); continue; }
    if (need === cells.length) { for (const j of cells) mine.add(j); continue; }
    cons.push({ cells, need });
  }
  // subset rule between neighbouring constraints (those sharing a hidden cell)
  if (!safe.size && !mine.size && cons.length > 1) {
    const by = new Map();
    cons.forEach((c, k) => { for (const j of c.cells) { let l = by.get(j); if (!l) by.set(j, (l = [])); l.push(k); } });
    const seenPair = new Set();
    for (let a = 0; a < cons.length; a++) {
      const A = cons[a], near = new Set();
      for (const j of A.cells) for (const k of by.get(j)) if (k !== a) near.add(k);
      for (const b of near) {
        const key = a < b ? a * 65536 + b : b * 65536 + a; if (seenPair.has(key)) continue; seenPair.add(key);
        const B = cons[b];
        let small = A, big = B; if (A.cells.length > B.cells.length) { small = B; big = A; }
        if (!small.cells.every((j) => big.cells.includes(j))) continue;
        const diff = big.cells.filter((j) => !small.cells.includes(j)), dn = big.need - small.need;
        if (!diff.length) continue;
        if (dn === 0) for (const j of diff) safe.add(j);
        else if (dn === diff.length) for (const j of diff) mine.add(j);
      }
    }
  }
  // global count
  if (!safe.size && !mine.size && hiddenCount) {
    const left = totalMines - minesKnown;
    if (left === 0) { for (let i = 0; i < known.length; i++) if (known[i] === 0) safe.add(i); }
    else if (left === hiddenCount) { for (let i = 0; i < known.length; i++) if (known[i] === 0) mine.add(i); }
  }
  return { safe: [...safe], mine: [...mine] };
}

// full solve of a complete board from an opening cell: does the two-rule solver clear it?
export function solveBoard(mines, cols, rows, start, totalMines) {
  const nb = nbOf(cols, rows), num = countsOf(mines, cols, rows), known = new Uint8Array(cols * rows);
  const stack = [];
  const open = (i) => { stack.push(i); while (stack.length) { const k = stack.pop(); if (known[k] === 1) continue; known[k] = 1; if (num[k] === 0) for (const j of nb[k]) if (known[j] === 0) stack.push(j); } };
  open(start);
  const numAt = (i) => num[i];
  let steps = 0;
  for (;;) {
    const d = deduce(cols, rows, known, numAt, totalMines);
    if (!d.safe.length && !d.mine.length) break;
    for (const j of d.mine) if (known[j] === 0) known[j] = 2;
    for (const j of d.safe) if (known[j] === 0) open(j);
    steps++;
  }
  let hidden = 0; for (let i = 0; i < known.length; i++) if (known[i] === 0 || (known[i] === 2 && !mines[i])) hidden++;
  const wrong = known.some((k, i) => (k === 2 && !mines[i]) || (k === 1 && mines[i]));
  return { solved: hidden === 0 && !wrong, steps, wrong, known };
}

// ------------------------------------------------------------------ the generator
function placeMines(seed, attempt, cols, rows, count, safeSet) {
  const r = mulberry32(hashStr(`campo:${seed}:${attempt}`)), n = cols * rows, mines = new Uint8Array(n);
  const pool = []; for (let i = 0; i < n; i++) if (!safeSet.has(i)) pool.push(i);
  for (let k = 0; k < count; k++) { const j = k + Math.floor(r() * (pool.length - k)); const t = pool[j]; pool[j] = pool[k]; pool[k] = t; mines[pool[k]] = 1; }
  return mines;
}
// the first click and its eight neighbours never hold a mine (so the click opens an area)
export function safeZone(cols, rows, start) { return new Set([start, ...nbOf(cols, rows)[start]]); }
export function generate(sizeId, seed, start, maxAttempts = 20000) {
  const S = SIZE[sizeId], { cols, rows } = S, safe = safeZone(cols, rows, start);
  for (let a = 0; a < maxAttempts; a++) {
    const mines = placeMines(seed, a, cols, rows, S.mines, safe);
    if (solveBoard(mines, cols, rows, start, S.mines).solved) return { mines, attempts: a + 1, start };
  }
  throw new Error('Campo minato: nessuna scacchiera senza tentativi trovata');
}
// the daily board: same for everybody. The starting opening is part of the board (pre-opened for the
// player), chosen from the seed near the middle of the field.
export function dailyStart(sizeId, seed) {
  const { cols, rows } = SIZE[sizeId], r = mulberry32(hashStr(`campo-start:${seed}`));
  const c = Math.floor(cols * (0.3 + r() * 0.4)), rr = Math.floor(rows * (0.3 + r() * 0.4));
  return rr * cols + c;
}

// ------------------------------------------------------------------ the game engine
export class Mines {
  // opts: size id, seed, daily (bool). A daily board is generated at once and its opening revealed.
  constructor({ size = 'piccolo', seed = 1, daily = false } = {}) {
    const S = SIZE[size]; this.size = size; this.cols = S.cols; this.rows = S.rows; this.total = S.mines; this.seed = seed; this.daily = daily;
    const n = this.cols * this.rows; this.n = n;
    this.nb = nbOf(this.cols, this.rows);
    this.mines = null; this.num = null; this.revealed = new Uint8Array(n); this.flags = new Uint8Array(n);
    this.nRevealed = 0; this.nFlags = 0; this.state = 'ready'; // ready | playing | won | lost
    this.hit = -1; this.moves = 0; this.start = -1; this.attempts = 0;
    if (daily) { this.start = dailyStart(size, seed); this.build(this.start); this.state = 'playing'; this.openFrom(this.start); }
  }
  // a game in progress as plain strings, and back (the mines themselves are kept: no generation on resume)
  save() { const s = (a) => Array.from(a).join(''); return this.state === 'playing' ? { mines: s(this.mines), rev: s(this.revealed), flags: s(this.flags), start: this.start, moves: this.moves } : null; }
  static load(d) {
    const e = new Mines({ size: d.size, seed: d.seed }), a = (t) => { if (typeof t !== 'string' || t.length !== e.n) throw new Error('Campo minato: salvataggio non valido'); return Uint8Array.from(t, (c) => +c); };
    e.daily = d.kind === 'daily'; e.mines = a(d.mines); e.revealed = a(d.rev); e.flags = a(d.flags); e.num = countsOf(e.mines, e.cols, e.rows);
    const sum = (v) => v.reduce((x, y) => x + y, 0); e.nRevealed = sum(e.revealed); e.nFlags = sum(e.flags); e.start = d.start; e.moves = d.moves || 0; e.state = 'playing';
    return e;
  }
  build(start) { const g = generate(this.size, this.seed, start); this.mines = g.mines; this.attempts = g.attempts; this.num = countsOf(g.mines, this.cols, this.rows); }
  get left() { return this.total - this.nFlags; }
  // the player's visible number of a revealed cell (-1 for anything hidden)
  numAt(i) { return this.revealed[i] ? this.num[i] : -1; }
  openFrom(i) {
    const out = [], stack = [i];
    while (stack.length) {
      const k = stack.pop(); if (this.revealed[k] || this.flags[k]) continue;
      this.revealed[k] = 1; this.nRevealed++; out.push(k);
      if (this.num[k] === 0) for (const j of this.nb[k]) if (!this.revealed[j] && !this.flags[j]) stack.push(j);
    }
    return out;
  }
  // reveal a hidden cell. The very first reveal of a free game builds the board around it, so it is safe.
  reveal(i) {
    if (this.state === 'won' || this.state === 'lost' || this.flags[i] || this.revealed[i]) return { opened: [], hit: false };
    if (this.state === 'ready') { this.start = i; this.build(i); this.state = 'playing'; }
    this.moves++;
    if (this.mines[i]) return this.boom(i);
    const opened = this.openFrom(i); this.checkWin();
    return { opened, hit: false, first: this.moves === 1 };
  }
  boom(i) { this.state = 'lost'; this.hit = i; return { opened: [], hit: true, cell: i }; }
  flag(i) {
    if (this.state === 'won' || this.state === 'lost' || this.revealed[i]) return false;
    this.flags[i] ^= 1; this.nFlags += this.flags[i] ? 1 : -1; return true;
  }
  // chord: on a revealed number with exactly that many flags around it, reveal every other neighbour
  chord(i) {
    if (this.state !== 'playing' || !this.revealed[i] || !this.num[i]) return { opened: [], hit: false, ok: false };
    const nbs = this.nb[i]; let f = 0; for (const j of nbs) f += this.flags[j];
    if (f !== this.num[i]) return { opened: [], hit: false, ok: false };
    const opened = []; let hit = -1;
    this.moves++;
    for (const j of nbs) {
      if (this.flags[j] || this.revealed[j]) continue;
      if (this.mines[j]) { if (hit < 0) hit = j; continue; }
      opened.push(...this.openFrom(j));
    }
    if (hit >= 0) { this.boom(hit); return { opened, hit: true, cell: hit, ok: true }; }
    this.checkWin();
    return { opened, hit: false, ok: true };
  }
  checkWin() {
    if (this.nRevealed === this.n - this.total && this.state === 'playing') { this.state = 'won'; for (let i = 0; i < this.n; i++) if (this.mines[i] && !this.flags[i]) { this.flags[i] = 1; this.nFlags++; } }
  }
  // a certain move from what is on screen (flags are ignored: only the revealed numbers count)
  nextMoves(extra = null) {
    if (this.state !== 'playing') return { safe: [], mine: [] };
    const known = new Uint8Array(this.n);
    for (let i = 0; i < this.n; i++) known[i] = this.revealed[i] ? 1 : extra?.has(i) ? 2 : 0;
    return deduce(this.cols, this.rows, known, (i) => this.num[i], this.total);
  }
  // wrong flags (for the end-of-game display)
  wrongFlags() { const o = []; for (let i = 0; i < this.n; i++) if (this.flags[i] && this.mines && !this.mines[i]) o.push(i); return o; }
}
