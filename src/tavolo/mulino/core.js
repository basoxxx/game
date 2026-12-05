// Tavolo Baso · Mulino (filetto, nine men's morris) — 24 points on three concentric squares. Each side has
// nine men: first they are placed one at a time, then they slide along the lines; a side reduced to three men
// may fly to any free point. Closing a mill (three in a line) removes an enemy man that is not in a mill
// (unless all of them are). Lose with fewer than three men or with no legal move. Player 1 moves first.
// Points: index = ring*8 + k (ring 0 outer .. 2 inner; k 0 TL, 1 T, 2 TR, 3 R, 4 BR, 5 B, 6 BL, 7 L).
export const NP = 24, MEN = 9;
export const coord = (i) => {
  const r = i >> 3, k = i & 7, lo = r, hi = 6 - r, c = [[lo, lo], [3, lo], [hi, lo], [hi, 3], [hi, hi], [3, hi], [lo, hi], [lo, 3]][k];
  return c; // [x, y] on the 7x7 grid, y = 0 at the top
};
export const ptName = (i) => { const [x, y] = coord(i); return 'abcdefg'[x] + (7 - y); };
export const moveText = (k) => { const m = parseMove(k); if (!m) return k; return (m.from < 0 ? ptName(m.to) : `${ptName(m.from)}–${ptName(m.to)}`) + (m.take >= 0 ? ` ×${ptName(m.take)}` : ''); };
export const ADJ = Array.from({ length: NP }, (_, i) => {
  const r = i >> 3, k = i & 7, a = [r * 8 + ((k + 1) & 7), r * 8 + ((k + 7) & 7)];
  if (k & 1) { if (r > 0) a.push((r - 1) * 8 + k); if (r < 2) a.push((r + 1) * 8 + k); }
  return a;
});
export const MILLS = [];
for (let r = 0; r < 3; r++) for (const k of [0, 2, 4, 6]) MILLS.push([r * 8 + k, r * 8 + ((k + 1) & 7), r * 8 + ((k + 2) & 7)]);
for (const k of [1, 3, 5, 7]) MILLS.push([k, 8 + k, 16 + k]);
const MILLS_OF = Array.from({ length: NP }, (_, i) => MILLS.filter((m) => m.includes(i)));
export const millsAt = (pts, i) => MILLS_OF[i].filter((m) => m.every((j) => pts[j] === pts[i]));
export const inMill = (pts, i) => { const p = pts[i]; return !!p && MILLS_OF[i].some((m) => m.every((j) => pts[j] === p)); };

export function newMulino() { return { pts: new Int8Array(NP), turn: 1, hand: [0, MEN, MEN], moves: [], hist: [], quiet: 0, seen: new Map() }; }
export const cloneMulino = (s) => ({ pts: s.pts.slice(), turn: s.turn, hand: s.hand.slice(), moves: s.moves.slice(), hist: [], quiet: s.quiet, seen: new Map(s.seen) });
export const onBoard = (s, p) => { let n = 0; for (let i = 0; i < NP; i++) if (s.pts[i] === p) n++; return n; };
export const total = (s, p) => onBoard(s, p) + s.hand[p];
export const phaseOf = (s, p = s.turn) => (s.hand[p] > 0 ? 'place' : total(s, p) <= 3 ? 'fly' : 'move');
export const posKey = (s) => { let h = 0; for (let i = 0; i < NP; i++) h = h * 3 + s.pts[i]; return (h * 2 + s.turn - 1) * 100 + s.hand[1] * 10 + s.hand[2]; };

// men that may be removed when `p` closes a mill: the enemy's men outside mills, or all of them if every one is in a mill
export function removable(s, p) {
  const q = 3 - p, all = [], free = [];
  for (let i = 0; i < NP; i++) if (s.pts[i] === q) { all.push(i); if (!inMill(s.pts, i)) free.push(i); }
  return free.length ? free : all;
}
// does putting p on `to` (having left `from`) close a mill?
export function closesMill(s, from, to, p = s.turn) {
  return MILLS_OF[to].some((m) => m.every((j) => (j === to ? true : j === from ? false : s.pts[j] === p)));
}
// moves without the removal part: { from (-1 when placing), to }
function steps(s, p) {
  const out = [], ph = phaseOf(s, p);
  if (ph === 'place') { for (let i = 0; i < NP; i++) if (!s.pts[i]) out.push({ from: -1, to: i }); return out; }
  for (let i = 0; i < NP; i++) {
    if (s.pts[i] !== p) continue;
    if (ph === 'fly') { for (let j = 0; j < NP; j++) if (!s.pts[j]) out.push({ from: i, to: j }); }
    else for (const j of ADJ[i]) if (!s.pts[j]) out.push({ from: i, to: j });
  }
  return out;
}
// full legal moves { from, to, take (-1 if no mill) }
export function legalMoves(s, p = s.turn) {
  const out = [];
  for (const m of steps(s, p)) {
    if (m.from >= 0) s.pts[m.from] = 0;
    s.pts[m.to] = p;
    const mill = MILLS_OF[m.to].some((l) => l.every((j) => s.pts[j] === p));
    if (mill) { for (const t of removable(s, p)) out.push({ from: m.from, to: m.to, take: t }); }
    else out.push({ from: m.from, to: m.to, take: -1 });
    s.pts[m.to] = 0; if (m.from >= 0) s.pts[m.from] = p;
  }
  return out;
}
export const moveKey = (m) => (m.from < 0 ? `p${m.to}` : `${m.from}-${m.to}`) + (m.take >= 0 ? `x${m.take}` : '');
export function parseMove(k) {
  const r = /^(?:p(\d+)|(\d+)-(\d+))(?:x(\d+))?$/.exec(k || ''); if (!r) return null;
  const m = r[1] != null ? { from: -1, to: +r[1] } : { from: +r[2], to: +r[3] }, t = r[4] != null ? +r[4] : -1;
  if (m.to >= NP || m.from >= NP || t >= NP) return null;
  return { ...m, take: t };
}
export const sameMove = (a, b) => a.from === b.from && a.to === b.to && a.take === b.take;
// apply a legal move (caller checks legality via legalMoves / findMove)
export function play(s, m) {
  const p = s.turn, q = 3 - p;
  s.hist.push({ m, p, hand: s.hand.slice(), quiet: s.quiet, took: m.take >= 0 ? q : 0, key: posKey(s) });
  if (m.from < 0) s.hand[p]--; else s.pts[m.from] = 0;
  s.pts[m.to] = p;
  if (m.take >= 0) s.pts[m.take] = 0;
  s.quiet = m.take >= 0 || m.from < 0 ? 0 : s.quiet + 1;
  s.moves.push(moveKey(m)); s.turn = q;
  const k = posKey(s); s.seen.set(k, (s.seen.get(k) || 0) + 1);
  return true;
}
export function undo(s) {
  const h = s.hist.pop(); if (!h) return false;
  const k = posKey(s); const c = (s.seen.get(k) || 1) - 1; if (c) s.seen.set(k, c); else s.seen.delete(k);
  const m = h.m;
  if (m.take >= 0) s.pts[m.take] = 3 - h.p;
  s.pts[m.to] = 0; if (m.from >= 0) s.pts[m.from] = h.p;
  s.hand = h.hand; s.quiet = h.quiet; s.moves.pop(); s.turn = h.p; return true;
}
export function findMove(s, key) { const m = parseMove(key); return m ? legalMoves(s).find((x) => sameMove(x, m)) || null : null; }
export const QUIET_LIMIT = 40;
export function status(s) {
  const p = s.turn, q = 3 - p;
  if (total(s, p) < 3) return { over: true, winner: q, why: 'uomini' };
  if (total(s, q) < 3) return { over: true, winner: p, why: 'uomini' };
  if (!legalMoves(s, p).length) return { over: true, winner: q, why: 'bloccato' };
  if ((s.seen.get(posKey(s)) || 0) >= 3) return { over: true, winner: 0, why: 'ripetizione' };
  if (s.quiet >= QUIET_LIMIT) return { over: true, winner: 0, why: 'stallo' };
  return { over: false };
}
export function replay(moves) {
  const s = newMulino(); s.seen.set(posKey(s), 1);
  for (const k of moves) { const m = findMove(s, k); if (!m) return null; play(s, m); }
  return s;
}
export const startMulino = () => { const s = newMulino(); s.seen.set(posKey(s), 1); return s; };
export function perft(s, n) {
  if (!n) return 1;
  let t = 0;
  for (const m of legalMoves(s)) { play(s, m); t += perft(s, n - 1); undo(s); }
  return t;
}

// ───────── evaluation and search
const NEIGH_PTS = ADJ;
function mobility(s, p) {
  if (phaseOf(s, p) === 'fly') { let e = 0; for (let i = 0; i < NP; i++) if (!s.pts[i]) e++; return e * onBoard(s, p); }
  let n = 0; for (let i = 0; i < NP; i++) if (s.pts[i] === p) for (const j of NEIGH_PTS[i]) if (!s.pts[j]) n++;
  return n;
}
function evalMulino(s, me) {
  const op = 3 - me;
  const mT = total(s, me), oT = total(s, op);
  let sc = (mT - oT) * 100;
  let two = 0, mills = 0, blockedO = 0;
  for (const l of MILLS) {
    let a = 0, b = 0, e = 0; for (const j of l) { const v = s.pts[j]; if (v === me) a++; else if (v === op) b++; else e++; }
    if (a === 3) mills++; else if (b === 3) mills--;
    else if (a === 2 && e === 1) two += 1; else if (b === 2 && e === 1) two -= 1;
  }
  sc += mills * 14 + two * 12;
  // pieces on 4-connected junctions are worth more (more neighbours)
  let jun = 0; for (let i = 0; i < NP; i++) if (s.pts[i]) jun += (s.pts[i] === me ? 1 : -1) * (NEIGH_PTS[i].length - 2.5) * 3;
  sc += jun;
  if (s.hand[1] + s.hand[2] === 0 || (s.hand[me] === 0 && s.hand[op] === 0)) {
    const mm = mobility(s, me), om = mobility(s, op);
    sc += (mm - om) * 4;
    if (!om && phaseOf(s, op) !== 'place') blockedO = 1000;
    if (!mm && phaseOf(s, me) !== 'place') blockedO = -1000;
    sc += blockedO;
  }
  return sc;
}
export const MULINO_LEVELS = [
  { id: 0, name: 'Facile', depth: 1, noise: 90, careless: 0.3 },
  { id: 1, name: 'Medio', depth: 3, noise: 20 },
  { id: 2, name: 'Difficile', depth: 5, noise: 0, ms: 1500 },
  { id: 3, name: 'Esperto', depth: 9, noise: 0, ms: 2200 },
];
const WIN = 100000;
export function searchMulino(s0, { depth = 4, ms = 1e9, noise = 0, rnd = Math.random } = {}) {
  const s = cloneMulino(s0), deadline = Date.now() + ms, tt = new Map();
  let stop = false, nodes = 0;
  const me0 = s.turn;
  const order = (list) => {
    for (const m of list) {
      m.o = (m.take >= 0 ? 50 : 0) + (m.from < 0 ? NEIGH_PTS[m.to].length : 0);
      // blocking the opponent's open mill point is worth looking at early
      const q = 3 - s.turn;
      if (MILLS_OF[m.to].some((l) => l.every((j) => j === m.to || s.pts[j] === q))) m.o += 20;
    }
    return list.sort((a, b) => b.o - a.o);
  };
  const neg = (d, a, b, ply) => {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    const st = status(s);
    if (st.over) return st.winner === 0 ? 0 : st.winner === s.turn ? WIN - ply : -WIN + ply;
    if (d <= 0) return evalMulino(s, s.turn);
    const k = posKey(s) * 16 + (d & 15) + (s.quiet > 30 ? 0 : 0);
    const e = tt.get(k); if (e && e.d >= d) { if (e.f === 0) return e.v; if (e.f === 1 && e.v >= b) return e.v; if (e.f === 2 && e.v <= a) return e.v; }
    const list = order(legalMoves(s)), a0 = a; let best = -Infinity;
    for (const m of list) {
      play(s, m);
      const v = -neg(d - 1, -b, -a, ply + 1);
      undo(s);
      if (stop) return 0;
      if (v > best) best = v;
      if (v > a) a = v;
      if (a >= b) break;
    }
    tt.set(k, { d, v: best, f: best <= a0 ? 2 : best >= b ? 1 : 0 });
    return best;
  };
  const roots = order(legalMoves(s));
  if (!roots.length) return { move: null, score: 0, depth: 0 };
  if (roots.length === 1) return { move: roots[0], score: 0, depth: 0 };
  let best = { move: roots[0], score: -Infinity, depth: 0 }, scored = null;
  for (let d = 1; d <= depth; d++) {
    const sc = []; let alpha = -Infinity;
    if (best.depth) { const i = roots.findIndex((m) => sameMove(m, best.move)); if (i > 0) roots.unshift(roots.splice(i, 1)[0]); }
    for (const m of roots) {
      play(s, m); const v = -neg(d - 1, -Infinity, noise ? Infinity : -alpha, 1); undo(s);
      if (stop) break;
      sc.push({ move: m, score: v }); if (v > alpha) alpha = v;
    }
    if (stop) break;
    scored = sc; const top = sc.reduce((x, y) => (y.score > x.score ? y : x)); best = { ...top, depth: d };
    if (Math.abs(top.score) > WIN - 100) break;
  }
  if (noise && scored) {
    let bv = -Infinity;
    for (const x of scored) { const v = x.score + (Math.abs(x.score) > WIN - 100 ? 0 : (rnd() * 2 - 1) * noise); if (v > bv) { bv = v; best = { ...x, depth: best.depth }; } }
  }
  void me0;
  return best;
}
export function chooseMulino(s, level = 1, rnd = Math.random) {
  const L = MULINO_LEVELS[Math.max(0, Math.min(MULINO_LEVELS.length - 1, level))];
  const moves = legalMoves(s);
  if (!moves.length) return null;
  if (L.careless && rnd() < L.careless) {
    const t = moves.filter((m) => m.take >= 0); if (t.length) return t[Math.floor(rnd() * t.length)];
    return moves[Math.floor(rnd() * moves.length)];
  }
  return searchMulino(s, { depth: L.depth, ms: L.ms || 1e9, noise: L.noise, rnd }).move;
}
