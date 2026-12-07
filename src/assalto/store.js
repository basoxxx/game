// Assalto Baso — persistent progress and options (XP, stats, records, skins, menu choices, graphics options).
// Tiny on purpose: the Baso Hub entry reads it without pulling in three.js or the game.
const KEY = 'baso_assalto_v1';
const DEF = () => ({
  v: 1, xp: 0, games: 0, wins: 0, kills: 0, deaths: 0, heads: 0, plants: 0, defuses: 0, shots: 0, hits: 0, playT: 0,
  range: { best: 0, acc: 0, react: 0 }, zombi: { best: 0, kills: 0 }, drone: { best: {}, medals: {}, course: 'porto-giro' }, daily: {}, ach: {},
  skins: {}, mode: 'squadre', map: 'porto', diff: 'veterano', primary: 'grifone', bots: 7, target: 0, team: 0, rangeW: 'grifone',
  opt: { sens: 1, padSens: 1, invertY: false, fov: 78, autoFire: null, aimAssist: true, sr: 'bilanciato', motionBlur: false, gadgets: true, crossColor: '#ffffff' },
  online: { bots: true, mode: 'squadre' },
  zmap: 'lunapark', zbots: 1, zdaily: false,
});
export function asLoad() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') return { ...d, ...s, range: { ...d.range, ...(s.range || {}) }, zombi: { ...d.zombi, ...(s.zombi || {}) }, drone: { ...d.drone, ...(s.drone || {}) }, daily: { ...(s.daily || {}) }, ach: { ...(s.ach || {}) }, skins: { ...(s.skins || {}) }, opt: { ...d.opt, ...(s.opt || {}) }, online: { ...d.online, ...(s.online || {}) } };
  } catch {}
  return d;
}
export function asSave(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} return p; }
export const AS_KEY = KEY;
