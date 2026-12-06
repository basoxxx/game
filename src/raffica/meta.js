// Raffica — light game data shared by the menu, the Baso Hub entry, the simulation and the tests (no DOM,
// no three.js): weapons, gadgets, enemies, bosses, upgrade cards, perks, cosmetics, campaign missions,
// modes, difficulty, the daily challenge, stars and gettoni payouts.
// Fiction: a maintenance bot on the orbital greenhouse "Serra-9", where the machines went haywire (i Guasti).

// ---------- seeded helpers (mulberry32 with an explicit state, so snapshots can carry it)
export class Rng {
  constructor(seed = 1) { this.s = (seed >>> 0) || 0x9e3779b9; }
  next() { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = this.s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + this.next() * (b - a); }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------- weapons (lv 1-3). rate = shots/s, dmg per projectile, spd units/s, life s
export const WEAPONS = {
  chiodi: { name: 'Sparachiodi', short: 'Chiodi', color: '#ffd23f', stars: 0, desc: 'Raffica rapida di chiodi: precisa e affidabile.', rate: [8, 9.5, 11], dmg: [10, 11, 12], spd: 30, life: 0.7, streams: [1, 2, 3], spread: 0.05, r: 0.22 },
  spargi: { name: 'Spargitore', short: 'Spargi', color: '#ff7a2f', stars: 3, desc: 'Ventaglio di 7 pallini a corto raggio che respinge i nemici.', rate: [1.9, 2.2, 2.5], dmg: [8, 9, 10], spd: 24, life: 0.36, pellets: [7, 8, 10], cone: 0.75, knock: 7, r: 0.22 },
  bulloni: { name: 'Lanciabulloni', short: 'Bulloni', color: '#ff4f8b', stars: 8, desc: 'Proiettili lenti che esplodono ad area.', rate: [1.5, 1.7, 2], dmg: [42, 50, 60], spd: 15, life: 1.1, aoe: [2.6, 3, 3.4], r: 0.34 },
  sega: { name: 'Sega rimbalzina', short: 'Sega', color: '#3dffb0', stars: 14, desc: 'Dischi che rimbalzano 4 volte sui muri e attraversano i nemici.', rate: [2.6, 3, 3.4], dmg: [15, 18, 21], spd: 19, life: 2.4, bounce: [4, 5, 6], r: 0.42 },
  arco: { name: 'Arco voltaico', short: 'Arco', color: '#7d8cff', stars: 20, desc: 'Fulmini che saltano da un nemico all’altro (3-5 salti).', rate: [3, 3.4, 3.8], dmg: [19, 21, 24], range: 9, chain: [3, 4, 5], hop: 4.6 },
  laser: { name: 'Laser a filo', short: 'Laser', color: '#36e0ff', stars: 28, desc: 'Raggio continuo che si scalda tenendolo premuto e trapassa tutto.', dps: [34, 42, 52], ramp: 2.6, len: [15, 17, 19] },
  droni: { name: 'Sciame di droni', short: 'Droni', color: '#c07bff', stars: 36, desc: 'Micro-missili a ricerca: non serve mirare.', rate: [4, 5, 6], dmg: [11, 12, 13], spd: 15, life: 2.2, turn: 7, r: 0.24 },
};
export const WEAPON_IDS = Object.keys(WEAPONS);

// ---------- gadgets (one on cooldown, E / RB / button)
export const GADGETS = {
  torretta: { name: 'Torretta', cd: 16, desc: 'Piazza una torretta che spara da sola per 9 secondi.', unlock: null },
  mina: { name: 'Mina a impulso', cd: 9, desc: 'Esplode dopo un attimo: danni e spinta ad area.', unlock: { kills: 400, text: 'Elimina 400 Guasti' } },
  bolla: { name: 'Scudo bolla', cd: 18, desc: 'Per 4 secondi una bolla ferma i proiettili nemici.', unlock: { boss: 1, text: 'Sconfiggi la Trebbia' } },
  rallenta: { name: 'Rallentatempo', cd: 22, desc: 'I Guasti vanno a metà velocità per 4 secondi.', unlock: { missions: 10, text: 'Completa 10 missioni' } },
};
export const GADGET_IDS = Object.keys(GADGETS);

// ---------- enemies: hp, spd, r (radius), dmg (contact), xp (bulloni), score
export const ENEMIES = {
  rotella: { name: 'Rotella', hp: 20, spd: 4.3, r: 0.46, dmg: 10, xp: 1, score: 10, color: '#ffb21f', desc: 'Sciama verso di te.' },
  sputa: { name: 'Sputabulloni', hp: 36, spd: 2.5, r: 0.55, dmg: 10, xp: 2, score: 25, color: '#ff4fd8', desc: 'Tiene le distanze e sputa colpi lenti.' },
  ariete: { name: 'Ariete', hp: 80, spd: 2.1, r: 0.75, dmg: 24, xp: 3, score: 40, color: '#ff5b2e', desc: 'Si carica (linea rossa) e poi scatta.' },
  botto: { name: 'Botto', hp: 14, spd: 5.4, r: 0.44, dmg: 26, xp: 1, score: 15, color: '#ff3b3b', desc: 'Kamikaze: esplode vicino a te, anche a catena.' },
  scudato: { name: 'Scudato', hp: 64, spd: 2.7, r: 0.65, dmg: 14, xp: 3, score: 35, color: '#36e0ff', desc: 'Scudo frontale: colpiscilo di lato.' },
  nido: { name: 'Nido', hp: 170, spd: 0, r: 1.0, dmg: 10, xp: 6, score: 80, color: '#a6ff4d', desc: 'Fermo, sforna Rotelle finché non lo distruggi.' },
  saldatore: { name: 'Saldatore', hp: 46, spd: 2.9, r: 0.55, dmg: 8, xp: 3, score: 45, color: '#7dff5a', desc: 'Ripara gli altri Guasti: abbattilo per primo.' },
  cecchino: { name: 'Cecchino', hp: 42, spd: 1.9, r: 0.55, dmg: 30, xp: 4, score: 50, color: '#c07bff', desc: 'Mira con un laser: spostati prima dello sparo.' },
};
export const ENEMY_IDS = Object.keys(ENEMIES);
export const ELITE_MODS = {
  veloce: { name: 'Veloce', spd: 1.45 },
  corazzato: { name: 'Corazzato', armor: 0.45 },
  scissione: { name: 'Scissione', split: 3 },
};
export const BOSSES = {
  trebbia: { name: 'La Trebbia', sub: 'mietitrice impazzita', hp: 4000, r: 2.2, color: '#ffb21f', score: 3000 },
  alveare: { name: 'L’Alveare', sub: 'fabbrica di nidi', hp: 4600, r: 2.4, color: '#a6ff4d', score: 4000 },
  custode: { name: 'Il Custode', sub: 'il cervello della serra', hp: 5200, r: 1.6, color: '#c07bff', score: 5000 },
};

// ---------- upgrade cards (level-up picks). max = stack cap
export const CARDS = {
  cadenza: { name: 'Cadenza', desc: '+15% cadenza di fuoco', max: 5, icon: 'speed' },
  danno: { name: 'Calibro', desc: '+15% danni', max: 5, icon: 'burst' },
  perfora: { name: 'Perforazione', desc: 'I colpi trapassano 1 nemico in più', max: 3, icon: 'target' },
  rimbalzo: { name: 'Rimbalzo', desc: 'I colpi rimbalzano sui muri 1 volta in più', max: 3, icon: 'replay' },
  magnete: { name: 'Magnete', desc: '+50% raggio di raccolta bulloni', max: 3, icon: 'compass' },
  scudo: { name: 'Scudo ricaricabile', desc: 'Assorbe 1 colpo, si ricarica in 12 s (-2 s per livello)', max: 3, icon: 'shield' },
  scatto: { name: 'Scatto letale', desc: 'Lo scatto fa 45 danni a chi attraversi', max: 3, icon: 'bolt' },
  critico: { name: 'Critico', desc: '+10% probabilità di colpo critico (x2)', max: 4, icon: 'star' },
  fuoco: { name: 'Incendiario', desc: 'I colpi incendiano: 18 danni/s per 2 s', max: 3, icon: 'flame' },
  passo: { name: 'Passo svelto', desc: '+10% velocità di movimento', max: 3, icon: 'right' },
  vita: { name: 'Blindatura', desc: '+25 vita massima e cura completa', max: 4, icon: 'plus' },
  rigenera: { name: 'Rigenerazione', desc: '+1 vita al secondo', max: 3, icon: 'reset' },
  veloci: { name: 'Proiettili veloci', desc: '+25% velocità e gittata dei colpi', max: 2, icon: 'ff' },
  multi: { name: 'Colpo multiplo', desc: '+1 proiettile per colpo, più dispersione', max: 2, icon: 'swap' },
  esplosivi: { name: 'Esplosivi', desc: 'I Guasti eliminati esplodono (20 danni)', max: 3, icon: 'burst' },
  gelo: { name: 'Gelo', desc: 'I colpi rallentano del 30% per 1,5 s', max: 2, icon: 'wind' },
  vampiro: { name: 'Recupero', desc: 'Ogni eliminazione cura 1 vita', max: 3, icon: 'medal' },
  gadget: { name: 'Officina', desc: '-20% ricarica del gadget', max: 3, icon: 'wrench' },
  dash: { name: 'Molle nuove', desc: '-20% ricarica dello scatto', max: 3, icon: 'ff' },
  grosso: { name: 'Calibro grosso', desc: '+20% dimensione di colpi ed esplosioni', max: 3, icon: 'target' },
  fortuna: { name: 'Fortuna', desc: 'Più casse armi e bulloni doppi', max: 2, icon: 'coin' },
  spine: { name: 'Spine', desc: 'Chi ti tocca subisce 20 danni', max: 3, icon: 'alert' },
  furia: { name: 'Furia', desc: '+35% cadenza sotto il 40% di vita', max: 2, icon: 'flame' },
  combo: { name: 'Ritmo', desc: 'La combo dura 1 s in più', max: 2, icon: 'music' },
};
export const CARD_IDS = Object.keys(CARDS);

// ---------- meta perks: bought with gettoni, 3 tiers opened by campaign stars
export const PERKS = [
  { id: 'corazza', tier: 1, cost: 60, name: 'Corazza', desc: '+20 vita massima' },
  { id: 'calamita', tier: 1, cost: 70, name: 'Calamita', desc: '+30% raggio di raccolta' },
  { id: 'molla', tier: 1, cost: 80, name: 'Molla', desc: '-15% ricarica dello scatto' },
  { id: 'bottino', tier: 1, cost: 100, name: 'Bottino', desc: '+10% bulloni (esperienza)' },
  { id: 'seconda', tier: 2, cost: 180, name: 'Seconda vita', desc: 'Una volta per partita ti rialzi al 50%' },
  { id: 'arsenale', tier: 2, cost: 200, name: 'Arsenale', desc: 'L’arma iniziale parte al livello 2' },
  { id: 'attrezzi', tier: 2, cost: 160, name: 'Attrezzi', desc: '-20% ricarica del gadget' },
  { id: 'scelta', tier: 2, cost: 250, name: 'Quarta carta', desc: 'Ogni livello offre 4 carte invece di 3' },
  { id: 'innato', tier: 3, cost: 400, name: 'Occhio fino', desc: '+8% critici' },
  { id: 'linfa', tier: 3, cost: 450, name: 'Linfa', desc: '+0,5 vita al secondo' },
  { id: 'rilancio', tier: 3, cost: 500, name: 'Rilancio', desc: 'Un rimescolo delle carte per partita' },
  { id: 'partenza', tier: 3, cost: 600, name: 'Partenza lanciata', desc: 'Inizi con una carta potenziamento a caso' },
];
export const PERK_TIER_STARS = [0, 0, 12, 30];

// ---------- cosmetics
export const SHELLS = [
  { id: 'arancio', name: 'Arancio di servizio', cost: 0, c: ['#ff7a2f', '#2b2f3a', '#ffd23f'] },
  { id: 'menta', name: 'Menta', cost: 0, c: ['#3dffb0', '#22303a', '#d8fff0'] },
  { id: 'cobalto', name: 'Cobalto', cost: 120, c: ['#3f6bff', '#1b1f33', '#9fdcff'] },
  { id: 'fragola', name: 'Fragola', cost: 150, c: ['#ff3b6b', '#2a1a22', '#ffd1e0'] },
  { id: 'limone', name: 'Limone', cost: 180, c: ['#f4ff3b', '#2a2a14', '#ffffff'] },
  { id: 'notte', name: 'Notte', cost: 250, c: ['#2a2f5a', '#0d0f1d', '#7d8cff'] },
  { id: 'cromo', name: 'Cromo', cost: 400, c: ['#d8dde6', '#4a5160', '#ffffff'] },
  { id: 'oro', name: 'Oro', cost: 700, c: ['#ffcc1a', '#5a4100', '#fff6c8'] },
];
export const TRAILS = [
  { id: 'nessuna', name: 'Nessuna', cost: 0 },
  { id: 'scintille', name: 'Scintille', cost: 0 },
  { id: 'fumo', name: 'Fumo', cost: 100 },
  { id: 'stelle', name: 'Stelline', cost: 160 },
  { id: 'fiamme', name: 'Fiamme', cost: 240 },
  { id: 'prisma', name: 'Prisma', cost: 400 },
];
export const SHOTS = [
  { id: 'auto', name: 'Colore dell’arma', cost: 0, c: null },
  { id: 'ciano', name: 'Ciano', cost: 80, c: '#36e0ff' },
  { id: 'rosa', name: 'Rosa', cost: 80, c: '#ff4fd8' },
  { id: 'lime', name: 'Lime', cost: 120, c: '#a6ff4d' },
  { id: 'bianco', name: 'Bianco', cost: 160, c: '#ffffff' },
  { id: 'oro', name: 'Oro', cost: 300, c: '#ffcc1a' },
];
export const SEAT_COLORS = ['#ff7a2f', '#36e0ff', '#a6ff4d', '#ff4fd8'];

// ---------- arenas (names only here; geometry lives in levels.js)
export const ARENA_INFO = {
  serra: { name: 'Serra', sub: 'Aiuole aperte sotto la cupola', accent: '#7dff5a' },
  magazzino: { name: 'Magazzino', sub: 'Casse per ripararsi e barili esplosivi', accent: '#ffb21f' },
  reattore: { name: 'Reattore', sub: 'Un laser rotante spazza il centro', accent: '#36e0ff' },
  condotti: { name: 'Condotti', sub: 'Corridoi, nastri trasportatori e presse', accent: '#ff4fd8' },
  hangar: { name: 'Hangar', sub: 'Pozzi nel pavimento e portellone che risucchia', accent: '#7d8cff' },
  nucleo: { name: 'Nucleo', sub: 'L’anello dei boss, con sfiati di plasma', accent: '#ff5b2e' },
};
export const ARENA_IDS = Object.keys(ARENA_INFO);

// ---------- campaign: 24 missions (3 chapters + the Straordinari, a boss at 6 / 12 / 18 / 24). pool = enemy types allowed,
// lvl = difficulty level fed to the wave composer, par = seconds for the time star, hurt = damage for the
// damage star
export const MISSIONS = [
  { id: 1, arena: 'serra', name: 'Primo turno', waves: 8, lvl: 0, pool: ['rotella', 'sputa', 'ariete'], par: 210, hurt: 60, tip: 'Muoviti e spara: la mira segue il mouse o lo stick destro.' },
  { id: 2, arena: 'magazzino', name: 'Inventario', waves: 8, lvl: 1, pool: ['rotella', 'sputa', 'botto'], par: 230, hurt: 70, tip: 'I barili rossi esplodono: usali contro i Guasti.' },
  { id: 3, arena: 'serra', name: 'Erbacce meccaniche', waves: 9, lvl: 2, pool: ['rotella', 'sputa', 'botto', 'nido'], par: 260, hurt: 70, tip: 'I Nidi sfornano Rotelle: distruggili presto.' },
  { id: 4, arena: 'magazzino', name: 'Carico pesante', waves: 9, lvl: 3, pool: ['rotella', 'sputa', 'ariete', 'botto'], par: 270, hurt: 80, tip: 'L’Ariete mostra una linea rossa prima di caricare: scansati o scatta.' },
  { id: 5, arena: 'serra', name: 'Potatura', waves: 10, lvl: 4, pool: ['rotella', 'sputa', 'ariete', 'botto', 'nido'], par: 300, hurt: 80, tip: 'Ogni 5 ondate arriva un’élite più grossa.' },
  { id: 6, arena: 'nucleo', name: 'La Trebbia', waves: 6, lvl: 4, pool: ['rotella', 'sputa', 'botto'], boss: 'trebbia', par: 300, hurt: 90, tip: 'Stai lontano dalle braccia rotanti e colpisci il mozzo.' },
  { id: 7, arena: 'reattore', name: 'Raffreddamento', waves: 9, lvl: 5, pool: ['rotella', 'sputa', 'scudato', 'botto'], par: 280, hurt: 80, tip: 'Gli Scudati parano davanti: aggirali.' },
  { id: 8, arena: 'condotti', name: 'Tubature', waves: 9, lvl: 5, pool: ['rotella', 'sputa', 'ariete', 'scudato', 'saldatore'], par: 290, hurt: 80, tip: 'I Saldatori riparano gli altri: abbattili per primi.' },
  { id: 9, arena: 'magazzino', name: 'Scorte in fiamme', waves: 10, lvl: 6, pool: ['rotella', 'botto', 'ariete', 'nido', 'saldatore'], par: 310, hurt: 90, tip: 'Le esplosioni a catena dei Botto fanno male anche a loro.' },
  { id: 10, arena: 'reattore', name: 'Sovraccarico', waves: 10, lvl: 7, pool: ['rotella', 'sputa', 'scudato', 'cecchino', 'botto'], par: 320, hurt: 90, tip: 'Il Cecchino traccia una linea: spostati prima che si fermi.' },
  { id: 11, arena: 'condotti', name: 'Catena di montaggio', waves: 11, lvl: 7, pool: ['rotella', 'sputa', 'ariete', 'scudato', 'saldatore', 'cecchino'], par: 340, hurt: 100, tip: 'Le presse lampeggiano prima di schiacciare.' },
  { id: 12, arena: 'nucleo', name: 'L’Alveare', waves: 6, lvl: 7, pool: ['rotella', 'botto', 'saldatore'], boss: 'alveare', par: 330, hurt: 100, tip: 'Distruggi i Nidi che piazza, poi concentrati sul nucleo.' },
  { id: 13, arena: 'hangar', name: 'Decollo', waves: 10, lvl: 8, pool: ['rotella', 'sputa', 'ariete', 'botto', 'cecchino'], par: 320, hurt: 100, tip: 'Non cadere nei pozzi; il portellone ti spinge di lato.' },
  { id: 14, arena: 'reattore', name: 'Fusione', waves: 11, lvl: 9, pool: ENEMY_IDS, par: 350, hurt: 110, tip: 'Tutti i Guasti insieme: tieni d’occhio le linee rosse.' },
  { id: 15, arena: 'condotti', name: 'Senza uscita', waves: 11, lvl: 9, pool: ['rotella', 'botto', 'ariete', 'scudato', 'nido', 'saldatore', 'cecchino'], par: 360, hurt: 110, tip: 'Nei corridoi lo Spargitore è una delizia.' },
  { id: 16, arena: 'hangar', name: 'Depressurizzazione', waves: 12, lvl: 10, pool: ENEMY_IDS, par: 380, hurt: 120, tip: 'Usa il portellone: spinge via anche i Guasti.' },
  { id: 17, arena: 'hangar', name: 'Ultima linea', waves: 11, lvl: 10, pool: ENEMY_IDS, par: 400, hurt: 120, tip: 'Le élite arrivano più spesso: tieni pronto il gadget.' },
  { id: 18, arena: 'nucleo', name: 'Il Custode', waves: 6, lvl: 11, pool: ['rotella', 'sputa', 'botto', 'cecchino', 'saldatore'], boss: 'custode', par: 380, hurt: 120, tip: 'Il Custode si teletrasporta e crea copie: la vera ha la corona.' },
  // ---- Straordinari (19-24): si aprono dopo la campagna. twist = variante fissa, weapon = arma obbligata, weapons = casse limitate, bosses = boss uno dopo l'altro
  { id: 19, arena: 'serra', name: 'Solo rimbalzi', extra: true, waves: 9, lvl: 6, twist: 'rimbalzi', weapon: 'sega', weapons: ['sega', 'chiodi'], pool: ['rotella', 'sputa', 'ariete', 'botto', 'scudato'], par: 300, hurt: 90, tip: 'Hai solo la Sega: ogni colpo rimbalza sui muri. Fai sponda per colpire chi si ripara.' },
  { id: 20, arena: 'magazzino', name: 'Notte delle élite', extra: true, waves: 8, lvl: 5, twist: 'elite', pool: ['rotella', 'sputa', 'ariete', 'botto', 'saldatore'], par: 330, hurt: 100, tip: 'Un’élite in ogni ondata, veloce, corazzata o a scissione: sfrutta i barili.' },
  { id: 21, arena: 'reattore', name: 'Cannone di vetro', extra: true, waves: 9, lvl: 6, twist: 'vetro', pool: ['rotella', 'sputa', 'scudato', 'cecchino', 'botto'], par: 320, hurt: 25, tip: 'Hai 40 di vita ma fai danni doppi: non farti toccare, nemmeno dal laser.' },
  { id: 22, arena: 'condotti', name: 'Sciame nei condotti', extra: true, waves: 10, lvl: 9, twist: 'sciame', pool: ['rotella', 'botto', 'ariete', 'scudato', 'saldatore', 'nido'], par: 360, hurt: 110, tip: 'Il doppio dei Guasti con metà vita: armi ad area e corridoi stretti.' },
  { id: 23, arena: 'hangar', name: 'Turbo hangar', extra: true, waves: 10, lvl: 10, twist: 'turbo', pool: ENEMY_IDS, par: 340, hurt: 120, tip: 'Tutto va più veloce, tu compreso: attento ai pozzi e al portellone.' },
  { id: 24, arena: 'nucleo', name: 'Doppio boss', extra: true, waves: 7, lvl: 11, boss: 'custode', bosses: ['trebbia', 'custode'], pool: ['rotella', 'sputa', 'botto', 'cecchino', 'saldatore'], par: 420, hurt: 140, tip: 'La Trebbia e subito dopo il Custode, senza pause: tieni da parte il gadget per il secondo.' },
];

export const MODES = {
  campagna: { name: 'Campagna', icon: 'flag', sub: '24 missioni in 6 arene, 3 boss e 3 stelle per missione, più sei sfide straordinarie.' },
  sopravvivenza: { name: 'Sopravvivenza', icon: 'shield', sub: 'Ondate infinite: quanto resisti? Record per arena.' },
  giornaliera: { name: 'Sfida del giorno', icon: 'calendar', sub: 'Stessa arena, arma e variante per tutti, oggi.' },
};
export const DIFFS = {
  facile: { name: 'Tranquilla', hp: 0.75, dmg: 0.6, count: 0.85, gettoni: 0.8 },
  normale: { name: 'Normale', hp: 1, dmg: 1, count: 1, gettoni: 1 },
  difficile: { name: 'Infernale', hp: 1.3, dmg: 1.35, count: 1.15, gettoni: 1.4 },
};
export const TWISTS = [
  { id: 'rimbalzi', name: 'Solo rimbalzi', desc: 'ogni colpo rimbalza 3 volte sui muri, ma fa meno danni' },
  { id: 'turbo', name: 'Doppia velocità', desc: 'tutto va più veloce, punti x1,5' },
  { id: 'vetro', name: 'Cannone di vetro', desc: 'vita 40 ma danni raddoppiati, punti x2' },
  { id: 'sciame', name: 'Sciame', desc: 'il doppio dei Guasti, con metà vita' },
  { id: 'elite', name: 'Notte delle élite', desc: 'un’élite in ogni ondata, punti x1,5' },
];

export function dailySpec(d = new Date()) {
  const key = dayKey(d), h = hashStr('raffica:' + key), r = new Rng(h);
  const arenas = ARENA_IDS.filter((a) => a !== 'nucleo');
  return { key, seed: h & 0xffffff, arena: arenas[Math.floor(r.next() * arenas.length)], weapon: WEAPON_IDS[Math.floor(r.next() * WEAPON_IDS.length)], twist: TWISTS[Math.floor(r.next() * TWISTS.length)], waves: 10, lvl: 4, reward: 50 };
}

// stars for a campaign result: win, damage within par, time within par
export function missionStars(m, r) {
  if (!r.won) return 0;
  return 1 + (r.hurt <= m.hurt ? 1 : 0) + (r.time <= m.par ? 1 : 0);
}
// gettoni from a run (no ads, no purchases: only playing)
export function runGettoni(r) {
  let g = Math.floor(r.kills / 8) + r.waves * 2 + (r.bossKills || 0) * 30;
  if (r.mode === 'campagna') g += (r.stars || 0) * 8 + (r.won && r.first ? 25 : 0);
  if (r.mode === 'sopravvivenza') g += r.waves;
  return Math.max(1, Math.round(g * (DIFFS[r.diff]?.gettoni || 1)));
}
export const totalStars = (p) => Object.values(p.stars || {}).reduce((a, b) => a + (b || 0), 0);
export const weaponOpen = (p, id) => totalStars(p) >= (WEAPONS[id]?.stars ?? 99);
export function gadgetOpen(p, id) {
  const u = GADGETS[id]?.unlock; if (!u) return true;
  if (u.kills) return (p.kills || 0) >= u.kills;
  if (u.boss) return (p.bosses || 0) >= u.boss;
  if (u.missions) return Object.values(p.stars || {}).filter((s) => s > 0).length >= u.missions;
  return false;
}
export const missionOpen = (p, i) => i === 0 || (p.stars?.[MISSIONS[i - 1].id] || 0) > 0;
export const perkTierOpen = (p, tier) => totalStars(p) >= PERK_TIER_STARS[tier];
