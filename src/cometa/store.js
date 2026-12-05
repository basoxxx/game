// Cometa — persistent progress (stars, records, hull and paint, options, the daily). Tiny and light on purpose:
// the Baso Hub entry reads it without pulling in three.js or the game.
const KEY = 'baso_cometa_v1';
const DEF = () => ({
  v: 1, games: 0, wins: 0, kills: 0, playT: 0, bosses: 0,
  stars: {}, mbest: {}, best: { waves: 0, score: 0 }, sk: { games: 0, wins: 0, kills: 0 }, daily: {},
  hull: 'rondine', paint: 'cometa', diff: 'normale', mission: 1,
  skirmish: { kind: 'ffa', ships: 6 }, duo: { mode: 'schermaglia', seats: null, paints: ['cometa', 'oro'], hulls: ['rondine', 'falco'] },
  opt: { invertY: false },
});
export function cmLoad() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      return {
        ...d, ...s,
        stars: { ...(s.stars || {}) }, mbest: { ...(s.mbest || {}) }, best: { ...d.best, ...(s.best || {}) }, sk: { ...d.sk, ...(s.sk || {}) }, daily: { ...(s.daily || {}) },
        skirmish: { ...d.skirmish, ...(s.skirmish || {}) }, duo: { ...d.duo, ...(s.duo || {}) }, opt: { ...d.opt, ...(s.opt || {}) },
      };
    }
  } catch {}
  return d;
}
export function cmSave(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} return p; }
export const CM_KEY = KEY;
