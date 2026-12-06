// Quiz e Parole — Paroliere: pure logic (no DOM) shared by the view and the node tests.
// A 4x4 grid of letters, words are chains of adjacent cells (8 directions, no cell twice).
import { rng, hash } from './daily.js';

export const N = 4, CELLS = N * N, MIN_LEN = 3, MAX_LEN = 7;
export const PTS = { 3: 10, 4: 20, 5: 35, 6: 55, 7: 100 };
export const wordPts = (w) => PTS[Math.min(MAX_LEN, w.length)] || 0;

// Italian letter weights (per hundred), no Q/J/K/W/X/Y: they would make unfriendly grids
const FREQ = { a: 11, e: 11, i: 10, o: 9, n: 6, r: 6, l: 6, t: 6, s: 5, c: 4.5, d: 3.5, u: 3, p: 3, m: 3, v: 2.3, g: 2, h: 1, b: 1, f: 1, z: 1 };
const LETTERS = Object.keys(FREQ), WEIGHTS = LETTERS.map((l) => FREQ[l]);
const VOWELS = 'aeiou';
const pickLetter = (r) => { let x = r() * WEIGHTS.reduce((a, b) => a + b, 0); for (let i = 0; i < LETTERS.length; i++) { x -= WEIGHTS[i]; if (x <= 0) return LETTERS[i]; } return 'e'; };

// neighbours of every cell, precomputed
export const NEIGHBOURS = Array.from({ length: CELLS }, (_, i) => {
  const r = Math.floor(i / N), c = i % N, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < N && cc >= 0 && cc < N) out.push(rr * N + cc);
  }
  return out;
});
export const adjacent = (a, b) => NEIGHBOURS[a].includes(b);

// every prefix of every word, for pruning the search
export function buildPrefixes(words) {
  const p = new Set();
  for (const w of words) for (let k = 1; k < w.length; k++) p.add(w.slice(0, k));
  return p;
}

// all dictionary words (3..7 letters) that can be traced on the grid
export function solve(grid, wordSet, prefixes) {
  const found = new Map(); // word -> path
  const used = new Array(CELLS).fill(false);
  const dfs = (i, s, path) => {
    s += grid[i]; path.push(i); used[i] = true;
    if (s.length >= MIN_LEN && wordSet.has(s) && !found.has(s)) found.set(s, path.slice());
    if (s.length < MAX_LEN && prefixes.has(s)) for (const j of NEIGHBOURS[i]) if (!used[j]) dfs(j, s, path);
    used[i] = false; path.pop();
  };
  for (let i = 0; i < CELLS; i++) dfs(i, '', []);
  return found;
}

// one path (cell indexes) that spells `word` on the grid, or null
export function findPath(grid, word) {
  if (!word) return [];
  const used = new Array(CELLS).fill(false), path = [];
  const dfs = (i, k) => {
    if (grid[i] !== word[k]) return false;
    used[i] = true; path.push(i);
    if (k === word.length - 1) return true;
    for (const j of NEIGHBOURS[i]) if (!used[j] && dfs(j, k + 1)) return true;
    used[i] = false; path.pop(); return false;
  };
  for (let i = 0; i < CELLS; i++) { path.length = 0; used.fill(false); if (dfs(i, 0)) return path; }
  return null;
}

// a grid from a seed: random letters with a sane number of vowels, then rejected until it hides enough
// words (at least `minWords`, and at least one of six letters or more) — deterministic for a seed
export function makeGrid(seed, wordSet, prefixes, { minWords = 40 } = {}) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const r = rng(hash(`paroliere-${seed}-${attempt}`));
    const g = Array.from({ length: CELLS }, () => pickLetter(r));
    const v = g.filter((c) => VOWELS.includes(c)).length;
    if (v < 5 || v > 8) continue;
    const sol = solve(g, wordSet, prefixes);
    const longest = Math.max(0, ...[...sol.keys()].map((w) => w.length));
    if (sol.size >= minWords && longest >= 6) return { grid: g, solution: sol, attempt };
  }
  // very unlikely: fall back to the best of a few more tries without the length condition
  const r = rng(hash(`paroliere-${seed}-fb`));
  let best = null;
  for (let k = 0; k < 200; k++) { const g = Array.from({ length: CELLS }, () => pickLetter(r)); const sol = solve(g, wordSet, prefixes); if (!best || sol.size > best.solution.size) best = { grid: g, solution: sol, attempt: -1 }; }
  return best;
}
