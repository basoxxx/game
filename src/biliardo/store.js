// Biliardo Baso — persistent progress (light: the Baso Hub entry reads it without three.js or the game).
const KEY = 'baso_biliardo_v1';
const DEF = () => ({
  v: 1, games: 0, wins: 0, pots: 0, shots: 0,
  modes: { p8: { played: 0, won: 0 }, p9: { played: 0, won: 0 }, bir: { played: 0, won: 0, best: 0 } },
  beaten: { p8: -1, p9: -1, bir: -1 },          // best CPU level beaten per mode
  tricks: {},                                    // id -> { done, tries, best }
  daily: {},                                     // 'YYYY-MM-DD' -> { id, done, tries }
  streak: 0, lastDaily: null,
  opts: { mode: 'p8', opp: 'cpu', level: 1, target: 40, names: ['Giocatore 1', 'Giocatore 2'], cloth: 'verde', aimLine: true, cam: '3d' },
});
export function blLoad() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      return {
        ...d, ...s,
        modes: { p8: { ...d.modes.p8, ...(s.modes?.p8 || {}) }, p9: { ...d.modes.p9, ...(s.modes?.p9 || {}) }, bir: { ...d.modes.bir, ...(s.modes?.bir || {}) } },
        beaten: { ...d.beaten, ...(s.beaten || {}) }, tricks: { ...(s.tricks || {}) }, daily: { ...(s.daily || {}) },
        opts: { ...d.opts, ...(s.opts || {}), names: Array.isArray(s.opts?.names) ? s.opts.names.slice(0, 2) : d.opts.names },
      };
    }
  } catch {}
  return d;
}
export function blSave(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} return p; }
export const BL_KEY = KEY;
