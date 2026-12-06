// Cingoli — light shared data (no three.js, no DOM): grid size, archetypes of the AI tanks, pickups,
// modes, difficulty, daily twists, seeded PRNG. The Baso Hub entry, the menu, the sim and the AI read it.

export const W = 24, H = 14;          // grid cells (1 cell = 1 world unit)
export const TICK = 1 / 60;           // fixed simulation step

export const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2; return d; };
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.get = () => a >>> 0; f.set = (v) => { a = v >>> 0; };
  return f;
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---- AI archetypes. speed in cells/s, rot = turret rad/s, reload s, shell = shell speed, bounce = ricochets,
// react = seconds before a new target is engaged, err = aim error (rad), dodge 0..1, hp = hits to destroy
export const ARCH = {
  S: { id: 'S', key: 'statico', name: 'Torretta', desc: 'Immobile, ruota e spara quando ti vede.', color: '#9a8f7d', accent: '#5d5547', speed: 0, rot: 2.3, reload: 2.3, shell: 6.6, bounce: 1, react: 0.65, err: 0.1, dodge: 0, hp: 1, mine: 0 },
  P: { id: 'P', key: 'pattuglia', name: 'Pattuglia', desc: 'Fa la ronda e spara a vista.', color: '#2fb5a6', accent: '#16695f', speed: 1.5, rot: 3.0, reload: 1.9, shell: 6.8, bounce: 1, react: 0.5, err: 0.08, dodge: 0.2, hp: 1, mine: 0 },
  C: { id: 'C', key: 'cecchino', name: 'Cecchino', desc: 'Calcola i rimbalzi: colpi veloci e precisi, con mirino laser.', color: '#8e5bd6', accent: '#46288a', speed: 0.9, rot: 3.6, reload: 2.6, shell: 10.5, bounce: 2, react: 0.45, err: 0.02, dodge: 0.1, hp: 1, mine: 0, tele: 0.55 },
  M: { id: 'M', key: 'minatore', name: 'Posamine', desc: 'Semina mine sul suo percorso.', color: '#f08a2c', accent: '#8a4a0a', speed: 1.9, rot: 3.0, reload: 2.2, shell: 6.8, bounce: 1, react: 0.5, err: 0.09, dodge: 0.3, hp: 1, mine: 4.2 },
  V: { id: 'V', key: 'veloce', name: 'Scheggia', desc: 'Velocissimo: ti insegue e schiva i colpi.', color: '#f2d02c', accent: '#8a7208', speed: 3.9, rot: 5.0, reload: 1.5, shell: 8.2, bounce: 1, react: 0.4, err: 0.08, dodge: 0.6, hp: 1, mine: 0 },
  R: { id: 'R', key: 'razzo', name: 'Razzo', desc: 'Blindato, lancia razzi velocissimi che esplodono.', color: '#d6453d', accent: '#5a1410', speed: 1.7, rot: 2.8, reload: 4.2, shell: 11, bounce: 0, react: 0.7, err: 0.06, dodge: 0.1, hp: 2, mine: 0, rocket: true, tele: 0.5 },
  // fill-in CPU / test bot for the battles
  D: { id: 'D', key: 'duellante', name: 'Duellante', desc: 'Il tuo avversario CPU.', color: '#cfd6e6', accent: '#59627a', speed: 3.2, rot: 6.5, reload: 0.7, shell: 7.6, bounce: 1, react: 0.12, err: 0.035, dodge: 0.95, hp: 1, mine: 6, pickups: true },
};
export const ARCH_ORDER = ['S', 'P', 'C', 'M', 'V', 'R'];

export const PLAYER = { speed: 3.3, rot: 9, reload: 0.3, shell: 7.6, bounce: 1, maxShells: 4, r: 0.4, turn: 7.5 };

export const PICKS = {
  tri: { id: 'tri', name: 'Triplo', desc: 'Tre colpi a ventaglio', color: '#ffd23f', dur: 12 },
  scudo: { id: 'scudo', name: 'Scudo', desc: 'Para un colpo', color: '#5fe0ff', dur: 12 },
  mina: { id: 'mina', name: 'Mina', desc: 'Due mine da posare', color: '#ff8a3d', dur: 0 },
  turbo: { id: 'turbo', name: 'Velocità', desc: 'Cingoli più veloci', color: '#6dff7a', dur: 9 },
  rimb: { id: 'rimb', name: 'Rimbalzo', desc: 'I colpi rimbalzano di più', color: '#ff6fd8', dur: 12 },
};
export const PICK_IDS = Object.keys(PICKS);

export const SEAT_COLORS = [['#3d8bff', '#1c4fb3'], ['#ff4d5a', '#a8202e'], ['#3ed36b', '#1c8a3a'], ['#ffc531', '#b58200']];
export const TEAM_COLORS = [['#3d8bff', '#1c4fb3'], ['#ff4d5a', '#a8202e']];
export const TEAM_NAMES = ['Blu', 'Rossi'];
export const SEAT_NAMES = ['Blu', 'Rosso', 'Verde', 'Giallo'];

export const MODES = {
  campagna: { id: 'campagna', name: 'Poligono', sub: '40 stanze, sei tipi di carri nemici, tre stelle ciascuna.', icon: 'target' },
  battaglia: { id: 'battaglia', name: 'Battaglia', sub: '2-4 carri sullo stesso schermo: chi vince più round. I posti vuoti li riempie la CPU.', icon: 'burst' },
  squadre: { id: 'squadre', name: 'Squadre 2 contro 2', sub: 'Blu contro Rossi: i colpi amici non fanno male, le mine sì.', icon: 'users' },
  sfida: { id: 'sfida', name: 'Sfida del giorno', sub: 'Una stanza nuova ogni giorno, con una variante.', icon: 'calendar' },
  online: { id: 'online', name: 'Online', sub: 'Battaglia o Squadre da 2 a 4, ognuno sul suo dispositivo.', icon: 'globe' },
};
export const DIFFS = {
  facile: { name: 'Facile', k: 0.0 },
  normale: { name: 'Normale', k: 0.5 },
  difficile: { name: 'Difficile', k: 1.0 },
};
export const DEVS = [
  { id: 'mouse', name: 'Mouse + WASD', keys: 'WASD muovi · mouse mira · clic spara · tasto destro mina' },
  { id: 'kb1', name: 'Tastiera A', keys: 'WASD · Q/E torretta · Spazio spara · F mina' },
  { id: 'kb2', name: 'Tastiera B', keys: 'Frecce · , / . torretta · Invio spara · Maiusc dx mina' },
  { id: 'pad0', name: 'Controller 1', keys: 'Stick sx muovi · stick dx mira · RT spara · LB mina' },
  { id: 'pad1', name: 'Controller 2', keys: 'Come il controller 1' },
  { id: 'pad2', name: 'Controller 3', keys: 'Come il controller 1' },
  { id: 'pad3', name: 'Controller 4', keys: 'Come il controller 1' },
  { id: 'touch', name: 'Touch', keys: 'Due levette: sinistra muovi, destra mira e spara' },
  { id: 'cpu', name: 'CPU', keys: 'Il computer guida il carro' },
];
export const devName = (id) => DEVS.find((d) => d.id === id)?.name || id;

// ---- daily twists: applied on top of a generated room
export const TWISTS = [
  { id: 'rimbalzi', name: 'Rimbalzi pazzi', desc: 'tutti i colpi rimbalzano 3 volte più del normale', bounce: 3 },
  { id: 'rapidi', name: 'Colpi rapidi', desc: 'proiettili del 40% più veloci', shellMul: 1.4 },
  { id: 'mine', name: 'Campo minato', desc: 'la stanza è piena di mine', mines: 7 },
  { id: 'triplo', name: 'Triplo gratis', desc: 'parti con il tiro triplo e lo scudo', startTri: true },
  { id: 'turbo', name: 'Cingoli turbo', desc: 'tutti i carri corrono più veloci', speedMul: 1.3 },
  { id: 'folla', name: 'Folla', desc: 'più nemici ma più piccoli e fragili', extra: 3 },
];
export function dailySpec(d = new Date()) {
  const key = dayKey(d), r = rng(hashStr('cingoli:' + key));
  const twist = TWISTS[Math.floor(r() * TWISTS.length)];
  return { key, seed: hashStr(key) & 0xffffff, twist, layout: Math.floor(r() * 12), reward: 30, foes: 4 + Math.floor(r() * 3) };
}

// ---- stars: 1 = cleared, 2 = no life lost, 3 = no life lost and under the par time
export function roomStars({ attempts, time, par }) {
  let s = 1;
  if (attempts <= 1) { s = 2; if (time <= par) s = 3; }
  return s;
}
