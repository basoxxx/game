// Cingoli — persistent progress (stars per room, records, settings). Tiny on purpose: the Baso Hub entry
// reads it without pulling in three.js or the game.
const KEY = 'baso_cingoli_v1';
const DEF = () => ({
  stars: {}, best: {}, games: 0, wins: 0, kills: 0, rounds: 0,
  mode: 'campagna', room: 1, diff: 'normale', n: 2, target: 3, arena: -1,
  seats: ['mouse', 'cpu', 'cpu', 'cpu'], guide: true, touch: 'auto',
  daily: {},
  online: { kind: 'battaglia', cpu: true, sides: 'contro' },
});
export function cgLoad() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      const out = { ...d, ...s, stars: { ...(s.stars || {}) }, best: { ...(s.best || {}) }, daily: { ...(s.daily || {}) }, online: { ...d.online, ...(s.online && typeof s.online === 'object' ? s.online : {}) } };
      out.seats = d.seats.map((x, i) => (typeof s.seats?.[i] === 'string' ? s.seats[i] : x));
      return out;
    }
  } catch {}
  return d;
}
export function cgSave(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} return p; }
export const totalStars = (p) => Object.values(p.stars || {}).reduce((s, v) => s + (v | 0), 0);
export const roomsDone = (p) => Object.values(p.stars || {}).filter((v) => v > 0).length;
// room n is playable once the previous one has at least one star (room 1 is always open)
export const roomOpen = (p, n) => n <= 1 || (p.stars?.[n - 1] || 0) > 0 || (p.stars?.[n] || 0) > 0;
