// Rompicapo · Nonogrammi — pure logic: clues, the line solver, symmetries, the puzzle bank and a
// random generator. Every puzzle shipped or generated is checked by the line solver, which proves the
// solution is unique and reachable by pure logic (no guessing). No DOM: also used by the node tests.
import { mulberry32, hashStr } from './util.js';
import { MOTIFS } from './nonogram-art.js';

export const SIZES = [
  { id: 's5', n: 5, name: '5×5', reward: 12, color: '#2fd3a0' },
  { id: 's10', n: 10, name: '10×10', reward: 35, color: '#ffb02e' },
  { id: 's15', n: 15, name: '15×15', reward: 80, color: '#ff4d6d' },
];
export const SIZE = Object.fromEntries(SIZES.map((s) => [s.id, s]));

// grid: Uint8Array n*n of 0/1 (row-major)
export function lineClue(cells) { const out = []; let run = 0; for (const v of cells) { if (v) run++; else if (run) { out.push(run); run = 0; } } if (run) out.push(run); return out.length ? out : [0]; }
export function cluesOf(grid, n) {
  const rows = [], cols = [];
  for (let r = 0; r < n; r++) rows.push(lineClue(Array.from({ length: n }, (_, c) => grid[r * n + c])));
  for (let c = 0; c < n; c++) cols.push(lineClue(Array.from({ length: n }, (_, r) => grid[r * n + c])));
  return { rows, cols };
}

// Line solver: line has -1 unknown, 0 empty, 1 filled. Returns the line with everything that is forced
// in every placement of the clue, or null when no placement fits. Memoised DP over (cell, run) that
// carries two bitmasks (cells that can be filled / empty in some valid completion); n <= 30.
export function solveLine(clue, line) {
  const n = line.length, runs = clue[0] === 0 ? [] : clue, k = runs.length;
  const memo = new Map();
  const mask = (a, b) => (b > a ? (((1 << (b - a)) - 1) << a) : 0); // cells [a, b)
  const f = (i, j) => {
    const key = i * 64 + j; if (memo.has(key)) return memo.get(key);
    let res = null;
    if (j === k) {
      let ok = true; for (let c = i; c < n; c++) if (line[c] === 1) { ok = false; break; }
      res = ok ? { F: 0, E: mask(i, n) } : null;
    } else if (i < n) {
      let F = 0, E = 0, any = false;
      if (line[i] !== 1) { const s = f(i + 1, j); if (s) { any = true; F |= s.F; E |= s.E | (1 << i); } }
      const len = runs[j]; let fits = i + len <= n;
      for (let c = i; fits && c < i + len; c++) if (line[c] === 0) fits = false;
      if (fits && i + len < n && line[i + len] === 1) fits = false;
      if (fits) {
        const s = f(Math.min(n, i + len + 1), j + 1);
        if (s) { any = true; F |= s.F | mask(i, i + len); E |= s.E | (i + len < n ? 1 << (i + len) : 0); }
      }
      res = any ? { F, E } : null;
    }
    memo.set(key, res); return res;
  };
  const r = f(0, 0); if (!r) return null;
  const out = new Array(n);
  for (let c = 0; c < n; c++) { const cf = (r.F >> c) & 1, ce = (r.E >> c) & 1; out[c] = cf && !ce ? 1 : !cf && ce ? 0 : -1; }
  return out;
}

// Propagate rows and columns until nothing changes. grid: Int8Array of -1/0/1.
export function solveNono(rowClues, colClues, n) {
  const g = new Int8Array(n * n).fill(-1);
  let changed = true, passes = 0;
  while (changed) {
    changed = false; passes++;
    for (let r = 0; r < n; r++) {
      const line = Array.from({ length: n }, (_, c) => g[r * n + c]), o = solveLine(rowClues[r], line);
      if (!o) return { solved: false, contradiction: true, grid: g, passes };
      for (let c = 0; c < n; c++) if (o[c] !== line[c]) { g[r * n + c] = o[c]; changed = true; }
    }
    for (let c = 0; c < n; c++) {
      const line = Array.from({ length: n }, (_, r) => g[r * n + c]), o = solveLine(colClues[c], line);
      if (!o) return { solved: false, contradiction: true, grid: g, passes };
      for (let r = 0; r < n; r++) if (o[r] !== line[r]) { g[r * n + c] = o[r]; changed = true; }
    }
  }
  return { solved: g.every((v) => v !== -1), contradiction: false, grid: g, passes };
}
// the number of cells the line solver cannot decide (0 = solvable by pure logic)
export const unresolved = (grid, n) => { const { rows, cols } = cluesOf(grid, n); const r = solveNono(rows, cols, n); return r.contradiction ? n * n : r.grid.reduce((a, v) => a + (v === -1 ? 1 : 0), 0); };

// ------------------------------------------------------------------ puzzles
export const parseArt = (art) => Uint8Array.from(art.join('').split('').map((c) => (c === '#' ? 1 : 0)));
// the eight symmetries of the square: rotations and mirror images keep a puzzle line-solvable
export function transform(grid, n, t) {
  const out = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let rr = r, cc = c;
    if (t & 1) cc = n - 1 - cc;           // mirror
    if (t & 2) rr = n - 1 - rr;           // flip
    if (t & 4) { const x = rr; rr = cc; cc = x; } // transpose
    out[rr * n + cc] = grid[r * n + c];
  }
  return out;
}
export const levelCount = (sizeId) => MOTIFS[sizeId].length;
export function puzzleOf(sizeId, idx, t = 0) {
  const n = SIZE[sizeId].n, m = MOTIFS[sizeId][idx % MOTIFS[sizeId].length];
  const grid = transform(parseArt(m.art), n, t), { rows, cols } = cluesOf(grid, n);
  return { sizeId, n, grid, rows, cols, name: m.name, idx: idx % MOTIFS[sizeId].length, t };
}
// the daily puzzle: a motif and a symmetry picked from the seed (same for everybody)
export function dailyPuzzle(sizeId, seed) {
  const r = mulberry32(hashStr(`nono-daily:${seed}`)), cnt = MOTIFS[sizeId].length;
  return puzzleOf(sizeId, Math.floor(r() * cnt), Math.floor(r() * 8));
}
// a fresh puzzle from a seed: a random mirrored picture, kept only if the line solver clears it
export function randomPuzzle(sizeId, seed, maxTries = 4000) {
  const n = SIZE[sizeId].n, r = mulberry32(hashStr(`nono-rnd:${seed}`));
  for (let a = 0; a < maxTries; a++) {
    const dens = 0.5 + r() * 0.12, g = new Uint8Array(n * n), half = Math.ceil(n / 2);
    for (let y = 0; y < n; y++) for (let x = 0; x < half; x++) { const v = r() < dens ? 1 : 0; g[y * n + x] = v; g[y * n + (n - 1 - x)] = r() < 0.8 ? v : (r() < dens ? 1 : 0); }
    const cl = cluesOf(g, n); if ([...cl.rows, ...cl.cols].some((c) => c[0] === 0)) continue; // no empty line: boring
    if (unresolved(g, n) === 0) return { sizeId, n, grid: g, rows: cl.rows, cols: cl.cols, name: 'Disegno a sorpresa', idx: -1, t: 0, tries: a + 1 };
  }
  throw new Error('Nonogrammi: nessun puzzle casuale risolvibile trovato');
}
// does the player's board (1 = filled, anything else not) match every clue?
export function satisfies(cur, n, rows, cols) {
  const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let r = 0; r < n; r++) if (!eq(lineClue(Array.from({ length: n }, (_, c) => (cur[r * n + c] === 1 ? 1 : 0))), rows[r])) return false;
  for (let c = 0; c < n; c++) if (!eq(lineClue(Array.from({ length: n }, (_, r) => (cur[r * n + c] === 1 ? 1 : 0))), cols[c])) return false;
  return true;
}
// is one line of the player's board already matching its clue (for dimming the numbers)
export const lineDone = (cells, clue) => { const a = lineClue(cells.map((v) => (v === 1 ? 1 : 0))); return a.length === clue.length && a.every((v, i) => v === clue[i]); };
// The next step for a hint: a wrongly filled cell to clear, else a filled cell that one row or column proves
// from what is already certain on the board. cur: 1 = filled, 2 = X, 0 = empty. Returns { i, wrong, line } where
// line is { row } or { col } (null when no single line proves anything yet), or null on a finished board.
export function nextHint(cur, puz) {
  const { n, grid, rows, cols } = puz;
  for (let i = 0; i < n * n; i++) if (cur[i] === 1 && !grid[i]) return { i, wrong: true, line: null };
  // an X on a cell that must be filled counts as unknown
  const at = (i) => (cur[i] === 1 ? 1 : cur[i] === 2 && !grid[i] ? 0 : -1);
  let best = null;
  for (let k = 0; k < 2 * n; k++) {
    const row = k < n, idx = Array.from({ length: n }, (_, j) => (row ? k * n + j : j * n + (k - n)));
    const o = solveLine(row ? rows[k] : cols[k - n], idx.map(at)); if (!o) continue;
    const got = idx.filter((i, j) => o[j] === 1 && cur[i] !== 1);
    if (got.length && (!best || got.length > best.got.length)) best = { got, line: row ? { row: k } : { col: k - n } };
  }
  if (best) return { i: best.got[0], wrong: false, line: best.line };
  // nothing filled is proved without the X marks: go by the empties the logic finds first
  const g = new Int8Array(n * n); for (let i = 0; i < n * n; i++) g[i] = at(i);
  for (let pass = 0; pass < 2 * n; pass++) for (let k = 0; k < 2 * n; k++) {
    const row = k < n, idx = Array.from({ length: n }, (_, j) => (row ? k * n + j : j * n + (k - n)));
    const o = solveLine(row ? rows[k] : cols[k - n], idx.map((i) => g[i])); if (!o) continue;
    for (let j = 0; j < n; j++) { if (o[j] === 1 && cur[idx[j]] !== 1) return { i: idx[j], wrong: false, line: row ? { row: k } : { col: k - n } }; if (o[j] !== -1) g[idx[j]] = o[j]; }
  }
  const i = grid.findIndex((v, k) => v && cur[k] !== 1);
  return i < 0 ? null : { i, wrong: false, line: null };
}
