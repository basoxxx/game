// Raffica — persistent progress (stars, records, gettoni, perks, loadout, cosmetics, seats, daily).
// Tiny and light on purpose: the Baso Hub entry reads it without pulling in three.js or the game.
const KEY = 'baso_raffica_v1';
const DEF = () => ({
  v: 1, gettoni: 0, games: 0, wins: 0, kills: 0, bosses: 0, playT: 0, bestCombo: 0,
  stars: {}, mbest: {}, best: {}, daily: {}, perks: [],
  weapon: 'chiodi', gadget: 'torretta', diff: 'normale', arena: 'serra', mission: 1,
  shell: 'arancio', trail: 'scintille', shot: 'auto',
  owned: { shell: ['arancio', 'menta'], trail: ['nessuna', 'scintille'], shot: ['auto'] },
  coop: { n: 2, seats: null, mode: 'sopravvivenza', shells: ['arancio', 'menta', 'cobalto', 'fragola'] },
  online: { mode: 'sopravvivenza' },
  opt: { autoAim: null, shake: true },
  seen: { intro: false },
});
export function rfLoad() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      const o = s.owned || {};
      return {
        ...d, ...s,
        stars: { ...(s.stars || {}) }, mbest: { ...(s.mbest || {}) }, best: { ...(s.best || {}) }, daily: { ...(s.daily || {}) },
        perks: Array.isArray(s.perks) ? s.perks.slice() : [],
        owned: { shell: [...new Set([...d.owned.shell, ...(o.shell || [])])], trail: [...new Set([...d.owned.trail, ...(o.trail || [])])], shot: [...new Set([...d.owned.shot, ...(o.shot || [])])] },
        coop: { ...d.coop, ...(s.coop || {}) }, online: { ...d.online, ...(s.online || {}) }, opt: { ...d.opt, ...(s.opt || {}) }, seen: { ...d.seen, ...(s.seen || {}) },
      };
    }
  } catch {}
  return d;
}
export function rfSave(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} return p; }
export const RF_KEY = KEY;
