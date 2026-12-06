// Calcetto Baso — persistent progress (records, cup, daily penalties, options). Tiny on purpose:
// the Baso Hub entry reads it without pulling in three.js or the game.
const KEY = 'baso_calcetto_v1';
const DEF = () => ({
  games: 0, wins: 0, draws: 0, goalsFor: 0, goalsAgainst: 0, cups: 0, bestStreak: 0, streak: 0, rigoriBest: 0, hockey: { games: 0, wins: 0 },
  team: 'stelle', opp: 'pomodori', diff: 'normale', time: 180, per: 1, mode: 'amichevole',
  players: 1, seatTeam: [0, 1, 0, 1], devs: null, cup: null, trophies: [], daily: {}, league: null, lgSize: 6, titles: 0, rigoriLog: [], rigoriStats: { sessions: 0, goals: 0, kicks: 0 },
  opt: { replay: true, assist: true },
});
export function cbLoad() {
  const d = DEF();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') return { ...d, ...s, hockey: { ...d.hockey, ...(s.hockey || {}) }, opt: { ...d.opt, ...(s.opt || {}) }, daily: { ...(s.daily || {}) }, rigoriLog: [...(s.rigoriLog || [])], rigoriStats: { ...d.rigoriStats, ...(s.rigoriStats || {}) }, trophies: [...(s.trophies || [])], seatTeam: s.seatTeam?.length === 4 ? s.seatTeam : d.seatTeam };
  } catch {}
  return d;
}
export function cbSave(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} return p; }
