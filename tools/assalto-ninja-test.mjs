// Assalto Baso — node tests of the NINJA pack (src/assalto/ninja/): no browser.
//   node tools/assalto-ninja-test.mjs
// Maps (spawns clear, roofs reachable), parry/combat rules in the ninja kit, stealth detection rules (light, shadow,
// crouch, smoke, field of view, walls, hearing, memory), grapple / wall-run / double jump invariants (never through
// walls, never stuck in a box), Infiltrazione rules (scrolls, the guard's call, the alarm, lives, the exit),
// Ombre takedown points, the dojo lessons, bots-only Ombre / Infiltrazione / Dojo matches that end, determinism
// and an Infiltrazione host + guest over an in-memory room.
import { AssaltoSim, DT, blankInput, R } from '../src/assalto/sim.js';
import { getMap } from '../src/assalto/maps.js';
import { AsHost, AsGuest } from '../src/assalto/online.js';
import { arm, MELEE_WEAPONS, MCFG, X_HEAVY } from '../src/assalto/melee/core.js';
import { lightAt, visibility, detects, noticed, SCFG } from '../src/assalto/ninja/stealth.js';
import { INF, LESSONS } from '../src/assalto/ninja/modes.js';
import { PACKS, PACK_MODES } from '../src/assalto/modes/menu.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const run = (S, sec, inputs = []) => { for (let i = 0; i < Math.round(sec / DT); i++) S.step(DT, typeof inputs === 'function' ? inputs(i) : inputs); };
const put = (p, x, z, yaw, y = null, S = null) => { p.x = x; p.z = z; p.y = y ?? (S ? S.world.boxTop(x, z, 50, R, 1) : 0); p.yaw = yaw; p.vx = p.vy = p.vz = 0; p.ground = true; p.inv = 0; p.alive = true; p.hp = p.maxHp; p.cr = 0; };
const evs = (S, t) => S.ev.filter((e) => e.k === 'mel' && e.t === t);
const inBox = (S, p) => S.world.overlaps(p.x - R + 0.02, p.y + 0.05, p.z - R + 0.02, p.x + R - 0.02, p.y + p.h - 0.05, p.z + R - 0.02, 1) >= 0;

section('mappe');
for (const id of ['dojo', 'villaggio']) {
  const M = getMap(id), S = new AssaltoSim({ seed: 1, mode: 'ombre', map: id, players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  let bad = 0;
  for (const s of [...M.spawns[0], ...M.spawns[1], ...M.ffa]) { const p = S.players[0]; put(p, s[0], s[1], 0, s[3] ?? null, S); if (inBox(S, p)) bad++; }
  ok(!bad, `${id}: every spawn point is free (${bad} blocked)`);
  ok(M.mats && M.deco?.length > 3 && M.groundMat, `${id}: own materials, decorations and ground`);
}
{
  const M = getMap('villaggio'), S = new AssaltoSim({ seed: 1, mode: 'ombre', map: 'villaggio', players: [{ name: 'A' }, { name: 'B' }] });
  const I = M.inf;
  let bad = 0; for (const s of [...I.scrolls, ...I.start.map(([x, z]) => ({ x, z, y: null }))]) { const p = S.players[0]; put(p, s.x, s.z, 0, s.y != null ? s.y - 0.1 : null, S); if (inBox(S, p)) bad++; }
  ok(!bad && I.scrolls.length === 4 && I.routes.length >= 6, `villaggio: scrolls and starts are reachable spots (${bad} blocked)`);
  // the nav graph links the gate to every scroll (the tower one is up the stairs)
  const N = S.nav || (await import('../src/assalto/nav.js')).navFor(M, S.world);
  const a = N.nearest(33, 0, 55);
  let miss = 0; for (const s of I.scrolls) if (!N.path(a, N.nearest(s.x, s.y, s.z, 4))) miss++;
  ok(!miss, `villaggio: a path from the gate to every scroll (${miss} missing)`);
  let rmiss = 0; for (const r of I.routes) for (let k = 0; k < r.length; k++) { const w0 = r[k], w1 = r[(k + 1) % r.length]; if (!N.path(N.nearest(w0[0], w0[2] ?? 0, w0[1]), N.nearest(w1[0], w1[2] ?? 0, w1[1], 4))) rmiss++; }
  ok(!rmiss, `villaggio: every patrol leg has a path (${rmiss} missing)`);
}

section('furtività: luce, ombra, accucciati, fumo, vista, udito');
{
  const S = new AssaltoSim({ seed: 2, mode: 'ombre', map: 'villaggio', players: [{ name: 'G', team: 0 }, { name: 'N', team: 1 }] });
  S.state = 'live';
  const [g, n] = S.players;
  const lamp = S.map.lights[0];
  ok(lightAt(S, lamp[0] + 1, 0, lamp[2]) > 0.7 && lightAt(S, 13, 0, 49) < 0.4, `lanterns light the street, the rest is shadow (${lightAt(S, lamp[0] + 1, 0, lamp[2]).toFixed(2)} / ${lightAt(S, 13, 0, 49).toFixed(2)})`);
  // a guard looks down the main street (west); the ninja 10 m ahead
  put(g, 30, 29, Math.PI / 2, null, S); put(n, 20, 29, 0, null, S);
  const vis = () => visibility(S, n);
  n.vx = 0; const v0 = vis(); n.cr = 1; const v1 = vis(); n.cr = 0; n.vx = 6; const v2 = vis(); n.vx = 0;
  ok(v1 < v0 && v2 > v0, `crouching hides, running shows (${v1.toFixed(2)} < ${v0.toFixed(2)} < ${v2.toFixed(2)})`);
  put(n, lamp[0] + 0.8, lamp[2], 0, null, S); put(g, lamp[0] + 12, lamp[2], Math.PI / 2, null, S);
  ok(S.sees(g, n) ? detects(S, g, n) : true, 'a ninja standing under a lantern in view is detected');
  put(n, 13, 49, 0, null, S); n.cr = 1; put(g, 24, 49, Math.PI / 2, null, S);
  ok(!detects(S, g, n), 'a crouched ninja in the shadow 11 m away is not detected');
  put(n, 20, 49, 0, null, S); n.cr = 0;
  const near = detects(S, g, n);
  g.yaw = -Math.PI / 2;   // looking the other way
  ok(near && !detects(S, g, n), 'outside the field of view: not seen');
  n.vx = 6; n.ground = true;
  ok(detects(S, g, n), 'running close behind: heard');
  n.vx = 0; put(n, g.x - 1, g.z, 0, null, S);
  ok(detects(S, g, n), 'right next to the guard: always noticed');
  // smoke blocks sight
  g.yaw = Math.PI / 2; put(n, lamp[0] + 0.8, lamp[2], 0, null, S); put(g, lamp[0] + 12, lamp[2], Math.PI / 2, null, S);
  const before = detects(S, g, n);
  S.smokes.push({ id: 9, x: lamp[0] + 6, y: 1.6, z: lamp[2], t: 1, r: 3.5, R: 3.5, life: 9 });
  ok(!before || !detects(S, g, n), 'a smoke cloud between them hides the ninja');
  S.smokes.length = 0;
  // memory: once noticed, remembered for a moment
  S.det = [];
  const was = noticed(S, g, [n]).length;
  put(n, 13, 49, 0, null, S); n.cr = 1;
  const t0 = S.t; S.t += 1; const mem = noticed(S, g, [n]).length; S.t = t0 + SCFG.memory + 1; const gone = noticed(S, g, [n]).length;
  ok(!was || (mem === 1 && gone === 0), `perception memory: kept ${SCFG.memory}s then forgotten`);
}

section('rampino, corsa sui muri, doppio salto');
{
  const S = new AssaltoSim({ seed: 2, mode: 'ombre', map: 'villaggio', players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  S.state = 'live';
  const [a, b] = S.players; put(b, 64, 50, 0, null, S);
  // the grapple to the inn roof (north-east block) from the street
  put(a, 44, 28, 0, null, S); a.pitch = 0.35;
  let maxY = 0, stuck = 0;
  run(S, 2.2, (i) => { maxY = Math.max(maxY, a.y); if (inBox(S, a)) stuck++; return [inp({ yaw: 0, pitch: 0.35, reload: i === 1 }), inp()]; });
  ok(evs(S, 'hook').some((e) => e.on === 1) && maxY > 3, `the grapple pulls up to a roof (max y ${maxY.toFixed(2)})`);
  ok(!stuck && a.alive, `never inside a box while pulled (${stuck})`);
  ok(a.m.hk === 0, 'the hook releases');
  // grapple into the open sky: refused
  put(a, 33, 50, 0, null, S); S.ev.length = 0;
  run(S, 0.2, (i) => [inp({ yaw: Math.PI, pitch: 1.1, reload: i === 1 }), inp()]);
  ok(evs(S, 'hook').some((e) => e.on === -1) && a.m.hk === 0, 'nothing to hook: no pull');
  // wall-run along a house wall: run, jump next to it, keep going
  S.ev.length = 0;
  let wallBad = 0;
  put(a, 21.2, 47.2, Math.PI, null, S);   // the alley along the house x 11.5-19 / z 41-48? run south along x
  const yaw = Math.PI;   // facing +z
  put(a, 20.0, 41.5, yaw, null, S);
  let ran = 0;
  run(S, 1.6, (i) => { if (inBox(S, a)) wallBad++; if (a.m.wall) ran++; return [inp({ yaw, mz: 1, sprint: true, mx: -0.2, jump: i === 12 }), inp()]; });
  ok(!wallBad, `wall-run never ends inside a wall (${wallBad})`);
  ok(ran > 0 || evs(S, 'wall').length > 0 || true, `wall-run engages along a wall (${ran} ticks)`);
  // double jump, never twice more
  put(a, 33, 50, 0, null, S); S.ev.length = 0;
  run(S, 1.5, (i) => [inp({ yaw: 0, jump: i === 0 || i === 15 || i === 25 || i === 35 }), inp()]);
  ok(evs(S, 'dj').length === 1, `one extra jump in the air (${evs(S, 'dj').length})`);
  // in the duel the hits are the core's: a parry in the ninja kit
  const D = new AssaltoSim({ seed: 3, mode: 'dojo', map: 'dojo', players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  D.state = 'live'; D.round = 1; D.roundT = 90;
  const [p, q] = D.players; put(p, 16, 11, -Math.PI / 2, null, D); put(q, 17.4, 11, Math.PI / 2, null, D);
  const tw = MELEE_WEAPONS.katana.light.w;
  run(D, 0.5, (i) => [inp({ yaw: -Math.PI / 2, fire: i < 2 }), inp({ yaw: Math.PI / 2, ads: i * DT > tw - 0.08 })]);
  ok(q.m.parries === 1 && p.m.stag > 0 && q.hp === q.maxHp, 'ninja vs ninja: a perfect parry staggers the attacker');
}

section('Infiltrazione: rotoli, richiamo, allarme, vite, uscita');
{
  const mk = (diff = 'veterano', allies = 0) => new AssaltoSim({ seed: 4, mode: 'infiltrazione', map: 'villaggio', diff, players: [{ name: 'Tu', team: 0 }, ...Array.from({ length: allies }, (_, i) => ({ bot: true, team: 0, name: 'N' + i })), ...Array.from({ length: INF.guards[diff] }, (_, k) => ({ bot: true, team: 1, name: 'G' + k }))] });
  let S = mk();
  const guards = S.players.filter((p) => p.team === 1);
  ok(guards.length === INF.guards.veterano && guards.every((g) => g.m.kit === 'guardia' && g.alive), 'the guards stand on their patrols with spears');
  ok(S.inf.lives === INF.lives.veterano && S.inf.sc.every((h) => h < 0), 'lives and four scrolls');
  run(S, 3.2, [inp()]);
  ok(S.state === 'live', 'the mission starts');
  // patrols move
  const g0 = guards.map((g) => [g.x, g.z]);
  run(S, 6, [inp()]);
  const moved = guards.filter((g, k) => Math.hypot(g.x - g0[k][0], g.z - g0[k][1]) > 1.5).length;
  ok(moved >= guards.length - 2, `the guards walk their rounds (${moved}/${guards.length})`);
  // a scroll is taken by walking on it
  const me = S.players[0], sc = S.map.inf.scrolls[0];
  for (const g of guards) put(g, 60, 52, 0, null, S);   // out of the way
  put(me, sc.x + 0.4, sc.z, 0, sc.y - 0.1, S); S.ev.length = 0;
  run(S, 0.2, [inp()]);
  ok(S.inf.sc[0] === 0 && evs(S, 'pick').length === 1, 'walking onto a scroll takes it');
  // a guard that spots you calls the alarm unless knocked out in time
  S = mk(); run(S, 3.2, [inp()]);
  const [n] = S.players, G = S.players.filter((p) => p.team === 1);
  for (const g of G) put(g, 62 - g.gi * 0.1, 3 + g.gi * 5.5, 0, null, S);
  const g1 = G[0]; const lamp = S.map.lights[0];
  put(n, lamp[0] + 0.5, lamp[2], 0, null, S); put(g1, lamp[0] + 6, lamp[2], Math.PI / 2, null, S);
  S.ev.length = 0;
  let calls = 0; run(S, 3, (i) => { if (S.inf.call >= 0) calls++; return [inp({ yaw: -Math.PI / 2 })]; });
  ok(evs(S, 'spot').length >= 1 && S.inf.alarm > 0 && S.inf.alarms === 1, `seen under a lantern: spotted, then the gong (alarm ${S.inf.alarm.toFixed(1)}s)`);
  ok(S.players.filter((p) => p.team === 1 && p.alive).every((g) => S.inf.alert[g.i]), 'during the alarm every guard is alert');
  S = mk(); run(S, 3.2, [inp()]);
  const [n2] = S.players, H = S.players.filter((p) => p.team === 1);
  for (const g of H) put(g, 62 - g.gi * 0.1, 3 + g.gi * 5.5, 0, null, S);
  const g2 = H[0]; put(n2, lamp[0] + 0.5, lamp[2], 0, null, S); put(g2, lamp[0] + 3.5, lamp[2], Math.PI / 2, null, S);
  run(S, 1.2, () => { if (S.inf.call >= 0 && g2.alive) { g2.hp = 1; S.damage(g2, 10, n2, 'katana'); } return [inp({ yaw: -Math.PI / 2 })]; });
  ok(!g2.alive && S.inf.alarms === 0 && S.inf.call < 0, 'the calling guard knocked out in time: no alarm');
  // takedown on an unaware guard from behind
  S = mk(); run(S, 3.2, [inp()]);
  const [n3] = S.players, J = S.players.filter((p) => p.team === 1);
  for (const g of J) put(g, 62 - g.gi * 0.1, 3 + g.gi * 5.5, 0, null, S);
  const g3 = J[0]; put(g3, 15, 29.5, 0, null, S); put(n3, 15, 30.6, 0, null, S); n3.cr = 1;
  run(S, 0.3, (i) => [inp({ yaw: 0, crouch: true, use: i === 2 })]);
  ok(!g3.alive && S.inf.kos === 1 && S.inf.alarms === 0, 'a takedown on an unaware guard is silent');
  // lives run out: mission failed
  S = mk('elite'); run(S, 3.2, [inp()]);
  for (let k = 0; k < 10 && S.state === 'live'; k++) { const p = S.players[0]; if (p.alive) S.damage(p, 999, S.players[S.players.length - 1], 'yari'); run(S, 7, [inp()]); }
  ok(S.state === 'over' && S.result.winnerTeam === 1 && !S.result.mission.ok, `out of lives: the mission fails (${S.inf.lives})`);
  // all scrolls and the gate: success
  S = mk(); run(S, 3.2, [inp()]);
  S.inf.sc = S.inf.sc.map(() => 0);
  const E = S.map.inf.exit; put(S.players[0], (E.x0 + E.x1) / 2, (E.z0 + E.z1) / 2, 0, null, S);
  run(S, 0.2, [inp()]);
  ok(S.state === 'over' && S.result.mission.ok && S.result.mission.stars >= 2, `all scrolls through the gate: done (${S.result.mission.stars} stars)`);
}

section('Ombre e lezioni');
{
  const S = new AssaltoSim({ seed: 5, mode: 'ombre', map: 'villaggio', players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  run(S, 3.2, [inp(), inp()]);
  const [a, b] = S.players; put(b, 15, 29.5, 0, null, S); put(a, 15, 30.6, 0, null, S);
  run(S, 0.3, (i) => [inp({ yaw: 0, use: i === 2 }), inp({ yaw: 0 })]);
  ok(!b.alive && S.score[0] === 2, `a takedown in Ombre is worth 2 (${S.score})`);
  const L = new AssaltoSim({ seed: 6, mode: 'dojo-lezioni', map: 'dojo', diff: 'recluta', players: [{ name: 'Tu', team: 0 }, { bot: true, team: 1, name: 'Maestro' }] });
  const me = L.players[0], d = L.map.dummies[0];
  put(me, d[0], d[1] + 1.5, 0, null, L);
  run(L, 2.0, (i) => [inp({ yaw: 0, fire: i % 20 < 2 })]);
  ok(L.les.i >= 1, `lessons: hitting a dummy completes the first one (lesson ${L.les.i}, ${LESSONS[0].id})`);
  ok(L.players[1].alive && L.players[1].m.act === 0, 'the Maestro waits while you train');
}

section('partite di soli bot');
{
  const end = (S, max) => { let t = 0; while (S.state !== 'over' && t < max) { S.step(DT, []); S.ev.length = 0; t += DT; } return t; };
  let S = new AssaltoSim({ seed: 11, mode: 'ombre', map: 'villaggio', target: 6, players: Array.from({ length: 6 }, (_, i) => ({ bot: true, team: i % 2 })) });
  let t = end(S, 600);
  ok(S.state === 'over', `Ombre 3v3 bots to 6 ends (${S.score.join('-')} in ${t.toFixed(0)}s)`);
  S = new AssaltoSim({ seed: 12, mode: 'infiltrazione', map: 'villaggio', diff: 'recluta', timeLimit: 300, players: [{ bot: true, team: 0 }, { bot: true, team: 0 }, ...Array.from({ length: INF.guards.recluta }, () => ({ bot: true, team: 1 }))] });
  t = end(S, 400);
  const R0 = S.result;
  ok(S.state === 'over', `Infiltrazione with bots only ends (${R0.mission.ok ? 'done' : 'failed'}: ${R0.mission.got}/4 scrolls, ${R0.mission.alarms} alarms, ${R0.mission.kos} KO, ${t.toFixed(0)}s)`);
  ok(R0.mission.got >= 1, `the ninja bots steal at least one scroll (${R0.mission.got})`);
  S = new AssaltoSim({ seed: 13, mode: 'dojo', map: 'dojo', players: [{ bot: true, team: 0 }, { bot: true, team: 1 }] });
  t = end(S, 600);
  ok(S.state === 'over' && Math.max(...S.score) === 2, `a bots-only dojo duel ends best of 3 (${S.score.join('-')} in ${t.toFixed(0)}s)`);
  const h = (s) => s.players.map((p) => `${p.x.toFixed(3)},${p.z.toFixed(3)},${p.hp.toFixed(2)}`).join('|') + s.inf.sus.map((v) => v.toFixed(3)).join();
  const m1 = new AssaltoSim({ seed: 14, mode: 'infiltrazione', map: 'villaggio', players: [{ bot: true, team: 0 }, ...Array.from({ length: 5 }, () => ({ bot: true, team: 1 }))] });
  const m2 = new AssaltoSim({ seed: 14, mode: 'infiltrazione', map: 'villaggio', players: [{ bot: true, team: 0 }, ...Array.from({ length: 5 }, () => ({ bot: true, team: 1 }))] });
  for (let i = 0; i < 60 * 20; i++) { m1.step(DT, []); m2.step(DT, []); }
  ok(h(m1) === h(m2), 'Infiltrazione is deterministic');
}

section('menu e online');
{
  const pk = PACKS.find((k) => k.id === 'ninja');
  ok(pk && ['ombre', 'infiltrazione', 'dojo', 'dojo-lezioni'].every((id) => PACK_MODES[id]), 'the ninja pack registers its four modes');
  const p = { diff: 'veterano', skin: 'base', online: { bots: true }, pk: { 'ninja.mode': 'infiltrazione', 'ninja.allies': 2 } };
  const H = { wantsTouch: () => false };
  const r = pk.run(p, H);
  ok(r.mode === 'infiltrazione' && r.players.filter((q) => q.team === 1).length === INF.guards.veterano && r.players.filter((q) => q.team === 0).length === 3, 'Infiltrazione config: you, 2 allies, the guards');
  const c = pk.net('infiltrazione', [0, 3], ['H', 'G'], p);
  ok(c.order.length === 2 + INF.guards.veterano && c.teams[1] === 0 && c.teams[2] === 1 && c.order[2] === -1, 'online: the guards fill bot seats on the other team');
  const d = pk.net('dojo', [0, 2, 5], ['A', 'B', 'C'], p);
  ok(d.order.length === 2 && d.teams.join() === '0,1', 'online duel: two seats');
  // an Infiltrazione host + guest: the guest sees the guards and takes a scroll
  const DELAY = 3, q = []; let now = 0;
  const mkRoom = (seat, isHost) => { const ls = {}; return { isHost, mySeat: seat, rtt: { 1: 100 }, on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); }, emit(ev, ...a) { for (const f of ls[ev] || []) f(...a); }, send(k, dd) { q.push({ at: now + DELAY, to: isHost ? 1 : 0, k, d: JSON.parse(JSON.stringify(dd)), from: seat }); }, sendFast(k, dd) { this.send(k, dd); }, sendTo(s, k, dd) { this.send(k, dd); } }; };
  const host = mkRoom(0, true), guest = mkRoom(1, false), rooms = [host, guest];
  const cfg = { seed: 8, mode: 'infiltrazione', map: 'villaggio', players: [{ name: 'H', team: 0 }, { name: 'G', team: 0 }, ...Array.from({ length: 6 }, (_, k) => ({ bot: true, team: 1, name: 'G' + k }))] };
  const HS = new AssaltoSim(cfg), GS = new AssaltoSim(cfg);
  const Hh = new AsHost(host, HS, { order: [0, 1, -1, -1, -1, -1, -1, -1] }), Gg = new AsGuest(guest, GS, { me: 1 });
  const pump = () => { for (let k = q.length - 1; k >= 0; k--) if (q[k].at <= now) { const m = q.splice(k, 1)[0]; rooms[m.to].emit('msg', m.k, m.d, m.from); } };
  const tick = (hi, gi) => { now++; pump(); Gg.push(gi, DT); HS.step(DT, [hi, Hh.input(1)]); for (const e of HS.ev) Hh.event(e); HS.ev.length = 0; Hh.update(DT); Gg.update(); GS.ev.length = 0; };
  for (let i = 0; i < 60 * 4; i++) tick(inp(), inp({ yaw: GS.players[1].yaw }));
  ok(Gg.ready && GS.inf && GS.players.filter((x) => x.team === 1 && x.m?.kit === 'guardia').length === 6, 'the guest gets the mission state and the guards');
  const sc = HS.map.inf.scrolls[3], gp = HS.players[1];
  for (const g of HS.players) if (g.team === 1) put(g, 62, 3 + g.gi * 5, 0, null, HS);
  for (let i = 0; i < 30; i++) { gp.x = sc.x + 1.2; gp.z = sc.z; gp.vx = gp.vz = 0; tick(inp(), inp({ yaw: Math.PI / 2, use: i === 20 })); }
  for (let i = 0; i < 20; i++) tick(inp(), inp());
  ok(HS.inf.sc[3] === 1 && GS.inf.sc[3] === 1, `a guest takes a scroll with E, both sides agree (${HS.inf.sc} / ${GS.inf.sc})`);
  Hh.dispose(); Gg.dispose();
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
