// Assalto Baso — Alieni: shared data of the three alien modes (pure data and pure functions: no DOM, no
// three.js, no sim). The modes themselves are in alieni.js, the view plugin in alieni-view.js, the maps in
// alieni-maps.js, the menu in ../alieni-menu.js.
//   Fiction (original): the "Sciame" is an invading fleet of light-made creatures. They are not alive in the
//   usual sense: when tagged out they dissolve into light (no blood, no remains).
//   alieni      PvE co-op 1-4: endless waves at the Cittadella (city block) or aboard the Astronave.
//   invasione   campaign of short missions (defend, board the ship in low gravity, capture, destroy, boss).
//   umani       PvP "Umani contro alieni": asymmetric teams, the aliens cloak and fly with a jetpack.
import { WEAPONS, TICK } from '../meta.js';

export const DT = TICK;

// ───────── alien energy weapons (pickups). They go in the primary slot; the player's old primary moves to slot 3 of
// the gun list (guns[2]: reachable with the wheel / Q cycling). shieldMul: how much of a shielded alien's shield one point of damage removes.
WEAPONS.plasma = {
  id: 'plasma', name: 'Fucile al plasma', kind: 'Arma aliena', slot: 0, cost: 0, kill: 400, mag: 30, reserve: 120, reload: 2.0, rate: 8, auto: true,
  dmg: 24, pellets: 1, fall: [22, 60, 0.75], head: 1.9, ap: 0.7, spread: [0.016, 0.006], move: 0.03, jumpSp: 0.08, rec: { p: 0.007, y: 0.004, max: 0.05, back: 9 },
  speed: 1, zoom: 0.82, range: 120, shieldMul: 0.6, energy: true, tint: '#7dffd8', desc: 'Bolle di plasma: cadenza media, bene contro gli sciami, male contro gli scudi.',
};
WEAPONS.raggio = {
  id: 'raggio', name: 'Raggio', kind: 'Arma aliena', slot: 0, cost: 0, kill: 400, mag: 120, reserve: 240, reload: 2.6, rate: 24, auto: true,
  dmg: 7.5, pellets: 1, fall: [30, 80, 0.9], head: 1.35, ap: 0.8, spread: [0.004, 0.002], move: 0.01, jumpSp: 0.03, rec: { p: 0.002, y: 0.001, max: 0.02, back: 12 },
  speed: 0.96, zoom: 0.8, range: 70, shieldMul: 2.2, energy: true, tint: '#ff7ad8', desc: 'Un raggio continuo e preciso: scioglie gli scudi in un attimo.',
};
export const ALIEN_GUNS = ['plasma', 'raggio'];
export const isAlienGun = (id) => id === 'plasma' || id === 'raggio';

// ───────── alien types. hp: multiplier of waveHp; spd: m/s (or a multiplier of walkSpeed); box: [low, high] of the body
// above the feet; hb: head (weak point) half-size; armour: share of the damage a body hit keeps.
export const ATYPES = {
  sciame: { id: 'sciame', name: 'Drone sciame', hp: 0.32, spd: 4.3, fixed: true, dmg: 11, h: 1.5, w: 0.34, box: [0.35, 1.35], hb: 0.3, pts: 20, fly: true },
  guerriero: { id: 'guerriero', name: 'Guerriero scudato', hp: 1.5, spd: 2.5, fixed: true, dmg: 10, h: 2.05, w: 0.4, box: [0, 2.05], hb: 0.2, pts: 90, shield: 1 },
  cecchino: { id: 'cecchino', name: 'Cecchino', hp: 0.75, spd: 3.1, fixed: true, dmg: 30, h: 1.95, w: 0.34, box: [0, 1.95], hb: 0.2, pts: 120 },
  camminatore: { id: 'camminatore', name: 'Camminatore', hp: 1, spd: 1.7, fixed: true, dmg: 26, h: 5.2, w: 1.35, box: [0.4, 5.2], hb: 0.95, pts: 600, armour: 0.5, boss: true },
};
export const AT = ['sciame', 'guerriero', 'cecchino', 'camminatore'];
export const PHASES = ['beam', 'chase', 'charge', 'fire', 'aim', 'blink', 'stomp', 'volley'];

// ───────── wave scaling (exported for the tests and the HUD)
export const waveCount = (w, n = 1) => Math.round((8 + 3 * w + 0.1 * w * w) * (1 + 0.5 * (Math.max(1, n) - 1)));
export const waveHp = (w) => Math.round(60 + 38 * (w - 1) + (w > 10 ? 14 * (w - 10) * (w - 10) / 4 : 0));
export const shieldOf = (w) => Math.round(45 + 14 * w);
export const walkScale = (w) => 1 + Math.min(0.35, 0.025 * w);
export const maxAlive = (n = 1) => Math.min(30, 14 + 5 * (Math.max(1, n) - 1));
export const spawnGap = (w) => Math.max(0.4, 1.9 - 0.07 * w);
export const isBossWave = (w) => w > 0 && w % 5 === 0;
export const bossHp = (w, n = 1) => Math.round(2200 * (w / 5) * (1 + 0.55 * (Math.max(1, n) - 1)));
// the boltss' damage and the sniper's grow gently with the wave
export const boltDmg = (w) => Math.round(9 + 0.9 * Math.min(w, 20));
export const snipeDmg = (w) => Math.round(30 + 1.4 * Math.min(w, 20));
// how many of each type a wave has (the boss is extra, in boss waves)
export function waveComp(w, n = 1) {
  const total = waveCount(w, n);
  const war = w >= 2 ? Math.floor(total * Math.min(0.34, 0.07 * (w - 1))) : 0;
  const snp = w >= 3 ? Math.min(Math.ceil(total * 0.18), 1 + Math.floor((w - 3) / 2) + (n > 1 ? 1 : 0)) : 0;
  const com = { sciame: Math.max(1, total - war - snp), guerriero: war, cecchino: snp, camminatore: isBossWave(w) ? 1 : 0 };
  return com;
}

// ───────── pickups
export const PICKS = {
  plasma: { id: 'plasma', name: 'Fucile al plasma', color: '#7dffd8', w: 4 },
  raggio: { id: 'raggio', name: 'Raggio', color: '#ff7ad8', w: 3 },
  gravita: { id: 'gravita', name: 'Granate gravitazionali', color: '#b08aff', w: 4 },
  cura: { id: 'cura', name: 'Cella di cura', color: '#7dff8a', w: 3 },
  munizioni: { id: 'munizioni', name: 'Munizioni', color: '#ffd25a', w: 2 },
};
export const PICK_IDS = Object.keys(PICKS);
export const GRAV_NADE = { life: 4.2, radius: 6.5, pull: 8, dps: 38, burst: 34, max: 4 };

// ───────── abilities of the alien players in Umani contro alieni
export const ABIL = { cloak: 6, fuelMax: 100, fuelUse: 55, fuelRegen: 24, thrust: 40, vyMax: 4.2, hp: 125 };

// ───────── missions of the "Invasione" campaign. kind: difesa (hold the generator for `time` s), distruggi (shoot all the
// cores), cattura (hold every antenna zone for `hold` s), boss (the walker). grav: share of normal gravity.
// spawn: gap seconds between two aliens, max alive per player count base, mix: weights of the types.
export const MISSIONS = [
  { id: 'blocco', name: 'Blocco 7', map: 'cittadella', kind: 'difesa', time: 110, brief: 'Difendi il generatore del quartiere finché arrivano i rinforzi.', sub: 'Difesa · 110 secondi', grav: 1, spawn: { gap: 2.1, max: 9, mix: { sciame: 1 }, later: { guerriero: 0.35 } } },
  { id: 'imbarco', name: 'Imbarco', map: 'astronave', kind: 'distruggi', cores: 3, brief: 'Sali sull’astronave e spegni i tre nuclei. Qui la gravità è bassa: salta!', sub: 'Astronave · gravità bassa · 3 nuclei', grav: 0.4, spawn: { gap: 2.6, max: 8, mix: { sciame: 0.7, guerriero: 0.3 } } },
  { id: 'antenne', name: 'Antenne', map: 'cittadella', kind: 'cattura', zones: 2, hold: 24, brief: 'Resta vicino alle due antenne finché il segnale non è attivo.', sub: 'Cattura · 2 antenne', grav: 1, spawn: { gap: 1.9, max: 10, mix: { sciame: 0.55, guerriero: 0.3, cecchino: 0.15 } } },
  { id: 'corridoi', name: 'Corridoi', map: 'astronave', kind: 'distruggi', cores: 4, brief: 'Quattro nuclei, cecchini nell’ombra. Attento ai lampi di teletrasporto.', sub: 'Astronave · gravità bassa · 4 nuclei', grav: 0.4, spawn: { gap: 2.2, max: 10, mix: { sciame: 0.4, guerriero: 0.3, cecchino: 0.3 } } },
  { id: 'camminatore', name: 'Il Camminatore', map: 'cittadella', kind: 'boss', brief: 'Il grande camminatore avanza sul quartiere: colpisci il nucleo luminoso sul dorso.', sub: 'Boss · il Camminatore', grav: 1, spawn: { gap: 3.2, max: 8, mix: { sciame: 0.7, guerriero: 0.3 } } },
  { id: 'nucleo', name: 'Cuore della nave', map: 'astronave', kind: 'boss', brief: 'Il Camminatore difende il cuore della nave. Gravità bassa: schiva i colpi saltando.', sub: 'Boss · gravità bassa', grav: 0.4, spawn: { gap: 3.0, max: 9, mix: { sciame: 0.5, guerriero: 0.3, cecchino: 0.2 } } },
];
export const missionOf = (i) => MISSIONS[Math.max(0, Math.min(MISSIONS.length - 1, i | 0))];
// the mission's alien count scales with the players (bots included)
export const missionMax = (m, n = 1) => Math.min(26, Math.round(m.spawn.max * (1 + 0.45 * (Math.max(1, n) - 1))));

// ───────── maps of the aliens (details in alieni-maps.js)
export const AL_MAPS = ['cittadella', 'astronave'];
export const MODE_IDS = ['alieni', 'invasione', 'umani'];
