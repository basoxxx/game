// Calcetto Baso — teams (all invented), modes, cup bracket, daily penalties, commentary lines.
// Pure data and small helpers: used by the hub entry's neighbours, the menu, the game and the tests.
import { Sim, RigoriSim } from './sim.js';

export const TEAMS = [
  { id: 'stelle', name: 'Baso Stelle', short: 'BAS', c1: '#2563eb', c2: '#fbbf24', shape: 'star', skill: 0.62, tag: 'Le stelle di casa' },
  { id: 'pomodori', name: 'Pomodori FC', short: 'POM', c1: '#e11d48', c2: '#16a34a', shape: 'ring', skill: 0.7, tag: 'Succosi e velocissimi' },
  { id: 'oliva', name: 'Oliva Athletic', short: 'OLI', c1: '#4d7c0f', c2: '#1c1917', shape: 'chevron', skill: 0.58, tag: 'Difesa d’acciaio' },
  { id: 'polpette', name: 'Polpette United', short: 'POL', c1: '#ea580c', c2: '#78350f', shape: 'bolt', skill: 0.66, tag: 'Tutte al sugo' },
  { id: 'gelato', name: 'Gelato City', short: 'GEL', c1: '#38bdf8', c2: '#f472b6', shape: 'wave', skill: 0.6, tag: 'Freddi sotto porta' },
  { id: 'limone', name: 'Limone Sporting', short: 'LIM', c1: '#eab308', c2: '#1f2937', shape: 'diamond', skill: 0.74, tag: 'Aspri e aciduli' },
  { id: 'melanzane', name: 'Melanzane 1911', short: 'MEL', c1: '#7e22ce', c2: '#f5f3ff', shape: 'cross', skill: 0.78, tag: 'Vecchia scuola' },
  { id: 'pistacchio', name: 'Pistacchio Club', short: 'PIS', c1: '#84cc16', c2: '#365314', shape: 'bars', skill: 0.84, tag: 'I campioni in carica' },
  // season II: four more invented clubs
  { id: 'castagna', name: 'Castagna Rovers', short: 'CAS', c1: '#92400e', c2: '#fcd34d', shape: 'burr', skill: 0.64, tag: 'Pungono in contropiede' },
  { id: 'menta', name: 'Menta Sporting', short: 'MEN', c1: '#0d9488', c2: '#f0fdfa', shape: 'leaf', skill: 0.55, tag: 'Aria fresca a centrocampo' },
  { id: 'mirtillo', name: 'Mirtillo Rangers', short: 'MIR', c1: '#1e3a8a', c2: '#a5b4fc', shape: 'dots', skill: 0.72, tag: 'Piccoli ma in branco' },
  { id: 'prugna', name: 'Prugna Wanderers', short: 'PRU', c1: '#be185d', c2: '#fce7f3', shape: 'half', skill: 0.8, tag: 'Dolci fuori, duri dentro' },
];
export const teamById = (id) => TEAMS.find((t) => t.id === id) || TEAMS[0];
export const DIFFS = { facile: { name: 'Facile', mult: 0.72 }, normale: { name: 'Normale', mult: 1 }, difficile: { name: 'Difficile', mult: 1.18 } };
export const diffSkill = (team, diff = 'normale') => Math.max(0.3, Math.min(0.97, team.skill * (DIFFS[diff]?.mult ?? 1)));
export const SEAT_COLORS = ['#ffd23f', '#38e1ff', '#ff5ca8', '#7dff7a'];
export const GK_KITS = ['#f97316', '#22d3ee', '#d946ef', '#facc15', '#f43f5e'];
export const DURATIONS = [[120, '2 min'], [180, '3 min'], [300, '5 min']];

export const MODES = {
  amichevole: { name: 'Amichevole', icon: 'play', sub: '3 contro 3 più portiere: 3 minuti e gol d’oro se finisce pari.' },
  coppa: { name: 'Coppa Baso', icon: 'trophy', sub: 'Otto squadre, tre turni: quarti, semifinale e finale.' },
  dischetto: { name: 'Dischetto', icon: 'target', sub: 'Hockey da tavolo: stessi comandi, il primo a 7 vince.' },
  campionato: { name: 'Campionato', icon: 'chart', sub: 'Girone all’italiana: classifica, giornate e trofeo; la CPU gioca le altre partite.' },
  rigori: { name: 'Sfida dei rigori', icon: 'calendar', sub: 'Cinque rigori al giorno contro un portiere sempre diverso.' },
  online: { name: 'Online', icon: 'globe', sub: 'Amichevole 1 contro 1 o 2 contro 2, ognuno sul suo dispositivo.' },
};

// ───────── crests: a little SVG shield in the team colours
export function crestSvg(t, size = 64) {
  const { c1, c2 } = t, id = `cr-${t.id}-${size}`;
  const sh = {
    star: `<path d="M32 15 l5 11 12 1.4 -9 8 2.6 12 -10.6 -6.2 -10.6 6.2 2.6 -12 -9 -8 12 -1.4z" fill="${c2}"/>`,
    ring: `<circle cx="32" cy="33" r="13" fill="${c2}"/><circle cx="32" cy="33" r="7" fill="${c1}"/><path d="M32 17 q-5 -6 -9 -3 q4 1 6 5z M32 17 q5 -6 9 -3 q-4 1 -6 5z" fill="#fff"/>`,
    chevron: `<path d="M12 22 l20 14 20 -14 v10 l-20 14 -20 -14z" fill="${c2}"/>`,
    bolt: `<path d="M36 12 l-14 22 h9 l-4 18 16 -24 h-10z" fill="${c2}"/>`,
    wave: `<path d="M10 30 q7 -8 13 0 t13 0 t13 0 v8 q-7 -8 -13 0 t-13 0 t-13 0z M10 42 q7 -8 13 0 t13 0 t13 0 v6 q-7 -8 -13 0 t-13 0 t-13 0z" fill="${c2}"/>`,
    diamond: `<path d="M32 13 l17 22 -17 22 -17 -22z" fill="${c2}"/><path d="M32 22 l9 13 -9 13 -9 -13z" fill="${c1}"/>`,
    cross: `<path d="M26 14 h12 v14 h14 v12 h-14 v14 h-12 v-14 h-14 v-12 h14z" fill="${c2}"/>`,
    burr: `<path d="M32 14 l4 8 8 -4 -2 9 9 1 -7 6 6 7 -9 0 0 9 -9 -5 -9 5 0 -9 -9 0 6 -7 -7 -6 9 -1 -2 -9 8 4z" fill="${c2}"/>`,
    leaf: `<path d="M16 46 q-2 -26 30 -30 q2 28 -30 30z M16 46 l22 -22" fill="${c2}" stroke="${c1}" stroke-width="2"/>`,
    dots: `<circle cx="22" cy="24" r="7" fill="${c2}"/><circle cx="42" cy="24" r="7" fill="${c2}"/><circle cx="32" cy="38" r="7" fill="${c2}"/>`,
    half: `<path d="M32 8 h24 v28 q0 16 -24 22z" fill="${c2}"/>`,
    bars: `<path d="M12 14 h10 v38 h-10z M27 14 h10 v38 h-10z M42 14 h10 v38 h-10z" fill="${c2}"/>`,
  }[t.shape] || '';
  return `<svg class="cc-crest" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="${id}"><path d="M8 8 h48 v28 q0 16 -24 22 q-24 -6 -24 -22z"/></clipPath></defs><path d="M8 8 h48 v28 q0 16 -24 22 q-24 -6 -24 -22z" fill="${c1}"/><g clip-path="url(#${id})">${sh}</g><path d="M8 8 h48 v28 q0 16 -24 22 q-24 -6 -24 -22z" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="3"/></svg>`;
}

// ───────── kits: if two shirts are too alike the second team plays in its secondary colours
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const dist = (a, b) => { const A = rgb(a), B = rgb(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); };
export function kitsFor(a, b) {
  const k0 = { c1: a.c1, c2: a.c2 };
  let k1 = { c1: b.c1, c2: b.c2 };
  if (dist(k0.c1, k1.c1) < 120) k1 = { c1: b.c2, c2: b.c1 };
  if (dist(k0.c1, k1.c1) < 120) k1 = { c1: '#f8fafc', c2: b.c1 };
  const gk = (own, other) => GK_KITS.find((c) => c !== other && dist(c, k0.c1) > 110 && dist(c, k1.c1) > 110 && dist(c, own) > 60) || (other === '#f97316' ? '#e2e8f0' : '#f97316');
  const g0 = gk(k0.c1); // the two keepers never wear the same shirt
  return [{ ...k0, gk: g0 }, { ...k1, gk: gk(k1.c1, g0) }];
}

// ───────── headless matches (cup rounds the player does not play)
export function aiMatch(aId, bId, seed, opts = {}) {
  const A = teamById(aId), B = teamById(bId);
  const sim = new Sim({ seed, skill: [diffSkill(A, opts.diff), diffSkill(B, opts.diff)], duration: opts.duration || 180 });
  for (let i = 0; i < 60 * 480 && sim.phase !== 'over'; i++) sim.step(1 / 60);
  let { winner } = sim.result || { winner: -1 }, pens = false;
  if (winner < 0) { // still level after the golden goal: a shoot-out, decided like the real thing
    const rs = new RigoriSim({ seed: seed + 99, skill: [A.skill, B.skill], kicks: 3 });
    for (let i = 0; i < 60 * 300 && rs.phase !== 'over'; i++) rs.step(1 / 60);
    winner = rs.result?.winner ?? (seed & 1); pens = true;
  }
  return { winner, score: sim.score.slice(), pens, golden: !!sim.result?.golden };
}
export function makeCup(teamId, seed = 1) {
  const rg = { v: seed | 0 }, rand = () => { rg.v = (rg.v + 0x6D2B79F5) | 0; let t = Math.imul(rg.v ^ (rg.v >>> 15), 1 | rg.v); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ids = TEAMS.map((t) => t.id).filter((id) => id !== teamId);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  ids.length = 7; ids.splice(Math.floor(rand() * 8), 0, teamId); // the cup is always 8 clubs, yours among them
  const qf = [];
  for (let i = 0; i < 8; i += 2) qf.push({ a: ids[i], b: ids[i + 1], winner: null, score: null });
  return { team: teamId, seed, round: 0, rounds: [qf, [], []], out: false, winner: null };
}
export const ROUND_NAMES = ['Quarti di finale', 'Semifinale', 'Finale'];
export const myTie = (cup) => cup.rounds[cup.round]?.find((m) => m.a === cup.team || m.b === cup.team) || null;
// The player's tie is decided by `mine` ({ winner: 0 | 1 (0 = the player's team), score: [mine, theirs], pens? });
// the others are played by the AI. Returns a new cup state with the next round drawn.
export function playCupRound(cup0, mine) {
  const cup = JSON.parse(JSON.stringify(cup0)), r = cup.round, ties = cup.rounds[r];
  ties.forEach((m, i) => {
    const isMine = m.a === cup.team || m.b === cup.team;
    if (isMine && !cup.out && mine) {
      const meA = m.a === cup.team, won = mine.winner === 0;
      m.winner = won ? cup.team : (meA ? m.b : m.a); m.score = meA ? mine.score.slice() : [mine.score[1], mine.score[0]]; m.pens = !!mine.pens;
    } else {
      const res = aiMatch(m.a, m.b, cup.seed * 31 + r * 7 + i * 3 + 1);
      m.winner = res.winner === 0 ? m.a : m.b; m.score = res.score; m.pens = res.pens;
    }
  });
  if (!ties.some((m) => m.winner === cup.team)) cup.out = true;
  if (r === 2) { cup.winner = ties[0].winner; cup.round = 3; return cup; }
  const next = [];
  for (let i = 0; i < ties.length; i += 2) next.push({ a: ties[i].winner, b: ties[i + 1].winner, winner: null, score: null });
  cup.rounds[r + 1] = next; cup.round = r + 1;
  return cup;
}
// once the player is out the rest of the cup is simulated so the final shows who lifted it
export function finishCup(cup) { let c = cup; while (c.round < 3) c = playCupRound(c, null); return c; }

// ───────── Campionato: single round-robin (circle method), 3 points a win, 1 a draw
export const LEAGUE_SIZES = [[6, 'Breve · 6 squadre'], [12, 'Completo · 12 squadre']];
export function makeLeague(teamId, seed = 1, size = 6) {
  const rg = { v: seed | 0 }, rand = () => { rg.v = (rg.v + 0x6D2B79F5) | 0; let t = Math.imul(rg.v ^ (rg.v >>> 15), 1 | rg.v); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const others = TEAMS.map((t) => t.id).filter((id) => id !== teamId);
  for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
  const n = Math.min(Math.max(size | 0, 4), TEAMS.length) & ~1;
  const ids = [teamId, ...others.slice(0, n - 1)];
  const arr = ids.slice(), days = [];
  for (let d = 0; d < n - 1; d++) {
    const day = [];
    for (let i = 0; i < n / 2; i++) { const a = arr[i], b = arr[n - 1 - i]; day.push(d % 2 ? { a: b, b: a, score: null } : { a, b, score: null }); }
    days.push(day);
    arr.splice(1, 0, arr.pop()); // rotate everything but the first
  }
  return { team: teamId, seed, size: n, ids, days, day: 0, done: false, champion: null };
}
export const leagueTie = (lg) => lg.days[lg.day]?.find((m) => m.a === lg.team || m.b === lg.team) || null;
export function leagueTable(lg) {
  const row = Object.fromEntries(lg.ids.map((id) => [id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const day of lg.days) for (const m of day) {
    if (!m.score) continue;
    const A = row[m.a], B = row[m.b], [x, y] = m.score;
    A.p++; B.p++; A.gf += x; A.ga += y; B.gf += y; B.ga += x;
    if (x > y) { A.w++; B.l++; A.pts += 3; } else if (x < y) { B.w++; A.l++; B.pts += 3; } else { A.d++; B.d++; A.pts++; B.pts++; }
  }
  return Object.values(row).sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || teamById(a.id).name.localeCompare(teamById(b.id).name));
}
// plays the current matchday: the player's tie takes `mine` ({ score: [mine, theirs] }), the others go through aiMatch
export function playLeagueDay(lg0, mine) {
  const lg = JSON.parse(JSON.stringify(lg0)), day = lg.days[lg.day];
  day.forEach((m, i) => {
    if ((m.a === lg.team || m.b === lg.team) && mine) m.score = m.a === lg.team ? mine.score.slice() : [mine.score[1], mine.score[0]];
    else { const r = aiMatch(m.a, m.b, lg.seed * 17 + lg.day * 13 + i * 5 + 1); m.score = r.pens ? [r.score[0], r.score[0]] : r.score; }
  });
  lg.day++;
  if (lg.day >= lg.days.length) { lg.done = true; lg.champion = leagueTable(lg)[0].id; }
  return lg;
}
// the whole season in one go (tests, or abandoning with a final table)
export function finishLeague(lg) { let l = lg; while (!l.done) l = playLeagueDay(l, null); return l; }

// ───────── the daily penalty challenge
const hashStr = (s) => { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; };
export function dailySpec(d = new Date()) {
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const seed = hashStr('calcetto' + key) % 100000 + 1, a = TEAMS[seed % 8], b = TEAMS[(seed * 7 + 3) % 8 === seed % 8 ? (seed + 1) % 8 : (seed * 7 + 3) % 8];
  const keepers = [['Saracinesca', 0.42], ['Ragno', 0.55], ['Gatto', 0.66], ['Muro', 0.76], ['Pantera', 0.86]];
  const [kn, ks] = keepers[seed % keepers.length];
  return { key, seed, keeper: kn, keeperSkill: ks, you: a.id, them: b.id, kicks: 5, reward: 40 + Math.round(ks * 40) };
}

// ───────── commentary-style big text
export const SAY = {
  goal: ['GOOOL!', 'RETE!', 'CHE GOL!', 'ESPLOSIVO!', 'BOMBA!', 'GOLAZO!'],
  golden: ['GOL D’ORO!', 'È FINITA!'],
  save: ['PARATA!', 'MIRACOLO!', 'CHE RIFLESSI!'],
  post: ['PALO!', 'CHE SFORTUNA!'],
  tackle: ['CONTRASTO!', 'ENTRATA DURA!'],
  smash: ['SMASH!', 'COLPO!'],
  miss: ['FUORI!', 'ALLE STELLE!'],
  power: ['CHE TIRO!', 'SILURO!'],
};
export const pick = (arr, n) => arr[Math.abs(n | 0) % arr.length];
