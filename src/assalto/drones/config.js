// Assalto Baso — drones: shared data (no DOM, no three.js). Original fiction: the Lega's "droni di addestramento"
// are light quadcopters that fly over the simulated arenas; when one is "abbattuto" it just drops its propellers
// and fades. Nothing here is gory.
export const GRAV = 20;
export const SIDE_NAMES = ['Volpi', 'Corvi'];

// per kind: hp; bat = flight seconds; vmax m/s; acc m/s²; climb = vertical speed factor; fwd3d = the forward stick
// follows the camera pitch (FPV); range = metres from the pilot's body before the link fades; spot = how far a
// drone sees enemies for its team; r = collision radius; size = hit box half-sizes [x, height, z]; fov = camera;
// cd = cooldown before the gadget is ready again
export const DCFG = {
  recon: { id: 'recon', name: 'Drone ricognitore', short: 'Ricognitore', hp: 45, bat: 55, vmax: 11, acc: 16, climb: 0.6, fwd3d: false, range: 150, spot: 40, r: 0.3, size: [0.42, 0.34, 0.42], fov: 84, cd: 28, crashV: 6 },
  fpv: { id: 'fpv', name: 'Drone FPV esplosivo', short: 'FPV', hp: 35, bat: 40, vmax: 24, acc: 36, climb: 0.7, fwd3d: true, range: 170, spot: 12, r: 0.25, size: [0.4, 0.3, 0.4], fov: 100, cd: 40, arm: 0.35, dmg: 190, extra: 330, radius: 5.5, crashV: 99 },
  striker: { id: 'striker', name: 'Drone armato', short: 'Armato', hp: 85, bat: 80, vmax: 13, acc: 18, climb: 0.6, fwd3d: false, range: 150, spot: 26, r: 0.32, size: [0.45, 0.36, 0.45], fov: 88, cd: 18, gun: { dmg: 8, rate: 7, range: 70, vsEnt: 1 }, crashV: 7 },
  racer: { id: 'racer', name: 'Drone da corsa', short: 'Corsa', hp: 1e9, bat: 1e9, vmax: 26, acc: 46, climb: 0.85, fwd3d: true, range: 1e9, spot: 0, r: 0.3, size: [0.4, 0.3, 0.4], fov: 104, cd: 0, crashV: 5 },
  uav: { id: 'uav', name: 'UAV', short: 'UAV', hp: 90, bat: 28, vmax: 0, acc: 0, climb: 0, fwd3d: false, range: 1e9, spot: 1e9, r: 0.6, size: [1.1, 0.5, 1.1], fov: 80, cd: 0 },
  jammer: { id: 'jammer', name: 'Disturbatore EMP', short: 'EMP', hp: 60, bat: 25, vmax: 0, acc: 0, climb: 0, fwd3d: false, range: 1e9, spot: 0, r: 0.3, size: [0.4, 0.3, 0.4], fov: 80, cd: 60, rad: 16 },
  relay: { id: 'relay', name: 'Ripetitore', short: 'Ripetitore', hp: 700, bat: 1e9, vmax: 0, acc: 0, climb: 0, fwd3d: false, range: 1e9, spot: 0, r: 0.5, size: [0.9, 2.4, 0.9], fov: 80, cd: 0, flak: { range: 24, dps: 20 } },
};
export const KINDS = Object.keys(DCFG).map((k) => `dr_${k}`);
// the three gadgets of the infantry loadout (existing modes): key F uses, T cycles
export const GADGETS = [
  { id: 'recon', name: 'Drone ricognitore', short: 'Ricognitore', cd: DCFG.recon.cd, desc: 'Camera in prima persona: segna i nemici per la squadra. Batteria limitata.' },
  { id: 'fpv', name: 'Drone FPV esplosivo', short: 'FPV', cd: DCFG.fpv.cd, desc: 'Un solo colpo: vola addosso al bersaglio ed esplode. Forte contro veicoli e torrette.' },
  { id: 'jam', name: 'Disturbatore EMP', short: 'EMP', cd: DCFG.jammer.cd, desc: 'Spegne i droni nemici nel raggio di 16 metri per 25 secondi.' },
];
export const LOCK = 1e4;                    // a gadget whose drone is still alive
export const UAV = { kills: 4, life: 28, alt: 24, period: 5, mark: 2.2 };
export const DRONE_NAMES = { fpv: 'Drone FPV', dgun: 'Drone armato', flak: 'Torretta', recon: 'Drone', uav: 'UAV' };
export const FLEET = [
  { k: 'recon', cd: 14, name: 'Ricognitore' },
  { k: 'striker', cd: 18, name: 'Armato' },
  { k: 'fpv', cd: 22, name: 'FPV' },
  { k: 'fpv', cd: 22, name: 'FPV' },
];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
