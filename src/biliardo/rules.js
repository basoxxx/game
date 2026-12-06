// Biliardo Baso — match rules for Palla 8, Palla 9 and 5 birilli (pure, deterministic, JSON state).
// A match is a plain object; playShot(match, move) runs the physics to rest and returns the next match, so
// the same function serves the local game (after its animation), the CPU search, online play and the tests.
//   move: { place?: [x, z], shot: { dx, dz, v, a, b } }
import { Sim, makeTable, qShot } from './physics.js';

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const MODES = {
  p8: { id: 'p8', name: 'Palla 8', table: 'pool', short: 'Bilie piene contro rigate, poi la nera.' },
  p9: { id: 'p9', name: 'Palla 9', table: 'pool', short: 'Colpisci sempre la più bassa: chi imbuca la 9 vince.' },
  bir: { id: 'bir', name: '5 birilli', table: 'carom', short: 'Con la tua bilia colpisci quella avversaria e falle abbattere i birilli.' },
  trick: { id: 'trick', name: 'Tiro artistico', table: 'pool', short: '' },
};
const TABLES = { pool: makeTable('pool'), carom: makeTable('carom') };
export const tableOf = (m) => TABLES[MODES[m.mode]?.table || m.table || 'pool'];
export const isSolid = (id) => id >= 1 && id <= 7;
export const isStripe = (id) => id >= 9 && id <= 15;
export const groupOf = (id) => (isSolid(id) ? 'solid' : isStripe(id) ? 'stripe' : null);
export const GROUP_NAME = { solid: 'piene', stripe: 'rigate' };
// 5 birilli: ball ids 0 = bianca (giocatore 1), 1 = gialla (giocatore 2), 2 = pallino rosso
export const BIR_BALL = ['bianca', 'gialla', 'pallino'];
export const PIN_GAP = 0.07;
export const pinLayout = () => [[0, 0, true], [-PIN_GAP, 0], [PIN_GAP, 0], [0, -PIN_GAP], [0, PIN_GAP]].map(([x, z, red]) => ({ x, z, red: !!red, up: true }));
export const PIN_PTS = (red) => (red ? 4 : 2);

function rack(mode, seed, T) {
  const R = T.R * 1.004, h = R * Math.sqrt(3), r = rng(seed), jr = rng(seed + 99);
  // a real rack is never perfect: small seeded gaps keep the break from acting like a Newton's cradle
  const pos = (row, k) => ({ x: T.foot + row * h + (row ? (jr() - 0.5) * 0.0006 : 0), z: (k - row / 2) * 2 * R + (row ? (jr() - 0.5) * 0.0006 : 0) });
  const balls = [];
  if (mode === 'p8') {
    // 8 in the middle of the third row, a solid and a stripe in the back corners, the rest shuffled
    const rest = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    const si = rest.findIndex(isSolid); const s = rest.splice(si, 1)[0]; const ti = rest.findIndex(isStripe); const t = rest.splice(ti, 1)[0];
    const flip = r() < 0.5;
    let q = 0;
    for (let row = 0; row < 5; row++) for (let k = 0; k <= row; k++) {
      let id;
      if (row === 2 && k === 1) id = 8; else if (row === 4 && k === 0) id = flip ? s : t; else if (row === 4 && k === 4) id = flip ? t : s; else id = rest[q++];
      balls.push({ id, ...pos(row, k), on: true });
    }
  } else {
    // diamond 1-2-3-2-1: the 1 on the spot, the 9 in the centre
    const rest = [2, 3, 4, 5, 6, 7, 8];
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    const rows = [[0, [0]], [1, [0, 1]], [2, [0, 1, 2]], [3, [1, 2]], [4, [2]]];
    let q = 0;
    for (const [row, ks] of rows) for (const k of ks) { const id = row === 0 ? 1 : row === 2 && k === 1 ? 9 : rest[q++]; balls.push({ id, ...pos(row, k), on: true }); }
  }
  return balls;
}

export function newMatch(mode, o = {}) {
  const seed = o.seed ?? 1 + Math.floor(Math.random() * 1e9);
  const m = { mode, seed, turn: o.first ?? 0, shotN: 0, winner: null, hand: 'kitchen', msg: '', last: null, fouls: [0, 0], stats: [{ pots: 0, shots: 0, fouls: 0 }, { pots: 0, shots: 0, fouls: 0 }] };
  const T = tableOf(m);
  if (mode === 'bir') {
    m.balls = [{ id: 0, x: T.head - 0.12, z: 0, on: true }, { id: 1, x: T.foot, z: -0.18, on: true }, { id: 2, x: T.foot + 0.25, z: 0.2, on: true }];
    if (m.turn === 1) { m.balls[0].x = T.foot; m.balls[0].z = 0.18; m.balls[1].x = T.head - 0.12; m.balls[1].z = 0; }
    m.score = [0, 0]; m.target = o.target || 40; m.hand = 'kitchen';
    return m;
  }
  m.balls = [{ id: 0, x: T.head - 0.1, z: 0, on: true }, ...rack(mode, seed, T)];
  m.broke = false;
  if (mode === 'p8') { m.open = true; m.groups = [null, null]; }
  return m;
}
export const cueOf = (m) => (m.mode === 'bir' ? m.turn : 0);
export const ballOf = (m, id) => m.balls.find((b) => b.id === id);
export const onTable = (m) => m.balls.filter((b) => b.on);
export function lowest(m) { let lo = 99; for (const b of m.balls) if (b.on && b.id > 0 && b.id < lo) lo = b.id; return lo === 99 ? null : lo; }
export function groupLeft(m, g) { return m.balls.filter((b) => b.on && groupOf(b.id) === g).length; }
// what the shooter must hit first (ids), for the UI and the AI
export function targets(m) {
  if (m.winner != null) return [];
  if (m.mode === 'bir') return [1 - m.turn];
  if (m.mode === 'p9') return [lowest(m)];
  if (m.mode === 'trick') return onTable(m).filter((b) => b.id !== 0).map((b) => b.id);
  const obj = onTable(m).filter((b) => b.id !== 0);
  if (!m.broke) return obj.map((b) => b.id);
  if (m.open) return obj.filter((b) => b.id !== 8).map((b) => b.id);
  const g = m.groups[m.turn];
  return groupLeft(m, g) ? obj.filter((b) => groupOf(b.id) === g).map((b) => b.id) : [8];
}
// may the cue ball be put down here (ball in hand)?
export function canPlace(m, x, z) {
  if (!m.hand) return false;
  const T = tableOf(m), R = T.R;
  if (x < -T.hx + R || x > T.hx - R || z < -T.hz + R || z > T.hz - R) return false;
  if (m.hand === 'kitchen' && x > T.head) return false;
  const cue = cueOf(m);
  for (const b of m.balls) if (b.on && b.id !== cue && (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) < 4 * R * R * 1.0001) return false;
  if (m.mode === 'bir') for (const p of pinLayout()) if ((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < (R + T.pinR) * (R + T.pinR)) return false;
  return true;
}
function spotFree(m, T, x, z, skip) {
  for (const b of m.balls) if (b.on && b.id !== skip && (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) < 4 * T.R * T.R * 1.0001) return false;
  return true;
}
function respot(m, id) {
  const T = tableOf(m), b = ballOf(m, id);
  let x = T.foot;
  while (!spotFree(m, T, x, 0, id) && x < T.hx - T.R) x += T.R * 0.25;
  b.x = x; b.z = 0; b.on = true;
}
// a free cue ball spot (after a scratch the next player places it; this is only the starting suggestion)
export function defaultSpot(m) {
  const T = tableOf(m);
  for (const [x, z] of [[T.head - 0.1, 0], [T.head - 0.2, 0.15], [T.head - 0.2, -0.15], [T.head - 0.35, 0], [-T.hx + 0.2, 0.3], [-T.hx + 0.2, -0.3]]) if (canPlace({ ...m, hand: 'table' }, x, z)) return [x, z];
  return [T.head - 0.1, 0];
}

// physics for one move from this match: the Sim before the strike (the game animates it itself)
export function simFor(m, move) {
  const T = tableOf(m), cue = cueOf(m);
  const balls = m.balls.map((b) => ({ ...b }));
  if (move?.place) { const c = balls.find((b) => b.id === cue); c.x = move.place[0]; c.z = move.place[1]; c.on = true; }
  let pins = null;
  if (m.mode === 'bir') { pins = pinLayout(); for (const p of pins) for (const b of balls) if ((b.x - p.x) ** 2 + (b.z - p.z) ** 2 < (T.R + T.pinR) ** 2) p.up = false; }
  const s = new Sim(T, balls, pins);
  s.pinsAtStart = pins ? pins.map((p) => p.up) : null;
  return s;
}
export function validMove(m, move) {
  if (!move || typeof move !== 'object' || !move.shot) return 'Tiro non valido';
  const s = move.shot;
  for (const k of ['dx', 'dz', 'v']) if (typeof s[k] !== 'number' || !isFinite(s[k])) return 'Tiro non valido';
  if (Math.abs(s.dx) + Math.abs(s.dz) < 1e-6) return 'Tiro non valido';
  if (m.winner != null) return 'La partita è finita';
  if (m.hand) { if (!Array.isArray(move.place) || !canPlace(m, +move.place[0], +move.place[1])) return 'Posizione della bilia non valida'; }
  else if (move.place) return 'Non hai la bilia in mano';
  return true;
}
export function normMove(m, move) {
  const out = { shot: qShot(move.shot) };
  if (m.hand && move.place) out.place = [Math.round(move.place[0] * 1e5) / 1e5, Math.round(move.place[1] * 1e5) / 1e5];
  return out;
}
// run a move to rest and resolve it
export function playShot(m, move, maxSteps = 15000) {
  const s = simFor(m, move);
  s.strike(cueOf(m), move.shot);
  s.run(maxSteps);
  return resolve(m, move, s);
}

// ── the referee: sim at rest + move -> next match (m is not mutated)
export function resolve(m0, move, sim) {
  const m = JSON.parse(JSON.stringify(m0));
  const me = m.turn, op = 1 - me, cue = cueOf(m0);
  const ev = sim.ev;
  m.balls = sim.balls().map((b) => ({ id: b.id, x: Math.round(b.x * 1e6) / 1e6, z: Math.round(b.z * 1e6) / 1e6, on: b.on }));
  m.shotN++; m.stats[me].shots++;
  const hits = ev.filter((e) => e.k === 'hit' && (e.a === cue || e.b === cue));
  const firstEv = hits[0];
  const first = firstEv ? (firstEv.a === cue ? firstEv.b : firstEv.a) : null;
  const pots = ev.filter((e) => e.k === 'pot').map((e) => e.a);
  const railAfter = !!firstEv && ev.some((e) => e.k === 'rail' && e.t >= firstEv.t);
  const info = { me, first, pots, foul: null, cont: false, pins: [], pts: [0, 0], move };
  m.hand = null;
  const foul = (why) => { if (!info.foul) info.foul = why; };
  const T = tableOf(m);

  if (m.mode === 'bir') {
    const ob = op; // the opponent's ball id equals the opponent's seat
    if (first == null) foul(`La ${BIR_BALL[cue]} non ha toccato nessuna bilia`);
    else if (first !== ob) foul(`La ${BIR_BALL[cue]} ha colpito prima il pallino`);
    const knocked = sim.pins ? sim.pins.map((p, i) => ({ ...p, i })).filter((p, i) => sim.pinsAtStart[i] && !p.up) : [];
    info.pins = knocked.map((p) => ({ i: p.i, red: p.red, by: p.by }));
    const val = (list) => (list.length === 1 && list[0].red ? 10 : list.reduce((a, p) => a + PIN_PTS(p.red), 0));
    const own = knocked.filter((p) => p.by === cue);
    if (own.length) foul(`La ${BIR_BALL[cue]} ha abbattuto ${own.length === 1 ? 'un birillo' : 'dei birilli'}`);
    if (info.foul) info.pts[op] += 2 + val(knocked);
    else {
      info.pts[me] += val(knocked);
      if (ev.some((e) => e.k === 'hit' && ((e.a === ob && e.b === 2) || (e.a === 2 && e.b === ob)))) { info.pts[me] += 3; info.kiss = true; }
    }
    m.score[0] += info.pts[0]; m.score[1] += info.pts[1];
    if (info.foul) m.stats[me].fouls++;
    m.stats[me].pots += knocked.length;
    if (m.score[me] >= m.target) m.winner = me; else if (m.score[op] >= m.target) m.winner = op;
    m.turn = op;
    m.msg = info.foul ? `Fallo: ${info.foul}. +${info.pts[op]} all’avversario` : info.pts[me] ? `+${info.pts[me]} punti${info.kiss ? ' (pallino toccato)' : ''}` : 'Nessun punto';
    m.last = info;
    return m;
  }

  if (m.mode === 'trick') { m.last = info; m.msg = ''; return m; }

  const scratch = pots.includes(0);
  const objPots = pots.filter((id) => id !== 0);
  const isBreak = !m0.broke;
  if (scratch) foul('Bilia bianca in buca');
  if (first == null) foul('Nessuna bilia colpita');
  else if (!isBreak) {
    const legal = targets(m0);
    if (!legal.includes(first)) foul(m.mode === 'p9' ? `Dovevi colpire prima la ${lowest(m0)}` : first === 8 ? 'Hai colpito prima la nera' : `Dovevi colpire prima una delle tue (${GROUP_NAME[m0.groups?.[me]] || 'non la nera'})`);
  }
  if (!info.foul && !isBreak && !objPots.length && !railAfter) foul('Dopo il contatto nessuna bilia ha toccato una sponda');
  m.broke = true;
  m.stats[me].pots += objPots.length;

  if (m.mode === 'p8') {
    if (objPots.includes(8)) {
      if (isBreak) { respot(m, 8); info.respot8 = true; }
      else if (info.foul || m0.open || groupLeft(m0, m0.groups[me]) > 0) { m.winner = op; info.lost8 = true; }
      else m.winner = me;
    }
    if (m.winner == null) {
      if (m.open && !isBreak && !info.foul) {
        const g = objPots.map(groupOf).find(Boolean);
        if (g) { m.open = false; m.groups[me] = g; m.groups[op] = g === 'solid' ? 'stripe' : 'solid'; info.assigned = g; }
      }
      const mine = m.open ? objPots.filter((id) => id !== 8) : objPots.filter((id) => groupOf(id) === m.groups[me]);
      info.cont = !info.foul && (mine.length > 0 || (isBreak && objPots.length > 0));
    }
  } else {
    if (objPots.includes(9)) {
      if (info.foul) { respot(m, 9); info.respot9 = true; }
      else m.winner = me;
    }
    info.cont = !info.foul && objPots.length > 0;
  }
  if (info.foul) {
    m.stats[me].fouls++; m.fouls[me]++;
    if (m.mode === 'p9' && m.fouls[me] >= 3 && m.winner == null) { m.winner = op; info.three = true; }
  } else m.fouls[me] = 0;
  if (scratch) { const c = ballOf(m, 0); c.on = false; }
  if (m.winner == null) {
    if (info.foul) { m.turn = op; m.hand = 'table'; const c = ballOf(m, 0); if (!c.on) { const [x, z] = defaultSpot({ ...m, hand: 'table' }); c.x = x; c.z = z; c.on = true; } }
    else if (!info.cont) m.turn = op;
  }
  void T;
  const potTxt = objPots.length ? `${objPots.length === 1 ? 'Imbucata la' : 'Imbucate le'} ${objPots.join(', ')}` : '';
  if (m.winner != null) m.msg = info.lost8 ? (info.foul ? 'Nera in buca con un fallo: partita persa' : 'Nera in buca troppo presto: partita persa') : info.three ? 'Tre falli di fila: partita persa' : m.mode === 'p9' ? '9 in buca!' : 'Nera in buca: partita vinta!';
  else if (info.foul) m.msg = `Fallo: ${info.foul}. Bilia in mano all’avversario`;
  else if (info.assigned) m.msg = `${potTxt}: ti tocca${info.assigned === 'solid' ? 'no le piene' : 'no le rigate'}`;
  else if (info.respot8) m.msg = 'Nera in buca sull’apertura: torna sul punto';
  else m.msg = info.cont ? `${potTxt}: tiri ancora` : potTxt ? `${potTxt}, ma non è tua: cambio` : 'Nessuna bilia in buca: cambio';
  m.last = info;
  return m;
}
// one-line state for the HUD
export function needText(m) {
  if (m.winner != null) return '';
  if (m.mode === 'bir') return `Colpisci la ${BIR_BALL[1 - m.turn]}`;
  if (m.mode === 'p9') return `Colpisci prima la ${lowest(m)}`;
  if (!m.broke) return 'Apertura: spacca il triangolo';
  if (m.open) return 'Tavolo aperto: imbuca una piena o una rigata';
  const g = m.groups[m.turn];
  return groupLeft(m, g) ? `Tocca alle ${GROUP_NAME[g]}` : 'Ora la nera!';
}
