// Botti — light shared data (no three.js, no DOM): grid, characters, power-ups, enemies, bosses, worlds,
// modes, difficulties, devices, daily twists, seeded PRNG. The Baso Hub entry, the menu, the sim, the AI read it.

export const W = 15, H = 13;          // arena cells (1 cell = 1 world unit); border is solid
export const TICK = 1 / 60;           // fixed simulation step
export const FUSE = 2.4;              // seconds before a bomb goes off
export const FLAME_T = 0.55;          // seconds a blast stays on a cell
export const CHAIN_T = 0.07;          // delay of a bomb set off by another blast (the cascade you can see)
export const ROUND_T = 90;            // battle: seconds before the arena starts shrinking

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.get = () => a >>> 0; f.set = (v) => { a = v >>> 0; };
  return f;
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---- the four Botti: wind-up toy bombers (original characters)
export const CHARS = [
  { id: 'pepe', name: 'Pepe', color: '#ff4d4d', accent: '#ffd23f', hat: 'cresta', desc: 'Peperoncino a molla, sempre di corsa.' },
  { id: 'lulu', name: 'Lulù', color: '#3d8bff', accent: '#ffffff', hat: 'antenne', desc: 'Lucciola di latta con due antenne.' },
  { id: 'zeno', name: 'Zeno', color: '#33c46a', accent: '#1f6b3a', hat: 'foglia', desc: 'Germoglio meccanico, calmo e testardo.' },
  { id: 'mirta', name: 'Mirta', color: '#ffb02e', accent: '#7a3cff', hat: 'fiocco', desc: 'Trottola col fiocco, gira e scappa.' },
];
export const SEAT_NAMES = CHARS.map((c) => c.name);

// ---- power-ups hidden in crates. w = weight in the crate lottery
export const ITEMS = {
  1: { id: 'bomba', name: 'Bomba in più', desc: 'Una bomba in più da posare', color: '#4a4f63', w: 30 },
  2: { id: 'fiamma', name: 'Fiamma lunga', desc: 'Le esplosioni arrivano più lontano', color: '#ff7a1a', w: 30 },
  3: { id: 'scarpe', name: 'Scarpe a molla', desc: 'Più veloce', color: '#36d7ff', w: 18 },
  4: { id: 'calcio', name: 'Calcio', desc: 'Cammina contro una bomba per farla scivolare', color: '#6dff7a', w: 9 },
  5: { id: 'telecomando', name: 'Telecomando', desc: 'Le tue bombe scoppiano quando premi il tasto azione', color: '#ff4fa0', w: 5 },
  6: { id: 'scudo', name: 'Scudo', desc: 'Para un’esplosione o un nemico', color: '#b8f2ff', w: 8 },
};
export const ITEM_IDS = [1, 2, 3, 4, 5, 6];
export const MAX = { bombs: 8, range: 9, speed: 4 };
export const speedOf = (lv) => 3.6 + lv * 0.55;          // cells per second

// ---- adventure enemies (toy critters). speed cells/s; chase = cells within which it hunts the player
export const ENEMIES = {
  gnocco: { id: 'gnocco', name: 'Gnocco', desc: 'Molla di gomma, gira a caso.', color: '#f2a65a', speed: 1.5, hp: 1, chase: 0, ghost: false, score: 100 },
  zampa: { id: 'zampa', name: 'Zampetta', desc: 'Ragnetto a carica, veloce e imprevedibile.', color: '#a06bff', speed: 2.6, hp: 1, chase: 0, ghost: false, score: 200 },
  segugio: { id: 'segugio', name: 'Segugio', desc: 'Cagnolino di latta: ti fiuta e ti insegue.', color: '#ff5d73', speed: 2.1, hp: 1, chase: 7, ghost: false, score: 300 },
  nebbia: { id: 'nebbia', name: 'Nebbiolina', desc: 'Fantasmino di stoffa: attraversa le casse.', color: '#c9d6ff', speed: 1.05, hp: 1, chase: 3, ghost: true, score: 300 },
  corazza: { id: 'corazza', name: 'Corazzino', desc: 'Scarabeo blindato: servono due esplosioni.', color: '#5f8f6a', speed: 1.7, hp: 2, chase: 4, ghost: false, score: 400 },
};
export const ENEMY_IDS = Object.keys(ENEMIES);
// bosses (one per world, level 6 of each). summon = seconds between minions, bomb = seconds between bombs,
// dash = charges along a clear line
export const BOSSES = {
  cavolo: { id: 'cavolo', name: 'Re Cavolo', desc: 'Ortaggio a orologeria: chiama i Gnocchi in aiuto.', color: '#7fd35a', speed: 1.15, hp: 3, summon: 8, minion: 'gnocco', bomb: 0, dash: 0 },
  pressa: { id: 'pressa', name: 'La Pressa', desc: 'Pistone di ghisa: quando ti vede in linea, carica.', color: '#8d97a8', speed: 1.3, hp: 4, summon: 0, minion: null, bomb: 0, dash: 7.5 },
  pinguotto: { id: 'pinguotto', name: 'Pinguotto', desc: 'Pinguino a molla: scivola veloce e semina Nebbioline.', color: '#5bb7ff', speed: 1.9, hp: 4, summon: 9, minion: 'nebbia', bomb: 0, dash: 0 },
  magmone: { id: 'magmone', name: 'Magmone', desc: 'Pentolone di lava: lascia bombe dove passa.', color: '#ff5a2a', speed: 1.4, hp: 5, summon: 0, minion: null, bomb: 5, dash: 0 },
};

// ---- adventure worlds (6 levels each, the sixth is the boss)
export const WORLDS = [
  { id: 'giardino', name: 'Giardino', sub: 'Aiuole, siepi e vasi di coccio', boss: 'cavolo', pool: ['gnocco', 'zampa', 'segugio'] },
  { id: 'fabbrica', name: 'Fabbrica', sub: 'Ingranaggi, nastri e casse di latta', boss: 'pressa', pool: ['gnocco', 'zampa', 'segugio', 'corazza'] },
  { id: 'ghiaccio', name: 'Ghiacciaio', sub: 'Blocchi di ghiaccio e pupazzi', boss: 'pinguotto', pool: ['zampa', 'segugio', 'nebbia', 'corazza'] },
  { id: 'vulcano', name: 'Vulcano', sub: 'Rocce calde e lava che ribolle', boss: 'magmone', pool: ['segugio', 'nebbia', 'corazza', 'zampa'] },
];
export const LEVELS = 24;

export const MODES = {
  battaglia: { id: 'battaglia', name: 'Battaglia', sub: '2-4 sullo stesso schermo, CPU di riserva', icon: 'burst' },
  online: { id: 'online', name: 'Online', sub: '2-4 giocatori, ognuno sul suo dispositivo', icon: 'globe' },
  avventura: { id: 'avventura', name: 'Avventura', sub: '24 livelli in 4 mondi, boss e stelle', icon: 'flag' },
  sfida: { id: 'sfida', name: 'Sfida del giorno', sub: 'Un livello nuovo ogni giorno', icon: 'calendar' },
};
// CPU skill: think = seconds between decisions, aggro = how eagerly it hunts players, care = safety margin (s)
export const DIFFS = {
  facile: { id: 'facile', name: 'Facile', think: 0.42, aggro: 0.25, care: 0.55, items: 0.5, wander: 0.35 },
  normale: { id: 'normale', name: 'Normale', think: 0.22, aggro: 0.6, care: 0.4, items: 0.85, wander: 0.12 },
  difficile: { id: 'difficile', name: 'Difficile', think: 0.1, aggro: 1, care: 0.3, items: 1, wander: 0 },
};

export const DEVS = [
  { id: 'kb1', name: 'Tastiera A', keys: 'WASD muovi · Spazio bomba · E azione' },
  { id: 'kb2', name: 'Tastiera B', keys: 'Frecce muovi · Invio bomba · Shift destro azione' },
  { id: 'kb3', name: 'Tastiera C', keys: 'IJKL muovi · O bomba · U azione' },
  { id: 'pad0', name: 'Controller 1', keys: 'Levetta o croce · A bomba · B azione · Start pausa' },
  { id: 'pad1', name: 'Controller 2', keys: 'Come il controller 1' },
  { id: 'pad2', name: 'Controller 3', keys: 'Come il controller 1' },
  { id: 'pad3', name: 'Controller 4', keys: 'Come il controller 1' },
  { id: 'touch', name: 'Touch', keys: 'Levetta a sinistra · pulsanti Bomba e Azione a destra' },
  { id: 'cpu', name: 'CPU', keys: 'Il computer gioca al posto tuo' },
];
export const devName = (id) => DEVS.find((d) => d.id === id)?.name || id;

// ---- battle arenas (layout ids for src/botti/levels.js)
export const ARENAS = [
  { id: 'classica', name: 'Classica', sub: 'Pilastri e casse, come una volta' },
  { id: 'giardino', name: 'Giardino', sub: 'Siepi fitte, tanti bonus' },
  { id: 'croce', name: 'Crocevia', sub: 'Una croce di muri al centro' },
  { id: 'isole', name: 'Isole', sub: 'Quattro isolotti collegati da ponti' },
  { id: 'aperta', name: 'Piazza', sub: 'Pochi ripari: bombe lunghe da subito' },
];

// ---- daily twists: applied on top of a generated adventure-style level
export const TWISTS = [
  { id: 'fuoco', name: 'Fuoco lungo', desc: 'si parte con fiamme lunghissime', range: 5 },
  { id: 'rapide', name: 'Micce corte', desc: 'le bombe scoppiano molto prima', fuse: 1.5 },
  { id: 'calci', name: 'Calciatori', desc: 'si parte con il calcio e tre bombe', kick: true, bombs: 3 },
  { id: 'turbo', name: 'Turbo', desc: 'tutti corrono più veloci, anche i nemici', speed: 2, emul: 1.3 },
  { id: 'telecomando', name: 'Telecomando', desc: 'le tue bombe scoppiano solo quando decidi tu', remote: true },
  { id: 'folla', name: 'Folla', desc: 'il doppio dei nemici, ma con lo scudo', extra: 5, shield: true },
];
export function dailySpec(d = new Date()) {
  const key = dayKey(d), r = rng(hashStr('botti:' + key));
  const twist = TWISTS[Math.floor(r() * TWISTS.length)];
  return { key, seed: hashStr('botti-seed:' + key) & 0xffffff, twist, world: Math.floor(r() * 4), reward: 40 };
}

// ---- stars: 1 = cleared, 2 = no life lost, 3 = no life lost and under the par time
export function levelStars({ deaths, time, par }) {
  let s = 1;
  if (deaths <= 0) { s = 2; if (time <= par) s = 3; }
  return s;
}
