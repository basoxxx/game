// Biliardo Baso — 30 hand-made trick shots ("tiri artistici") and the referee + solver for them.
// Positions are in table fractions: x from -1 (testa) to 1 (fondo), z from -1 (sponda in alto) to 1 (in basso).
// Pockets: 0 alto-sinistra, 1 alto-centro, 2 alto-destra, 3 basso-sinistra, 4 basso-centro, 5 basso-destra.
// goal: pot (all must drop), first (cue's first contact), avoid (must not be touched), pockets ({ id: [p…] }),
// rails (cushions the cue ball hits before its first contact), zone (cue ball rests in [x0, x1, z0, z1]).
// Every trick ships a solution found by solveTrick() (tools/biliardo-tricks.mjs) and checked by the tests.
import { Sim, makeTable, qShot } from './physics.js';
import { SOLS } from './trick-sols.js';
import { dailyIndex, dayKey } from './meta.js';

const T = makeTable('pool');
export const TRICK_TABLE = T;
const B = (id, fx, fz) => ({ id, x: fx * (T.hx - T.R), z: fz * (T.hz - T.R), on: true });
const t = (id, name, desc, balls, goal) => ({ id, name, desc, balls: balls.map(([b, x, z]) => B(b, x, z)), goal });
export const POCKET_NAME = ['in alto a sinistra', 'centrale in alto', 'in alto a destra', 'in basso a sinistra', 'centrale in basso', 'in basso a destra'];

export const TRICKS = [
  t(1, 'Primo colpo', 'Imbuca la 1. Facile, per scaldare il braccio.', [[0, -0.5, 0], [1, 0.55, 0.45]], { pot: [1] }),
  t(2, 'Taglio sottile', 'Imbuca la 1 nella buca in basso a destra: serve un taglio finissimo.', [[0, -0.55, -0.55], [1, 0.62, 0.9]], { pot: [1], pockets: { 1: [5] } }),
  t(3, 'Colpo fermo', 'Imbuca la 1 senza che la bianca la segua in buca.', [[0, 0.1, 0.1], [1, 0.55, 0.55]], { pot: [1], pockets: { 1: [5] } }),
  t(4, 'Effetto indietro', 'Imbuca la 1 e riporta la bianca nella zona verde, dietro.', [[0, 0.05, 0.05], [1, 0.45, 0.45]], { pot: [1], zone: [-0.7, -0.2, -0.6, 0.6] }),
  t(5, 'Seguito', 'Imbuca la 1 e fai proseguire la bianca fino alla zona verde.', [[0, -0.75, -0.75], [1, -0.35, -0.35]], { pot: [1], zone: [0.25, 0.7, -0.2, 0.8] }),
  t(6, 'Sponda in centrale', 'Imbuca la 1 nella centrale in basso senza toccare la 2.', [[0, -0.55, 0.55], [1, 0.25, -0.2], [2, 0.08, 0.55]], { pot: [1], pockets: { 1: [4] }, avoid: [2] }),
  t(7, 'Calcio', 'La strada è chiusa: colpisci la 1 di sponda e imbucala.', [[0, -0.6, -0.3], [1, 0.8, -0.75], [2, 0.1, -0.5], [3, 0.1, -0.1]], { pot: [1], avoid: [2, 3] }),
  t(8, 'Combinazione', 'Colpisci la 1 e manda in buca la 2.', [[0, -0.6, 0.1], [1, 0.15, 0.25], [2, 0.6, 0.6]], { pot: [2], first: 1 }),
  t(9, 'Il trenino', 'Le due bilie si toccano: imbuca la 2 colpendo la 1.', [[0, -0.3, 0.5], [1, 0.62, -0.5], [2, 0.7, -0.62]], { pot: [2], first: 1 }),
  t(10, 'Carambola', 'Tocca la 1 e lascia che la bianca imbuchi la 2.', [[0, -0.5, 0.4], [1, 0.1, 0.05], [2, 0.85, -0.85]], { pot: [2], first: 1 }),
  t(11, 'Doppietta', 'Due bilie, un solo tiro: imbuca la 1 e la 2.', [[0, 0, 0], [1, 0.85, -0.82], [2, 0.86, 0.8]], { pot: [1, 2] }),
  t(12, 'Rigata sul filo', 'Imbuca la 11 nella buca in alto a sinistra senza toccare la 8.', [[0, 0.5, 0.3], [11, -0.5, -0.45], [8, -0.2, -0.15]], { pot: [11], pockets: { 11: [0] }, avoid: [8] }),
  t(13, 'Sponda lunga', 'Imbuca la 1 nella buca in basso a destra, di sponda: la via diretta è chiusa.', [[0, -0.6, -0.2], [1, 0.3, -0.6], [2, 0.62, 0.15], [3, 0.75, 0.4]], { pot: [1], pockets: { 1: [5] }, avoid: [2, 3] }),
  t(14, 'Due sponde', 'Prima due sponde, poi la 1: la bianca deve toccare due sponde prima della bilia.', [[0, -0.6, 0.6], [1, 0.82, 0.86]], { pot: [1], rails: 2 }),
  t(15, 'La porta stretta', 'Passa tra la 4 e la 5 senza toccarle e imbuca la 1.', [[0, -0.7, 0], [4, -0.05, -0.1], [5, -0.05, 0.1], [1, 0.75, 0]], { pot: [1], avoid: [4, 5] }),
  t(16, 'Nera vicina', 'Imbuca la 3 ma non sfiorare la nera.', [[0, -0.4, 0.2], [3, 0.6, -0.7], [8, 0.82, -0.6]], { pot: [3], avoid: [8] }),
  t(17, 'Posizione', 'Imbuca la 6 e lascia la bianca nella zona verde al centro.', [[0, -0.7, 0.4], [6, -0.75, -0.8]], { pot: [6], zone: [-0.25, 0.25, -0.45, 0.45] }),
  t(18, 'Incrociata', 'Imbuca la 2 nella centrale in alto, di sponda.', [[0, -0.2, -0.5], [2, -0.2, 0.0], [7, 0.0, -0.6]], { pot: [2], pockets: { 2: [1] }, avoid: [7] }),
  t(19, 'Rimbalzo e taglio', 'Una sponda per la bianca, poi la 1 in buca.', [[0, 0.2, 0.75], [1, -0.82, 0.25], [2, -0.3, 0.55]], { pot: [1], rails: 1, avoid: [2] }),
  t(20, 'Tris', 'Tre bilie, un colpo: imbuca la 1, la 2 e la 3.', [[0, -0.2, 0.0], [1, 0.9, -0.88], [2, 0.82, -0.78], [3, 0.0, 0.93]], { pot: [1, 2, 3] }),
  t(21, 'Spaccata', 'Imbuca la 5 tra tante: le altre non contano.', [[0, -0.6, 0], [5, 0.75, 0.85], [9, 0.4, 0.0], [10, 0.45, 0.12], [12, 0.45, -0.12], [13, 0.5, 0.0]], { pot: [5] }),
  t(22, 'Il ponte', 'Imbuca la 9 colpendo prima la 1: la combinazione passa sopra il centro.', [[0, -0.75, -0.6], [1, -0.1, -0.2], [9, 0.3, 0.3]], { pot: [9], first: 1 }),
  t(23, 'Bacio', 'Imbuca la 4: deve toccare prima la 6.', [[0, -0.5, 0], [4, 0.3, -0.2], [6, 0.55, -0.35]], { pot: [4], first: 6 }),
  t(24, 'Rientro', 'Imbuca la 1 e fai tornare la bianca nella zona di partenza.', [[0, -0.45, 0.6], [1, 0.35, 0.82]], { pot: [1], zone: [-0.8, -0.3, 0.2, 0.9] }),
  t(25, 'Al volo sul labbro', 'La 7 è sul bordo della buca: imbucala dall’altra parte del tavolo, di sponda corta.', [[0, 0.3, 0.0], [7, -0.92, 0.9], [8, -0.4, 0.5]], { pot: [7], avoid: [8], rails: 1 }),
  t(26, 'Doppia centrale', 'Imbuca la 1 e la 2, una per ciascuna centrale.', [[0, 0, 0.35], [1, 0, -0.75], [2, 0.18, 0.82]], { pot: [1, 2] }),
  t(27, 'Gioco di sponda', 'Imbuca la 10 nella buca in alto a destra senza toccare la 14 e la 15.', [[0, -0.7, 0.7], [10, 0.4, 0.3], [14, 0.6, -0.2], [15, 0.75, 0.05]], { pot: [10], pockets: { 10: [2] }, avoid: [14, 15] }),
  t(28, 'Corridoio', 'La 1 è in fondo a un corridoio di bilie: imbucala senza toccarle.', [[0, -0.8, -0.86], [1, 0.6, -0.86], [2, -0.2, -0.62], [3, 0.2, -0.62]], { pot: [1], avoid: [2, 3] }),
  t(29, 'Ventaglio', 'Imbuca la 1 e la 2 con un solo tiro.', [[0, -0.4, 0.0], [1, 0.5, 0.0], [2, 0.5, 0.1]], { pot: [1, 2] }),
  t(30, 'Il gran finale', 'Imbuca la 8 colpendo prima la 1, senza toccare la 2 e la 3.', [[0, -0.7, 0.0], [1, -0.1, 0.3], [8, 0.5, 0.65], [2, 0.2, -0.2], [3, 0.0, 0.0]], { pot: [8], first: 1, avoid: [2, 3] }),
];
export const trickById = (id) => TRICKS.find((x) => x.id === id);
export const trickSol = (id) => SOLS[id] || null;

// the referee for a trick: sim at rest -> { ok, why }
export function judgeTrick(tr, sim) {
  const g = tr.goal, ev = sim.ev;
  const pots = ev.filter((e) => e.k === 'pot');
  if (pots.some((e) => e.a === 0)) return { ok: false, why: 'La bianca è finita in buca' };
  const hits = ev.filter((e) => e.k === 'hit');
  for (const id of g.avoid || []) if (hits.some((e) => e.a === id || e.b === id)) return { ok: false, why: `Hai toccato la ${id}` };
  const cueHits = hits.filter((e) => e.a === 0 || e.b === 0);
  if (!cueHits.length) return { ok: false, why: 'La bianca non ha toccato nessuna bilia' };
  const f = cueHits[0], first = f.a === 0 ? f.b : f.a;
  if (g.first != null && first !== g.first) return { ok: false, why: `La bianca doveva toccare prima la ${g.first}` };
  if (g.rails) { const n = ev.filter((e) => e.k === 'rail' && e.a === 0 && e.t < f.t).length; if (n < g.rails) return { ok: false, why: g.rails === 1 ? 'Prima della bilia serviva una sponda' : `Prima della bilia servivano ${g.rails} sponde` }; }
  for (const id of g.pot) {
    const p = pots.find((e) => e.a === id);
    if (!p) return { ok: false, why: `La ${id} non è andata in buca` };
    const want = g.pockets?.[id]; if (want && !want.includes(p.p)) return { ok: false, why: `La ${id} doveva entrare nella buca ${POCKET_NAME[want[0]]}` };
  }
  if (g.zone) {
    const i = sim.idx(0), fx = sim.x[i] / (T.hx - T.R), fz = sim.z[i] / (T.hz - T.R), [x0, x1, z0, z1] = g.zone;
    if (!(fx >= x0 && fx <= x1 && fz >= z0 && fz <= z1)) return { ok: false, why: 'La bianca non si è fermata nella zona verde' };
  }
  return { ok: true, why: '' };
}
export const trickSim = (tr) => new Sim(T, tr.balls.map((b) => ({ ...b })));
export function tryTrick(tr, shot, maxSteps = 15000) {
  const s = trickSim(tr); s.strike(0, qShot(shot)); s.run(maxSteps);
  return judgeTrick(tr, s);
}
// brute-force search: ghost / contact-point aims across every ball, one-rail kicks (mirror images),
// a ladder of speeds and five tip positions. Returns the first shot that passes (quantised) or null.
export function solveTrick(tr, { budget = 40000, collect = 1 } = {}) {
  const cue = tr.balls.find((b) => b.id === 0), R = T.R;
  const dirs = [];
  const add = (x, z) => { const dx = x - cue.x, dz = z - cue.z, d = Math.sqrt(dx * dx + dz * dz); if (d > 1e-6) dirs.push({ dx: dx / d, dz: dz / d }); };
  const targets = tr.balls.filter((b) => b.id !== 0 && !(tr.goal.avoid || []).includes(b.id));
  const first = tr.goal.first != null ? targets.filter((b) => b.id === tr.goal.first) : targets;
  const offs = []; for (let f = -0.96; f <= 0.961; f += 0.04) offs.push(f);
  for (const b of first) {
    let dx = b.x - cue.x, dz = b.z - cue.z; const d = Math.sqrt(dx * dx + dz * dz); dx /= d; dz /= d;
    if (!tr.goal.rails) for (const f of offs) add(b.x - dz * f * 2 * R, b.z + dx * f * 2 * R);
    // kicks: one rail (mirror), and two rails (double mirror across the corners)
    for (const [ax, val] of [['x', T.hx - R], ['x', -T.hx + R], ['z', T.hz - R], ['z', -T.hz + R]]) {
      const mx = ax === 'x' ? 2 * val - b.x : b.x, mz = ax === 'z' ? 2 * val - b.z : b.z;
      if (tr.goal.rails !== 2) for (let f = -0.9; f <= 0.91; f += 0.06) add(mx + f * 2 * R * (ax === 'z' ? 1 : 0), mz + f * 2 * R * (ax === 'x' ? 1 : 0));
      if (tr.goal.rails !== 1) for (const [ax2, val2] of [['x', T.hx - R], ['x', -T.hx + R], ['z', T.hz - R], ['z', -T.hz + R]]) {
        if (ax2 === ax) continue;
        const nx = ax2 === 'x' ? 2 * val2 - mx : mx, nz = ax2 === 'z' ? 2 * val2 - mz : mz;
        for (let f = -0.9; f <= 0.91; f += 0.1) add(nx + f * 2 * R, nz + f * 2 * R);
      }
    }
  }
  const speeds = [1.4, 2.2, 3.2, 0.9, 4.4, 5.8];
  const spins = [[0, 0], [0, -0.8], [0, 0.8], [0.7, 0], [-0.7, 0], [0, -0.4], [0, 0.4]];
  let n = 0;
  const found = [];
  const best = () => (found.length ? found.map((s) => ({ s, r: collect > 1 ? robustness(tr, s) : 0 })).sort((p, q) => q.r - p.r)[0].s : null);
  for (const [a, b] of spins) for (const v of speeds) for (const d of dirs) {
    if (++n > budget) return best();
    const shot = qShot({ dx: d.dx, dz: d.dz, v, a, b });
    if (tryTrick(tr, shot, 9000).ok) { found.push(shot); if (found.length >= collect) return best(); }
  }
  return best();
}
// a solution counts as fair when small errors still work: how many of the 8 nudged neighbours pass
export function robustness(tr, s) {
  let ok = 0;
  for (const [da, dv] of [[0.12, 0], [-0.12, 0], [0, 0.04], [0, -0.04], [0.06, 0.02], [-0.06, -0.02], [0.06, -0.02], [-0.06, 0.02]]) {
    const r = da * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
    if (tryTrick(tr, { dx: s.dx * c - s.dz * sn, dz: s.dx * sn + s.dz * c, v: s.v * (1 + dv), a: s.a, b: s.b }).ok) ok++;
  }
  return ok;
}
// the trick of the day (same for everybody)
export function dailyTrick(d = new Date()) { return { key: dayKey(d), trick: TRICKS[dailyIndex(d)] }; }
