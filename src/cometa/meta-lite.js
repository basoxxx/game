// Cometa — the tiny pure part of meta.js (seeded PRNG, daily challenge, star counting, names for the hub card) so the
// Baso Hub entry stays light. meta.js re-exports everything from here and builds HULLS / SKIES on these names; MISSION_HEAD
// (id, name, sky of each sortie) is checked against MISSIONS by tools/meta-lite-check.mjs: results are identical.
export const HULL_NAMES = { rondine: 'Rondine', falco: 'Falco', testuggine: 'Testuggine' };
export const HULL_IDS = Object.keys(HULL_NAMES);
export const SKY_NAMES = { ghiaccio: 'Fascia di ghiaccio', brace: 'Nube di brace', smeraldo: 'Nebulosa smeraldo', viola: 'Mare viola', oro: 'Polvere d’oro' };
export const MISSION_HEAD = [
  { id: 1, name: 'Primo volo', sky: 'ghiaccio' },
  { id: 2, name: 'Tra i sassi', sky: 'ghiaccio' },
  { id: 3, name: 'Convoglio', sky: 'oro' },
  { id: 4, name: 'Intercetto', sky: 'ghiaccio' },
  { id: 5, name: 'Batterie', sky: 'brace' },
  { id: 6, name: 'Fregata Grifone', sky: 'brace' },
  { id: 7, name: 'Nebbia viola', sky: 'viola' },
  { id: 8, name: 'Scorta pesante', sky: 'oro' },
  { id: 9, name: 'Ultima linea', sky: 'smeraldo' },
  { id: 10, name: 'Il deposito', sky: 'smeraldo' },
  { id: 11, name: 'Caccia all’asso', sky: 'viola' },
  { id: 12, name: 'Leviatano', sky: 'viola' },
  { id: 13, name: 'Campo minato', sky: 'brace' },
  { id: 14, name: 'Le gemelle', sky: 'ghiaccio' },
  { id: 15, name: 'Tempesta di sassi', sky: 'oro' },
  { id: 16, name: 'Assedio alla Polaris', sky: 'smeraldo' },
  { id: 17, name: 'Silenzio radio', sky: 'viola' },
  { id: 18, name: 'Doppia corazzata', sky: 'viola' },
];
export class Rng {
  constructor(seed = 1) { this.s = (seed >>> 0) || 0x9e3779b9; }
  next() { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = this.s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + this.next() * (b - a); }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const missionOpen = (p, i) => i === 0 || (p.stars?.[MISSION_HEAD[i - 1]?.id] || 0) > 0;
export const totalStars = (p) => Object.values(p.stars || {}).reduce((a, b) => a + (b || 0), 0);
export const TWISTS = [
  { id: 'denso', name: 'Campo denso', desc: 'il triplo degli asteroidi' },
  { id: 'turbo', name: 'Turbo', desc: 'tutti volano il 30% più veloci, punti x1,5' },
  { id: 'vetro', name: 'Senza scudi', desc: 'niente scudi per nessuno, punti x2' },
  { id: 'missili', name: 'Pioggia di missili', desc: 'missili infiniti e aggancio rapido' },
  { id: 'assi', name: 'Notte degli assi', desc: 'un asso in ogni ondata' },
];
export function dailySpec(d = new Date()) {
  const key = dayKey(d), h = hashStr('cometa:' + key), r = new Rng(h);
  const skies = Object.keys(SKY_NAMES);
  return { key, seed: h & 0xffffff, sky: skies[Math.floor(r.next() * skies.length)], hull: HULL_IDS[Math.floor(r.next() * HULL_IDS.length)], twist: TWISTS[Math.floor(r.next() * TWISTS.length)], waves: 8 };
}
