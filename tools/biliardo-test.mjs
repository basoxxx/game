// Biliardo Baso — node tests: physics invariants (energy, overlaps, bounds, momentum, spin effects), determinism,
// the referee for Palla 8, Palla 9 and 5 birilli, CPU moves are legal and it can win, every trick shot has a
// working solution (and the solver finds some from scratch), the daily trick, online turns through a fake room,
// store merge.   node tools/biliardo-test.mjs
import { Sim, makeTable, qShot, DT } from '../src/biliardo/physics.js';
import { newMatch, playShot, simFor, resolve, validMove, normMove, canPlace, targets, ballOf, tableOf, pinLayout, PIN_GAP } from '../src/biliardo/rules.js';
import { cpuMove, potLines } from '../src/biliardo/ai.js';
import { TRICKS, trickSol, tryTrick, solveTrick, dailyTrick } from '../src/biliardo/tricks.js';
import { dailyIndex, TRICK_COUNT } from '../src/biliardo/meta.js';
import { createTurns } from '../src/net/turns.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log('FAIL', msg); } else if (process.env.V) console.log('ok  ', msg); };
const P = makeTable('pool'), C = makeTable('carom');
const hash = (s) => { let h = 0; for (let i = 0; i < s.n; i++) for (const v of [s.x[i], s.z[i]]) h = (h * 31 + Math.round(v * 1e9)) | 0; return h + ':' + s.ev.length; };

// ── physics invariants
{
  const m = newMatch('p8', { seed: 7 }), s = simFor(m, null);
  s.strike(0, { dx: 1, dz: 0.003, v: 6.8, a: 0, b: -0.2 });
  let e0 = s.energy(), up = 0, overlap = 0, nan = 0, out = 0, k = 0;
  while (s.step()) {
    k++;
    const e = s.energy(); if (e > e0 * (1 + 1e-9) + 1e-9) up++; e0 = e;
    for (let i = 0; i < s.n; i++) {
      if (!s.on[i]) continue;
      if (!isFinite(s.x[i]) || !isFinite(s.z[i]) || !isFinite(s.vx[i])) nan++;
      if (Math.abs(s.x[i]) > P.hx + P.R || Math.abs(s.z[i]) > P.hz + P.R) out++;
      for (let j = i + 1; j < s.n; j++) if (s.on[j] && Math.hypot(s.x[i] - s.x[j], s.z[i] - s.z[j]) < 2 * P.R - 0.0005) overlap++;
    }
  }
  ok(up === 0, `break: energy never grows (${up} rises)`);
  ok(nan === 0, 'break: no NaN');
  ok(out === 0, 'break: every ball stays on the table or drops in a pocket');
  ok(overlap === 0, `break: balls never overlap (${overlap})`);
  ok(s.t < 20 && k < 6000, `break comes to rest (${s.t.toFixed(1)} s)`);
  const moved = s.balls().filter((b, i) => b.id && Math.hypot(b.x - m.balls[i].x, b.z - m.balls[i].z) > 0.25).length;
  ok(moved >= 8, `break spreads the rack (${moved} balls moved)`);
}
{ // momentum in one collision (equal masses): conserved up to the restitution loss along the normal only
  const s = new Sim(P, [{ id: 0, x: -0.3, z: 0 }, { id: 1, x: 0, z: 0.02 }]);
  s.strike(0, { dx: 1, dz: 0, v: 2, b: 0 });
  let px0 = null;
  while (s.step()) { if (s.ev.some((e) => e.k === 'hit')) { const px = s.vx[0] + s.vx[1], pz = s.vz[0] + s.vz[1]; px0 = [px, pz]; break; } }
  ok(px0 && Math.abs(px0[1]) < 0.02, 'collision: no sideways momentum created');
}
{ // stun, follow, draw on a straight shot
  const res = (b) => { const s = new Sim(P, [{ id: 0, x: -0.4, z: 0 }, { id: 1, x: 0, z: 0 }]); s.strike(0, { dx: 1, dz: 0, v: 2.5, b }); while (s.step()) { if (s.ev.some((e) => e.k === 'rail' && e.a === 1)) break; } return s.x[0]; };
  const st = res(-0.35), fo = res(1), dr = res(-1);
  ok(fo > 0.25, `follow: the cue ball runs through (${fo.toFixed(2)})`);
  ok(dr < -0.15, `draw: the cue ball comes back (${dr.toFixed(2)})`);
  ok(Math.abs(st) < Math.abs(fo) && st > dr, `stun in between (${st.toFixed(2)})`);
}
{ // side spin changes the rebound off a cushion
  const ang = (a) => { const s = new Sim(P, [{ id: 0, x: 0.3, z: 0 }]); s.strike(0, { dx: 0.6, dz: -0.8, v: 2, a }); while (s.step()) { if (s.ev.some((e) => e.k === 'rail')) break; } for (let i = 0; i < 20; i++) s.step(); return Math.atan2(s.vz[0], s.vx[0]); };
  const l = ang(-0.9), c = ang(0), r = ang(0.9);
  ok(Math.abs(l - c) > 0.05 && Math.abs(r - c) > 0.05 && Math.sign(l - c) !== Math.sign(r - c), `side spin bends the rebound both ways (${l.toFixed(2)} ${c.toFixed(2)} ${r.toFixed(2)})`);
}
{ // a dead-straight shot into a corner pocket goes in; carom table keeps every ball
  const s = new Sim(P, [{ id: 0, x: 0.6, z: 0.2 }, { id: 1, x: 0.9, z: 0.4 }]);
  const pk = P.pockets[5]; let dx = 0.9 - 0.6, dz = 0.4 - 0.2; const L = Math.hypot(dx, dz); void pk;
  s.strike(0, { dx: dx / L, dz: dz / L, v: 1.6 }); s.run();
  ok(s.ev.some((e) => e.k === 'pot' && e.a === 1), 'straight pot into the corner');
  const c = new Sim(C, [{ id: 0, x: 0, z: 0 }, { id: 1, x: 0.5, z: 0.2 }, { id: 2, x: -0.6, z: -0.3 }]);
  c.strike(0, { dx: 0.7, dz: 0.71, v: 7 }); c.run();
  ok(c.on.every(Boolean) && c.balls().every((b) => Math.abs(b.x) <= C.hx && Math.abs(b.z) <= C.hz), 'carom table: nobody leaves the cloth');
}
// ── determinism
{
  const run = () => { const m = newMatch('p9', { seed: 99 }), s = simFor(m, { place: [-0.75, 0.05] }); s.strike(0, qShot({ dx: 0.999, dz: 0.03, v: 6.1, a: 0.3, b: -0.4 })); s.run(); return hash(s); };
  ok(run() === run(), 'the same break gives the same table, bit for bit');
  const q = qShot({ dx: 0.3, dz: 0.7, v: 3.33333, a: 0.123456, b: -1.5 });
  ok(JSON.stringify(JSON.parse(JSON.stringify(q))) === JSON.stringify(q) && q.b === -1, 'shots are quantised and survive JSON');
  const m = newMatch('p8', { seed: 3 }), mv = normMove(m, { place: [-0.8, 0.1], shot: { dx: 1, dz: 0.01, v: 6.5, a: 0, b: 0 } });
  const a = playShot(m, mv), b = playShot(JSON.parse(JSON.stringify(m)), JSON.parse(JSON.stringify(mv)));
  ok(JSON.stringify(a) === JSON.stringify(b), 'playShot is deterministic through JSON');
}
// ── referee
const setBalls = (m, list) => { m.balls = list.map(([id, x, z]) => ({ id, x, z, on: true })); return m; };
const aimAt = (m, from, to, v = 1.6, extra = {}) => { const dx = to[0] - from[0], dz = to[1] - from[1], L = Math.hypot(dx, dz); return { shot: { dx: dx / L, dz: dz / L, v, a: 0, b: 0, ...extra } }; };
const potShot = (m, id, pocket, v = 1.6, b = 0) => { // ghost-ball aim of ball id into pocket
  const T = tableOf(m), c = ballOf(m, 0), o = ballOf(m, id), p = T.pockets[pocket];
  const px = Math.sign(p.x) * (T.hx - 0.02), pz = Math.sign(p.z) * (T.hz - 0.02);
  let ux = px - o.x, uz = pz - o.z; const L = Math.hypot(ux, uz); ux /= L; uz /= L;
  return aimAt(m, [c.x, c.z], [o.x - ux * 2 * T.R, o.z - uz * 2 * T.R], v, { b });
};
{
  // Palla 8
  let m = newMatch('p8', { seed: 1 }); m.broke = true; m.hand = null;
  setBalls(m, [[0, 0.5, 0.25], [1, 0.9, 0.45], [9, -0.6, -0.3], [8, -0.2, 0.2], [2, 0, -0.3]]);
  let r = playShot(m, potShot(m, 1, 5, 1.4, -0.4));
  ok(r.last.pots.includes(1) && !r.last.foul && r.groups[0] === 'solid' && r.turn === 0 && !r.open, `p8: potting a solid on the open table gives the solids and another shot (${r.msg})`);
  m = r; setBalls(m, [[0, 0.2, 0.0], [9, 0.6, 0.0], [2, -0.6, 0.3], [8, -0.3, -0.3]]);
  r = playShot(m, aimAt(m, [0.2, 0], [0.6, 0]));
  ok(r.last.foul && r.hand === 'table' && r.turn === 1, `p8: hitting the opponent's group first is a foul with ball in hand (${r.msg})`);
  m = JSON.parse(JSON.stringify(m)); setBalls(m, [[0, 0.5, 0.25], [8, 0.9, 0.45], [2, -0.6, 0.3]]);
  r = playShot(m, potShot(m, 8, 5, 1.4, -0.4));
  ok(r.winner === 1, `p8: the black before clearing your group loses (${r.msg})`);
  m = JSON.parse(JSON.stringify(m)); setBalls(m, [[0, 0.5, 0.25], [8, 0.9, 0.45], [9, -0.6, 0.3]]);
  r = playShot(m, potShot(m, 8, 5, 1.4, -0.4));
  ok(r.winner === 0, `p8: the black after your group wins (${r.msg})`);
  m = JSON.parse(JSON.stringify(m)); setBalls(m, [[0, 0.5, 0.25], [8, 0.9, 0.45], [9, -0.6, 0.3]]);
  r = playShot(m, potShot(m, 8, 5, 3.5, 1));
  ok(r.winner === 1 || !r.last.pots.includes(0), `p8: black and cue ball together lose (${r.msg})`);
  m = JSON.parse(JSON.stringify(m)); setBalls(m, [[0, 0.3, 0.3], [1, 0.62, 0.48]]);
  r = playShot(m, aimAt(m, [0.3, 0.3], [0.62, 0.48], 2.6, { b: 1 }));
  ok(!r.last.pots.includes(0) || (r.last.foul && r.hand === 'table'), 'p8: a scratch is a foul');
  m = JSON.parse(JSON.stringify(m)); setBalls(m, [[0, -0.6, 0], [1, 0.4, 0.3]]);
  r = playShot(m, aimAt(m, [-0.6, 0], [-0.6, 0.5], 0.4));
  ok(r.last.foul && /Nessuna bilia/.test(r.last.foul), 'p8: missing everything is a foul');
  const fresh = newMatch('p8', { seed: 4 });
  ok(fresh.hand === 'kitchen' && !canPlace(fresh, 0.2, 0) && canPlace(fresh, P.head - 0.2, 0.1), 'p8: the break is placed behind the head string');
  ok(targets(fresh).length === 15, 'p8: on the break any ball may be hit');
  // Palla 9
  m = newMatch('p9', { seed: 2 }); m.broke = true; m.hand = null;
  setBalls(m, [[0, 0.2, 0.0], [3, 0.6, 0.0], [2, -0.6, 0.3], [9, -0.3, -0.3]]);
  r = playShot(m, aimAt(m, [0.2, 0], [0.6, 0]));
  ok(r.last.foul && /la 2/.test(r.last.foul) && r.hand === 'table', `p9: not hitting the lowest ball first is a foul (${r.msg})`);
  m = newMatch('p9', { seed: 2 }); m.broke = true; m.hand = null;
  setBalls(m, [[0, 0.5, 0.25], [9, 0.9, 0.45], [4, -0.6, 0.3]]);
  m.balls.find((b) => b.id === 4).on = true;
  r = playShot(m, aimAt(m, [0.5, 0.25], [-0.6, 0.3], 0.3));
  ok(r.last.foul && r.turn === 1, 'p9: a too-soft shot (no rail, no pot) is a foul');
  m = newMatch('p9', { seed: 2 }); m.broke = true; m.hand = null;
  setBalls(m, [[0, 0.3, 0.25], [2, 0.55, 0.35], [9, 0.9, 0.45]]);
  r = playShot(m, aimAt(m, [0.3, 0.25], [0.55, 0.35], 2.4));
  ok(r.last.first === 2, 'p9: combination starts on the lowest ball');
  ok(r.winner === 0 ? r.last.pots.includes(9) : true, `p9: the 9 on a legal combination wins (${r.msg})`);
  m = newMatch('p9', { seed: 2 }); m.broke = true; m.hand = null; m.fouls = [2, 0];
  setBalls(m, [[0, -0.6, 0], [1, 0.4, 0.3], [9, 0.0, 0.3]]);
  r = playShot(m, aimAt(m, [-0.6, 0], [-0.6, 0.5], 0.4));
  ok(r.winner === 1, 'p9: three fouls in a row lose');
  // 5 birilli
  m = newMatch('bir', { seed: 1 }); m.hand = null;
  setBalls(m, [[0, -0.6, 0], [1, -0.25, 0], [2, 0.8, 0.3]]);
  r = playShot(m, aimAt(m, [-0.6, 0], [-0.25, 0], 2.2));
  ok(r.last.first === 1 && r.score[0] > 0 && !r.last.foul && r.turn === 1, `bir: your ball sends the opponent's into the pins: points for you (${r.msg}, ${r.score})`);
  m = newMatch('bir', { seed: 1 }); m.hand = null;
  setBalls(m, [[0, -0.6, 0.3], [1, 0.6, 0.2], [2, 0.8, -0.3]]);
  r = playShot(m, aimAt(m, [-0.6, 0.3], [-0.6, -0.5], 0.5));
  ok(r.last.foul && r.score[1] === 2 && r.turn === 1, `bir: missing the opponent's ball gives 2 to the opponent (${r.score})`);
  m = newMatch('bir', { seed: 1 }); m.hand = null;
  setBalls(m, [[0, -0.6, 0], [1, 0.6, 0.35], [2, 0.8, -0.3]]);
  r = playShot(m, aimAt(m, [-0.6, 0], [0, 0], 1.5));
  ok(r.last.foul && r.score[1] >= 2 + 4, `bir: knocking pins with your own ball is a foul worth them to the opponent (${r.score}, ${r.msg})`);
  m = newMatch('bir', { seed: 1 }); m.hand = null;
  setBalls(m, [[0, -0.5, 0.25], [1, -0.2, 0.25], [2, 0.3, 0.25]]);
  r = playShot(m, aimAt(m, [-0.5, 0.25], [-0.2, 0.25], 1.8));
  ok(r.last.kiss && r.score[0] >= 3, `bir: the opponent's ball touching the red scores 3 (${r.score})`);
  // the lone red pin is worth 10
  { const mm = newMatch('bir', { seed: 1 }); mm.hand = null; setBalls(mm, [[0, -0.6, -0.4], [1, -0.3, -0.4], [2, 0.9, 0.6]]);
    const s = simFor(mm, null); const pins = s.pins; ok(pins.filter((p) => p.up).length === 5 && Math.abs(pins[1].x + PIN_GAP) < 1e-9, 'bir: five pins standing in a cross');
    // fake the outcome: only the red pin falls, knocked by the opponent's ball after a legal contact
    s.ev.push({ k: 'hit', a: 0, b: 1, t: 0.1, sp: 1 }); s.pins[0].up = false; s.pins[0].by = 1;
    const r2 = resolve(mm, { shot: { dx: 1, dz: 0, v: 1 } }, s);
    ok(r2.score[0] === 10, `bir: the red pin alone is worth 10 (${r2.score})`);
  }
  ok(pinLayout().length === 5, 'bir: pin layout');
  m = newMatch('bir', { seed: 1, target: 30 });
  ok(m.target === 30 && m.balls.length === 3 && m.hand === 'kitchen', 'bir: new match, 3 balls, first ball in hand');
}
// ── CPU
{
  for (const mode of ['p8', 'p9', 'bir']) {
    let m = newMatch(mode, { seed: 11 }), shots = 0, invalid = 0, fouls = 0;
    const lv = [2, 0];
    while (m.winner == null && shots < 160) {
      const mv = normMove(m, cpuMove(m, lv[m.turn], shots + 3));
      if (validMove(m, mv) !== true) { invalid++; break; }
      const who = m.turn; m = playShot(m, mv); shots++; if (m.last.foul && who === 0) fouls++;
    }
    ok(invalid === 0, `${mode}: every CPU move is valid`);
    ok(m.winner != null, `${mode}: CPU vs CPU reaches the end (${shots} shots)`);
    ok(m.winner === 0, `${mode}: Campione beats Principiante (${m.msg})`);
    ok(fouls <= Math.max(2, shots * 0.15), `${mode}: Campione rarely fouls (${fouls}/${shots})`);
  }
  // legal first contact from many positions after a break
  let legal = 0, tot = 0;
  for (let seed = 1; seed <= 12; seed++) {
    let m = newMatch(seed % 2 ? 'p8' : 'p9', { seed });
    m = playShot(m, normMove(m, cpuMove(m, 2, seed)));
    if (m.winner != null) continue;
    const mv = normMove(m, cpuMove(m, 2, seed + 50)), r = playShot(m, mv); tot++;
    if (!r.last.foul) legal++;
  }
  ok(legal >= tot * 0.75, `CPU Campione plays legal shots after the break (${legal}/${tot})`);
  const m = newMatch('p9', { seed: 5 }); m.broke = true; m.hand = null;
  setBalls(m, [[0, 0.2, 0.1], [1, 0.7, 0.35], [9, -0.6, -0.3]]);
  ok(potLines(m, 0.2, 0.1).some((l) => l.t === 1), 'AI sees the pot of the 1');
}
// ── trick shots
{
  ok(TRICKS.length === 30 && TRICK_COUNT === 30, '30 trick shots');
  ok(new Set(TRICKS.map((t) => t.id)).size === 30, 'trick ids are unique');
  let solved = 0;
  for (const t of TRICKS) {
    const s = trickSol(t.id);
    const overl = t.balls.some((a, i) => t.balls.some((b, j) => j > i && Math.hypot(a.x - b.x, a.z - b.z) < 2 * P.R * 0.999));
    ok(!overl, `trick ${t.id}: no overlapping balls`);
    const r = s ? tryTrick(t, s) : { ok: false, why: 'no solution' };
    ok(r.ok, `trick ${t.id} ${t.name}: the stored solution works (${r.why})`);
    if (r.ok) solved++;
    const miss = tryTrick(t, { dx: -s?.dx || 1, dz: -s?.dz || 0, v: 0.3 });
    ok(!miss.ok, `trick ${t.id}: a random shot does not pass`);
  }
  ok(solved === 30, `all 30 tricks solvable (${solved})`);
  for (const id of [1, 9, 16]) ok(!!solveTrick(TRICKS.find((t) => t.id === id), { budget: 4000 }), `the solver finds trick ${id} from scratch`);
  const d = new Date(2026, 11, 6), a = dailyTrick(d), b = dailyTrick(new Date(2026, 11, 6, 22)), c = dailyTrick(new Date(2026, 11, 7));
  ok(a.trick.id === b.trick.id && a.key === '2026-12-06', 'daily trick stable through the day');
  ok(a.trick.id !== c.trick.id, 'daily trick changes the next day');
  const seen = new Set(); for (let k = 0; k < 30; k++) seen.add(dailyIndex(new Date(2026, 0, 1 + k)));
  ok(seen.size === 30, `30 days cover all 30 tricks (${seen.size})`);
}
// ── online: host referee + guest through a fake room pair
{
  const mk = (isHost, seat) => ({ isHost, mySeat: seat, seats: [{ seat: 0 }, { seat: 1 }], ls: {}, started: true, on(ev, f) { (this.ls[ev] ||= []).push(f); return () => {}; }, emit(ev, ...a) { for (const f of this.ls[ev] || []) f(...a); } });
  const host = mk(true, 0), guest = mk(false, 1);
  const q = [];
  host.sendTo = (seat, k, d) => q.push(() => guest.emit('msg', k, JSON.parse(JSON.stringify(d)), 0));
  host.send = (k, d) => host.sendTo(1, k, d);
  guest.send = (k, d) => q.push(() => host.emit('msg', k, JSON.parse(JSON.stringify(d)), 1));
  const flush = () => { while (q.length) q.shift()(); };
  const opts = (log) => ({ turn: (s) => (s.winner != null ? null : s.turn), validate: (s, mv) => validMove(s, normMove(s, mv)), apply: (s, mv) => playShot(s, normMove(s, mv)), view: (s) => s, onState: (s, info) => log.push({ s, info }), onReject: (msg) => log.push({ rej: msg }) });
  const hl = [], gl = [];
  const H = createTurns(host, opts(hl)), G = createTurns(guest, opts(gl));
  H.reset(newMatch('p8', { seed: 21, first: 1 })); flush();
  ok(G.state && G.state.turn === 1 && G.myTurn && !H.myTurn, 'online: guest gets the table and breaks');
  const before = JSON.parse(JSON.stringify(G.state));
  G.move(normMove(before, { place: [P.head - 0.15, 0.02], shot: { dx: 1, dz: 0.004, v: 6.4, a: 0, b: -0.1 } })); flush();
  ok(G.rev === H.rev && JSON.stringify(G.state) === JSON.stringify(H.state), 'online: both sides hold the same table after a shot');
  const last = gl[gl.length - 1].info.last, local = playShot(before, normMove(before, last.move));
  ok(JSON.stringify(local) === JSON.stringify(H.state), 'online: the guest re-simulates the host result exactly');
  const t = H.state.turn, wrong = t === 0 ? G : H;
  const n0 = H.rev; wrong.move({ shot: { dx: 1, dz: 0, v: 2 } }); flush();
  ok(H.rev === n0, 'online: a move out of turn is refused');
  H.state.hand = 'table'; const bad = (t === 0 ? H : G); bad.move({ place: [5, 5], shot: { dx: 1, dz: 0, v: 2 } }); flush();
  ok(H.rev === n0, 'online: an invalid ball-in-hand position is refused');
}
// ── store merge (with a tiny localStorage)
{
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
  const { blLoad, blSave, BL_KEY } = await import('../src/biliardo/store.js');
  mem[BL_KEY] = JSON.stringify({ games: 3, modes: { p8: { played: 2 } }, opts: { level: 2 } });
  const p = blLoad();
  ok(p.games === 3 && p.modes.p8.played === 2 && p.modes.p8.won === 0 && p.modes.bir.played === 0 && p.opts.level === 2 && p.opts.mode === 'p8' && p.opts.names.length === 2, 'store: partial saves merge with the defaults');
  blSave({ ...p, wins: 1 }); ok(blLoad().wins === 1, 'store: save round trip');
  mem[BL_KEY] = '{broken'; ok(blLoad().games === 0, 'store: a broken save falls back to defaults');
}
void DT;
console.log(fails ? `${fails}/${n} FAILED` : `all ${n} ok`);
process.exit(fails ? 1 : 0);
