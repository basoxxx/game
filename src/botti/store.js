// Botti — persistent progress (stars per level, records, menu settings). Tiny on purpose: the Baso Hub entry
// reads it without pulling in three.js or the game.
const KEY = 'baso_botti_v1';
const DEF = () => ({
  stars: {}, best: {}, games: 0, wins: 0, rounds: 0, kills: 0, bosses: 0,
  mode: 'battaglia', level: 1, diff: 'normale', n: 4, target: 3, arena: 'classica', roundTime: 90,
  seats: ['kb1', 'cpu', 'cpu', 'cpu'], chars: [0, 1, 2, 3],
  online: { n: 4, cpu: true },
  daily: {},
});
export function btLoad() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      const out = { ...d, ...s, stars: { ...(s.stars || {}) }, best: { ...(s.best || {}) }, daily: { ...(s.daily || {}) }, online: { ...d.online, ...(s.online || {}) } };
      out.seats = d.seats.map((x, i) => (typeof s.seats?.[i] === 'string' ? s.seats[i] : x));
      out.chars = d.chars.map((x, i) => (Number.isInteger(s.chars?.[i]) && s.chars[i] >= 0 && s.chars[i] < 4 ? s.chars[i] : x));
      return out;
    }
  } catch {}
  return d;
}
export function btSave(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} return p; }
export const totalStars = (p) => Object.values(p.stars || {}).reduce((s, v) => s + (v | 0), 0);
export const levelsDone = (p) => Object.values(p.stars || {}).filter((v) => v > 0).length;
// level n is playable once the previous one has a star (level 1 always open)
export const levelOpen = (p, n) => n <= 1 || (p.stars?.[n - 1] || 0) > 0 || (p.stars?.[n] || 0) > 0;
