// Cometa — data shared by the simulation, the view, the menu and the hub entry (pure JS, no three.js).
// Fiction (original): the Squadriglia Cometa, a handful of light fighters guarding the mining belts of the
// Orsa Minore colony against the Corsari della Nube, pirates in rusty red fighters and patched frigates.

export class Rng {
  constructor(seed = 1) { this.s = (seed >>> 0) || 0x9e3779b9; }
  next() { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = this.s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + this.next() * (b - a); }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
}
export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------- fighters. speed / boost in m/s, turn in rad/s, rate = cannon shots/s, dmg per bolt, r = hit radius
export const HULLS = {
  rondine: { name: 'Rondine', desc: 'Equilibrata: buona virata, due cannoni, quattro missili.', hp: 100, sh: 70, speed: 64, boost: 120, turn: 1.95, rate: 9, dmg: 6, missiles: 4, r: 3.2, stars: 0 },
  falco: { name: 'Falco', desc: 'Velocissimo e agile, ma lo scafo è leggero.', hp: 80, sh: 60, speed: 72, boost: 138, turn: 2.25, rate: 11, dmg: 5, missiles: 4, r: 2.9, stars: 8 },
  testuggine: { name: 'Testuggine', desc: 'Corazzata, sei missili e colpi pesanti; vira più lenta.', hp: 150, sh: 90, speed: 58, boost: 108, turn: 1.6, rate: 7, dmg: 9, missiles: 6, r: 3.6, stars: 18 },
};
export const HULL_IDS = Object.keys(HULLS);
// pirate fighters
export const FOES = {
  caccia: { name: 'Caccia corsaro', desc: 'Il grosso dei Corsari: insegue e spara.', hp: 55, sh: 0, speed: 58, boost: 96, turn: 1.45, rate: 4.5, dmg: 3, r: 3.2, pts: 100, color: '#ff5a4a' },
  intercettore: { name: 'Intercettore', desc: 'Piccolo e rapidissimo, difficile da inquadrare.', hp: 36, sh: 0, speed: 74, boost: 118, turn: 2.0, rate: 5, dmg: 2.5, r: 2.7, pts: 130, color: '#ffb02e' },
  bombardiere: { name: 'Bombardiere', desc: 'Lento e robusto: punta i cargo e la stazione con i siluri.', hp: 150, sh: 0, speed: 40, boost: 60, turn: 0.85, rate: 2, dmg: 3, r: 4.6, pts: 220, color: '#c45cff', torpedo: true },
  asso: { name: 'Asso corsaro', desc: 'Scudi, missili e manovre evasive. Rispettalo.', hp: 100, sh: 70, speed: 70, boost: 125, turn: 2.1, rate: 6, dmg: 4, r: 3.4, pts: 450, color: '#ff2e7e', missiles: 3 },
};
export const FOE_IDS = Object.keys(FOES);
export const KINDS = [...HULL_IDS, ...FOE_IDS]; // model index = KINDS.indexOf(kind)

// capital ships and structures. hull: collision / hit spheres [lz, ly, r] (local: +z forward, +y up).
// subs: [kind, lx, ly, lz] subsystems with their own life; shields up = hull immune.
export const SUBS = {
  torretta: { name: 'Torretta', hp: 70, r: 5, pts: 150, range: 520, rate: 2.2, dmg: 5 },
  scudo: { name: 'Generatore di scudi', hp: 140, r: 7, pts: 300 },
  motore: { name: 'Motore', hp: 110, r: 7, pts: 200 },
  hangar: { name: 'Hangar', hp: 160, r: 8, pts: 300 },
};
export const CAPS = {
  fregata: { name: 'Fregata Grifone', team: 1, hp: 900, len: 150, hull: [[-60, 0, 16], [-30, 0, 18], [0, 2, 19], [30, 0, 16], [58, 0, 11]],
    subs: [['torretta', 13, 14, 40], ['torretta', -13, 14, 40], ['torretta', 15, 15, -10], ['torretta', -15, 15, -10], ['torretta', 0, -16, 10], ['torretta', 0, 18, -46], ['scudo', 0, 24, 6], ['scudo', 0, 21, -30], ['motore', 11, 0, -74], ['motore', -11, 0, -74], ['hangar', 0, -10, -18]], speed: 6, pts: 3000 },
  leviatano: { name: 'Corazzata Leviatano', team: 1, hp: 1500, len: 230, hull: [[-100, 0, 20], [-65, 0, 24], [-30, 2, 26], [5, 2, 26], [40, 0, 22], [72, 0, 17], [98, 0, 11]],
    subs: [['torretta', 17, 18, 70], ['torretta', -17, 18, 70], ['torretta', 22, 22, 30], ['torretta', -22, 22, 30], ['torretta', 24, 22, -10], ['torretta', -24, 22, -10], ['torretta', 0, -24, 20], ['torretta', 0, -24, -40], ['torretta', 20, 18, -60], ['torretta', -20, 18, -60], ['scudo', 0, 32, 12], ['scudo', 14, 28, -36], ['scudo', -14, 28, -36], ['motore', 14, 0, -110], ['motore', -14, 0, -110], ['motore', 0, 12, -110], ['hangar', 26, -6, 0], ['hangar', -26, -6, 0]], speed: 4, pts: 6000 },
  cargo: { name: 'Cargo', team: 0, hp: 420, len: 60, hull: [[-22, 0, 10], [0, 0, 11], [22, 0, 9]], subs: [], speed: 9, pts: 0 },
  stazione: { name: 'Stazione Polaris', team: 0, hp: 2200, len: 120, hull: [[0, 0, 34], [0, 40, 14], [0, -40, 14]], subs: [['torretta', 34, 0, 0], ['torretta', -34, 0, 0], ['torretta', 0, 0, 34], ['torretta', 0, 0, -34]], speed: 0, pts: 0 },
  piattaforma: { name: 'Piattaforma corsara', team: 1, hp: 380, len: 60, hull: [[-14, 0, 15], [14, 0, 15]], subs: [['torretta', 18, 9, 0], ['torretta', -18, 9, 0], ['torretta', 0, 11, 18]], speed: 0, pts: 900 },
};
export const CAP_IDS = Object.keys(CAPS);

export const TEAM_COLORS = ['#36c8ff', '#ff4f5e'];
export const FFA_COLORS = ['#36c8ff', '#ffd23f', '#3dffb0', '#ff7ae0', '#ff8a3d', '#b48cff', '#a6ff4d', '#ff4f5e'];
export const SEAT_COLORS = ['#36c8ff', '#ffd23f'];
export const PAINTS = [
  { id: 'cometa', name: 'Cometa', c: '#e9eef7', s: '#36c8ff' },
  { id: 'aurora', name: 'Aurora', c: '#3dffb0', s: '#1b2a3a' },
  { id: 'brace', name: 'Brace', c: '#ff8a3d', s: '#2a1a14' },
  { id: 'notte', name: 'Notte', c: '#3b4a7a', s: '#ffd23f' },
  { id: 'corallo', name: 'Corallo', c: '#ff6f91', s: '#ffffff' },
  { id: 'oro', name: 'Oro', c: '#ffd23f', s: '#222631' },
];
export const DIFFS = {
  facile: { name: 'Facile', foeDmg: 0.5, foeAcc: 0.6, foeTurn: 0.85, foeHp: 0.85 },
  normale: { name: 'Normale', foeDmg: 0.85, foeAcc: 1, foeTurn: 1, foeHp: 1 },
  difficile: { name: 'Difficile', foeDmg: 1.2, foeAcc: 1.3, foeTurn: 1.12, foeHp: 1.2 },
};

// sky palettes: nebula colours, sun direction / colour, asteroid tint
export const SKIES = {
  ghiaccio: { name: 'Fascia di ghiaccio', a: '#1d3f7a', b: '#41c6ff', c: '#0a0d1c', sun: '#cfe6ff', rock: '#8c96a8' },
  brace: { name: 'Nube di brace', a: '#6a1a3a', b: '#ff7a3d', c: '#0f0710', sun: '#ffd2a0', rock: '#8a6f62' },
  smeraldo: { name: 'Nebulosa smeraldo', a: '#0f4a46', b: '#3dffb0', c: '#050f12', sun: '#d8ffe9', rock: '#6f8a80' },
  viola: { name: 'Mare viola', a: '#3a1a6a', b: '#c77dff', c: '#09061a', sun: '#f0dcff', rock: '#8a7fa0' },
  oro: { name: 'Polvere d’oro', a: '#4a3510', b: '#ffcf4d', c: '#0e0b06', sun: '#fff2c8', rock: '#9a8a6a' },
};

// ---------- campaign: 18 sorties. type: sweep | escort | intercept | assault | boss
// waves: [{ e: [[kind, n], ...], from: 'front' | 'any' | 'cap' | 'far', aces? }]; field: asteroid count / spread
export const MISSIONS = [
  { id: 1, name: 'Primo volo', type: 'sweep', sky: 'ghiaccio', field: { n: 40, spread: 700 }, allies: 1, par: 100, brief: 'Tre pattuglie corsare sondano la fascia. Abbattile e prendi confidenza con la Rondine.', tip: 'Tieni il nemico nel mirino: il rombo davanti a lui è dove devi sparare.',
    waves: [{ e: [['caccia', 3]] }, { e: [['caccia', 4]] }, { e: [['caccia', 3], ['intercettore', 2]] }] },
  { id: 2, name: 'Tra i sassi', type: 'sweep', sky: 'ghiaccio', field: { n: 120, spread: 600 }, allies: 1, par: 120, brief: 'I Corsari si nascondono nel campo di asteroidi. Stanali, senza schiantarti.', tip: 'Il rollio (B / Q-E) ti fa schivare colpi e missili per un attimo.',
    waves: [{ e: [['intercettore', 4]] }, { e: [['caccia', 4], ['intercettore', 2]] }, { e: [['caccia', 5], ['intercettore', 3]] }] },
  { id: 3, name: 'Convoglio', type: 'escort', sky: 'oro', field: { n: 50, spread: 800 }, allies: 2, par: 150, need: 2, brief: 'Tre cargo di minerale devono raggiungere il punto di salto. Almeno due devono arrivare.', tip: 'Abbatti prima chi spara ai cargo: le frecce gialle indicano il convoglio.',
    waves: [{ e: [['caccia', 4]], from: 'cap' }, { e: [['caccia', 3], ['bombardiere', 2]], from: 'cap' }, { e: [['intercettore', 4], ['bombardiere', 2]], from: 'cap' }, { e: [['caccia', 4], ['bombardiere', 3]], from: 'cap' }] },
  { id: 4, name: 'Intercetto', type: 'intercept', sky: 'ghiaccio', field: { n: 60, spread: 900 }, allies: 2, par: 150, brief: 'Bombardieri in arrivo sulla stazione Polaris. Fermali prima che lancino i siluri.', tip: 'I bombardieri sono lenti: missili agganciati e via al prossimo.',
    waves: [{ e: [['bombardiere', 3], ['caccia', 2]], from: 'far' }, { e: [['bombardiere', 4], ['intercettore', 3]], from: 'far' }, { e: [['bombardiere', 5], ['caccia', 4]], from: 'far' }] },
  { id: 5, name: 'Batterie', type: 'assault', sky: 'brace', field: { n: 70, spread: 700 }, allies: 2, par: 270, caps: 3, brief: 'Tre piattaforme corsare controllano il passaggio. Smonta le torrette, poi lo scafo.', tip: 'Le torrette sparano lontano: attacca in picchiata e rompi la linea di tiro.',
    waves: [{ e: [['caccia', 3]] }, { e: [['caccia', 3], ['intercettore', 3]] }, { e: [['caccia', 4], ['asso', 1]] }] },
  { id: 6, name: 'Fregata Grifone', type: 'boss', boss: 'fregata', sky: 'brace', field: { n: 50, spread: 900 }, allies: 2, par: 420, brief: 'La fregata dei Corsari protegge la ritirata. Abbatti i generatori di scudi, poi colpisci lo scafo.', tip: 'Finché un generatore di scudi è acceso lo scafo è immune. Distruggi l’hangar per fermare i caccia.',
    waves: [{ e: [['caccia', 3]] }, { e: [['intercettore', 3]] }, { e: [['caccia', 3], ['intercettore', 2]] }] },
  { id: 7, name: 'Nebbia viola', type: 'sweep', sky: 'viola', field: { n: 90, spread: 800 }, allies: 2, par: 130, brief: 'Nella nebulosa vola un asso corsaro con la sua scorta. Trovalo e abbattilo.', tip: 'Quando senti l’allarme missile fai un rollio all’ultimo momento.',
    waves: [{ e: [['caccia', 4], ['intercettore', 2]] }, { e: [['asso', 1], ['caccia', 3]] }, { e: [['asso', 2], ['intercettore', 3]] }] },
  { id: 8, name: 'Scorta pesante', type: 'escort', sky: 'oro', field: { n: 80, spread: 800 }, allies: 2, par: 150, need: 2, brief: 'Il convoglio torna carico: i Corsari mandano ondate di bombardieri.', tip: 'Usa la spinta per tornare in fretta dai cargo quando vengono attaccati.',
    waves: [{ e: [['caccia', 4], ['bombardiere', 2]], from: 'cap' }, { e: [['intercettore', 4], ['bombardiere', 3]], from: 'cap' }, { e: [['asso', 1], ['bombardiere', 3], ['caccia', 2]], from: 'cap' }, { e: [['caccia', 4], ['bombardiere', 4]], from: 'cap' }] },
  { id: 9, name: 'Ultima linea', type: 'intercept', sky: 'smeraldo', field: { n: 70, spread: 900 }, allies: 2, par: 220, brief: 'Assalto in massa alla Polaris. Ogni bombardiere che passa la danneggia.', tip: 'Le torrette della stazione ti aiutano: combatti vicino a lei.',
    waves: [{ e: [['bombardiere', 4], ['caccia', 3]], from: 'far' }, { e: [['bombardiere', 5], ['intercettore', 4]], from: 'far' }, { e: [['bombardiere', 5], ['asso', 1], ['caccia', 3]], from: 'far' }, { e: [['bombardiere', 6], ['caccia', 4]], from: 'far' }] },
  { id: 10, name: 'Il deposito', type: 'assault', sky: 'smeraldo', field: { n: 140, spread: 650 }, allies: 2, par: 330, caps: 4, brief: 'Il deposito corsaro è nascosto tra gli asteroidi: quattro piattaforme da smontare.', tip: 'Gli asteroidi ti coprono dalle torrette: usali.',
    waves: [{ e: [['caccia', 4]] }, { e: [['intercettore', 4], ['caccia', 2]] }, { e: [['asso', 1], ['caccia', 4]] }] },
  { id: 11, name: 'Caccia all’asso', type: 'sweep', sky: 'viola', field: { n: 80, spread: 800 }, allies: 2, par: 140, brief: 'Quattro assi corsari ti sfidano a duello con i loro gregari.', tip: 'Gli assi hanno scudi: tienili sotto tiro finché si spengono.',
    waves: [{ e: [['asso', 1], ['caccia', 2]] }, { e: [['asso', 1], ['intercettore', 3]] }, { e: [['asso', 2], ['caccia', 2]] }] },
  { id: 12, name: 'Leviatano', type: 'boss', boss: 'leviatano', sky: 'viola', field: { n: 70, spread: 1000 }, allies: 3, par: 600, brief: 'La corazzata dei Corsari punta la colonia. Tre generatori, dieci torrette, due hangar: è l’ultima battaglia.', tip: 'Prima le torrette vicino ai generatori, poi gli scudi, poi lo scafo. Non restare fermo.',
    waves: [{ e: [['caccia', 4]] }, { e: [['intercettore', 4], ['asso', 1]] }, { e: [['caccia', 4], ['asso', 1]] }, { e: [['intercettore', 3], ['caccia', 3]] }] },
  // ---- atto III: la riscossa (13-18), combinazioni dei tipi precedenti
  { id: 13, name: 'Campo minato', type: 'escort', sky: 'brace', field: { n: 300, spread: 560 }, allies: 2, par: 170, need: 2, brief: 'I Corsari hanno disseminato la rotta di mine e rocce: scorta il convoglio in mezzo al campo, mentre i caccia lo prendono di mira.', tip: 'Non seguire il nemico dentro ai sassi più fitti: lascia che siano loro a venirti incontro.',
    waves: [{ e: [['caccia', 4], ['intercettore', 2]], from: 'cap' }, { e: [['intercettore', 4], ['bombardiere', 2]], from: 'cap' }, { e: [['caccia', 4], ['bombardiere', 3]], from: 'cap' }, { e: [['asso', 1], ['caccia', 4], ['bombardiere', 2]], from: 'cap' }] },
  { id: 14, name: 'Le gemelle', type: 'boss', boss: 'fregata', boss2: 'fregata', sky: 'ghiaccio', field: { n: 60, spread: 900 }, allies: 3, par: 540, brief: 'Due fregate Grifone gemelle chiudono la fascia, una di fronte all’altra. Abbatti i generatori di scudi di entrambe.', tip: 'Concentrati su una fregata alla volta: finché ne restano due, i caccia non smettono di uscire dagli hangar.',
    waves: [{ e: [['caccia', 3]] }, { e: [['intercettore', 3]] }, { e: [['caccia', 3], ['intercettore', 2]] }] },
  { id: 15, name: 'Tempesta di sassi', type: 'sweep', sky: 'oro', field: { n: 320, spread: 520 }, allies: 2, par: 160, brief: 'Un’imboscata nella tempesta di asteroidi: i Corsari escono da ogni parte tra i detriti. Resta mobile e non farti accerchiare.', tip: 'Con tanti sassi il radar è il tuo amico: segui le frecce rosse e usa la spinta per uscire dalle strette.',
    waves: [{ e: [['intercettore', 5], ['caccia', 3]] }, { e: [['caccia', 5], ['asso', 1]] }, { e: [['intercettore', 4], ['caccia', 4], ['asso', 1]] }, { e: [['asso', 2], ['caccia', 4]] }] },
  { id: 16, name: 'Assedio alla Polaris', type: 'intercept', sky: 'smeraldo', field: { n: 90, spread: 900 }, allies: 3, par: 330, brief: 'La Polaris è sotto assedio: sei ondate di bombardieri e caccia non lasciano respiro. Resisti finché non arriva il rinforzo.', tip: 'Tra un’ondata e l’altra ricarica i missili vicino alla stazione: le sue torrette ti coprono le spalle.',
    waves: [{ e: [['bombardiere', 4], ['caccia', 3]], from: 'far' }, { e: [['bombardiere', 4], ['intercettore', 4]], from: 'far' }, { e: [['bombardiere', 5], ['caccia', 4]], from: 'far' }, { e: [['bombardiere', 4], ['asso', 1], ['intercettore', 3]], from: 'far' }, { e: [['bombardiere', 6], ['caccia', 4]], from: 'far' }, { e: [['bombardiere', 6], ['asso', 2], ['caccia', 3]], from: 'far' }] },
  { id: 17, name: 'Silenzio radio', type: 'intercept', sky: 'viola', field: { n: 180, spread: 700 }, allies: 1, par: 240, brief: 'Una squadra d’assalto arriva a luci spente nella nebbia viola. Sarai quasi solo: intercettala prima che veda la Polaris.', tip: 'Poco aiuto dai gregari: scegli i bersagli con calma, bombardieri per primi.',
    waves: [{ e: [['bombardiere', 3], ['intercettore', 4]], from: 'far' }, { e: [['bombardiere', 4], ['asso', 1], ['caccia', 3]], from: 'far' }, { e: [['bombardiere', 5], ['asso', 2], ['intercettore', 3]], from: 'far' }] },
  { id: 18, name: 'Doppia corazzata', type: 'boss', boss: 'leviatano', boss2: 'fregata', sky: 'viola', field: { n: 70, spread: 1000 }, allies: 3, par: 780, brief: 'L’ultima battaglia: il Leviatano e una fregata Grifone di scorta puntano insieme la colonia. Abbatti entrambe.', tip: 'Sfoltisci prima la fregata, più fragile, poi dedicati al Leviatano. Non restare mai fermo.',
    waves: [{ e: [['caccia', 3]] }, { e: [['intercettore', 3]] }] },
];
export const missionOpen = (p, i) => i === 0 || (p.stars?.[MISSIONS[i - 1]?.id] || 0) > 0;
// stars: the win, no pilot lost, then the time par (escort: every cargo home)
export const missionStars = (m, r) => (!r.won ? 0 : 1 + (r.deaths === 0 ? 1 : 0) + (m.type === 'escort' ? (r.cargo >= 3 ? 1 : 0) : r.time <= m.par ? 1 : 0));
export const starRules = (m) => ['Completa la missione', 'Nessun pilota abbattuto', m.type === 'escort' ? 'Tutti e tre i cargo al salto' : `Entro ${Math.floor(m.par / 60)}:${String(m.par % 60).padStart(2, '0')}`];
export const totalStars = (p) => Object.values(p.stars || {}).reduce((a, b) => a + (b || 0), 0);
export const hullOpen = (p, id) => totalStars(p) >= (HULLS[id]?.stars ?? 99);

// ---------- survival: endless waves
export function survivalWave(n) {
  const e = [['caccia', Math.min(10, 2 + Math.ceil(n * 0.8))]];
  if (n >= 2) e.push(['intercettore', Math.min(8, Math.floor(n * 0.6))]);
  if (n >= 4 && n % 2 === 0) e.push(['bombardiere', Math.min(4, Math.floor(n / 4))]);
  if (n % 5 === 4) e.push(['asso', Math.min(3, 1 + Math.floor(n / 10))]);
  return { e };
}
// ---------- daily challenge: 8 waves, same for everyone, one twist
export const TWISTS = [
  { id: 'denso', name: 'Campo denso', desc: 'il triplo degli asteroidi' },
  { id: 'turbo', name: 'Turbo', desc: 'tutti volano il 30% più veloci, punti x1,5' },
  { id: 'vetro', name: 'Senza scudi', desc: 'niente scudi per nessuno, punti x2' },
  { id: 'missili', name: 'Pioggia di missili', desc: 'missili infiniti e aggancio rapido' },
  { id: 'assi', name: 'Notte degli assi', desc: 'un asso in ogni ondata' },
];
export function dailySpec(d = new Date()) {
  const key = dayKey(d), h = hashStr('cometa:' + key), r = new Rng(h);
  const skies = Object.keys(SKIES);
  return { key, seed: h & 0xffffff, sky: skies[Math.floor(r.next() * skies.length)], hull: HULL_IDS[Math.floor(r.next() * HULL_IDS.length)], twist: TWISTS[Math.floor(r.next() * TWISTS.length)], waves: 8 };
}
export const SKIRMISH = { ffa: { name: 'Tutti contro tutti', limit: 10 }, squadre: { name: 'Squadre', limit: 20 } };
