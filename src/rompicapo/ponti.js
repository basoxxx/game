// Rompicapo · Ponti (Hashiwokakero) — pure logic: sizes, the generator (every puzzle has exactly ONE solution,
// checked by a complete solver), the solver with constraint propagation, and the game engine (cycle a bridge,
// errors, hints, win check). No DOM: also used by the node tests.
//
// Rules: islands carry a number; join islands that face each other in a row or column with one or two bridges.
// Bridges never cross an island or another bridge, every island ends up with as many bridges as its number,
// and all the islands form a single connected group.
import { mulberry32, hashStr } from './util.js';

export const SIZES = [
  { id: 'facile', name: 'Facile', cols: 7, rows: 7, islands: 10, reward: 20, color: '#2fd3a0', ext: 0.25, dbl: 0.3 },
  { id: 'medio', name: 'Medio', cols: 10, rows: 10, islands: 20, reward: 45, color: '#ffb02e', ext: 0.3, dbl: 0.35 },
  { id: 'difficile', name: 'Difficile', cols: 13, rows: 13, islands: 36, reward: 90, color: '#ff4d6d', ext: 0.3, dbl: 0.4 },
];
export const SIZE = Object.fromEntries(SIZES.map((s) => [s.id, s]));
const DIRS = [[0, 1], [1, 0]]; // right, down: every edge is stored once

// ------------------------------------------------------------------ geometry: islands -> candidate bridges
// An edge joins two islands that see each other (nothing in between) in a row or a column.
export function buildEdges(cols, rows, islands) {
  const at = new Map(islands.map((s, i) => [s.r * cols + s.c, i]));
  const edges = [];
  for (let i = 0; i < islands.length; i++) {
    const { r, c } = islands[i];
    for (let k = 0; k < 2; k++) {
      const [dr, dc] = DIRS[k], cells = [];
      let rr = r + dr, cc = c + dc;
      while (rr < rows && cc < cols) {
        const j = at.get(rr * cols + cc);
        if (j !== undefined) { if (cells.length) edges.push({ a: i, b: j, horiz: k === 0, cells, cross: [] }); break; }
        cells.push(rr * cols + cc); rr += dr; cc += dc;
      }
    }
  }
  // two edges cross when a horizontal and a vertical one share a cell
  const owner = new Map();
  edges.forEach((e, ei) => { if (e.horiz) for (const x of e.cells) owner.set(x, ei); });
  edges.forEach((e, ei) => { if (!e.horiz) for (const x of e.cells) { const o = owner.get(x); if (o !== undefined) { e.cross.push(o); edges[o].cross.push(ei); } } });
  return edges;
}

// ------------------------------------------------------------------ the solver
// Domains are bitmasks over the number of bridges {0,1,2}. Propagation: every island's sum, crossings, and
// connectivity of what can still be built. Counts solutions up to `limit` (connectivity checked at the leaves).
export function solve(cols, rows, islands, edges = buildEdges(cols, rows, islands), limit = 2) {
  const nE = edges.length, nI = islands.length, inc = islands.map(() => []);
  edges.forEach((e, ei) => { inc[e.a].push(ei); inc[e.b].push(ei); });
  const lo = (d) => (d & 1 ? 0 : d & 2 ? 1 : 2), hi = (d) => (d & 4 ? 2 : d & 2 ? 1 : 0);
  const sols = []; let guesses = 0, nodes = 0;
  const connected = (dom, strict) => {
    const par = Array.from({ length: nI }, (_, i) => i), f = (x) => (par[x] === x ? x : (par[x] = f(par[x])));
    for (let ei = 0; ei < nE; ei++) if (strict ? dom[ei] === 1 << 1 || dom[ei] === 1 << 2 : hi(dom[ei]) > 0) par[f(edges[ei].a)] = f(edges[ei].b);
    const r = f(0); for (let i = 1; i < nI; i++) if (f(i) !== r) return false;
    return true;
  };
  function propagate(dom) {
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < nI; i++) {
        let smin = 0, smax = 0; for (const ei of inc[i]) { smin += lo(dom[ei]); smax += hi(dom[ei]); }
        const n = islands[i].n; if (smin > n || smax < n) return false;
        for (const ei of inc[i]) {
          const d = dom[ei], l = lo(d), h = hi(d), omin = smin - l, omax = smax - h;
          const nl = Math.max(l, n - omax), nh = Math.min(h, n - omin);
          if (nl > nh) return false;
          if (nl !== l || nh !== h) { let m = 0; for (let v = nl; v <= nh; v++) if (d & (1 << v)) m |= 1 << v; if (!m) return false; dom[ei] = m; again = true; smin += lo(m) - l; smax += hi(m) - h; }
        }
      }
      for (let ei = 0; ei < nE; ei++) {
        if (lo(dom[ei]) > 0) for (const x of edges[ei].cross) { if (dom[x] !== 1) { if (!(dom[x] & 1)) return false; dom[x] = 1; again = true; } }
      }
    }
    return connected(dom, false);
  }
  function dfs(dom) {
    if (sols.length >= limit) return;
    nodes++;
    if (!propagate(dom)) return;
    let pick = -1, best = 9;
    for (let ei = 0; ei < nE; ei++) { const d = dom[ei]; if (d === 1 || d === 2 || d === 4) continue; const sz = (d & 1) + ((d >> 1) & 1) + ((d >> 2) & 1); const cc = edges[ei].cross.length; const score = sz * 100 - cc; if (pick < 0 || score < best) { pick = ei; best = score; } }
    if (pick < 0) { if (connected(dom, true)) sols.push(Uint8Array.from(dom, (d) => (d === 1 ? 0 : d === 2 ? 1 : 2))); return; }
    guesses++;
    // try the higher counts first: they tie islands together sooner
    for (const v of [2, 1, 0]) { if (!(dom[pick] & (1 << v))) continue; const nd = dom.slice(); nd[pick] = 1 << v; dfs(nd); if (sols.length >= limit) return; }
  }
  dfs(Uint8Array.from({ length: nE }, () => 7));
  return { count: sols.length, solution: sols[0] || null, solutions: sols, guesses, nodes, edges };
}
// Does plain propagation (no guessing) settle the whole puzzle? (the "easy" notion of difficulty)
export function propagationOnly(cols, rows, islands) { const r = solve(cols, rows, islands, undefined, 1); return r.count === 1 && r.guesses === 0; }

// ------------------------------------------------------------------ the generator
// Grow a random connected tree of islands (each new one reached by a bridge), add extra bridges that close loops,
// double some bridges, read the island numbers off the picture, and keep the puzzle only if the solver finds
// exactly one solution. Deterministic from the seed.
function grow(S, rnd) {
  const { cols, rows } = S, occ = new Int16Array(cols * rows).fill(-1), isl = [], hasBr = new Uint8Array(cols * rows); // occ: island index; hasBr: bridge cell
  const free = (r, c) => r >= 0 && r < rows && c >= 0 && c < cols && occ[r * cols + c] < 0 && !hasBr[r * cols + c];
  const put = (r, c) => { occ[r * cols + c] = isl.length; isl.push({ r, c, n: 0 }); };
  put(Math.floor(rnd() * rows), Math.floor(rnd() * cols));
  const bridges = []; // { a, b, w, cells }
  const link = (a, b, w, cells) => { bridges.push({ a, b, w, cells }); for (const x of cells) hasBr[x] = 1; };
  const alone = (r, c) => { for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && occ[rr * cols + cc] >= 0) return false; } return true; };
  for (let tries = 0; isl.length < S.islands && tries < 900; tries++) {
    const a = Math.floor(rnd() * isl.length), A = isl[a], k = Math.floor(rnd() * 4), dr = [0, 0, 1, -1][k], dc = [1, -1, 0, 0][k];
    const max = Math.max(2, Math.min(cols, rows) - 3), L = 2 + Math.floor(rnd() * (max - 1));
    let ok = true; const cells = [];
    for (let s = 1; s <= L && ok; s++) { const r = A.r + dr * s, c = A.c + dc * s; if (!free(r, c)) ok = false; else if (s < L) cells.push(r * cols + c); }
    if (!ok) continue;
    const r = A.r + dr * L, c = A.c + dc * L;
    if (!alone(r, c)) continue;
    // the new island must not sit right next to the bridges' cells in a way that makes a 1-cell sliver with another island: fine, allowed
    const w = rnd() < S.dbl ? 2 : 1;
    put(r, c); link(a, isl.length - 1, w, cells);
  }
  // extra bridges between islands that already face each other (closes loops)
  const E = buildEdges(cols, rows, isl), used = new Set(bridges.map((b) => `${Math.min(b.a, b.b)}-${Math.max(b.a, b.b)}`));
  for (const e of E) {
    const key = `${Math.min(e.a, e.b)}-${Math.max(e.a, e.b)}`;
    if (used.has(key) || rnd() > S.ext * 2) continue;
    if (e.cells.some((x) => hasBr[x])) continue;
    link(e.a, e.b, rnd() < S.dbl ? 2 : 1, e.cells); used.add(key);
  }
  for (const b of bridges) { isl[b.a].n += b.w; isl[b.b].n += b.w; }
  return isl;
}
export function generate(sizeId, seed) {
  const S = SIZE[sizeId] || SIZES[0], rnd = mulberry32((seed ^ hashStr('ponti:' + S.id)) >>> 0);
  let best = null;
  for (let attempt = 0; attempt < 4000; attempt++) {
    const isl = grow(S, rnd);
    if (isl.length < Math.max(5, Math.floor(S.islands * 0.85))) continue;
    if (isl.some((s) => s.n < 1 || s.n > 8)) continue;
    const edges = buildEdges(S.cols, S.rows, isl), r = solve(S.cols, S.rows, isl, edges, 2);
    if (r.count !== 1) continue;
    // a sensible difficulty ladder: the easy boards fall to propagation alone, the hardest need some search
    if (S.id === 'facile' && r.guesses > 0) { best = best || { isl, edges, r, S }; continue; }
    if (S.id === 'difficile' && r.guesses === 0 && attempt < 40) { best = best || { isl, edges, r, S }; continue; }
    best = { isl, edges, r, S }; break;
  }
  if (!best) throw new Error('ponti: no unique puzzle found');
  const { isl, edges, r } = best;
  return { size: S.id, cols: S.cols, rows: S.rows, islands: isl, edges, sol: Array.from(r.solution), guesses: r.guesses, seed };
}
export const countSolutions = (p) => solve(p.cols, p.rows, p.islands, p.edges, 3).count;

// ------------------------------------------------------------------ the game engine
export class Ponti {
  constructor({ size = 'facile', seed = 1 } = {}) {
    this.P = generate(size, seed); this.S = SIZE[this.P.size];
    this.cols = this.P.cols; this.rows = this.P.rows; this.isl = this.P.islands; this.edges = this.P.edges;
    this.v = new Uint8Array(this.edges.length); this.hist = []; this.moves = 0;
    this.inc = this.isl.map(() => []); this.edges.forEach((e, ei) => { this.inc[e.a].push(ei); this.inc[e.b].push(ei); });
    this.pair = new Map(); this.edges.forEach((e, ei) => { this.pair.set(`${e.a}-${e.b}`, ei); this.pair.set(`${e.b}-${e.a}`, ei); });
  }
  edgeOf(a, b) { return this.pair.get(`${a}-${b}`) ?? -1; }
  degree(i) { let s = 0; for (const ei of this.inc[i]) s += this.v[ei]; return s; }
  state(i) { const d = this.degree(i), n = this.isl[i].n; return d === n ? 'ok' : d > n ? 'over' : 'part'; }
  blocked(ei) { return this.edges[ei].cross.some((x) => this.v[x] > 0); }
  // 0 -> 1 -> 2 -> 0. Returns { ok, v } or { ok:false, why }
  cycle(ei, record = true) {
    const cur = this.v[ei], nx = (cur + 1) % 3;
    if (cur === 0 && this.blocked(ei)) return { ok: false, why: 'cross' };
    if (record) this.hist.push([ei, cur]);
    this.v[ei] = nx; this.moves++;
    return { ok: true, v: nx };
  }
  set(ei, val) { if (val > 0 && this.blocked(ei)) return false; this.hist.push([ei, this.v[ei]]); this.v[ei] = val; this.moves++; return true; }
  // one step back: a bridge, or the whole map when the last step emptied it
  undo() { const h = this.hist.pop(); if (!h) return null; if (h[0] < 0) { this.v.set(h[1]); return -1; } this.v[h[0]] = h[1]; return h[0]; }
  reset() { this.hist.push([-1, this.v.slice()]); this.v.fill(0); }
  // the game in progress as plain data (the map itself comes back from its seed)
  save() { return { v: Array.from(this.v).join(''), isl: this.isl.length }; }
  load(d) { if (d.v?.length !== this.v.length || d.isl !== this.isl.length) return false; for (let i = 0; i < d.v.length; i++) this.v[i] = Math.min(2, +d.v[i] || 0); return true; }
  // the neighbour of island `i` in a direction (-1 when nothing can be reached that way)
  toward(i, dx, dy) {
    const a = this.isl[i];
    for (const ei of this.inc[i]) { const e = this.edges[ei], j = e.a === i ? e.b : e.a, b = this.isl[j]; if (Math.sign(b.c - a.c) === dx && Math.sign(b.r - a.r) === dy) return j; }
    return -1;
  }
  connected() {
    const par = this.isl.map((_, i) => i), f = (x) => (par[x] === x ? x : (par[x] = f(par[x])));
    this.edges.forEach((e, ei) => { if (this.v[ei] > 0) par[f(e.a)] = f(e.b); });
    const r = f(0); return this.isl.every((_, i) => f(i) === r);
  }
  get complete() { return this.isl.every((_, i) => this.degree(i) === this.isl[i].n); }
  get solved() { return this.complete && this.connected(); }
  get nDone() { let n = 0; for (let i = 0; i < this.isl.length; i++) if (this.degree(i) === this.isl[i].n) n++; return n; }
  // bridges that are not part of the (unique) solution, or that carry more than the solution does
  wrong() { const out = []; this.v.forEach((x, ei) => { if (x > this.P.sol[ei]) out.push(ei); }); return out; }
  // a hint: a wrong bridge to take away, or the next bridge that logic proves (else any missing one)
  hint() {
    const w = this.wrong();
    if (w.length) return { kind: 'wrong', edge: w[0], text: 'Questo ponte non c’è nella soluzione: toglilo.' };
    const missing = []; this.P.sol.forEach((x, ei) => { if (x > this.v[ei]) missing.push(ei); });
    if (!missing.length) return null;
    // which missing bridge does propagation prove from what is built (treated as a lower bound)?
    const forced = this.forced();
    const ei = forced.find((e) => missing.includes(e)) ?? missing[0];
    const e = this.edges[ei], a = this.isl[e.a], b = this.isl[e.b];
    const why = forced.includes(ei) ? `Guarda l’isola ${a.n} in riga ${a.r + 1}, colonna ${a.c + 1}: qui un ponte è obbligato.` : 'Prova a collegare queste due isole.';
    return { kind: 'add', edge: ei, text: why };
  }
  // edges whose value is forced above the player's current count by pure propagation from the empty board
  // plus the bridges already built (as lower bounds)
  forced() {
    const nE = this.edges.length, dom = Uint8Array.from(this.v, (x) => (x === 0 ? 7 : x === 1 ? 6 : 4));
    const lo = (d) => (d & 1 ? 0 : d & 2 ? 1 : 2), hi = (d) => (d & 4 ? 2 : d & 2 ? 1 : 0);
    for (let again = true, g = 0; again && g < 60; g++) {
      again = false;
      for (let i = 0; i < this.isl.length; i++) {
        let smin = 0, smax = 0; for (const ei of this.inc[i]) { smin += lo(dom[ei]); smax += hi(dom[ei]); }
        const n = this.isl[i].n;
        for (const ei of this.inc[i]) {
          const d = dom[ei], l = lo(d), h = hi(d), nl = Math.max(l, n - (smax - h)), nh = Math.min(h, n - (smin - l));
          if (nl > nh) return [];
          if (nl !== l || nh !== h) { let m = 0; for (let v = nl; v <= nh; v++) if (d & (1 << v)) m |= 1 << v; if (!m) return []; dom[ei] = m; again = true; smin += lo(m) - l; smax += hi(m) - h; }
        }
      }
      for (let ei = 0; ei < nE; ei++) if (lo(dom[ei]) > 0) for (const x of this.edges[ei].cross) if (dom[x] !== 1 && (dom[x] & 1)) { dom[x] = 1; again = true; }
    }
    const out = []; for (let ei = 0; ei < nE; ei++) if (lo(dom[ei]) > this.v[ei]) out.push(ei);
    return out;
  }
  // test helper: build the whole solution
  fill() { this.P.sol.forEach((x, ei) => { this.v[ei] = x; }); }
}
