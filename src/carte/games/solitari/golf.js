// Golf: 7 columns of 5 face-up cards, one card turned on the waste, 16 in the stock. Play the free card
// (last of a column) that is one rank above or below the top of the waste (variant "circolare": the King
// also goes next to the Ace). Draw from the stock when stuck: no second pass. Clear every column to win.
// Pure rules + a depth-first solver (vetted deals, daily deal, hints).
import { makeDeck, shuffle, rank, seedOf } from '../../core/cards.js';
import { pileAt, wrapNo } from './common.js';

const top = (a) => a[a.length - 1];
export const COLS = 7, DEPTH = 5;
export function deal(no, eo) {
  const d = shuffle(makeDeck('fr52'), { rng: seedOf(`golf|${no}`) });
  const t = Array.from({ length: COLS }, () => []);
  for (let r = 0; r < DEPTH; r++) for (let c = 0; c < COLS; c++) t[c].push(d.pop());
  const wa = [d.pop()];
  return { t, st: d, wa, wrap: !!eo.wrap, score: 0, streak: 0 };
}
export const adjacent = (a, b, wrap) => { const d = Math.abs(rank(a) - rank(b)); return d === 1 || (wrap && d === 12); };
export function moves(s) {
  const out = [], w = top(s.wa);
  if (w) s.t.forEach((col, i) => { const c = top(col); if (c && adjacent(c, w, s.wrap)) out.push({ card: c, to: 'waste' }); });
  if (s.st.length) out.push({ card: top(s.st), act: 'draw' });
  return out;
}
export function apply(s, m) {
  if (m.act === 'draw') { s.wa.push(s.st.pop()); s.streak = 0; return s; }
  const i = s.t.findIndex((col) => top(col) === m.card);
  if (i < 0) throw new Error('golf: carta non libera');
  s.t[i].pop(); s.wa.push(m.card);
  s.streak++; s.score += 5 + 5 * (s.streak - 1);
  if (won(s)) s.score += 100 + 10 * s.st.length;
  return s;
}
export const won = (s) => s.t.every((c) => !c.length);
export const dead = (s) => !won(s) && moves(s).length === 0;
export const left = (s) => s.t.reduce((n, c) => n + c.length, 0);
export const bonus = () => 0;

// ------------------------------------------------------------------ solver
const colLen = (s, m) => s.t.find((col) => top(col) === m.card).length;
const keyOf = (s) => `${s.t.map((c) => c.length).join('')}|${s.st.length}|${top(s.wa)}`;
const cp = (s) => ({ t: s.t.map((c) => c.slice()), st: s.st.slice(), wa: s.wa.slice(), wrap: s.wrap, score: s.score, streak: s.streak });
export function solve(s0, budget = 40000) {
  const seen = new Set(), path = []; let nodes = 0, abort = false;
  function dfs(s) {
    if (won(s)) return true;
    if (++nodes > budget) { abort = true; return false; }
    const k = keyOf(s); if (seen.has(k)) return false; seen.add(k);
    const all = moves(s), ms = all.filter((m) => !m.act); // plays first (longest column first), the draw last
    ms.sort((a, b) => colLen(s, b) - colLen(s, a));
    const dr = all.find((m) => m.act);
    for (const m of dr ? [...ms, dr] : ms) {
      path.push({ card: m.card, ...(m.act ? { act: m.act } : { to: m.to }) });
      if (dfs(apply(cp(s), m))) return true;
      path.pop(); if (abort) return false;
    }
    return false;
  }
  const ok = dfs(cp(s0));
  return ok ? { ok, path: path.slice(), nodes } : { ok, exhausted: !abort, nodes };
}
export function pick(no, eo, budget = 20000) {
  for (let k = 0; k < 400; k++) { const n = wrapNo(no + k); if (solve(deal(n, eo), budget).ok) return n; }
  return no;
}
// greedy: play the card of the longest column, draw otherwise
export function greedy(s) {
  const ms = moves(s); if (!ms.length) return null;
  const pl = ms.filter((m) => !m.act).sort((a, b) => colLen(s, b) - colLen(s, a));
  return pl[0] || ms[0];
}

// ------------------------------------------------------------------ layout
export function view(s, D) {
  const { W, H } = D, pad = Math.max(12, Math.min(W, H) * 0.02), piles = [];
  const cw = Math.min((W - pad * 2) / (COLS * 1.12), (H * 0.2) * 0.7), ch = cw / 0.7, g = cw * 1.12, x0 = W / 2 - g * 3;
  const tabY = pad + ch / 2, maxH = (H - pad - ch / 2 - tabY - ch * 1.4) / H;
  s.t.forEach((col, i) => piles.push(pileAt(D, `t${i}`, col, x0 + g * i, tabY, cw, { layout: 'cascade', outline: true, upGap: D.portrait ? 0.3 : 0.26, maxH })));
  const y = H - pad - ch / 2;
  piles.push(pileAt(D, 'stock', s.st.map((c) => ({ id: c, up: false })), W / 2 - g * 0.8, y, cw, { layout: 'stack', outline: true, source: true, label: s.st.length ? String(s.st.length) : '' }));
  piles.push(pileAt(D, 'waste', s.wa.slice(-8), W / 2 + g * 0.8, y, cw, { layout: 'stack', outline: true, z: 60, label: String(left(s)) }));
  if (s.wa.length > 8) piles.push(pileAt(D, 'waste0', s.wa.slice(0, -8), W / 2 + g * 0.8, y, cw, { layout: 'stack', z: -1 }));
  return { piles };
}
