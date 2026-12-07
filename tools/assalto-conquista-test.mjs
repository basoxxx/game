// Assalto Baso — node tests of the Conquista mode (src/assalto/modes/conquista.js) on the Valle map. No browser.
//   node tools/assalto-conquista-test.mjs        (ONLY=mappa,bandiere,biglietti,rientro,bot,rete for some sections)
// Map data (flags, bases, pads, roads drivable end to end), flag capture (one player, more players, contested,
// neutralising, riders of a vehicle count), tickets (deaths, bleed with more flags, the end and the winner),
// spawning (base, owned flags, the E choice while out of play), bots-only matches that end with vehicles driven
// and flags taken, determinism, the online snapshot of the mode, and a guest driving a jeep on Valle.
import { AssaltoSim, DT, blankInput } from '../src/assalto/sim.js';
import { MODE_DEFS } from '../src/assalto/modes/index.js';
import { CQ, spawnPoint } from '../src/assalto/modes/conquista.js';
import { VALLE_FLAGS } from '../src/assalto/modes/valle.js';
import { getMap } from '../src/assalto/maps.js';
import { AsHost, AsGuest } from '../src/assalto/online.js';
import { MODES, MODE_MAPS } from '../src/assalto/meta.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const only = process.env.ONLY;
const want = (k) => !only || only.split(',').includes(k);
const mk = (n, o = {}) => {
  const S = new AssaltoSim({ seed: o.seed ?? 4, mode: 'conquista', map: 'valle', players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, team: o.teams ? o.teams[i] : i % 2, bot: !!o.bots?.[i] || o.allBots })), ...o });
  if (o.live !== false) { S.state = 'live'; S.liveAt = S.t; }
  for (const p of S.players) p.inv = 0;
  S.ev.length = 0;
  return S;
};
const run = (S, sec, f) => { for (let i = 0; i < Math.round(sec / DT); i++) S.step(DT, typeof f === 'function' ? f(i) : f || []); };
const put = (S, p, x, z) => { p.x = x; p.z = z; p.y = S.world.ground(x, z); p.vx = p.vy = p.vz = 0; p.ground = true; p.alive = true; };
const away = (S, p) => put(S, p, S.cq.bases[p.team].x, S.cq.bases[p.team].z + 6);
const evs = (S, k, t) => S.ev.filter((e) => e.k === k && (!t || e.t === t || e.what === t));

if (want('mappa')) {
  section('mappa: Valle, bandiere, basi, piazzole, strade percorribili');
  ok(MODE_DEFS.conquista && MODES.conquista && MODE_MAPS.some((m) => m.id === 'valle' && m.mode === 'conquista'), 'mode registered, in the menu, Valle listed as its map');
  const M = getMap('valle'), C = M.conquista;
  ok(M.terrain && M.W === 256 && C.flags.length >= 3 && C.flags.length <= 5 && C.bases.length === 2, `Valle: terrain 256 m, ${C.flags.length} flags, 2 bases`);
  ok(C.bases.every((b) => b.pads.length >= 2 && b.pads.some((p) => p.kind === 'blindo') && b.pickups.some((p) => p.kind === 'razzo')), 'each base has jeep and armoured car pads and a launcher crate');
  const S = mk(12);
  ok(S.ents.list.length === C.bases.reduce((s, b) => s + b.pads.length, 0) && S.ents.list.every((e) => e.alive && e.team === e.home), `the pads spawn ${S.ents.list.length} vehicles in their team colours`);
  ok(S.ents.list.every((e) => !e.blocked(e.x, e.z, e.yaw) && Math.abs(e.y - S.world.ground(e.x, e.z)) < 0.6), 'no vehicle starts inside a box or floating');
  const N = S.nav, B = S.cq.bases;
  const pathOk = (a, b, layer) => !!N.path(N.nearest(a.x, 0, a.z, 4, layer), N.nearest(b.x, 0, b.z, 4, layer), null, layer);
  ok(B.every((b) => S.cq.flags.every((f) => pathOk(b, f, 'drive'))), 'every flag can be driven to from both bases');
  ok(S.cq.flags.every((f) => pathOk(B[0], f, 'walk') && pathOk(B[1], f, 'walk')), 'and walked to');
  ok(S.cq.flags.every((f) => S.world.boxTop(f.x, f.z, f.y + 20, 0.3, 1) - f.y < 0.2), 'flag centres are on open ground');
  run(S, 2);
  ok(S.ents.list.every((e) => e.alive && Math.hypot(e.vx, e.vz) < 0.05), 'parked vehicles stay put on the slopes');
}

if (want('bandiere')) {
  section('bandiere: conquista, contesa, neutralizzazione, chi è a bordo conta');
  const S = mk(4, { teams: [0, 0, 1, 1] }), [a, b, c, d] = S.players, f = S.cq.flags[0];
  for (const p of S.players) away(S, p);
  ok(f.own === -1 && f.v === 0, 'flags start neutral');
  put(S, a, f.x + 2, f.z);
  run(S, CQ.capT * 0.5, () => []);
  ok(f.own === -1 && f.v > 0.4 && f.v < 0.6, `half the time, half the flag (${f.v.toFixed(2)})`);
  run(S, CQ.capT * 0.5 + 0.2, () => []);
  ok(f.own === 0 && f.v === 1, 'one player takes a neutral flag in CQ.capT seconds');
  ok(S.ev.some((e) => e.k === 'cq' && e.t === 'cap' && e.f === 0 && e.team === 0), 'a capture event');
  put(S, c, f.x - 2, f.z);
  const v0 = f.v; run(S, 2, () => []);
  ok(f.v === v0 && f.own === 0, 'one against one: contested, nothing moves');
  away(S, a); put(S, d, f.x, f.z + 2);
  S.ev.length = 0;
  run(S, CQ.capT / 1.5 + 0.2, () => []);
  ok(f.own === -1 && f.v <= 0, `two attackers neutralise faster (${f.v.toFixed(2)})`);
  ok(S.ev.some((e) => e.k === 'cq' && e.t === 'neutral' && e.f === 0), 'a neutral event');
  run(S, CQ.capT / 1.5 + 0.3, () => []);
  ok(f.own === 1, 'then take it');
  // a rider counts: a Volpi jeep parked on flag B
  const g = S.cq.flags[1];
  away(S, c); away(S, d);
  const e = S.ents.list.find((q) => q.kind === 'jeep' && q.team === 0);
  e.reset(g.x + 3, S.world.ground(g.x + 3, g.z), g.z, 0, 0);
  put(S, b, g.x + 3 + 1.8, g.z); S.ents.use(b);
  ok(b.ride?.ent === e.id, 'in the jeep');
  run(S, CQ.capT + 0.5, () => []);
  ok(g.own === 0, 'the riders of a vehicle on the flag capture it');
  // nobody around: a half-taken flag drifts back
  const h = S.cq.flags[2]; h.own = 1; h.v = -0.4;
  run(S, 2, () => []);
  ok(h.v < -0.5, `left alone, a flag drifts back to its owner (${h.v.toFixed(2)})`);
}

if (want('biglietti')) {
  section('biglietti: uscite di scena, emorragia, fine e vincitore');
  const S = mk(4, { teams: [0, 0, 1, 1], tickets: 50 }), [a, , c] = S.players, C = S.cq;
  for (const p of S.players) away(S, p);
  ok(C.T[0] === 50 && C.T[1] === 50 && S.score[0] === 50, 'tickets from the options (CQ.tickets(n) by default)');
  ok(mk(12).cq.T[0] === CQ.tickets(12) && mk(24).cq.T[0] === CQ.tickets(24) && CQ.tickets(24) > CQ.tickets(12), 'more participants, more tickets');
  S.kill(a, c, 'grifone');
  ok(C.T[0] === 49 && C.T[1] === 50, 'going out of play costs your team a ticket');
  C.flags[0].own = 0; C.flags[0].v = 1; C.flags[1].own = 0; C.flags[1].v = 1; C.flags[2].own = 1; C.flags[2].v = -1;
  const t0 = C.T[1]; run(S, 4, () => []);
  ok(Math.abs(t0 - C.T[1] - CQ.bleed * 4) < 0.05 && C.T[0] === 49, `one flag more drains ${CQ.bleed}/s from the other side (${(t0 - C.T[1]).toFixed(2)} in 4 s)`);
  C.flags[3].own = 0; C.flags[3].v = 1;
  const t1 = C.T[1]; run(S, 2, () => []);
  ok(Math.abs(t1 - C.T[1] - CQ.bleed * 2 * 2) < 0.05, 'two flags more drain twice as fast');
  ok(S.ev.some((e) => e.k === 'cq' && e.t === 'low' && e.team === 1) || C.T[1] > 50 * 0.25, 'a low-tickets warning below a quarter');
  C.T[1] = 0.3; run(S, 2, () => []);
  ok(S.state === 'over' && S.result.winnerTeam === 0 && S.result.score[1] === 0, 'a team at 0 tickets loses');
  const T = mk(4, { teams: [0, 0, 1, 1], timeLimit: 5 });
  for (const p of T.players) away(T, p);
  T.cq.T[1] = 30; run(T, 6, () => []);
  ok(T.state === 'over' && T.result.winnerTeam === 0, 'at the time limit the team with more tickets wins');
}

if (want('rientro')) {
  section('rientro: base, bandiere, scelta con E');
  const S = mk(4, { teams: [0, 0, 1, 1] }), [a, , c] = S.players, C = S.cq;
  ok(S.players.every((p) => Math.hypot(p.x - C.bases[p.team].x, p.z - C.bases[p.team].z) < 12), 'everyone starts at their base');
  C.flags[0].own = 0; C.flags[0].v = 1;
  for (const p of S.players) away(S, p);
  a.cqSp = 0;
  S.kill(a, c, 'grifone');
  run(S, CQ.respawn + 0.2, () => []);
  ok(a.alive && Math.hypot(a.x - C.flags[0].x, a.z - C.flags[0].z) < C.flags[0].r + 4, 'chosen flag: back next to it');
  ok(Math.abs(a.y - S.world.ground(a.x, a.z)) < 0.3, 'on the ground, not on a roof');
  put(S, c, C.flags[0].x + 2, C.flags[0].z);
  ok(spawnPoint(S, a).flag !== C.flags[0], 'a flag under attack is not a spawn point');
  S.kill(a, c, 'grifone');
  const seen = [];
  run(S, 1.5, (i) => { if (i % 10 === 0) seen.push(a.cqSp); return [inp({ use: i % 20 < 10 })]; });
  ok(new Set(seen).size >= 3 && seen.includes(-1) && seen.includes(0), `E cycles auto / base / owned flags while out of play (${[...new Set(seen)].join(',')})`);
  a.cqSp = -1; run(S, CQ.respawn, () => []);
  ok(a.alive && Math.hypot(a.x - C.bases[0].x, a.z - C.bases[0].z) < 12, 'base chosen: back at the base');
}

if (want('bot')) {
  section('bot: una partita di soli bot finisce, con mezzi guidati e bandiere prese');
  const t0 = performance.now();
  const S = mk(12, { allBots: true, tickets: 45, live: false, seed: 6 });
  let enter = 0, caps = 0, gun = 0, maxMove = 0, launched = 0;
  const start = new Map(S.ents.list.map((e) => [e.id, [e.x, e.z]]));
  let steps = 0;
  while (S.state !== 'over' && steps < 60 * 60 * 14) {
    S.step(DT, []); steps++;
    for (const e of S.ev) { if (e.k === 'ent' && e.what === 'enter') enter++; if (e.k === 'cq' && e.t === 'cap') caps++; if (e.k === 'shot' && e.veh) gun++; if (e.k === 'ent' && e.what === 'launch') launched++; }
    S.ev.length = 0;
    for (const e of S.ents.list) { const s = start.get(e.id); if (s && e.driver()) maxMove = Math.max(maxMove, Math.hypot(e.x - s[0], e.z - s[1])); }
  }
  const ms = (performance.now() - t0) / steps;
  ok(S.state === 'over', `the match ends (${(steps / 3600).toFixed(1)} min, ${S.cq.T.map((t) => Math.ceil(t)).join(' – ')})`);
  ok(caps >= 3, `bots capture flags (${caps})`);
  ok(enter >= 3 && maxMove > 60, `bots board vehicles (${enter}) and drive them along (${maxMove.toFixed(0)} m)`);
  ok(ms < 2, `12 bots + vehicles: ${ms.toFixed(2)} ms per tick`);
  console.log(`    turret shots ${gun}, rockets ${launched}`);
  // determinism
  const h = () => { const T = mk(12, { allBots: true, seed: 3 }); run(T, 25, () => []); return `${T.hash()}|${T.ents.list.map((e) => `${e.x.toFixed(4)},${e.z.toFixed(4)}`).join(';')}`; };
  ok(h() === h(), 'deterministic (same seed, same match)');
}

if (want('rete')) {
  section('rete: istantanea della modalità, un ospite guida una jeep a Valle');
  const S = mk(4, { teams: [0, 0, 1, 1] }), C = S.cq;
  C.flags[1].own = 1; C.flags[1].v = -0.7; C.T = [33.3, 80]; S.players[2].cqSp = 1;
  const G = mk(4, { teams: [0, 0, 1, 1] }); G.mirror = true;
  G.applySnapshot(JSON.parse(JSON.stringify(S.snapshot())));
  ok(G.cq.flags[1].own === 1 && G.cq.flags[1].v === -0.7 && G.cq.T[0] === 33.3 && G.players[2].cqSp === 1, 'flags, tickets and spawn choices in the snapshot');
  ok(G.ents.list.length === S.ents.list.length && G.ents.list.every((e, i) => Math.abs(e.x - S.ents.list[i].x) < 0.01), 'the vehicles too');
  const DELAY = 4, q = []; let now = 0;
  const mkRoom = (seat, isHost) => { const ls = {}; return { isHost, mySeat: seat, rtt: { 1: DELAY * 2 * 1000 / 60 }, on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); }, emit(ev, ...x) { for (const f of ls[ev] || []) f(...x); }, send(k, d) { q.push({ at: now + DELAY, to: isHost ? 1 : 0, k, d: JSON.parse(JSON.stringify(d)), from: seat }); }, sendFast(k, d) { this.send(k, d); }, sendTo(s, k, d) { this.send(k, d); } }; };
  const host = mkRoom(0, true), guest = mkRoom(1, false), rooms = [host, guest];
  const cfg = { seed: 9, mode: 'conquista', map: 'valle', players: [{ name: 'H', team: 0 }, { name: 'G', team: 0 }, { name: 'X', team: 1 }, { name: 'Y', team: 1 }] };
  const HS = new AssaltoSim(cfg), GS = new AssaltoSim(cfg);
  const H = new AsHost(host, HS, { order: [0, 1, -1, -1] }), Gu = new AsGuest(guest, GS, { me: 1 });
  const pump = () => { for (let k = q.length - 1; k >= 0; k--) if (q[k].at <= now) { const m = q.splice(k, 1)[0]; rooms[m.to].emit('msg', m.k, m.d, m.from); } };
  const tick = (gi) => { now++; pump(); Gu.push(gi, DT); HS.step(DT, [inp({ yaw: HS.players[0].yaw }), H.input(1)]); for (const v of HS.ev) H.event(v); HS.ev.length = 0; H.update(DT); Gu.update(); GS.ev.length = 0; };
  for (let i = 0; i < 200; i++) tick(inp({ yaw: GS.players[1].yaw }));
  const jeep = HS.ents.list.find((e) => e.kind === 'jeep' && e.team === 0), gp = HS.players[1];
  const side = jeep.toWorld(jeep.constructor.size[0] + 0.9, 0); put(HS, gp, side.x, side.z); HS.record(gp);
  for (let i = 0; i < 20; i++) tick(inp({ yaw: gp.yaw }));
  tick(inp({ use: true, yaw: gp.yaw }));
  for (let i = 0; i < 20; i++) tick(inp({ yaw: gp.yaw }));
  ok(HS.players[1].ride?.ent === jeep.id && GS.players[1].ride?.ent === jeep.id, 'the guest takes the jeep\'s wheel');
  const x0 = jeep.x, z0 = jeep.z;
  let worst = 0;
  for (let i = 0; i < 300; i++) {
    tick(inp({ mz: 1, mx: Math.sin(i / 60) * 0.3, yaw: GS.players[1].yaw }));
    const gv = GS.ents.get(jeep.id);
    if (i > 30) worst = Math.max(worst, Math.hypot(gv.x + gv.err.x - jeep.x, gv.z + gv.err.z - jeep.z) - jeep.speed * (DELAY * 2 + 2) / 60);
  }
  for (let i = 0; i < 120; i++) tick(inp({ jump: true, yaw: GS.players[1].yaw }));
  const gv = GS.ents.get(jeep.id);
  ok(Math.hypot(jeep.x - x0, jeep.z - z0) > 40, `the guest drives over the hills (${Math.hypot(jeep.x - x0, jeep.z - z0).toFixed(0)} m)`);
  ok(Math.hypot(gv.x - jeep.x, gv.z - jeep.z) < 0.2, `stopped, the guest's jeep matches the host (${Math.hypot(gv.x - jeep.x, gv.z - jeep.z).toFixed(3)} m)`);
  ok(worst < 1.5, `prediction stays within the latency while driving (worst extra ${worst.toFixed(2)} m)`);
  H.dispose(); Gu.dispose();
}

void VALLE_FLAGS;
console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
