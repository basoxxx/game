// Raffica — the tiny pure part of meta.js (seeded PRNG, daily challenge, arena names, star counting, names for the hub
// card) so the Baso Hub entry stays light. meta.js re-exports everything from here and builds WEAPONS on these names;
// MISSION_HEAD (id, arena, name of each mission) is checked against MISSIONS by tools/meta-lite-check.mjs.
export const MISSION_HEAD = [
  { id: 1, arena: 'serra', name: 'Primo turno' },
  { id: 2, arena: 'magazzino', name: 'Inventario' },
  { id: 3, arena: 'serra', name: 'Erbacce meccaniche' },
  { id: 4, arena: 'magazzino', name: 'Carico pesante' },
  { id: 5, arena: 'serra', name: 'Potatura' },
  { id: 6, arena: 'nucleo', name: 'La Trebbia' },
  { id: 7, arena: 'reattore', name: 'Raffreddamento' },
  { id: 8, arena: 'condotti', name: 'Tubature' },
  { id: 9, arena: 'magazzino', name: 'Scorte in fiamme' },
  { id: 10, arena: 'reattore', name: 'Sovraccarico' },
  { id: 11, arena: 'condotti', name: 'Catena di montaggio' },
  { id: 12, arena: 'nucleo', name: 'L’Alveare' },
  { id: 13, arena: 'hangar', name: 'Decollo' },
  { id: 14, arena: 'reattore', name: 'Fusione' },
  { id: 15, arena: 'condotti', name: 'Senza uscita' },
  { id: 16, arena: 'hangar', name: 'Depressurizzazione' },
  { id: 17, arena: 'hangar', name: 'Ultima linea' },
  { id: 18, arena: 'nucleo', name: 'Il Custode' },
  { id: 19, arena: 'serra', name: 'Solo rimbalzi' },
  { id: 20, arena: 'magazzino', name: 'Notte delle élite' },
  { id: 21, arena: 'reattore', name: 'Cannone di vetro' },
  { id: 22, arena: 'condotti', name: 'Sciame nei condotti' },
  { id: 23, arena: 'hangar', name: 'Turbo hangar' },
  { id: 24, arena: 'nucleo', name: 'Doppio boss' },
];
export const WEAPON_NAMES = {chiodi: 'Sparachiodi', spargi: 'Spargitore', bulloni: 'Lanciabulloni', sega: 'Sega rimbalzina', arco: 'Arco voltaico', laser: 'Laser a filo', droni: 'Sciame di droni' };
export const WEAPON_IDS = Object.keys(WEAPON_NAMES);
export class Rng {
  constructor(seed = 1) { this.s = (seed >>> 0) || 0x9e3779b9; }
  next() { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = this.s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + this.next() * (b - a); }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const ARENA_INFO = {
  serra: { name: 'Serra', sub: 'Aiuole aperte sotto la cupola', accent: '#7dff5a' },
  magazzino: { name: 'Magazzino', sub: 'Casse per ripararsi e barili esplosivi', accent: '#ffb21f' },
  reattore: { name: 'Reattore', sub: 'Un laser rotante spazza il centro', accent: '#36e0ff' },
  condotti: { name: 'Condotti', sub: 'Corridoi, nastri trasportatori e presse', accent: '#ff4fd8' },
  hangar: { name: 'Hangar', sub: 'Pozzi nel pavimento e portellone che risucchia', accent: '#7d8cff' },
  nucleo: { name: 'Nucleo', sub: 'L’anello dei boss, con sfiati di plasma', accent: '#ff5b2e' },
};
export const ARENA_IDS = Object.keys(ARENA_INFO);
export const TWISTS = [
  { id: 'rimbalzi', name: 'Solo rimbalzi', desc: 'ogni colpo rimbalza 3 volte sui muri, ma fa meno danni' },
  { id: 'turbo', name: 'Doppia velocità', desc: 'tutto va più veloce, punti x1,5' },
  { id: 'vetro', name: 'Cannone di vetro', desc: 'vita 40 ma danni raddoppiati, punti x2' },
  { id: 'sciame', name: 'Sciame', desc: 'il doppio dei Guasti, con metà vita' },
  { id: 'elite', name: 'Notte delle élite', desc: 'un’élite in ogni ondata, punti x1,5' },
];
export function dailySpec(d = new Date()) {
  const key = dayKey(d), h = hashStr('raffica:' + key), r = new Rng(h);
  const arenas = ARENA_IDS.filter((a) => a !== 'nucleo');
  return { key, seed: h & 0xffffff, arena: arenas[Math.floor(r.next() * arenas.length)], weapon: WEAPON_IDS[Math.floor(r.next() * WEAPON_IDS.length)], twist: TWISTS[Math.floor(r.next() * TWISTS.length)], waves: 10, lvl: 4, reward: 50 };
}
export const totalStars = (p) => Object.values(p.stars || {}).reduce((a, b) => a + (b || 0), 0);
export const missionOpen = (p, i) => i === 0 || (p.stars?.[MISSION_HEAD[i - 1].id] || 0) > 0;
