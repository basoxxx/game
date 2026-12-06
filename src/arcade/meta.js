// Arcade Baso — catalogue: the seven games, the shared cosmetics (colours + trails, bought once with the
// coins of every game), the daily challenge and the coin payouts. Pure data: the hub entry imports it.
import { hashStr, rng, todayKey } from './rng.js';
import { GAMES, GAME_IDS, TWISTS, dailyGame, dailySpec } from './meta-lite.js';
export { GAMES, GAME_IDS, TWISTS, dailyGame, dailySpec } from './meta-lite.js'; // light part, kept apart so the Baso Hub entry does not pull this whole file



// colours for every player avatar: [main, accent, glow]
export const SKINS = [
  { id: 'neon', name: 'Neon', cost: 0, c: ['#36e0ff', '#ffffff', '#36e0ff'] },
  { id: 'brace', name: 'Brace', cost: 0, c: ['#ff5a2f', '#ffd23f', '#ff7a2f'] },
  { id: 'menta', name: 'Menta', cost: 150, c: ['#3dffb0', '#0b5f4a', '#3dffb0'] },
  { id: 'ametista', name: 'Ametista', cost: 200, c: ['#a65bff', '#ffd1ff', '#c07bff'] },
  { id: 'corallo', name: 'Corallo', cost: 250, c: ['#ff5f8f', '#fff0d0', '#ff7aa8'] },
  { id: 'ghiaccio', name: 'Ghiaccio', cost: 300, c: ['#d8f4ff', '#3f8cff', '#9fdcff'] },
  { id: 'notte', name: 'Notte', cost: 350, c: ['#2a2f5a', '#7d8cff', '#5d6bff'] },
  { id: 'oro', name: 'Oro', cost: 600, c: ['#ffcc1a', '#fff6c8', '#ffd84d'] },
  { id: 'arcobaleno', name: 'Arcobaleno', cost: 900, c: ['#ff3b6b', '#ffd23f', '#36e0ff'], rainbow: true },
];
export const TRAILS = [
  { id: 'scintille', name: 'Scintille', cost: 0, desc: 'Scia di scintille del tuo colore' },
  { id: 'stelle', name: 'Stelline', cost: 180, desc: 'Piccole stelle dorate' },
  { id: 'cuori', name: 'Cuoricini', cost: 220, desc: 'Scia rosa e calda' },
  { id: 'fiamme', name: 'Fiamme', cost: 320, desc: 'Lingue di fuoco arancioni' },
  { id: 'prisma', name: 'Prisma', cost: 500, desc: 'Tutti i colori dello spettro' },
];
export const skinOf = (id) => SKINS.find((s) => s.id === id) || SKINS[0];
export const trailOf = (id) => TRAILS.find((s) => s.id === id) || TRAILS[0];
export const trailColor = (trail, skin, k) => {
  switch (trail) {
    case 'stelle': return '#ffe27a';
    case 'cuori': return k % 2 ? '#ff6fa8' : '#ffb0d0';
    case 'fiamme': return ['#ff3b1f', '#ff8a1f', '#ffd23f'][k % 3];
    case 'prisma': return ['#ff3b6b', '#ffd23f', '#3dffb0', '#36e0ff', '#a65bff'][k % 5];
    default: return skinOf(skin).c[2];
  }
};

