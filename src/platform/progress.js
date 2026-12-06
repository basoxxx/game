// Baso Hub progress: report(gameId, {type}) turns what happens in a game into XP, levels and achievement
// toasts. App is injected (initProgress) so this file stays free of src/app.js.
//   type 'play'  +5 XP   a game screen was entered (src/app.js reports it automatically)
//   type 'win'   +20 XP  a match/level won          type 'score' +10 XP  a personal record
//   type 'daily' +30 XP  a daily challenge finished (once per game per day; the launcher also syncs it
//                        from the entry's daily() so games need no hook)
//   type 'ach'   +25 XP  explicit game achievement {id, name?}
import { getProfile, saveProfile, levelOf, dayKey, dailyStreak } from './profile.js';
import { GLOBAL_ACHIEVEMENTS } from './achievements.js';

let App = null;
const gameAch = new Map(); // gameId -> [{id,name,desc,plays?,wins?,scores?}]
const names = new Map();
const XP = { play: 5, win: 20, score: 10, daily: 30, ach: 25 };

export function initProgress(app, games = []) {
  App = app;
  for (const g of games) { names.set(g.id, g.title); if (g.achievements?.length) gameAch.set(g.id, g.achievements); }
}
const toast = (title, text, type = 'good') => { try { App?.toast?.(title, text, type); } catch { /* */ } };

const stat = (p, id) => (p.stats[id] ||= { plays: 0, wins: 0, scores: 0, ach: {} });
function unlock(p, key, a, label) {
  if (p.ach[key]) return 0;
  p.ach[key] = Date.now();
  toast('Obiettivo sbloccato', `${label ? `${label} · ` : ''}${a.name}: ${a.desc}`);
  return a.xp ?? 25;
}
function evaluate(p, gameId) {
  for (let n = 0, again = true; again && n < 4; n++) { // an achievement's XP can unlock a level achievement
    again = false;
    for (const a of GLOBAL_ACHIEVEMENTS) {
      if (p.ach[a.id] || !a.test(p)) continue;
      const x = unlock(p, a.id, a); p.xp += x; p.level = levelOf(p.xp); again = true;
    }
  }
  const s = p.stats[gameId];
  if (!s) return;
  for (const a of gameAch.get(gameId) || []) {
    const key = `${gameId}:${a.id}`;
    if (p.ach[key]) continue;
    if ((a.plays && s.plays >= a.plays) || (a.wins && s.wins >= a.wins) || (a.scores && s.scores >= a.scores)) { p.xp += unlock(p, key, a, names.get(gameId)); p.level = levelOf(p.xp); }
  }
}

export function report(gameId, ev = {}) {
  if (!gameId) return null;
  const type = ev.type || 'play';
  const p = getProfile(), before = p.level;
  const s = stat(p, gameId);
  let gain = XP[type] ?? 0;
  if (type === 'play') {
    s.plays++; s.last = Date.now();
    p.recent = [gameId, ...p.recent.filter((x) => x !== gameId)].slice(0, 8);
  } else if (type === 'win') s.wins++;
  else if (type === 'score') s.scores++;
  else if (type === 'daily') {
    const day = (p.dailies[dayKey()] ||= []);
    if (day.includes(gameId)) gain = 0; else day.push(gameId);
    for (const key of Object.keys(p.dailies).sort().slice(0, -60)) delete p.dailies[key];
  } else if (type === 'ach' && ev.id) {
    if (s.ach[ev.id]) gain = 0; else { s.ach[ev.id] = Date.now(); toast('Obiettivo sbloccato', `${names.get(gameId) || gameId} · ${ev.name || ev.id}`); }
  }
  p.xp += gain; p.level = levelOf(p.xp);
  evaluate(p, gameId);
  saveProfile(p);
  if (p.level > before) toast(`Livello ${p.level}!`, `${p.xp.toLocaleString('it-IT')} XP totali nel Baso Hub.`);
  return p;
}

// Launcher hook: every game whose daily() is done today but not logged yet gets credited once.
export function syncDailies(games) {
  const p = getProfile(), k = dayKey();
  let n = 0;
  for (const g of games) {
    if (!g.daily || p.dailies[k]?.includes(g.id)) continue;
    let d = null; try { d = g.daily(); } catch { /* a broken entry must not break the hub */ }
    if (d?.done) { report(g.id, { type: 'daily' }); n++; }
  }
  return { credited: n, streak: dailyStreak(getProfile()) };
}

// screen id -> game id, for the automatic 'play' report on entering a game screen
const BUILTIN = { menu: 'apex', intro: 'apex', newgame: 'apex', quickrace: 'apex', challenges: 'apex', weekend: 'apex', rally: 'apex', derby: 'derby', voragine: 'voragine', orda: 'orda', 'orda-modes': 'orda', 'orda-versus': 'orda', 'orda-base': 'orda' };
let screenMap = null;
export function registerScreens(hubGames) {
  screenMap = { ...BUILTIN };
  for (const g of hubGames) for (const s of [...Object.keys(g.screens || {}), g.deepLink].filter(Boolean)) screenMap[s] = g.id;
}
export const gameOfScreen = (id) => (screenMap || BUILTIN)[id] || null;

// App.go hook: only a real entry (coming from outside the game) counts as a play
let lastGame = null;
export function onScreen(id) {
  const g = gameOfScreen(id);
  if (g && g !== lastGame) { try { report(g, { type: 'play' }); } catch (e) { console.warn('progress', e); } }
  lastGame = g;
  return g;
}

// re-check the global achievements (favourites, profile name…) outside a report()
export function checkAchievements() { const p = getProfile(); evaluate(p, null); saveProfile(p); }
