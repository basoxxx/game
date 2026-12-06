import './styles/main.css';
import { App, lazyScreens, preloadScreens } from './app.js';
import { hubScreens, HUB_GAMES } from './hub/registry.js';
import { getProfile } from './platform/profile.js';
// first paint needs only the shell + the Baso Hub launcher; the Apex menu, the title screen and the
// game engine are code-split (the menu chunk is warmed first, on idle)
import { launchTarget, launchParams } from './screens/launcher.js';
import * as Audio from './ui/audio.js';
import { warmAudio } from './ui/audio.js';
import { S, saveGame } from './engine/state.js';
import { ensureQuality } from './ui/quality.js';
import { loadStage } from './ui/stage3d.js';
import { gfxTier } from './ui/quality.js';
import { initOrientation } from './ui/orient.js';
const audioDebug = Audio.audioDebug;

// Everything else is code-split and arrives on demand (and on idle, right after the menu is up).
// Screens that import each other share a loader. A screen id that is not listed here and not
// registered eagerly makes the router load every group before giving up.
const career = () => Promise.all([import('./screens/hub.js'), import('./screens/info.js'), import('./screens/car.js'), import('./screens/team.js'), import('./screens/results.js'), import('./screens/seasonend.js')]);
lazyScreens({
  menu: () => import('./screens/menu.js'),
  intro: () => import('./screens/intro.js'),
  newgame: () => import('./screens/newgame.js'),
  settings: () => import('./screens/settings.js'),
  howto: () => import('./screens/howto.js'),
  quickrace: () => import('./screens/quickrace.js'),
  challenges: () => import('./screens/challenges.js'),
  ...Object.fromEntries(['mode-champ', 'mode-champ-new', 'mode-tp', 'mode-daily', 'mode-debrief'].map((id) => [id, () => import('./screens/challenges.js')])),
  derby: () => import('./screens/derby.js'),
  voragine: () => import('./screens/voragine.js'),
  orda: () => import('./screens/orda.js'),
  'orda-modes': () => import('./screens/orda-modes.js'),
  'orda-base': () => import('./orda/base/screen.js'),
  'orda-versus': () => import('./screens/orda-versus.js'), // Orda · 2 giocatori
  weekend: () => import('./screens/weekend.js'),
  rally: () => import('./screens/rallyweekend.js'),
  pitwall: () => import('./screens/pitwall.js'),
  profile: () => import('./screens/profile.js'),
  coop: () => import('./screens/coop.js'), // Apex co-op: join a friend's game / waiting room
  ...hubScreens, // plug-in games of the Baso Hub (src/hub/games/*.js)
  ...Object.fromEntries(['hub', 'inbox', 'standings', 'calendar', 'career', 'halloffame', 'car', 'drivers', 'market', 'staff', 'finance', 'paddock', 'results', 'seasonend'].map((id) => [id, career])),
});

App.init();
initOrientation();
// the Baso Hub comes first; ?game=… opens a game directly, ?intro forces the Apex title screen
App.go(launchTarget() || (new URLSearchParams(location.search).has('intro') ? 'intro' : 'launcher'), launchParams());
window.addEventListener('beforeunload', () => { if (S()) saveGame(); });
window.__apex = { App, S, audio: audioDebug, sound: Audio, perf: { boot: performance.now() } };
// Muretto box: a pit wall window opened on this computer finds the game by itself (no network involved)
// (never in a co-op guest's window: it would answer its own hello)
if (!new URLSearchParams(location.search).has('pitwall') && !new URLSearchParams(location.search).has('coop') && typeof BroadcastChannel !== 'undefined') {
  const pw = new BroadcastChannel('apex-pitwall');
  pw.onmessage = (e) => { if (window.__apexCoopGuest) return; if (e.data?.role === 'viewer' && e.data.t === 'hello') { pw.close(); import('./pitwall/host.js').then((m) => m.startHost()).catch((x) => console.warn('pitwall', x)); } };
}

// Apex co-op: a host window reloaded while hosting arms the co-op again (sessionStorage)
try { if (sessionStorage.getItem('apex_coop_host') && !new URLSearchParams(location.search).has('coop')) import('./coop/host.js').then((m) => m.rearmCoop()).catch((x) => console.warn('coop', x)); } catch { /* */ }

// Idle warm-up: quality probe (first run only), then the screen chunks in the order a player meets them
const idle = (fn, t = 1200) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: t }) : setTimeout(fn, 200));
// On a metered / slow connection (Save-Data, 2G-3G) only the light screens are warmed: the race
// screens pull in three.js and the 3D views (~800 kB), which then load when a race is opened.
const conn = navigator.connection || {};
const lean = !!conn.saveData || /(^|-)(2g|3g)$/.test(conn.effectiveType || '');
idle(() => warmAudio(), 2500); // the synthesis engine is its own chunk: fetched after the first paint
// Only an Apex session (opened on an Apex screen, or the Apex was the last game played) warms the Apex screens and the
// 3D stage (~2.7 MB with three.js). Anyone else starts on the Hub or another game: the Hub cold boot stays light and
// only the chunk of the game last played is warmed (the rest loads when a game is opened).
const bootTarget = launchTarget();
const lastPlayed = (() => { try { return getProfile().recent[0] || null; } catch { return null; } })();
const APEX_SCREENS = new Set(['menu', 'intro', 'newgame', 'settings', 'howto', 'quickrace', 'challenges', 'weekend', 'rally', 'hub', 'mode-champ', 'mode-champ-new', 'mode-tp', 'mode-daily', 'mode-debrief', 'coop', 'pitwall', 'apex']);
const apexSession = bootTarget ? APEX_SCREENS.has(bootTarget) : lastPlayed === 'apex';
const lastScreen = (() => { // screen id of the game last played, when it is not Apex
  if (bootTarget || !lastPlayed || lastPlayed === 'apex') return null;
  if (['derby', 'voragine', 'orda'].includes(lastPlayed)) return lastPlayed;
  const h = HUB_GAMES.find((x) => x.id === lastPlayed);
  return h ? (h.deepLink || Object.keys(h.screens || {})[0] || null) : null;
})();
// devtools.js (window.__apex.simRound & co) statically pulls the whole Apex engine (~370 kB): only for Apex sessions,
// automation (tests) or ?debug; elsewhere the Hub does not download it
const wantDev = apexSession || !!navigator.webdriver || new URLSearchParams(location.search).has('debug');
const installDev = () => (wantDev ? import('./devtools.js').then((m) => m.install(window.__apex)) : null);
idle(() => {
  if (!apexSession) {
    // quality probe (cheap) + the last game's screen chunk
    (lastScreen ? preloadScreens([lastScreen]) : Promise.resolve()).catch((e) => console.warn('preload', e))
      .then(() => ensureQuality()).then(() => { window.__apex.perf.quality = performance.now(); })
      .then(installDev).catch((e) => console.warn('preload', e));
    return;
  }
  preloadScreens(['menu']).catch((e) => console.warn('preload', e)).then(() => ensureQuality()).then(() => {
    window.__apex.perf.quality = performance.now();
    preloadScreens(lean ? ['newgame', 'hub', 'settings'] : ['intro', 'newgame', 'hub', 'settings', 'howto', 'quickrace', 'challenges', 'weekend', 'rally'])
      .then(() => { window.__apex.perf.preloaded = performance.now(); if (gfxTier() !== 'low' && !lean) loadStage().catch(() => {}); })
      .then(installDev).catch((e) => console.warn('preload', e));
  });
});

// PWA offline support (public/sw.js): not in the Electron app (window.apex), not on file://, not in dev, and not
// under automation (webdriver) unless the URL carries ?sw, so the browser tests never run against a stale cache.
try {
  const qs = new URLSearchParams(location.search);
  if (import.meta.env.PROD && 'serviceWorker' in navigator && !window.apex && /^https?:$/.test(location.protocol) && !qs.has('nosw') && (!navigator.webdriver || qs.has('sw'))) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('sw', e)); }, { once: true });
  }
} catch { /* */ }
