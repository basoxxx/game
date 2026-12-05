// Orda extra modes — the light half of modes.js: dates, the daily's identity (no level generation), missions,
// achievements and the saved progress. The Baso Hub launcher imports this (through modes-entries.js) so the
// first paint does not carry the level generator; modes.js re-exports everything here.
import { hashStr } from './hash.js';
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- Sfida del giorno
export const ORDA_EPOCH = new Date(2026, 10, 1); // daily #1 = 1 November 2026
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function parseDay(key) { const [y, m, dd] = key.split('-').map(Number); return new Date(y, m - 1, dd); }
export const dayNumber = (d = new Date()) => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - ORDA_EPOCH) / 86400000) + 1;
export function addDays(key, n) { const d = parseDay(key); d.setDate(d.getDate() + n); return dayKey(d); }
// weekday ramp: Monday gentle, Sunday spicy
const WEEK_D = [0.85, 0.35, 0.45, 0.5, 0.6, 0.65, 0.75]; // Sun … Sat
export const GEN_VERSION = 4; // 4: deterministic maths in the Sim (same daily in every browser)
// a standard loadout for the daily: everyone plays it with the same cannon (and it is tuned for it)
export const DAILY_LOADOUT = { up: { rate: 2, shot: 1, hp: 2, speed: 2, charge: 2, armor: 2 }, champ: 'colosso', champLvl: 1 }; // bump when the generator changes (invalidates cached dailies)
// The daily level is the same for everybody: seed from the date, difficulty from the weekday. The
// generated level is cached (generation plays a few headless matches).
export function dailyInfo(d = new Date()) {
  const key = dayKey(d), date = parseDay(key);
  const difficulty = WEEK_D[date.getDay()];
  return { key, num: dayNumber(date), seed: hashStr(`orda-daily:${key}`) % 1000000 + 1, difficulty, reward: 60 + Math.round(difficulty * 60) };
}
export const streakBonus = (streak) => Math.min(100, Math.max(0, streak - 1) * 10);

// ---------------------------------------------------------------- missions & achievements
// check(r, s): r = the match result just finished (may be null), s = the modes store (cumulative)
const A = (id, name, desc, coins, icon, goal, val) => ({ id, name, desc, coins, icon, goal, val });
export const ACHIEVEMENTS = [
  A('folla100', 'Piccola folla', 'Moltiplica la tua orda fino a 100 omini in campo', 30, 'users', 100, (s) => s.bestCrowd),
  A('folla500', 'Esplosione di omini', 'Moltiplica la tua orda fino a 500 omini in campo', 120, 'burst', 500, (s) => s.bestCrowd),
  A('folla1500', 'Marea umana', 'Moltiplica la tua orda fino a 1.500 omini in campo', 350, 'burst', 1500, (s) => s.bestCrowd),
  A('vittoria', 'Prima breccia', 'Distruggi una base nemica', 25, 'flag', 1, (s) => s.wins),
  A('nochamp', 'Solo fanteria', 'Vinci senza usare campioni', 80, 'shield', 1, (s) => s.winsNoChamp),
  A('trestelle', 'Tre stelle', 'Vinci un livello con 3 stelle', 60, 'star', 1, (s) => s.threeStars),
  A('pulita', 'Cannone intatto', 'Vinci senza che un rosso tocchi il tuo cannone', 90, 'shield', 1, (s) => s.cleanWins),
  A('torri', 'Abbattitorri', 'Abbatti 3 torri nemiche in una sola partita', 70, 'target', 3, (s) => s.bestTowers),
  A('lampo', 'Lampo', 'Vinci con più di metà del tempo ancora sul timer', 90, 'bolt', 1, (s) => s.fastWins),
  A('giorno1', 'Sfidante', 'Completa una Sfida del giorno', 40, 'calendar', 1, (s) => s.dailyDone),
  A('serie3', 'Abitudine', 'Gioca la Sfida del giorno 3 giorni di fila', 100, 'flame', 3, (s) => s.bestStreak),
  A('serie7', 'Settimana di fuoco', 'Gioca la Sfida del giorno 7 giorni di fila', 300, 'flame', 7, (s) => s.bestStreak),
  A('onde5', 'Resistente', 'Supera 5 ondate in Infinita', 60, 'hourglass', 5, (s) => s.bestWave),
  A('onde10', 'Inarrestabile', 'Supera 10 ondate in Infinita', 160, 'hourglass', 10, (s) => s.bestWave),
  A('onde20', 'Leggenda dell’Orda', 'Supera 20 ondate in Infinita', 450, 'trophy', 20, (s) => s.bestWave),
  A('perk8', 'Collezionista', 'Accumula 8 potenziamenti in una corsa Infinita', 100, 'palette', 8, (s) => s.bestPerks),
  A('esercito', 'Esercito', 'Lancia 10.000 omini in totale', 80, 'users', 10000, (s) => s.figures),
  A('legione', 'Legione', 'Lancia 100.000 omini in totale', 300, 'users', 100000, (s) => s.figures),
];
export function achState(s) {
  return ACHIEVEMENTS.map((a) => { const v = +a.val(s) || 0; return { ...a, have: v, done: v >= a.goal, claimed: !!s.claimed?.[a.id], pct: Math.min(1, v / a.goal) }; });
}

// ---------------------------------------------------------------- persistence (own key, merges with defaults)
const KEY = 'sala_orda_modes_v1';
const DEF = () => ({ daily: {}, streak: 0, bestStreak: 0, lastDaily: '', endless: [], run: null, claimed: {}, bestCrowd: 0, bestTowers: 0, wins: 0, winsNoChamp: 0, threeStars: 0, cleanWins: 0, fastWins: 0, dailyDone: 0, bestWave: 0, bestPerks: 0, figures: 0, coinsEarned: 0 });
export function omLoad() {
  try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d && typeof d === 'object') { const x = { ...DEF(), ...d }; x.daily = { ...(d.daily || {}) }; x.claimed = { ...(d.claimed || {}) }; x.endless = Array.isArray(d.endless) ? d.endless : []; return x; } } catch {}
  return DEF();
}
export function omSave(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} return s; }

// The core's Sim.result() → what the modes keep. { win, why, time, left, cannonHp, cannonMax, baseHp,
// baseMax, sent, cloned, kills, towers, champs, ... } plus maxCrowd (sampled by the modes screen).
export function normResult(raw = {}, L = {}) {
  const won = !!(raw.won ?? raw.win);
  const baseMax = raw.baseMax || L.base?.hp || 1;
  const figures = raw.figures ?? (raw.sent ?? raw.figuresSent ?? 0) + (raw.cloned || 0);
  return {
    won, why: raw.why || '', time: raw.time ?? (raw.timeMs ? raw.timeMs / 1000 : 0), left: raw.left || 0, stars: raw.stars ?? 0,
    figures, maxCrowd: Math.max(raw.maxCrowd || 0, raw.left || 0), kills: Math.round(raw.kills || 0), towers: raw.towers || 0,
    champs: raw.champs ?? raw.champions ?? 0, cannonHp: raw.cannonHp ?? 0, cannonMax: raw.cannonMax ?? 0,
    baseHpPct: clamp((raw.baseHp ?? (won ? 0 : baseMax)) / baseMax, 0, 1), coins: raw.coins || 0, quit: !!raw.quit,
  };
}
// fold a finished match into the cumulative stats (every mode feeds missions)
export function recordMatch(s, r, level) {
  s.figures += r.figures || 0;
  s.bestCrowd = Math.max(s.bestCrowd, r.maxCrowd || 0);
  s.bestTowers = Math.max(s.bestTowers, r.towers || 0);
  if (r.won) {
    s.wins++;
    if (!r.champs) s.winsNoChamp++;
    if (r.stars >= 3 && !level?.endless) s.threeStars++;
    if (r.cannonMax && r.cannonHp >= r.cannonMax) s.cleanWins++;
    if (!level?.endless && level?.time && r.time < level.time / 2) s.fastWins++;
  }
  return s;
}
// daily: the first finished attempt of the day is the official one; later ones are practice
export function recordDaily(s, spec, r) {
  const prev = s.daily[spec.key];
  if (prev?.official) { prev.practice = (prev.practice || 0) + 1; prev.bestPractice = Math.max(prev.bestPractice || 0, r.figures || 0); return { official: false, bonus: 0 }; }
  const yesterday = addDays(spec.key, -1);
  s.streak = s.lastDaily === yesterday ? s.streak + 1 : s.lastDaily === spec.key ? s.streak : 1;
  s.lastDaily = spec.key;
  s.bestStreak = Math.max(s.bestStreak, s.streak);
  s.dailyDone++;
  const bonus = r.won ? spec.reward + streakBonus(s.streak) : Math.round(spec.reward / 3);
  s.daily[spec.key] = { official: true, won: !!r.won, stars: r.stars || 0, figures: r.figures || 0, maxCrowd: r.maxCrowd || 0, time: Math.round(r.time || 0), baseHpPct: r.baseHpPct ?? (r.won ? 0 : 1), num: spec.num, practice: 0 };
  return { official: true, bonus };
}
// streak is alive if the last official daily was today or yesterday
export function liveStreak(s, today = dayKey()) { return s.lastDaily === today || s.lastDaily === addDays(today, -1) ? s.streak : 0; }
