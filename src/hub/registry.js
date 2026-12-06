// Plug-in games for the Baso Hub. Every file in src/hub/games/*.js default-exports one entry, so new
// games are added without touching the launcher, main.js or app.js (no merge conflicts between them).
// Keep entry files LIGHT (no three.js, no game code): only metadata, a small store read for stat(),
// and dynamic imports for the screens. Never import src/app.js from an entry (App is passed in).
//
// export default {
//   id: 'kart', order: 10, category: 'Corse' | 'Arcade' | 'Puzzle' | 'Party' | ...,
//   section: 'Kart', title: 'Kart Baso', genre: 'Corse arcade', accent: '#ff3b6b',
//   desc: 'one-line pitch', stat: () => 'progress line (string, may be HTML-escaped already)',
//   cover: 'covers/kart.webp',              // optional, rendered key art in public/covers
//   art: () => '<svg viewBox="0 0 320 180">…</svg>', // optional fallback art
//   play: (App) => App.go('kart', { from: 'launcher' }),
//   modes: [{ id, icon, name, desc: string | () => string, tag?, when?: () => bool, go: (App) => … }],
//   screens: { kart: () => import('../../screens/kart.js') },   // lazy screens to register
//   ownGL: ['kart'],                         // screens with their own WebGL context (hub 3D is released)
//   moods: { kart: 'derby' },                // music mood per screen (src/ui/audio.js themes)
//   deepLink: 'kart',                        // ?game=<id> opens this screen
//
//   Platform fields (all optional; the Home view of the launcher and src/platform/ read them):
//   tags: ['arcade', 'puzzle', ...],         // search and filter chips (lowercase italian words)
//   players: { local: [1, 4], online: [2, 4] },  // [min, max]; omit `online` when there is no online mode.
//                                            // local max > 1 or an online range puts the game in "Gioca insieme"
//   online: true,                            // shorthand: online play exists (needed to appear in "Entra con codice")
//                                            // an online game opens with App.go(screen, { from:'launcher', join: CODE })
//                                            // when the player enters a code (?join=CODE&g=<id> does the same at boot)
//   daily: () => ({ name: 'Arena del giorno', done: bool, go: (App) => App.go(...) }),
//                                            // today's challenge: listed under "Sfide di oggi"; when done is true the
//                                            // launcher credits XP and the streak once (no game hook needed). Keep it cheap.
//   achievements: [{ id, name, desc, plays?, wins?, scores? }],
//                                            // unlocked when the per-game counters (progress.report) reach the numbers,
//                                            // or explicitly with report(id, { type: 'ach', id })
//   Report events from a game with: import { report } from '../platform/progress.js'; report('<id>', { type: 'win' })
//   (types play | win | score | daily | ach). Entering a game screen already reports 'play' by itself.
// }
const mods = import.meta.glob('./games/*.js', { eager: true });
export const HUB_GAMES = Object.values(mods).map((m) => m.default).filter((g) => g && g.id).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
export const hubScreens = Object.assign({}, ...HUB_GAMES.map((g) => g.screens || {}));
export const hubOwnGL = new Set(HUB_GAMES.flatMap((g) => g.ownGL || []));
export const hubMoods = Object.assign({}, ...HUB_GAMES.map((g) => g.moods || {}));
