// Assalto Baso — light shared data (no three.js, no DOM): teams, weapons, equipment, modes, difficulties,
// maps (names only: geometry lives in maps.js), XP levels, weapon skins, daily challenge, seeded PRNG.
// Fiction (original): the "Lega Olografica" of Borgo Baso. Two squads, the Volpi and the Corvi, train in
// simulated arenas; whoever is tagged out "esce di scena" in a flash of light and comes back later.
// The Baso Hub entry, the menu, the sim, the bots and the view read it.

export const TICK = 1 / 60;

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.get = () => a >>> 0; f.set = (v) => { a = v >>> 0; };
  return f;
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---- squads
export const TEAMS = [
  { id: 'volpi', name: 'Volpi', short: 'VOL', color: '#ff7a2f', dark: '#9c3d12', light: '#ffc08a' },
  { id: 'corvi', name: 'Corvi', short: 'COR', color: '#3f7bff', dark: '#1b2f78', light: '#a9c3ff' },
];
// free-for-all: every player gets a colour of their own
export const FFA_COLORS = ['#ff7a2f', '#3f7bff', '#3fcf6a', '#ffd23f', '#d65bff', '#2fd6d0', '#ff5b8a', '#b5b5b5', '#8a6bff', '#9ce04a', '#ff9f9f', '#6fa8c8'];

// ---- weapons. dmg = per bullet (pellet) at close range; fall = [start m, end m, multiplier at end];
// rate = shots/s; spread in radians (hip, ADS); move = extra spread at full speed; rec = recoil pattern
// (pitch kick, yaw kick) per shot index in radians; ap = share of the damage that goes to health when the
// target wears armour; head = headshot multiplier; speed = movement multiplier while held; zoom = ADS FOV factor.
export const WEAPONS = {
  vespa: {
    id: 'vespa', name: 'Vespa 9', kind: 'Pistola', slot: 1, cost: 0, kill: 300, mag: 12, reserve: 48, reload: 1.4, rate: 5.5, auto: false,
    dmg: 27, pellets: 1, fall: [12, 40, 0.65], head: 3.2, ap: 0.55, spread: [0.012, 0.006], move: 0.028, jumpSp: 0.09, rec: { p: 0.022, y: 0.004, max: 0.06, back: 7 },
    speed: 1, zoom: 0.85, range: 120, desc: 'Leggera e precisa al primo colpo. Sempre con te.',
  },
  zanzara: {
    id: 'zanzara', name: 'Zanzara', kind: 'Mitraglietta', slot: 0, cost: 1250, kill: 600, mag: 30, reserve: 120, reload: 2.1, rate: 13, auto: true,
    dmg: 22, pellets: 1, fall: [10, 30, 0.6], head: 2.6, ap: 0.6, spread: [0.02, 0.011], move: 0.012, jumpSp: 0.08, rec: { p: 0.011, y: 0.006, max: 0.09, back: 9 },
    speed: 1.04, zoom: 0.85, range: 90, desc: 'Cadenza altissima e corsa veloce: regina della corta distanza.',
  },
  grifone: {
    id: 'grifone', name: 'Grifone', kind: 'Fucile d’assalto', slot: 0, cost: 2700, kill: 300, mag: 30, reserve: 90, reload: 2.4, rate: 10, auto: true,
    dmg: 31, pellets: 1, fall: [25, 70, 0.8], head: 3.4, ap: 0.78, spread: [0.014, 0.0035], move: 0.05, jumpSp: 0.12, rec: { p: 0.016, y: 0.009, max: 0.13, back: 6 },
    speed: 0.92, zoom: 0.7, range: 150, desc: 'Il tuttofare: preciso nei primi colpi, poi la canna sale e va a destra e sinistra.',
  },
  tuono: {
    id: 'tuono', name: 'Tuono', kind: 'Fucile a pompa', slot: 0, cost: 1100, kill: 900, mag: 7, reserve: 28, reload: 0.45, reloadEach: true, rate: 1.15, auto: false,
    dmg: 16, pellets: 9, fall: [5, 18, 0.25], head: 1.6, ap: 0.7, spread: [0.075, 0.06], move: 0.02, jumpSp: 0.05, rec: { p: 0.06, y: 0.01, max: 0.06, back: 3 },
    speed: 0.95, zoom: 0.9, range: 40, desc: 'Nove pallini a ventaglio: devastante da vicino, inutile da lontano.',
  },
  airone: {
    id: 'airone', name: 'Airone', kind: 'Fucile di precisione', slot: 0, cost: 4200, kill: 100, mag: 5, reserve: 20, reload: 3.0, rate: 0.75, auto: false,
    dmg: 115, pellets: 1, fall: [80, 200, 0.9], head: 2, ap: 0.97, spread: [0.09, 0.0006], move: 0.12, jumpSp: 0.3, rec: { p: 0.07, y: 0.004, max: 0.07, back: 2.5 },
    speed: 0.82, zoom: 0.25, range: 250, scope: true, desc: 'Un colpo, un’uscita di scena. Solo col mirino è preciso.',
  },
  lama: {
    id: 'lama', name: 'Lama', kind: 'Coltello da addestramento', slot: 2, cost: 0, kill: 1500, mag: 0, reserve: 0, rate: 2.2, auto: true, melee: true,
    dmg: 40, pellets: 1, fall: [0, 0, 1], head: 1.5, ap: 0.85, spread: [0, 0], move: 0, jumpSp: 0, rec: { p: 0, y: 0, max: 0, back: 1 },
    speed: 1.1, zoom: 1, range: 1.9, desc: 'Corpo a corpo, silenzioso: due fendenti alle spalle e il bersaglio esce di scena.',
  },
};
export const PRIMARIES = ['zanzara', 'grifone', 'tuono', 'airone'];
export const GUNS = ['vespa', ...PRIMARIES];
export const GRENADES = {
  frag: { id: 'frag', name: 'Granata a impulso', short: 'Granata', cost: 300, fuse: 1.7, dmg: 100, radius: 6.5, desc: 'Esplode dopo un attimo: chi è vicino e allo scoperto esce di scena.' },
  smoke: { id: 'smoke', name: 'Fumogeno', short: 'Fumo', cost: 300, fuse: 1.4, life: 15, radius: 4.2, desc: 'Una nube densa che blocca la vista per 15 secondi.' },
};
export const ARMOUR = { cost: 650, max: 100 };
// buy menu (Bomba): ids in display order
export const SHOP = [
  { id: 'armour', name: 'Corazza', cost: ARMOUR.cost, kind: 'Protezione' },
  { id: 'zanzara', name: WEAPONS.zanzara.name, cost: WEAPONS.zanzara.cost, kind: WEAPONS.zanzara.kind },
  { id: 'tuono', name: WEAPONS.tuono.name, cost: WEAPONS.tuono.cost, kind: WEAPONS.tuono.kind },
  { id: 'grifone', name: WEAPONS.grifone.name, cost: WEAPONS.grifone.cost, kind: WEAPONS.grifone.kind },
  { id: 'airone', name: WEAPONS.airone.name, cost: WEAPONS.airone.cost, kind: WEAPONS.airone.kind },
  { id: 'frag', name: GRENADES.frag.short, cost: GRENADES.frag.cost, kind: 'Granata' },
  { id: 'smoke', name: GRENADES.smoke.short, cost: GRENADES.smoke.cost, kind: 'Granata' },
];
export const ECON = { start: 800, max: 12000, win: 3000, loss: 1400, lossStep: 500, lossMax: 3400, plant: 300, defuse: 300, bombWinBonus: 200 };

// ---- modes
export const MODES = {
  squadre: { id: 'squadre', name: 'Deathmatch a squadre', short: 'Squadre', icon: 'users', sub: 'Volpi contro Corvi: rientri dopo 3 secondi, vince la squadra che arriva prima al bersaglio.', teams: true },
  tutti: { id: 'tutti', name: 'Tutti contro tutti', short: 'Tutti contro tutti', icon: 'target', sub: 'Ognuno per sé: il primo che arriva al numero di eliminazioni vince.', teams: false },
  bomba: { id: 'bomba', name: 'Bomba', short: 'Bomba', icon: 'burst', sub: 'Round senza rientro: le Volpi piazzano l’ordigno in un sito, i Corvi lo difendono o lo disinnescano. Crediti e acquisti tra un round e l’altro.', teams: true },
  allenamento: { id: 'allenamento', name: 'Allenamento', short: 'Poligono', icon: 'target', sub: 'Poligono di tiro: bersagli a scomparsa, precisione, colpi alla testa e tempi di reazione.', teams: false },
  sfida: { id: 'sfida', name: 'Sfida del giorno', short: 'Sfida', icon: 'calendar', sub: 'Uguale per tutti oggi: una mappa, un’arma e una regola speciale.', teams: false },
  royale: { id: 'royale', name: 'Ultimo in Piedi', short: 'Ultimo in Piedi', icon: 'compass', sub: 'Battaglia sull’Isola da 16 a 24, da soli o in coppia: salta dall’aereo, raccogli armi e corazze, resisti alla zona che si stringe. Vince l’ultimo in piedi.', teams: false },
  droni: { id: 'droni', name: 'Guerra di droni', short: 'Guerra di droni', icon: 'radio', sub: 'Dalla base comandi una flotta di droni: ricognitore, armato e due FPV esplosivi. Distruggi i tre ripetitori nemici, difendi i tuoi. Cambia drone al volo.', teams: true },
  pilota: { id: 'pilota', name: 'Pilota di droni', short: 'Pilota di droni', icon: 'chequered', sub: 'Cronometro in prima persona: passa negli anelli con il drone da corsa su quattro percorsi. Medaglie e record.', teams: false },
  alieni: { id: 'alieni', name: 'Alieni', short: 'Alieni', icon: 'burst', sub: 'Ondate di alieni di luce all’Isolato Sette o sull’astronave: armi al plasma, raggi e granate gravitazionali. Da solo, con bot o in co-op da 2 a 4.', teams: false },
  invasione: { id: 'invasione', name: 'Invasione', short: 'Invasione', icon: 'flag', sub: 'La campagna: sei missioni brevi, dalla difesa del quartiere all’assalto dell’astronave a gravità bassa.', teams: false },
  umani: { id: 'umani', name: 'Umani contro alieni', short: 'Umani vs alieni', icon: 'users', sub: 'Squadre asimmetriche: gli alieni spariscono col mimetismo e volano col jetpack, gli umani hanno armi e armatura.', teams: true },
  conquista: { id: 'conquista', name: 'Conquista', short: 'Conquista', icon: 'flag', sub: 'Da 12 a 24 su una grande mappa all’aperto: bandiere da prendere e tenere, biglietti, jeep, blindati, lanciarazzi e mine.', teams: true },
  zombi: { id: 'zombi', name: 'Zombi', short: 'Zombi', icon: 'moon', sub: 'Ondate di non-morti al Luna Park Spento: da solo, con bot alleati o in co-op online da 2 a 4. Punti, cancelli, barricate, vantaggi e la cassa misteriosa.', teams: false },
};
export const DIFFS = {
  recluta: { id: 'recluta', name: 'Recluta', react: 0.62, aimErr: 0.16, turn: 3.2, head: 0.08, track: 1.3, burst: 3, nade: 0.0, strafe: 0.3 },
  veterano: { id: 'veterano', name: 'Veterano', react: 0.36, aimErr: 0.085, turn: 5.5, head: 0.22, track: 2.6, burst: 5, nade: 0.25, strafe: 0.6 },
  elite: { id: 'elite', name: 'Élite', react: 0.21, aimErr: 0.045, turn: 8.5, head: 0.38, track: 4.2, burst: 7, nade: 0.5, strafe: 0.9 },
};
export const MAPS = [
  { id: 'porto', name: 'Porto Vecchio', sub: 'Magazzino scoperchiato, pile di container e una banchina con la gru.', color: '#6fa6c8' },
  { id: 'borgo', name: 'Borgo Sabbia', sub: 'Case di terra cotta dal sole, tetti a terrazza e un mercato coperto.', color: '#e0a85c' },
  { id: 'uffici', name: 'Uffici Bassi', sub: 'Due piani di scrivanie, corridoi stretti e una scala nel mezzo.', color: '#9aa6b8' },
];
export const MAP_IDS = MAPS.map((m) => m.id);
// maps of a single mode (not in the match map picker)
export const MODE_MAPS = [
  { id: 'lunapark', name: 'Luna Park Spento', sub: 'Giostre ferme, autoscontri e la grande ruota, di notte. Quattro zone dietro cancelli.', color: '#8a6bff', mode: 'zombi' },
  { id: 'cittadella', name: 'Isolato Sette', sub: 'Un isolato di notte: quattro palazzi con i tetti accessibili e la piazza del generatore. Portali alieni ai quattro lati.', color: '#7dffd8', mode: 'alieni' },
  { id: 'astronave', name: 'Ponte del Sciame', sub: 'L’interno dell’astronave: nove sale, gravità bassa e piattaforme a cui arrivi solo saltando.', color: '#ff7ad8', mode: 'alieni' },
  { id: 'valle', name: 'Valle', sub: 'Colline, strade bianche, un borgo nel mezzo, un mulino, una torre, una fattoria e una cava.', color: '#7fb36a', mode: 'conquista' },
  { id: 'poligono', name: 'Poligono', sub: 'Il campo di tiro della Lega.', color: '#9ce04a', mode: 'allenamento' },
  { id: 'isola', name: 'Isola', sub: 'Spiagge, campi, un paese, colline e boschi: la grande isola dell’Ultimo in Piedi.', color: '#5fb87a', mode: 'royale' },
];
export const mapInfo = (id) => MAPS.find((m) => m.id === id) || MODE_MAPS.find((m) => m.id === id) || MAPS[0];

// ---- bot names (original, light-hearted)
export const BOT_NAMES = [
  ['Codarossa', 'Volpacchiotto', 'Zampalesta', 'Muso Fino', 'Baffo', 'Ciuffo', 'Scodinzola', 'Rossella'],
  ['Becco', 'Piumanera', 'Gracchio', 'Ala Storta', 'Corvaccio', 'Penna', 'Occhiotondo', 'Nerina'],
];

// ---- progression: XP levels and weapon colour schemes
export const LEVEL_XP = (n) => Math.round(250 * n + 40 * n * n);  // XP to go from level n to n+1
export function levelOf(xp) {
  let lv = 1, need = LEVEL_XP(1), rest = Math.max(0, xp | 0);
  while (rest >= need && lv < 50) { rest -= need; lv++; need = LEVEL_XP(lv); }
  return { lv, into: rest, need };
}
export const SKINS = [
  { id: 'base', name: 'Ufficio', lv: 1, body: '#3a3f4a', trim: '#7d8796', glow: '#ffd27a' },
  { id: 'sabbia', name: 'Sabbia', lv: 2, body: '#c8a46a', trim: '#6e5634', glow: '#ffe2a8' },
  { id: 'bosco', name: 'Bosco', lv: 3, body: '#4d6b3a', trim: '#2a3a20', glow: '#c9ff8a' },
  { id: 'notte', name: 'Notte', lv: 5, body: '#1d2236', trim: '#4250a0', glow: '#8ab4ff' },
  { id: 'corallo', name: 'Corallo', lv: 7, body: '#ff7f6e', trim: '#2b3a55', glow: '#fff1c2' },
  { id: 'ghiaccio', name: 'Ghiaccio', lv: 10, body: '#d8f1ff', trim: '#5aa8d8', glow: '#9ff0ff' },
  { id: 'neon', name: 'Neon', lv: 14, body: '#16161c', trim: '#ff3fb0', glow: '#3fffe0' },
  { id: 'oro', name: 'Oro', lv: 20, body: '#d6a83a', trim: '#6a4a10', glow: '#fff3a0' },
];
export const skinOf = (id) => SKINS.find((s) => s.id === id) || SKINS[0];

// XP of a finished match (the same function for every mode; the range gives a little)
export function matchXp(r) {
  if (!r) return 0;
  if (r.mode === 'allenamento') return Math.min(120, Math.round((r.score || 0) / 25));
  if (r.mode === 'royale') { const n = Math.max(2, r.teams || 16), pl = Math.min(n, r.places?.[r.me] || n); return Math.round(40 + (r.kills || 0) * 15 + (r.heads || 0) * 3 + 140 * (n - pl) / (n - 1) + (r.won ? 120 : 0)); }
  if (r.mode === 'pilota') return Math.round(30 + (r.rings || 0) * 6 + (r.done ? 40 : 0) + [0, 120, 80, 50][r.medal || 0]);
  if (r.mode === 'alieni') return Math.round(30 + (r.waves || 0) * 22 + (r.akills || 0) * 2 + (r.boss || 0) * 100);
  if (r.mode === 'invasione') return Math.round(40 + (r.won ? 120 + (r.mission || 0) * 20 : 0) + (r.akills || 0) * 2);
  if (r.mode === 'zombi') return Math.round(30 + (r.waves || 0) * 25 + (r.kills || 0) * 2 + (r.boss || 0) * 100 + (r.daily ? 40 : 0));
  let x = 40 + (r.kills || 0) * 12 + (r.heads || 0) * 4 + (r.plants || 0) * 25 + (r.defuses || 0) * 30 + (r.won ? 80 : 0);
  if (r.mode === 'sfida' && r.won) x += 60;
  return Math.round(x);
}

// ---- daily challenge
export const TWISTS = [
  { id: 'testa', name: 'Solo alla testa', desc: 'contano solo i colpi alla testa' },
  { id: 'airone', name: 'Cecchini', desc: 'tutti hanno l’Airone e la Vespa 9' },
  { id: 'tuono', name: 'Pompa e lama', desc: 'tutti hanno il Tuono, niente fucili' },
  { id: 'vespa', name: 'Pistoleri', desc: 'solo la Vespa 9 e la lama' },
  { id: 'luna', name: 'Gravità lunare', desc: 'si salta altissimo e si cade piano' },
  { id: 'nastro', name: 'Nastro infinito', desc: 'caricatori senza fine e granate a volontà' },
];
export function dailySpec(d = new Date()) {
  const key = dayKey(d), r = rng(hashStr('assalto:' + key));
  const twist = TWISTS[Math.floor(r() * TWISTS.length)];
  const map = MAP_IDS[Math.floor(r() * MAP_IDS.length)];
  const weapon = twist.id === 'airone' ? 'airone' : twist.id === 'tuono' ? 'tuono' : twist.id === 'vespa' ? null : PRIMARIES[Math.floor(r() * PRIMARIES.length)];
  return { key, seed: hashStr('assalto-seed:' + key) & 0xffffff, twist, map, weapon, target: 15, bots: 5, diff: 'veterano' };
}

// the zombie daily variant: same seed and twist for everybody today
export const ZTWISTS = [
  { id: 'corsa', name: 'Notte di corsa', desc: 'gli zombi corrono già dalla prima ondata' },
  { id: 'corazza', name: 'Corazze arrugginite', desc: 'tanti corazzati, ma ogni punto vale una volta e mezzo' },
  { id: 'nastro', name: 'Nastro infinito', desc: 'caricatori senza fine e granate a volontà' },
  { id: 'pistola', name: 'Solo pistola', desc: 'niente armi al muro né cassa: solo la Vespa 9, ma dorata' },
];
export function dailyZombi(d = new Date()) {
  const key = dayKey(d), r = rng(hashStr('assalto-zombi:' + key));
  const twist = ZTWISTS[Math.floor(r() * ZTWISTS.length)];
  return { key, seed: hashStr('assalto-zseed:' + key) & 0xffffff, twist, map: 'lunapark', zombi: true };
}

// achievements (hub: counters via report(); 'ach' ids reported by the screen)
export const ACHIEVEMENTS = [
  { id: 'p10', name: 'Recluta della Lega', desc: 'Apri Assalto Baso 10 volte', plays: 10 },
  { id: 'w10', name: 'Squadra vincente', desc: 'Vinci 10 partite', wins: 10 },
  { id: 'drone', name: 'Pilota di droni', desc: 'Completa un percorso a cronometro con il drone da corsa' },
  { id: 'dgold', name: 'Oro al cronometro', desc: 'Vinci una medaglia d’oro in Pilota di droni' },
  { id: 'first', name: 'Fuori uno', desc: 'Fai uscire di scena il primo avversario' },
  { id: 'heads', name: 'Mira alta', desc: '50 colpi alla testa in totale' },
  { id: 'plant', name: 'Artificiere', desc: 'Piazza 5 ordigni nella modalità Bomba' },
  { id: 'defuse', name: 'Mani ferme', desc: 'Disinnesca un ordigno' },
  { id: 'ace', name: 'Asso', desc: 'Elimina da solo tutta la squadra avversaria in un round' },
  { id: 'range', name: 'Occhio di falco', desc: 'Chiudi l’allenamento con almeno l’80% di precisione e 1500 punti' },
  { id: 'lv10', name: 'Veterano', desc: 'Raggiungi il livello 10' },
  { id: 'zw10', name: 'Notte lunga', desc: 'Arriva all’ondata 10 degli Zombi' },
  { id: 'zboss', name: 'Domatore domato', desc: 'Fai sbriciolare il Domatore' },
  { id: 'zrev', name: 'Mano tesa', desc: 'Rialza un compagno a terra negli Zombi' },
  { id: 'aw10', name: 'Notte di luce', desc: 'Arriva all’ondata 10 degli Alieni' },
  { id: 'acamm', name: 'Camminatore a terra', desc: 'Dissolvi il grande Camminatore' },
  { id: 'ainv', name: 'Invasione respinta', desc: 'Completa tutte e sei le missioni dell’Invasione' },
  { id: 'apvp', name: 'Caccia all’ombra', desc: 'Vinci una partita Umani contro alieni' },
];
