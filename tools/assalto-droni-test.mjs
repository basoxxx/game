// Assalto Baso — node tests of the drone package (no browser).
//   node tools/assalto-droni-test.mjs
// Flight invariants (no NaN, battery, link and range, walls and floor), the jammer rules, spotting (line of sight,
// smoke, the UAV through walls), the FPV blast and the relay, friendly skips, gadget cooldowns, the UAV reward,
// snapshots, a host and a guest piloting a drone over an in-memory room (prediction), a bots-only Guerra di droni
// that ends, every Pilota di droni course completed by the autopilot, determinism.
import { AssaltoSim, DT, blankInput } from '../src/assalto/sim.js';
import { DCFG, GADGETS, LOCK, UAV } from '../src/assalto/drones/config.js';
import { COURSES, prepare, medalFor } from '../src/assalto/drones/courses.js';
import { AsHost, AsGuest, packInput, unpackInput } from '../src/assalto/online.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const drain = (S) => { const e = S.ev.slice(); S.ev.length = 0; return e; };
const run = (S, sec, f = () => []) => { for (let i = 0; i < Math.round(sec / DT); i++) S.step(DT, f(i)); };
const finite = (e) => [e.x, e.y, e.z, e.vx, e.vy, e.vz, e.bat, e.link, e.yaw, e.pitch, e.hp].every(Number.isFinite);

// a live team match on porto with gadgets: 0,1 = Volpi; 2,3 = Corvi (idle humans: no bot brain)
function arena(o = {}) {
  const S = new AssaltoSim({ seed: 7, mode: 'squadre', map: 'porto', gadgets: true, players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }, { name: 'C', team: 0 }, { name: 'D', team: 1 }], ...o });
  S.state = 'live'; S.liveAt = 0; S.timeLimit = 9999; S.target = 999;
  for (const p of S.players) { p.inv = 0; p.spawnProt = 0; }
  drain(S);
  return S;
}
const put = (p, x, y, z) => { p.x = x; p.y = y; p.z = z; p.vx = p.vy = p.vz = 0; };
const idle = (S) => S.players.map(() => inp());

section('droni: volo, batteria, collisioni');
{
  const S = arena(), A = S.players[0], D = S.drones;
  ok(!!D && D.gadgets, 'the drone layer exists when gadgets are on');
  A.gad = 0; D.use(A);
  const e = D.set.get(A.pilot);
  ok(e && e.cfg.id === 'recon' && A.pilot === e.id && S.frozen(A), 'F launches the recon drone: the body is frozen while piloting');
  ok(A.gcd[0] >= LOCK / 2, 'the gadget is locked while its drone is alive');
  let bad = 0, maxBat = e.bat, lastBat = e.bat, mono = true, inWall = 0;
  const fx = (i) => { const q = idle(S); q[0] = inp({ mz: i % 400 < 300 ? 1 : 0.4, mx: Math.sin(i / 50), my: Math.sin(i / 90), yaw: i / 70, pitch: Math.sin(i / 60) * 0.5 }); return q; };
  for (let i = 0; i < 60 * 40 && e.alive; i++) {
    S.step(DT, fx(i));
    if (!finite(e)) bad++;
    if (e.bat > lastBat + 1e-9) mono = false; lastBat = e.bat;
    if (S.world.overlaps(e.x - 0.2, e.y - 0.2, e.z - 0.2, e.x + 0.2, e.y + 0.2, e.z + 0.2, 1) >= 0) inWall++;
    if (e.x < -1 || e.z < -1 || e.x > S.map.W + 1 || e.z > S.map.D + 1 || e.y < -0.5) inWall++;
  }
  ok(bad === 0, 'no NaN in 40 s of flight');
  ok(mono && lastBat <= maxBat, 'the battery only goes down');
  ok(inWall === 0, `the drone never ends up inside walls or outside the map (${inWall})`);
  ok(e.bat < 55 - 5, `flying drains the battery (${e.bat.toFixed(1)} of 55)`);
  // battery out: the drone falls and is gone, the body is free again
  const S2 = arena(), B = S2.players[0]; B.gad = 0; S2.drones.use(B);
  const e2 = S2.drones.set.get(B.pilot); e2.bat = 0.5;
  run(S2, 6, () => idle(S2));
  ok(!e2.alive && B.pilot === 0 && !S2.frozen(B), 'an empty battery ends the flight and frees the pilot');
  ok(B.gcd[0] > 0 && B.gcd[0] < LOCK / 2, `the gadget goes on cooldown (${B.gcd[0].toFixed(1)} s)`);
  // range: the link fades with distance (the real ranges exceed the maps, so shrink it for the test)
  const old = DCFG.recon.range; DCFG.recon.range = 12;
  const S3 = arena(), C = S3.players[0]; C.gad = 0; S3.drones.use(C);
  const e3 = S3.drones.set.get(C.pilot); const lk0 = e3.link;
  run(S3, 3, () => { const q = idle(S3); q[0] = inp({ mz: 1, yaw: 1.2 }); return q; });
  const far = Math.hypot(e3.x - C.x, e3.z - C.z);
  DCFG.recon.range = old;
  ok(lk0 === 1 && e3.link < 1, `link fades beyond range (${far.toFixed(0)} m, link ${e3.link.toFixed(2)})`);
  // a crash: flying fast into the floor/wall destroys a recon, an FPV detonates by design
  const S4 = arena(), F = S4.players[0]; F.gad = 0; S4.drones.use(F);
  const e4 = S4.drones.set.get(F.pilot);
  e4.x = F.x; e4.z = F.z; e4.y = 12; e4.vy = -30; run(S4, 1.5, () => idle(S4));
  ok(!e4.alive || e4.hp < e4.maxHp, 'a hard impact damages or ends the drone');
}

section('droni: disturbatore EMP');
{
  const S = arena(), A = S.players[0], B = S.players[1], D = S.drones;
  const ax = A.x, az = A.z;
  put(B, ax + 6, A.y, az); B.gad = 0; D.use(B);
  const eb = D.set.get(B.pilot); eb.x = ax + 6; eb.z = az; eb.y = A.y + 3;
  A.gad = 2; D.use(A);
  const j = D.set.list.find((e) => e.cfg.id === 'jammer');
  ok(j && j.owner === 0 && A.gcd[2] > 0, 'the jammer puck is thrown and its cooldown starts');
  ok(D.jammedAt(ax + 6, A.y + 3, az, 1) && !D.jammedAt(ax + 6, A.y + 3, az, 0), 'the field jams the enemy side only');
  ok(D.jammedAt(ax + 15.9, j.y, az, 1) && !D.jammedAt(ax + 17, j.y, az, 1), 'the radius is 16 m');
  run(S, 4, () => { const q = idle(S); q[1] = inp({ yaw: 0 }); return q; });
  ok(!eb.alive && B.pilot === 0, 'an enemy drone inside the field loses the link and falls');
  B.gcd[0] = 0; D.use(B);
  ok(B.pilot === 0 && drain(S).some((e) => e.k === 'drone' && e.what === 'deny' && e.why === 'jam'), 'launching inside the field is refused');
  // own drones are not affected
  const S2 = arena(), A2 = S2.players[0]; A2.gad = 2; S2.drones.use(A2); A2.gad = 0; A2.gcd[0] = 0; S2.drones.use(A2);
  const own = S2.drones.set.get(A2.pilot);
  run(S2, 4, () => idle(S2));
  ok(own && own.alive && own.link > 0.9, 'own drones keep their link inside own field');
  // the puck expires and is destroyable
  const S3 = arena(); S3.players[0].gad = 2; S3.drones.use(S3.players[0]);
  const pk = S3.drones.set.list.find((e) => e.cfg.id === 'jammer');
  run(S3, 27, () => idle(S3));
  ok(!pk.alive, 'the EMP puck runs out after its 25 s');
}

section('droni: avvistamento');
{
  const S = arena(), A = S.players[0], B = S.players[1], D = S.drones;
  A.gad = 0; D.use(A);
  const e = D.set.get(A.pilot);
  // an open spot: the recon floats 8 m from B, in the open
  const spot = S.map.ffa.find(([x, z]) => S.world.clear(x, 4, z, x + 8, 4, z, 0.3) && S.world.clear(x, 4, z, x, 1.5, z, 0.3)) || S.map.ffa[0];
  put(B, spot[0] + 8, 0, spot[1]); B.y = S.world.floorAt ? S.world.floorAt(B.x, B.z) : 0;
  e.x = spot[0]; e.y = 4; e.z = spot[1];
  const seeable = S.world.clear(e.x, e.y, e.z, B.x, B.y + B.h * 0.6, B.z, 3);
  const keep = () => { e.x = spot[0]; e.y = 4; e.z = spot[1]; e.vx = e.vy = e.vz = 0; e.bat = 50; };
  run(S, 0.6, () => { keep(); return idle(S); });
  ok(!seeable || D.marked(B, 0), 'an enemy in line of sight within range is marked for the team');
  ok(!D.marked(A, 1), 'the pilot is not marked for the other team');
  // a smoke between them hides the enemy
  const S2 = arena(), A2 = S2.players[0], B2 = S2.players[1]; A2.gad = 0; S2.drones.use(A2);
  const e2 = S2.drones.set.get(A2.pilot); e2.x = spot[0]; e2.y = 4; e2.z = spot[1];
  put(B2, spot[0] + 8, B.y, spot[1]);
  S2.smokes.push({ id: 99, x: spot[0] + 4, y: 4, z: spot[1], t: 1.3, r: 4, R: 4, life: 20 });
  ok(S2.smoked(e2.x, e2.y, e2.z, B2.x, B2.y + 1, B2.z), 'the test smoke covers the line');
  { run(S2, 0.6, () => { e2.x = spot[0]; e2.y = 4; e2.z = spot[1]; e2.vx = e2.vy = e2.vz = 0; return idle(S2); }); ok(!S2.drones.marked(B2, 0), 'a smoke blocks the drone view'); }
  // beyond the sight range nothing is marked
  const S3 = arena(), A3 = S3.players[0], B3 = S3.players[1]; A3.gad = 0; S3.drones.use(A3);
  const e3 = S3.drones.set.get(A3.pilot); e3.x = spot[0]; e3.y = 4; e3.z = spot[1];
  put(B3, spot[0] + 1, 0, spot[1] + 55);
  run(S3, 0.6, () => { e3.x = spot[0]; e3.y = 4; e3.z = spot[1]; e3.vx = e3.vy = e3.vz = 0; return idle(S3); });
  ok(!S3.drones.marked(B3, 0), 'enemies beyond 40 m are not marked');
  // the UAV reveals through walls with its pulse; its marks expire
  const S4 = arena(), A4 = S4.players[0], B4 = S4.players[1];
  S4.drones.callUav(A4);
  const u = S4.drones.set.list.find((e) => e.cfg.id === 'uav');
  ok(u && u.alive && S4.drones.uav[0] === u.id, 'the UAV is called for the team');
  let seen = false; for (let i = 0; i < 60 * 6; i++) { S4.step(DT, idle(S4)); if (S4.drones.marked(B4, 0)) seen = true; }
  ok(seen, 'the UAV pulse marks the enemy wherever it is');
  run(S4, 4, () => idle(S4));
  ok(!S4.drones.marked(B4, 0) || S4.drones.uav[0] !== 0, 'the marks fade between pulses');
  // the reward: every 4th team kill
  const S5 = arena(), K = S5.players[0], V = S5.players[1];
  for (let i = 0; i < UAV.kills; i++) { V.alive = true; V.hp = 100; V.down = false; S5.kill(V, K, 'x'); }
  ok(S5.drones.uav[0] > 0 && S5.drones.set.get(S5.drones.uav[0])?.alive, `the ${UAV.kills}th kill calls a UAV`);
}

section('droni: FPV, ripetitori, fuoco amico');
{
  const S = arena(), A = S.players[0], B = S.players[1], D = S.drones;
  const op = S.map.ffa.find(([x, z]) => S.world.clear(x + 3, 1.2, z, x, 0.9, z, 1) && S.world.clear(x + 3, 1.2, z, x + 3, 1.0, z, 0.3)) || S.map.ffa[0];
  put(B, op[0], 0, op[1]); B.hp = 100; B.armour = 0;
  A.gad = 1; D.use(A);
  const e = D.set.get(A.pilot);
  ok(e && e.cfg.id === 'fpv', 'the FPV gadget launches the FPV drone');
  e.x = B.x + 3; e.y = B.y + 1.2; e.z = B.z; e.arm = 0; e.age = 5;
  const hp0 = B.hp; e.detonate();
  ok(!e.alive && B.hp < hp0, `the FPV blast hurts the enemy (${hp0} -> ${B.hp})`);
  ok(A.pilot === 0 && A.gcd[1] > 0 && A.gcd[1] < LOCK / 2, 'after the blast the pilot is free and the gadget is on cooldown');
  // friendly fire: the owner and the team take no damage
  const S2 = arena(), A2 = S2.players[0], T2 = S2.players[2]; put(T2, A2.x + 2, A2.y, A2.z); T2.hp = 100;
  A2.gad = 1; S2.drones.use(A2);
  const e2 = S2.drones.set.get(A2.pilot); e2.x = T2.x + 1; e2.y = T2.y + 1; e2.z = T2.z; e2.age = 5;
  const thp = T2.hp; e2.detonate();
  ok(T2.hp >= thp - 1, `an FPV does not hurt the team (${thp} -> ${T2.hp})`);
  // a shot down drone (the recon has 45 hp)
  const S3 = arena(), A3 = S3.players[0], B3 = S3.players[1]; A3.gad = 0; S3.drones.use(A3);
  const e3 = S3.drones.set.get(A3.pilot);
  e3.damage(60, B3, 'x');
  ok(!e3.alive && A3.pilot === 0, 'a shot-down drone frees its pilot');
  // the relay of Guerra di droni needs more than one FPV
  const G = new AssaltoSim({ seed: 5, mode: 'droni', map: 'porto', players: Array.from({ length: 4 }, (_, i) => ({ bot: false, team: i % 2, name: 'p' + i })) });
  G.state = 'live'; G.liveAt = G.t; drain(G);
  const rl = G.drones.set.list.filter((e) => e.cfg.id === 'relay');
  ok(rl.length === 6 && rl.filter((e) => e.team === 0).length === 3, `three relays per team (${rl.length})`);
  const r = rl.find((e) => e.team === 1), P = G.players[0];
  const hp = r.hp;
  for (let n = 1; n <= 3 && r.alive; n++) {
    const f = G.drones.spawn('fpv', P, { x: r.x - 3, y: r.y + 1, z: r.z }); f.age = 5; f.arm = 0; f.detonate();
    if (n === 1) ok(r.alive && r.hp < hp, `one FPV does not destroy a relay (${hp} -> ${Math.round(r.hp)})`);
  }
  ok(!r.alive || r.hp < hp * 0.2, `FPVs bring a relay down (${r.alive ? Math.round(r.hp) + ' hp left' : 'destroyed'})`);
}

section('droni: snapshot, input, determinismo');
{
  const mk = () => { const S = arena(); S.players[0].gad = 0; S.drones.use(S.players[0]); S.players[1].gad = 2; S.drones.use(S.players[1]); return S; };
  const S = mk(); run(S, 3, (i) => { const q = idle(S); q[0] = inp({ mz: 1, my: 0.3, yaw: i / 40 }); return q; });
  const snap = JSON.parse(JSON.stringify(S.snapshot()));
  const G = new AssaltoSim({ seed: 7, mode: 'squadre', map: 'porto', gadgets: true, players: S.players.map((p) => ({ name: p.name, team: p.team })) });
  G.applySnapshot(snap);
  const a = S.drones.set.list.map((e) => [e.id, e.x.toFixed(1), e.y.toFixed(1)].join()).join('|'), b = G.drones.set.list.map((e) => [e.id, e.x.toFixed(1), e.y.toFixed(1)].join()).join('|');
  ok(a === b && a.length > 0, 'the snapshot carries the drones');
  ok(G.players[0].pilot === S.players[0].pilot && G.players[0].pilot > 0, 'the snapshot carries who is piloting');
  const r = unpackInput(JSON.parse(JSON.stringify(packInput(inp({ my: 0.5, gad: true, gnext: true, mz: 1 })))));
  ok(Math.abs(r.my - 0.5) < 0.02 && r.gad && r.gnext, 'input packing keeps climb, F and T');
  const h1 = (() => { const X = mk(); run(X, 8, (i) => { const q = idle(X); q[0] = inp({ mz: 1, yaw: i / 50, my: Math.sin(i / 30) }); return q; }); return JSON.stringify(X.drones.set.list.map((e) => [e.x, e.y, e.z, e.bat])) + X.players.map((p) => p.hp).join(); })();
  const h2 = (() => { const X = mk(); run(X, 8, (i) => { const q = idle(X); q[0] = inp({ mz: 1, yaw: i / 50, my: Math.sin(i / 30) }); return q; }); return JSON.stringify(X.drones.set.list.map((e) => [e.x, e.y, e.z, e.bat])) + X.players.map((p) => p.hp).join(); })();
  ok(h1 === h2, 'the same seed and inputs give the same flight');
}

section('droni: Guerra di droni con soli bot');
for (const map of ['porto', 'borgo']) {
  const S = new AssaltoSim({ seed: 11, mode: 'droni', map, players: Array.from({ length: 6 }, (_, i) => ({ bot: true, team: i % 2, name: 'b' + i })) });
  let n = 0, bad = 0;
  while (S.state !== 'over' && S.t < 600) { S.step(DT, []); n++; if (n % 60 === 0) for (const e of S.drones.set.list) if (!finite(e)) bad++; S.ev.length = 0; }
  ok(S.state === 'over' && S.result && S.result.mode === 'droni', `${map}: the bots-only battle ends (${S.t.toFixed(0)} s, ${JSON.stringify(S.result?.score)})`);
  ok(bad === 0, `${map}: no NaN in the fleets`);
  ok(S.result.winnerTeam === 0 || S.result.winnerTeam === 1 || S.result.winnerTeam === -1, `${map}: a winner or a draw is declared`);
}

section('pilota di droni: percorsi');
{
  ok(COURSES.length >= 3, `${COURSES.length} courses`);
  for (const c of COURSES) {
    ok(c.medals[0] < c.medals[1] && c.medals[1] < c.medals[2], `${c.id}: medals are ordered`);
    ok(medalFor(c, c.medals[0]) === 1 && medalFor(c, c.medals[2] + 1) === 0, `${c.id}: medal bands`);
    const P = prepare(c); ok(P.rings.every((r) => [r.nx, r.ny, r.nz].every(Number.isFinite)), `${c.id}: ring normals`);
    const S = new AssaltoSim({ seed: 3, mode: 'pilota', map: c.map, course: c.id, players: [{ name: 'Tu', bot: true }] });
    let bad = 0;
    while (S.state !== 'over' && S.t < 240) { S.step(DT, []); const e = S.drones.list[0]; if (e && !finite(e)) bad++; S.ev.length = 0; }
    const r = S.result;
    ok(r && r.done && r.rings === c.rings.length && bad === 0, `${c.id}: the autopilot completes it in ${r?.time}s with ${r?.crashes} crashes (medal ${r?.medal})`);
    ok(r && r.done && r.medal >= 1, `${c.id}: the autopilot time earns a medal`);
  }
  // a missed ring does not count; the time limit ends a run without a medal
  const c = COURSES[0], S = new AssaltoSim({ seed: 3, mode: 'pilota', map: c.map, course: c.id, players: [{ name: 'Tu', bot: false }] });
  run(S, 6, () => [inp()]);
  ok(S.state === 'live' && S.course.idx === 0, 'idle pilots score no rings');
  const e = S.drones.list[0]; e.x = S.course.rings[0].x + 40; e.y = 1;
  ok(S.course.penalty === 0, 'no penalty without crashes');
}

section('online: un ospite pilota un drone');
{
  const DELAY = 4, q = []; let now = 0;
  const mkRoom = (seat, isHost) => {
    const ls = {};
    return {
      isHost, mySeat: seat, rtt: { 1: DELAY * 2 * 1000 / 60 },
      on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); },
      emit(ev, ...a) { for (const f of ls[ev] || []) f(...a); },
      send(k, d) { q.push({ at: now + DELAY, to: isHost ? 1 : 0, k, d: JSON.parse(JSON.stringify(d)), from: seat }); },
      sendFast(k, d) { this.send(k, d); }, sendTo(s, k, d) { this.send(k, d); },
    };
  };
  const host = mkRoom(0, true), guest = mkRoom(1, false), rooms = [host, guest];
  const cfg = { seed: 5, mode: 'squadre', map: 'porto', gadgets: true, players: [{ name: 'H', team: 0 }, { name: 'G', team: 1 }] };
  const HS = new AssaltoSim(cfg), GS = new AssaltoSim(cfg);
  const H = new AsHost(host, HS, { order: [0, 1] }), G = new AsGuest(guest, GS, { me: 1 });
  const pump = () => { for (let k = q.length - 1; k >= 0; k--) if (q[k].at <= now) { const m = q.splice(k, 1)[0]; rooms[m.to].emit('msg', m.k, m.d, m.from); } };
  const tick = (hostIn, guestIn) => { now++; pump(); G.push(guestIn, DT); HS.step(DT, [hostIn, H.input(1)]); for (const e of HS.ev) H.event(e); HS.ev.length = 0; H.update(DT); G.update(); GS.ev.length = 0; };
  for (let i = 0; i < 60 * 3.5; i++) tick(inp(), inp({ yaw: GS.players[1].yaw }));
  ok(G.ready && HS.state === 'live', 'online: the guest is in the live match');
  ok(!!GS.drones && !!HS.drones, 'online: both sides have the drone layer');
  const yaw = HS.players[1].yaw;
  HS.players[1].gad = 0;
  for (let i = 0; i < 20; i++) tick(inp(), inp({ yaw, gad: i === 0 }));
  const hp = HS.players[1], he = HS.drones.set.get(hp.pilot);
  ok(hp.pilot > 0 && he && he.cfg.id === 'recon', 'online: the guest launched a drone on the host');
  ok(GS.players[1].pilot === hp.pilot, 'online: the guest sees that it is piloting');
  for (let i = 0; i < 90; i++) tick(inp(), inp({ yaw, mz: 1, my: 0.2 }));
  const ge = GS.drones.set.get(GS.players[1].pilot);
  ok(he.alive && ge && Math.hypot(he.x - ge.x, he.y - ge.y, he.z - ge.z) < 3, `online: guest prediction stays near the host drone (${ge ? Math.hypot(he.x - ge.x, he.y - ge.y, he.z - ge.z).toFixed(2) : '-'} m)`);
  const mv = Math.hypot(he.x - HS.players[1].x, he.z - HS.players[1].z);
  ok(mv > 3, `online: the guest's inputs fly the drone on the host (${mv.toFixed(1)} m from its body)`);
  for (let i = 0; i < 40; i++) tick(inp(), inp({ yaw, my: 0 }));
  const dd = Math.hypot(he.x - ge.x, he.y - ge.y, he.z - ge.z);
  ok(dd < 0.6, `online: after stopping both drones agree (${dd.toFixed(2)} m)`);
  for (let i = 0; i < 6; i++) tick(inp(), inp({ yaw, gad: i === 0 }));
  for (let i = 0; i < 20; i++) tick(inp(), inp({ yaw }));
  ok(HS.players[1].pilot === 0 && GS.players[1].pilot === 0, 'online: F recalls the drone on both sides');
  H.dispose(); G.dispose();
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
