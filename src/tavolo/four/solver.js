// Tavolo Baso · Quattro in fila — the strong player (level Esperto and the hints): iterative deepening negamax on
// bitboards. Seven bits per column (six cells + an empty guard bit), split in two integers because the board
// needs 49 bits: `lo` = columns 0-3 (28 bits), `hi` = columns 4-6 (21 bits). Late positions are solved exactly.
const M28 = 0xfffffff, M21 = 0x1fffff;
const BOT_LO = 1 | (1 << 7) | (1 << 14) | (1 << 21), BOT_HI = 1 | (1 << 7) | (1 << 14);
const FULL_LO = BOT_LO * 63, FULL_HI = BOT_HI * 63;
// rows counted from 1 at the bottom: the first player profits from threats on odd rows, the second on even ones
const ODD_LO = BOT_LO * 0b010101, ODD_HI = BOT_HI * 0b010101;
const ORDER = [3, 2, 4, 1, 5, 0, 6];
const COL_LO = [], COL_HI = [];
for (let c = 0; c < 7; c++) { COL_LO.push(c < 4 ? 63 << (c * 7) : 0); COL_HI.push(c < 4 ? 0 : 63 << ((c - 4) * 7)); }
const WIN = 100000;
const bits = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };

// cells (empty or not yet reachable) that would complete a four for the discs (lo, hi); result in wLo / wHi
let wLo = 0, wHi = 0;
function threats(lo, hi, mLo, mHi) {
  // vertical: a column never crosses the two halves
  let rl = (lo << 1) & (lo << 2) & (lo << 3) & M28, rh = (hi << 1) & (hi << 2) & (hi << 3) & M21;
  for (let d = 6; d <= 8; d++) {
    const d2 = d * 2, d3 = d * 3;
    const u1l = (lo << d) & M28, u1h = ((hi << d) | (lo >>> (28 - d))) & M21;
    const n1l = (lo >>> d) | ((hi << (28 - d)) & M28), n1h = hi >>> d;
    const al = u1l & (lo << d2), ah = u1h & ((hi << d2) | (lo >>> (28 - d2)));
    const bl = n1l & ((lo >>> d2) | (hi << (28 - d2))), bh = n1h & (hi >>> d2);
    rl |= (al & (lo << d3)) | (al & n1l) | (bl & u1l) | (bl & ((lo >>> d3) | (hi << (28 - d3))));
    rh |= (ah & ((hi << d3) | (lo >>> (28 - d3)))) | (ah & n1h) | (bh & u1h) | (bh & (hi >>> d3));
  }
  wLo = rl & FULL_LO & ~mLo; wHi = rh & FULL_HI & ~mHi;
}

const TT = 1 << 19;
let kLo = null, kHi, tVal, tDep, tFlag, tCol;
function table() {
  if (!kLo) { kLo = new Int32Array(TT); kHi = new Int32Array(TT); tVal = new Int32Array(TT); tDep = new Int8Array(TT); tFlag = new Int8Array(TT); tCol = new Int8Array(TT); }
  else tFlag.fill(0);
}

// s: { cells, h, turn, moves } of core.js. Returns { col, score, depth, exact }; |score| > 99900 = a forced win/loss
export function solveFour(s, { ms = 1500, depth = 42 } = {}) {
  let me0 = 0, me1 = 0, m0 = 0, m1 = 0, n = 0;
  for (let c = 0; c < 7; c++) for (let r = 0; r < 6; r++) {
    const v = s.cells[c * 6 + r]; if (!v) continue; n++;
    const b = c < 4 ? 1 << (c * 7 + r) : 1 << ((c - 4) * 7 + r);
    if (c < 4) { m0 |= b; if (v === s.turn) me0 |= b; } else { m1 |= b; if (v === s.turn) me1 |= b; }
  }
  if (n >= 42) return { col: -1, score: 0, depth: 0, exact: true };
  table();
  const deadline = Date.now() + ms; let stop = false, nodes = 0;
  // static value for the side to move, `odd` = it is the first player
  const evaluate = (p0, p1, a0, a1, ply) => {
    const first = !(ply & 1), o0 = p0 ^ a0, o1 = p1 ^ a1;
    threats(p0, p1, a0, a1); const mo = bits(wLo & ODD_LO) + bits(wHi & ODD_HI), me = bits(wLo) + bits(wHi) - mo;
    threats(o0, o1, a0, a1); const oo = bits(wLo & ODD_LO) + bits(wHi & ODD_HI), oe = bits(wLo) + bits(wHi) - oo;
    const cen = bits(p0 & COL_LO[3]) - bits(o0 & COL_LO[3]);
    return (first ? mo * 26 + me * 12 - oe * 22 - oo * 14 : me * 22 + mo * 14 - oo * 26 - oe * 12) + cen * 5;
  };
  const neg = (p0, p1, a0, a1, ply, d, a, b) => {
    if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    let c0 = (a0 + BOT_LO) & FULL_LO, c1 = (a1 + BOT_HI) & FULL_HI; // playable cells
    if (!(c0 | c1)) return 0;
    threats(p0, p1, a0, a1);
    if ((wLo & c0) | (wHi & c1)) return WIN - ply;
    const o0 = p0 ^ a0, o1 = p1 ^ a1;
    threats(o0, o1, a0, a1);
    const f0 = wLo & c0, f1 = wHi & c1;
    if (f0 | f1) { if (bits(f0) + bits(f1) > 1) return -(WIN - ply - 1); c0 = f0; c1 = f1; }
    c0 &= ~(wLo >>> 1); c1 &= ~(wHi >>> 1); // never open a winning cell to the opponent
    if (!(c0 | c1)) return -(WIN - ply - 1);
    if (ply >= 40) return 0; // two cells left and nobody wins with the next disc
    if (d <= 0) return evaluate(p0, p1, a0, a1, ply);
    const k0 = p0 + a0, k1 = p1 + a1, ti = (Math.imul(k0, 0x9e3779b1) ^ Math.imul(k1, 0x85ebca6b)) >>> 13;
    let ttc = -1;
    if (tFlag[ti] && kLo[ti] === k0 && kHi[ti] === k1) {
      ttc = tCol[ti];
      if (tDep[ti] >= d) { const v = tVal[ti], f = tFlag[ti]; if (f === 1 || (f === 2 && v >= b) || (f === 3 && v <= a)) return v; }
    }
    // moves that create the most threats first, then the centre
    const col = [], sc = [];
    for (let i = 0; i < 7; i++) {
      const c = ORDER[i], x0 = c0 & COL_LO[c], x1 = c1 & COL_HI[c]; if (!(x0 | x1)) continue;
      let v = 1000;
      if (c !== ttc) { threats(p0 | x0, p1 | x1, a0, a1); v = bits(wLo & ~x0) + bits(wHi & ~x1); }
      let j = col.length; while (j > 0 && sc[j - 1] < v) { col[j] = col[j - 1]; sc[j] = sc[j - 1]; j--; }
      col[j] = c; sc[j] = v;
    }
    const a00 = a; let best = -Infinity, bc = col[0];
    for (let i = 0; i < col.length; i++) {
      const c = col[i], x0 = c0 & COL_LO[c], x1 = c1 & COL_HI[c];
      let v;
      if (i === 0) v = -neg(o0, o1, a0 | x0, a1 | x1, ply + 1, d - 1, -b, -a);
      else { v = -neg(o0, o1, a0 | x0, a1 | x1, ply + 1, d - 1, -a - 1, -a); if (v > a && v < b) v = -neg(o0, o1, a0 | x0, a1 | x1, ply + 1, d - 1, -b, -a); }
      if (stop) return 0;
      if (v > best) { best = v; bc = c; }
      if (v > a) a = v;
      if (a >= b) break;
    }
    kLo[ti] = k0; kHi[ti] = k1; tVal[ti] = best; tDep[ti] = d; tCol[ti] = bc; tFlag[ti] = best <= a00 ? 3 : best >= b ? 2 : 1;
    return best;
  };
  const c0 = (m0 + BOT_LO) & FULL_LO, c1 = (m1 + BOT_HI) & FULL_HI, left = 42 - n;
  let roots = ORDER.filter((c) => (c0 & COL_LO[c]) | (c1 & COL_HI[c]));
  threats(me0, me1, m0, m1);
  const now = roots.find((c) => (wLo & c0 & COL_LO[c]) | (wHi & c1 & COL_HI[c]));
  if (now != null) return { col: now, score: WIN, depth: 1, exact: true };
  let best = { col: roots[0], score: -Infinity, depth: 0, exact: false };
  for (let d = 1; d <= Math.min(depth, left); d++) {
    let a = -Infinity, bc = -1; const done = [];
    for (const c of roots) {
      const x0 = c0 & COL_LO[c], x1 = c1 & COL_HI[c];
      const v = -neg(me0 ^ m0, me1 ^ m1, m0 | x0, m1 | x1, n + 1, d - 1, -Infinity, -a);
      if (stop) break;
      done.push([c, v]); if (v > a) { a = v; bc = c; }
    }
    if (stop) { if (bc >= 0 && bc !== best.col && a > best.score) best = { ...best, col: bc, score: a }; break; }
    best = { col: bc, score: a, depth: d, exact: d >= left || Math.abs(a) > WIN - 100 };
    roots = [bc, ...roots.filter((c) => c !== bc)];
    if (best.exact) break;
  }
  return { ...best, nodes };
}
