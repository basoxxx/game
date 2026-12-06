// Cingoli — the tiny pure part of meta.js (seeded PRNG, day key, daily challenge) so the Baso Hub entry stays light.
// meta.js re-exports everything from here: results are identical.
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.get = () => a >>> 0; f.set = (v) => { a = v >>> 0; };
  return f;
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// ---- daily twists: applied on top of a generated room
export const TWISTS = [
  { id: 'rimbalzi', name: 'Rimbalzi pazzi', desc: 'tutti i colpi rimbalzano 3 volte più del normale', bounce: 3 },
  { id: 'rapidi', name: 'Colpi rapidi', desc: 'proiettili del 40% più veloci', shellMul: 1.4 },
  { id: 'mine', name: 'Campo minato', desc: 'la stanza è piena di mine', mines: 7 },
  { id: 'triplo', name: 'Triplo gratis', desc: 'parti con il tiro triplo e lo scudo', startTri: true },
  { id: 'turbo', name: 'Cingoli turbo', desc: 'tutti i carri corrono più veloci', speedMul: 1.3 },
  { id: 'folla', name: 'Folla', desc: 'più nemici ma più piccoli e fragili', extra: 3 },
];
export function dailySpec(d = new Date()) {
  const key = dayKey(d), r = rng(hashStr('cingoli:' + key));
  const twist = TWISTS[Math.floor(r() * TWISTS.length)];
  return { key, seed: hashStr(key) & 0xffffff, twist, layout: Math.floor(r() * 12), reward: 30, foes: 4 + Math.floor(r() * 3) };
}
