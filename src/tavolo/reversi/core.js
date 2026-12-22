// Tavolo Baso · Reversi (Othello) — 8x8, discs flip when flanked; a player with no move passes, the game ends
// when neither can move. Player 1 = Nero (moves first), 2 = Bianco. Cell index = y*8 + x, y = 0 is the top row.
// Pure rules + a negamax alpha-beta engine (mobility, corners, X/C squares, edge stability, frontier,
// exact endgame solving, transposition table, iterative deepening) with five levels.
export const N = 8;
export const sqName = (i) => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
export const nameSq = (n) => 'abcdefgh'.indexOf(n[0]) + (+n[1] - 1) * 8;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
// RAYS[sq][d] = squares along direction d (excluding sq)
const RAYS = Array.from({ length: 64 }, (_, i) => DIRS.map(([dx, dy]) => { const r = []; let x = (i & 7) + dx, y = (i >> 3) + dy; while (x >= 0 && x < 8 && y >= 0 && y < 8) { r.push(y * 8 + x); x += dx; y += dy; } return r; }));

export function newReversi() {
  const b = new Int8Array(64);
  b[nameSq('d4')] = 2; b[nameSq('e5')] = 2; b[nameSq('e4')] = 1; b[nameSq('d5')] = 1;
  return { b, turn: 1, moves: [], hist: [], passes: [] };
}
export const cloneReversi = (s) => ({ b: s.b.slice(), turn: s.turn, moves: s.moves.slice(), hist: [], passes: s.passes.slice() });
// discs flipped by player p playing sq (empty array = illegal)
export function flipsAt(b, sq, p) {
  if (b[sq]) return [];
  const out = [], q = 3 - p, rays = RAYS[sq];
  for (let d = 0; d < 8; d++) {
    const r = rays[d]; let k = 0;
    while (k < r.length && b[r[k]] === q) k++;
    if (k && k < r.length && b[r[k]] === p) for (let j = 0; j < k; j++) out.push(r[j]);
  }
  return out;
}
export function legalMoves(s, p = s.turn) { const out = []; for (let i = 0; i < 64; i++) if (!s.b[i] && flipsAt(s.b, i, p).length) out.push(i); return out; }
const hasMove = (b, p) => { for (let i = 0; i < 64; i++) if (!b[i] && flipsAt(b, i, p).length) return true; return false; };
export function count(s) { let a = 0, c = 0; for (let i = 0; i < 64; i++) { if (s.b[i] === 1) a++; else if (s.b[i] === 2) c++; } return [a, c]; }
// play sq for the side to move. Returns { flips, pass } (pass = the player who then has to pass, or 0), or null if illegal
export function play(s, sq) {
  const p = s.turn, fl = flipsAt(s.b, sq, p);
  if (!fl.length) return null;
  s.b[sq] = p; for (const f of fl) s.b[f] = p;
  s.moves.push(sq); s.hist.push({ sq, fl, p, passes: s.passes.length });
  let pass = 0;
  if (hasMove(s.b, 3 - p)) s.turn = 3 - p;
  else if (hasMove(s.b, p)) { pass = 3 - p; s.passes.push(s.moves.length); s.turn = p; }
  else s.turn = 3 - p; // game over
  return { flips: fl, pass };
}
export function undo(s) {
  const h = s.hist.pop(); if (!h) return false;
  s.b[h.sq] = 0; for (const f of h.fl) s.b[f] = 3 - h.p;
  s.moves.pop(); s.passes.length = h.passes; s.turn = h.p; return true;
}
export function status(s) {
  if (hasMove(s.b, s.turn) || hasMove(s.b, 3 - s.turn)) return { over: false };
  const [a, c] = count(s);
  return { over: true, winner: a > c ? 1 : c > a ? 2 : 0, score: [a, c] };
}
export function replay(moves) { const s = newReversi(); for (const m of moves) if (!play(s, m)) return null; return s; }
// Othello perft: leaf nodes after n plies (a forced pass is not a ply)
export function perft(s, n) {
  if (!n) return 1;
  let t = 0;
  for (const m of legalMoves(s)) { play(s, m); t += perft(s, n - 1); undo(s); }
  return t;
}

// ───────── evaluation
// positional weights: corners great, X squares (diagonal to corners) and C squares bad until the corner is taken
const W = [
  100, -25, 10, 5, 5, 10, -25, 100,
  -25, -45, 1, 1, 1, 1, -45, -25,
  10, 1, 3, 2, 2, 3, 1, 10,
  5, 1, 2, 1, 1, 2, 1, 5,
  5, 1, 2, 1, 1, 2, 1, 5,
  10, 1, 3, 2, 2, 3, 1, 10,
  -25, -45, 1, 1, 1, 1, -45, -25,
  100, -25, 10, 5, 5, 10, -25, 100,
];
const CORNERS = [0, 7, 56, 63];
const XSQ = { 0: 9, 7: 14, 56: 49, 63: 54 };
const EDGES = [[0, 1, 2, 3, 4, 5, 6, 7], [7, 15, 23, 31, 39, 47, 55, 63], [63, 62, 61, 60, 59, 58, 57, 56], [56, 48, 40, 32, 24, 16, 8, 0]];
// discs that can never be flipped along the edges: runs anchored on an owned corner (both ways round)
function stableCount(b, me) {
  let mine = 0, theirs = 0;
  const seen = new Set();
  for (const e of EDGES) {
    for (const line of [e, e.slice().reverse()]) {
      const c = b[line[0]]; if (!c) continue;
      for (const sq of line) { if (b[sq] !== c) break; if (!seen.has(sq)) { seen.add(sq); if (c === me) mine++; else theirs++; } }
    }
  }
  return mine - theirs;
}
function countMoves(b, p) { let n = 0; for (let i = 0; i < 64; i++) if (!b[i] && flipsAt(b, i, p).length) n++; return n; }
function frontier(b, p) {
  let n = 0;
  for (let i = 0; i < 64; i++) {
    if (b[i] !== p) continue;
    const r = RAYS[i]; for (let d = 0; d < 8; d++) if (r[d].length && !b[r[d][0]]) { n++; break; }
  }
  return n;
}
// score for player `me` (positive = good), `empties` known by the caller
export function evalReversi(b, me, empties) {
  const op = 3 - me;
  let pos = 0, mc = 0, oc = 0;
  for (let i = 0; i < 64; i++) { const v = b[i]; if (v === me) { pos += W[i]; mc++; } else if (v === op) { pos -= W[i]; oc++; } }
  // an X square next to an owned corner is no longer a weakness
  for (const c of CORNERS) if (b[c]) { const x = XSQ[c]; if (b[x] === me) pos += 45 + 1; else if (b[x] === op) pos -= 45 + 1; }
  const mm = countMoves(b, me), om = countMoves(b, op);
  const mob = mm + om ? (100 * (mm - om)) / (mm + om + 2) : 0;
  let cor = 0; for (const c of CORNERS) cor += b[c] === me ? 1 : b[c] === op ? -1 : 0;
  const st = stableCount(b, me);
  const fr = frontier(b, op) - frontier(b, me);
  const phase = empties / 60; // 1 at the start .. 0 at the end
  const disc = mc + oc ? (100 * (mc - oc)) / (mc + oc) : 0;
  return pos * (0.5 + phase * 0.5) + mob * (1.2 + phase * 0.6) + cor * 85 + st * 22 + fr * 3.2 * phase + disc * (1 - phase) * 1.4;
}

export const REVERSI_LEVELS = [
  { id: 0, name: 'Facile', depth: 1, noise: 120, endgame: 0, careless: 0.25 },
  { id: 1, name: 'Medio', depth: 3, noise: 25, endgame: 6 },
  { id: 2, name: 'Difficile', depth: 5, noise: 0, endgame: 9, ms: 1500 },
  { id: 3, name: 'Esperto', depth: 12, noise: 0, endgame: 13, ms: 2400 },
];
const WIN = 1e6;
// returns { sq, score, depth }
export function searchReversi(s0, { depth = 5, ms = 1e9, noise = 0, endgame = 0, rnd = Math.random } = {}) {
  const s = { b: s0.b.slice(), turn: s0.turn }, me = s.turn, deadline = Date.now() + ms, tt = new Map();
  let stop = false, nodes = 0;
  const empt = () => { let e = 0; for (let i = 0; i < 64; i++) if (!s.b[i]) e++; return e; };
  const gen = (p) => {
    const out = [];
    for (let i = 0; i < 64; i++) if (!s.b[i]) { const f = flipsAt(s.b, i, p); if (f.length) out.push({ sq: i, f }); }
    return out;
  };
  // move ordering: corners first, X/C squares last, then fewer flips
  const order = (list) => { for (const m of list) m.o = W[m.sq] * 4 - m.f.length; return list.sort((a, b) => b.o - a.o); };
  const key = (p) => { let h1 = p, h2 = 7; for (let i = 0; i < 64; i++) { const v = s.b[i] + 1; h1 = Math.imul(h1 ^ v, 16777619) >>> 0; h2 = (Math.imul(h2, 31) + v * 40503 + i) >>> 0; } return (h1 & 0x1fffff) * 4294967296 + h2; };
  // returns score for player p to move (negamax). exact = solve to the end with disc difference
  const neg = (p, d, a, b, exact, passed) => {
    if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    let list = gen(p);
    if (!list.length) {
      if (passed) { let m = 0, o = 0; for (let i = 0; i < 64; i++) { if (s.b[i] === p) m++; else if (s.b[i] === 3 - p) o++; } const diff = m - o; return diff > 0 ? WIN + diff : diff < 0 ? -WIN + diff : 0; }
      return -neg(3 - p, d, -b, -a, exact, true);
    }
    if (!exact && d <= 0) return evalReversi(s.b, p, empt());
    const k = d >= 2 || exact ? key(p) : null;
    if (k != null) { const e = tt.get(k); if (e && e.d >= (exact ? 99 : d) && e.x === exact) { if (e.f === 0) return e.v; if (e.f === 1 && e.v >= b) return e.v; if (e.f === 2 && e.v <= a) return e.v; } }
    order(list);
    if (k != null) { const e = tt.get(k); if (e?.bm != null) { const i = list.findIndex((m) => m.sq === e.bm); if (i > 0) list.unshift(list.splice(i, 1)[0]); } }
    const a0 = a; let best = -Infinity, bm = null;
    for (const m of list) {
      s.b[m.sq] = p; for (const f of m.f) s.b[f] = p;
      const v = -neg(3 - p, d - 1, -b, -a, exact, false);
      s.b[m.sq] = 0; for (const f of m.f) s.b[f] = 3 - p;
      if (stop) return 0;
      if (v > best) { best = v; bm = m.sq; }
      if (v > a) a = v;
      if (a >= b) break;
    }
    if (k != null) tt.set(k, { d: exact ? 99 : d, x: exact, v: best, f: best <= a0 ? 2 : best >= b ? 1 : 0, bm });
    return best;
  };
  const roots = order(gen(me));
  if (!roots.length) return { sq: -1, score: 0, depth: 0 };
  if (roots.length === 1) return { sq: roots[0].sq, score: 0, depth: 0 };
  const empties = empt();
  const solve = endgame && empties <= endgame;
  let best = { sq: roots[0].sq, score: -Infinity, depth: 0 }, scored = null;
  const maxD = solve ? 1 : Math.min(depth, empties);
  for (let d = solve ? empties : 1; d <= (solve ? empties : maxD); d++) {
    const sc = []; let alpha = -Infinity;
    // previous best first
    if (best.depth) { const i = roots.findIndex((m) => m.sq === best.sq); if (i > 0) roots.unshift(roots.splice(i, 1)[0]); }
    for (const m of roots) {
      s.b[m.sq] = me; for (const f of m.f) s.b[f] = me;
      // full window when noise is wanted (every move needs a true score), else a PVS-style shrinking window
      const v = -neg(3 - me, d - 1, -Infinity, noise ? Infinity : -alpha, !!solve, false);
      s.b[m.sq] = 0; for (const f of m.f) s.b[f] = 3 - me;
      if (stop) break;
      sc.push({ sq: m.sq, score: v }); if (v > alpha) alpha = v;
    }
    if (stop) break;
    scored = sc; best = { ...sc.reduce((x, y) => (y.score > x.score ? y : x)), depth: d };
    if (Math.abs(best.score) >= WIN) break;
  }
  if (noise && scored && !CORNERS.includes(best.sq)) { // a corner that is the best move is never missed by chance
    let bv = -Infinity;
    for (const x of scored) { const v = x.score + (Math.abs(x.score) >= WIN ? 0 : (rnd() * 2 - 1) * noise); if (v > bv) { bv = v; best = { ...x, depth: best.depth }; } }
  }
  return best;
}
export function chooseReversi(s, level = 1, rnd = Math.random) {
  const L = REVERSI_LEVELS[Math.max(0, Math.min(REVERSI_LEVELS.length - 1, level))];
  const moves = legalMoves(s);
  if (!moves.length) return -1;
  if (L.careless && rnd() < L.careless) {
    // a careless move, but corners are never refused
    const c = moves.find((m) => CORNERS.includes(m)); if (c != null) return c;
    return moves[Math.floor(rnd() * moves.length)];
  }
  return searchReversi(s, { depth: L.depth, ms: L.ms || 1e9, noise: L.noise, endgame: L.endgame, rnd }).sq;
}
