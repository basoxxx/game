// Serpentone — the tiny pure part of meta.js (seeded PRNG, day key, daily arena, mode/arena names) so the Baso Hub
// entry stays light. meta.js re-exports everything from here and builds MODES / ARENAS on these names: results are identical.
export const MODE_NAMES = { classica: 'Classica', sopravvivenza: 'Sopravvivenza', battaglia: 'Battaglia reale', duo: '2 giocatori' };
export const ARENA_NAMES = { giardino: 'Giardino', spiaggia: 'Spiaggia', neon: 'Città neon', spazio: 'Stazione spaziale', vulcano: 'Vulcano', ghiaccio: 'Ghiaccio' };
// small seeded PRNG (mulberry32): the daily arena and the tests are reproducible
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
// ---- daily arena: same seed, arena, mode and twist for everyone today
const TWISTS = [
  { id: 'festa', name: 'Festa del cibo', desc: 'il doppio del cibo nell’arena', food: 2 },
  { id: 'giganti', name: 'Giganti', desc: 'tutti partono già lunghi', start: 120 },
  { id: 'scatto', name: 'Scatto libero', desc: 'lo scatto non consuma lunghezza', freeBoost: true },
  { id: 'poteri', name: 'Pioggia di poteri', desc: 'potenziamenti tre volte più frequenti', powers: 3 },
  { id: 'mini', name: 'Arena mini', desc: 'arena più piccola, scontri continui', arena: 0.65 },
];
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function dailySpec(d = new Date()) {
  const key = dayKey(d), r = rng(hashStr('serpentone:' + key));
  const arenas = Object.keys(ARENA_NAMES), modes = ['classica', 'sopravvivenza', 'battaglia'];
  return { key, seed: hashStr(key) & 0xffffff, arena: arenas[Math.floor(r() * arenas.length)], mode: modes[Math.floor(r() * modes.length)], diff: 'normale', twist: TWISTS[Math.floor(r() * TWISTS.length)], reward: 40 };
}
