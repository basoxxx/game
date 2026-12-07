// Assalto Baso — vehicle weapons and anti-vehicle gear (pure data + small hooks, no three.js).
//   VWEAPONS[id]  mounted weapons (a seat's `weapon`) and the gadgets of weapon slot 2 (picked up on the map):
//     mounted: { id, name, kind, dmg, fall, head, ap, range, rate, spread, heat (per shot, 1 = overheated),
//                cool (per s), turn (turret slew rad/s), pitch: [min, max], len (barrel), launch? }
//     gadget:  { id, name, mag, reserve, lock?: { cone, range, time } }  (also registered in WEAPONS: the sim's
//              weapon code reloads and fires them; WEAPONS[id].launch replaces the hitscan, see AssaltoSim.fire)
//   registerVWeapon(def) adds one (a tank's cannon, a helicopter's rockets...). The kill feed reads the names from
//   WEAPONS, so mounted weapons are registered there too (slot -1: never in a player's hands).
// Original fiction: the Martello (a shoulder launcher, locks on vehicles while aiming), the Tagliola (an
// anti-vehicle mine: people walk over it safely), the Mitragliera (a turret machine gun).
import { WEAPONS } from '../meta.js';
import { dirOf } from '../sim.js';

export const VWEAPONS = {};
const NONE = { cost: 0, kill: 0, pellets: 1, fall: [0, 0, 1], head: 1, ap: 1, spread: [0, 0], move: 0, jumpSp: 0, rec: { p: 0, y: 0, max: 0, back: 1 }, speed: 1, zoom: 1, auto: false, dmg: 0 };
export function registerVWeapon(def) {
  VWEAPONS[def.id] = def;
  if (!WEAPONS[def.id]) WEAPONS[def.id] = { ...NONE, slot: -1, mag: 0, reserve: 0, rate: def.rate || 1, range: def.range || 100, ...def.weapon, id: def.id, name: def.name, kind: def.kind || 'Arma di bordo' };
  return def;
}

// ───────── mounted
registerVWeapon({
  id: 'mitragliera', name: 'Mitragliera', kind: 'Arma di bordo', dmg: 24, pellets: 1, fall: [40, 140, 0.7], head: 2, ap: 0.8, range: 220,
  rate: 9, spread: 0.011, heat: 0.06, cool: 0.25, turn: 3.0, pitch: [-0.3, 0.85], len: 1.35,
});

// ───────── gadgets of slot 2 (the sim treats them as weapons: magazine, reserve, reload, fire)
registerVWeapon({
  id: 'razzo', name: 'Martello', kind: 'Lanciarazzi', mag: 1, reserve: 3, lock: { cone: 0.1, range: 190, time: 0.9 },
  weapon: {
    slot: 2, mag: 1, reserve: 3, reload: 2.4, rate: 0.8, auto: false, ap: 1, spread: [0.03, 0.005], move: 0.05, jumpSp: 0.15,
    rec: { p: 0.09, y: 0.01, max: 0.09, back: 3 }, speed: 0.86, zoom: 0.72, range: 250,
    desc: 'Razzo anticarro: mira col mirino su un veicolo nemico per agganciarlo, poi spara.',
    launch(S, p) { S.ents?.fireLauncher(p); },
  },
});
registerVWeapon({
  id: 'tagliola', name: 'Tagliola', kind: 'Mina anticarro', mag: 1, reserve: 2,
  weapon: {
    slot: 2, mag: 1, reserve: 2, reload: 0.7, rate: 1.2, auto: false, ap: 1, speed: 1, zoom: 1, range: 3,
    desc: 'Mina anticarro: posala per terra, scatta quando ci passa sopra un veicolo nemico.',
    launch(S, p) { S.ents?.placeMine(p); },
  },
});
// kill-feed names of the vehicle damage kinds
for (const [id, name] of [['veicolo', 'Veicolo'], ['urto', 'Urto']]) if (!WEAPONS[id]) WEAPONS[id] = { ...NONE, id, name, kind: 'Veicolo', slot: -1, mag: 0, reserve: 0, rate: 1, range: 1 };

// the launcher's shot (sim side): a rocket from the eye, homing on the locked vehicle if any
export function fireLauncher(ents, p) {
  const S = ents.S, ey = S.eye(p), d = dirOf(p.yaw + p.recY, p.pitch + p.recP * 0.5, {});
  const L = ents.lockOf(p);
  return ents.launch(p, p.x + d.x * 0.7, ey - 0.08 + d.y * 0.7, p.z + d.z * 0.7, d.x, d.y, d.z, { lock: L?.e?.alive ? L.e.id : 0, w: 'razzo' });
}
