// Assalto Baso — node tests of the simulation, rules, bots and netcode (no browser).
//   node tools/assalto-test.mjs
// Movement and collision invariants (walls, step-up, stairs, crouch headroom, gravity), weapons (damage bands,
// headshots, falloff, armour, the shotgun, the knife from behind), grenades, the range, Bomba (plant, defuse,
// economy, half time), bots finish matches on every map, determinism, snapshot round-trip, input packing,
// a host and a guest over an in-memory room (guest movement reaches the host, a guest shot is registered
// with lag compensation, scores match), the daily spec and the store merge. Zombi: wave scaling and type mix,
// gates / wall weapons / perks / crate / barricade economy, down-revive-bleed rules, pathing and the specials,
// the boss, bots clearing waves without the horde stalling, determinism and snapshots.
import { AssaltoSim, DT, blankInput, dirOf, R, H_STAND, H_CROUCH } from '../src/assalto/sim.js';
import { WEAPONS, ECON, MAP_IDS, dailySpec, levelOf, matchXp, SHOP } from '../src/assalto/meta.js';
import { getMap } from '../src/assalto/maps.js';
import { MODE_DEFS } from '../src/assalto/modes/index.js';
import { AsHost, AsGuest, packInput, unpackInput } from '../src/assalto/online.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const run = (S, sec, inputs = []) => { for (let i = 0; i < Math.round(sec / DT); i++) S.step(DT, typeof inputs === 'function' ? inputs(i) : inputs); };
const drain = (S) => { const e = S.ev.slice(); S.ev.length = 0; return e; };

// a test yard: a floor, a wall, a low step, stairs to a platform and a low ceiling
const LAB = {
  id: 'lab', name: 'Lab', W: 40, D: 40, sky: ['#9cc', '#cde'], fog: ['#9cc', 30, 90], sun: [0.3, 1, 0.2], ground: 'concrete',
  boxes: [
    { a: [20, 0, 0], b: [20.5, 3, 40], m: 'concrete' },          // wall at x = 20
    { a: [10, 0, 10], b: [12, 0.4, 12], m: 'concrete' },         // a kerb (step-up)
    { a: [10, 0, 20], b: [12, 1.2, 22], m: 'concrete' },         // a crate (too high to step)
    { a: [4, 1.4, 28], b: [8, 1.6, 32], m: 'concrete' },         // a low ceiling
    ...Array.from({ length: 8 }, (_, k) => ({ a: [26 + k * 0.5, 0, 10], b: [26.5 + k * 0.5, 0.35 * (k + 1), 13], m: 'stairs' })),
  ],
  spawns: [[[5, 5, 0]], [[35, 35, 0]]], ffa: [[5, 5], [35, 35]], sites: {},
};
function lab(o = {}) {
  const S = new AssaltoSim({ seed: 3, mode: 'tutti', mapData: LAB, players: [{ name: 'A' }, { name: 'B' }], ...o });
  S.state = 'live'; S.liveAt = 0; S.timeLimit = 9999; S.target = 999;
  for (const p of S.players) p.inv = 0;
  drain(S);
  return S;
}
const put = (p, x, z, y = 0, yaw = 0) => { p.x = x; p.z = z; p.y = y; p.yaw = yaw; p.vx = p.vy = p.vz = 0; p.ground = true; p.inv = 0; };

section('movimento e collisioni');
{
  const S = lab(), p = S.players[0];
  put(p, 18, 5, 0, -Math.PI / 2); // facing +x (yaw -90°)
  run(S, 2, [inp({ mz: 1, yaw: -Math.PI / 2 })]);
  ok(p.x <= 20 - R + 1e-3 && p.x > 19, `the wall stops the player (x ${p.x.toFixed(3)})`);
  // kerb: step up while walking
  put(p, 8, 11, 0, -Math.PI / 2);
  let top = 0;
  run(S, 0.7, () => { top = Math.max(top, p.y); return [inp({ mz: 1, yaw: -Math.PI / 2 })]; });
  ok(p.x > 10.3 && Math.abs(top - 0.4) < 0.02, `steps up a 40 cm kerb (x ${p.x.toFixed(2)}, top ${top.toFixed(2)})`);
  // crate: too high to step, can be jumped onto
  put(p, 8, 21, 0, -Math.PI / 2);
  run(S, 1, [inp({ mz: 1, yaw: -Math.PI / 2 })]);
  ok(p.x < 10 - R + 0.01 && p.y < 0.01, `a 1.2 m crate blocks walking (x ${p.x.toFixed(2)})`);
  run(S, 0.8, (i) => [inp({ mz: 1, yaw: -Math.PI / 2, jump: i < 3 })]);
  ok(Math.abs(p.y - 1.2) < 0.03, `jumps onto the crate (y ${p.y.toFixed(2)})`);
  // stairs: walk up to 2.8 m
  put(p, 24, 11.5, 0, -Math.PI / 2);
  top = 0;
  run(S, 1.6, () => { top = Math.max(top, p.y); return [inp({ mz: 1, yaw: -Math.PI / 2 })]; });
  ok(top > 2.7, `climbs the stairs (top ${top.toFixed(2)})`);
  // gravity: falls back to the floor, lands
  put(p, 15, 15, 6); p.ground = false;
  run(S, 1.5, [inp()]);
  ok(p.y === 0 && p.ground, `falls and lands on the floor (y ${p.y})`);
  // crouch under the low ceiling, cannot stand up there
  put(p, 2, 30, 0, -Math.PI / 2);
  run(S, 0.3, [inp({ crouch: true, yaw: -Math.PI / 2 })]);
  run(S, 1.2, [inp({ crouch: true, mz: 1, yaw: -Math.PI / 2 })]);
  ok(p.x > 4.5 && p.x < 7.5, `walks crouched under a 1.4 m ceiling (x ${p.x.toFixed(2)})`);
  run(S, 0.5, [inp({ crouch: false, yaw: -Math.PI / 2 })]);
  ok(p.h < H_STAND - 0.3, `cannot stand up under the ceiling (h ${p.h.toFixed(2)})`);
  // speed: sprint faster than run, crouch slower
  const speed = (o) => { put(p, 5, 5, 0, Math.PI); run(S, 1.2, [inp({ mz: 1, yaw: Math.PI, ...o })]); return Math.hypot(p.vx, p.vz); };
  const vr = speed({}), vs = speed({ sprint: true }), vc = speed({ crouch: true });
  ok(vs > vr * 1.2 && vc < vr * 0.6, `sprint ${vs.toFixed(2)} > run ${vr.toFixed(2)} > crouch ${vc.toFixed(2)}`);
}

section('armi: danni, testa, distanza, corazza, pallettoni, lama');
{
  const shoot = (w, dist, o = {}) => {
    const S = lab(), a = S.players[0], b = S.players[1];
    put(a, 5, 30, 0, Math.PI); put(b, 5, 30 - dist); // a looks to -z? yaw PI looks to +z: place b at z larger
    put(b, 5, 30 + dist);
    a.guns[0] = { id: w, mag: 50, res: 0, r: 0 }; a.cur = 0; a.switchT = 0; b.armour = o.armour || 0;
    const ey = S.eye(a), ty = o.head ? b.y + b.h - 0.2 : b.y + 1.0;
    const pitch = Math.atan2(ty - ey, dist);
    let shots = 0;
    while (b.alive && shots < 40) { a.fireCd = 0; a.recP = a.recY = 0; a.bloom = 0; a.shotN = 0; S.fire(a, a.guns[0], WEAPONS[w]); shots++; void pitch; }
    return { shots, b };
  };
  // aim straight: put the pitch in p.pitch
  const shootAim = (w, dist, o = {}) => {
    const S = lab(), a = S.players[0], b = S.players[1];
    put(a, 5, 2, 0, Math.PI); put(b, 5, 2 + dist);
    a.guns[0] = { id: w, mag: 50, res: 0, r: 0 }; a.cur = 0; b.armour = o.armour || 0;
    a.ads = true; a.cr = 1; // crouched + ADS: tightest cone
    const ey = S.eye(a), ty = o.head ? b.y + b.h - 0.2 : b.y + 1.0;
    a.pitch = Math.atan2(ty - ey, dist);
    let shots = 0, dealt = 0;
    while (b.alive && shots < 40) { a.fireCd = 0; a.recP = a.recY = 0; a.bloom = 0; a.shotN = 0; const hp = b.hp; S.fire(a, a.guns[0], WEAPONS[w]); dealt += Math.max(0, hp - b.hp); shots++; }
    return { shots, b, ev: drain(S) };
  };
  void shoot;
  const g10 = shootAim('grifone', 10);
  ok(g10.shots === 4, `Grifone body at 10 m: 4 hits (${g10.shots})`);
  const gh = shootAim('grifone', 10, { head: true });
  ok(gh.shots === 1, `Grifone head at 10 m: 1 hit (${gh.shots})`);
  const v30 = shootAim('vespa', 30);
  ok(v30.shots >= 5, `Vespa body at 30 m (falloff): ${v30.shots} hits`);
  const a10 = shootAim('airone', 10);
  ok(a10.shots === 1, `Airone body at 10 m: 1 hit (${a10.shots})`);
  const ga = shootAim('grifone', 10, { armour: 100 });
  ok(ga.shots === 5, `Grifone vs armour at 10 m: 5 hits (${ga.shots})`);
  const t5 = shootAim('tuono', 5);
  ok(t5.shots === 1, `Tuono at 5 m: 1 shot (${t5.shots})`);
  const t30 = shootAim('tuono', 30);
  ok(t30.shots >= 3, `Tuono at 30 m: ${t30.shots} shots`);
  const ks = t5.ev.filter((e) => e.k === 'kill');
  ok(ks.length === 1 && ks[0].p === 0 && ks[0].v === 1, 'a kill event credits the shooter');
  // knife: 2 hits from the front, 1 from behind
  {
    const S = lab(), a = S.players[0], b = S.players[1];
    put(a, 5, 5, 0, Math.PI); put(b, 5, 6.2, 0, 0); // facing each other
    a.cur = 3; S.melee(a); ok(b.alive && b.hp < 100, `knife from the front hurts (${b.hp})`);
    S.melee(a); ok(!b.alive, 'two knife hits from the front');
    const S2 = lab(), c = S2.players[0], d = S2.players[1];
    put(c, 5, 5, 0, Math.PI); put(d, 5, 6.2, 0, Math.PI); // d looks away
    S2.melee(c); ok(!d.alive, 'one knife hit from behind');
  }
  // walls stop bullets
  {
    const S = lab(), a = S.players[0], b = S.players[1];
    put(a, 18, 5, 0, -Math.PI / 2); put(b, 23, 5);
    a.guns[0] = { id: 'airone', mag: 5, res: 0, r: 0 }; a.cur = 0; a.pitch = Math.atan2(1 - S.eye(a), 5); a.ads = true;
    S.fire(a, a.guns[0], WEAPONS.airone);
    ok(b.hp === 100, 'a wall stops the bullet');
  }
  // recoil climbs on full auto and comes back
  {
    const S = lab(), a = S.players[0];
    put(a, 5, 5, 0, Math.PI); a.guns[0] = { id: 'grifone', mag: 30, res: 90, r: 0 }; a.cur = 0; a.switchT = 0;
    run(S, 0.8, [inp({ fire: true, yaw: Math.PI })]);
    const up = a.recP;
    run(S, 1.2, [inp({ yaw: Math.PI })]);
    ok(up > 0.05 && a.recP < up * 0.2, `recoil climbs (${up.toFixed(3)}) and recovers (${a.recP.toFixed(3)})`);
    ok(a.guns[0].mag < 30 && a.shots >= 6, `full auto fires (${a.shots} shots)`);
    // reload
    run(S, 0.1, [inp({ reload: true, yaw: Math.PI })]); run(S, 3, [inp({ yaw: Math.PI })]);
    ok(a.guns[0].mag === 30 && a.guns[0].res < 90, `reload fills the magazine (${a.guns[0].mag}/${a.guns[0].res})`);
  }
}

section('granate e fumo');
{
  const S = lab(), a = S.players[0], b = S.players[1];
  put(a, 5, 5, 0, Math.PI); put(b, 5, 12); a.frags = 1; a.pitch = 0.1;
  S.throwNade(a, 'frag');
  run(S, 2.5, [inp({ yaw: Math.PI, pitch: 0.1 })]);
  const ev = drain(S);
  ok(ev.some((e) => e.k === 'boom'), 'the grenade explodes after its fuse');
  const bm = ev.find((e) => e.k === 'boom');
  put(b, bm.x + 2, bm.z); S.explode(bm.x, bm.y, bm.z, 100, 6.5, a, 'frag');
  ok(b.hp < 70, `the blast hurts a player 2 m away (${b.hp.toFixed(0)})`);
  const S2 = lab(), c = S2.players[0], d = S2.players[1];
  put(c, 5, 5, 0, Math.PI); put(d, 5, 15); c.smokes = 1;
  ok(S2.sees(c, d), 'sight before the smoke');
  c.pitch = -0.05; S2.throwNade(c, 'smoke');
  run(S2, 4, [inp({ yaw: Math.PI })]);
  ok(S2.smokes.length === 1 && !S2.sees(c, d), 'the smoke blocks the sight');
}

section('poligono');
{
  const S = new AssaltoSim({ seed: 2, mode: 'allenamento', map: 'poligono', players: [{ name: 'Tu' }], primary: 'grifone' });
  run(S, 3.5);
  const p = S.players[0];
  let hits = 0;
  for (let k = 0; k < 400 && S.state === 'live'; k++) {
    const T = S.range.targets.find((t) => t.life > 0 && t.up > 0.95);
    const yaw = T ? Math.atan2(-(T.x - p.x), -(T.z - p.z)) : p.yaw, pitch = T ? Math.atan2(1.0 - S.eye(p), Math.hypot(T.x - p.x, T.z - p.z)) : 0;
    run(S, 0.1, [inp({ yaw, pitch, fire: !!T && k % 3 === 0, ads: true, crouch: true })]);
    hits = S.range.hits;
  }
  ok(hits >= 10, `the range: an aimbot hits ${hits} targets in 40 s`);
  run(S, 25, [inp()]);
  ok(S.state === 'over', 'the drill ends after 60 s');
  const r = S.result; ok(r.score > 0 && r.acc > 0 && r.acc <= 1 && r.react > 0, `range result ${JSON.stringify({ s: r.score, a: +r.acc.toFixed(2), r: +r.react.toFixed(2) })}`);
}

section('Bomba: piazzare, disinnescare, economia, cambio campo');
{
  const pl = [{ name: 'A', team: 0 }, { name: 'B', team: 1 }];
  const S = new AssaltoSim({ seed: 9, mode: 'bomba', map: 'porto', players: pl, target: 3 });
  const a = S.players[0], d = S.players[1];
  ok(S.state === 'buy' && a.credits === ECON.start, `buy phase, ${a.credits} credits`);
  ok(a.bomb, 'the only attacker carries the device');
  // buy armour + a frag
  run(S, 0.1, [inp({ buy: 'armour' }), inp()]); run(S, 0.1, [inp({ buy: 'frag' }), inp()]);
  ok(a.armour === 100 && a.frags === 1 && a.credits === ECON.start - 650 - 300 + 0 || a.credits === ECON.start - 650, `buys armour (${a.armour}) credits ${a.credits}`);
  run(S, 0.1, [inp({ buy: 'airone' }), inp()]);
  ok(a.guns[0]?.id !== 'airone', 'cannot buy what is too expensive');
  run(S, 12.5);
  ok(S.state === 'live', 'the round goes live after the buy time');
  // plant on site A
  const A = S.map.sites.A;
  put(a, (A.x0 + A.x1) / 2, (A.z0 + A.z1) / 2, A.y); put(d, 5, 40);
  run(S, 3.3, [inp({ use: true }), inp()]);
  ok(S.bomb.state === 'planted' && S.state === 'planted', `planted (${S.bomb.state})`);
  ok(a.credits >= ECON.start - 950 + ECON.plant - 1, 'plant bonus');
  // defuse
  put(d, S.bomb.x + 0.5, S.bomb.z, S.bomb.y); put(a, 5, 5);
  run(S, 6.4, [inp(), inp({ use: true })]);
  ok(S.bomb.state === 'defused' && S.score[1] === 1, `defused, defenders win (${S.score})`);
  const cd = d.credits;
  ok(cd >= ECON.start + ECON.win, `the winners get the round bonus (${cd})`);
  // next round, then the bomb explodes in round 2
  run(S, 5.2); ok(S.round === 2 && S.state === 'buy', `round 2 (${S.round} ${S.state})`);
  // half time at round target (half = target - 1 = 2): round 3 swaps sides
  run(S, 12.5);
  put(a, (A.x0 + A.x1) / 2, (A.z0 + A.z1) / 2, A.y); put(d, 5, 40);
  run(S, 3.3, [inp({ use: true }), inp()]);
  run(S, 41, [inp(), inp()]);
  ok(S.score[0] === 1 || !d.alive, `the device explodes and the attackers win (${S.score})`);
  run(S, 5.2);
  ok(S.round === 3 && S.atk === 1 && a.credits === ECON.start, `half time: sides swap, money reset (atk ${S.atk}, ${a.credits})`);
}

section('i bot piazzano l’ordigno, e le basi non si vedono tra loro');
for (const map of MAP_IDS) {
  // several matches: a single one can go by without a plant (rounds won by elimination)
  let plants = 0, rounds = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const S = new AssaltoSim({ seed, mode: 'bomba', map, players: Array.from({ length: 8 }, (_, i) => ({ bot: true, team: i % 2 })), diff: 'veterano', target: 3 });
    for (let k = 0; S.state !== 'over' && k < 60 * 60 * 9; k++) { S.step(DT, []); S.ev.length = 0; }
    plants += S.players.reduce((n, p) => n + p.plants, 0); rounds += S.round;
    if (seed === 1) {
      const [A, B] = S.map.spawns, seen = A.flatMap((a) => B.filter((b) => S.world.clear(a[0], 1.6, a[1], b[0], 1.6, b[1], 3)));
      ok(!seen.length, `${map}: no sight line between the two bases (${seen.length})`);
    }
  }
  ok(plants >= 3, `bots plant on ${map} (${plants} in ${rounds} rounds)`);
}

section('cambio d’arma nel deathmatch');
{
  const S = new AssaltoSim({ seed: 5, mode: 'squadre', map: 'porto', players: [{ name: 'A', primary: 'grifone' }, { name: 'B' }] }), p = S.players[0];
  run(S, 0.1, [inp({ buy: 'tuono' })]); ok(p.guns[0].id === 'tuono', `at once during the countdown (${p.guns[0].id})`);
  run(S, 5, [inp()]); p.inv = 0;
  run(S, 0.1, [inp({ buy: 'airone' })]); ok(p.guns[0].id === 'tuono' && p.want === 'airone', 'in play it waits for the next return');
  run(S, 0.1, [inp({ buy: 'lama' })]); ok(p.want === 'airone', 'only main weapons');
  S.damage(p, 999, S.players[1], 'grifone'); run(S, 0.1, [inp({ buy: 'zanzara' })]); run(S, 3.5, [inp()]);
  ok(p.alive && p.guns[0].id === 'zanzara', `chosen while out, in hand on return (${p.guns[0]?.id})`);
}

section('i bot finiscono le partite su tutte le mappe');
for (const map of MAP_IDS) {
  for (const mode of ['squadre', 'bomba', 'tutti']) {
    const n = 8, players = Array.from({ length: n }, (_, i) => ({ bot: true, team: i % 2 }));
    const S = new AssaltoSim({ seed: 11 + map.length, mode, map, players, diff: 'veterano', target: mode === 'bomba' ? 3 : mode === 'tutti' ? 8 : 15 });
    const t0 = Date.now();
    let k = 0; while (S.state !== 'over' && k < 60 * 60 * 9) { S.step(DT, []); S.ev.length = 0; k++; }
    const kills = S.players.reduce((s, p) => s + p.kills, 0);
    ok(S.state === 'over', `${mode} on ${map} ends (${(k / 60).toFixed(0)} s, ${kills} kills, ${Date.now() - t0} ms, score ${S.score})`);
    // nobody inside walls at the end
    const stuck = S.players.filter((p) => p.alive && S.world.overlaps(p.x - R + 0.02, p.y + 0.05, p.z - R + 0.02, p.x + R - 0.02, p.y + p.h - 0.05, p.z + R - 0.02, 1) >= 0);
    ok(stuck.length === 0, `no player inside a wall on ${map} ${mode} ${stuck.map((p) => [p.x.toFixed(2), p.y.toFixed(2), p.z.toFixed(2), p.h.toFixed(2)])}`);
  }
}

section('determinismo, snapshot, input');
{
  const mk = () => new AssaltoSim({ seed: 77, mode: 'squadre', map: 'borgo', players: Array.from({ length: 6 }, (_, i) => ({ bot: i > 0, team: i % 2 })) });
  const A = mk(), B = mk();
  const f = (i) => [inp({ mz: Math.sin(i * 0.01), mx: Math.cos(i * 0.02), yaw: i * 0.003, fire: i % 40 < 6 })];
  for (let i = 0; i < 1800; i++) { A.step(DT, f(i)); B.step(DT, f(i)); A.ev.length = B.ev.length = 0; }
  ok(A.hash() === B.hash(), 'same seed and inputs: same state after 30 s');
  const s = JSON.parse(JSON.stringify(A.snapshot()));
  const M = mk(); M.mirror = true; M.applySnapshot(s);
  const err = Math.max(...A.players.map((p, i) => Math.hypot(p.x - M.players[i].x, p.y - M.players[i].y, p.z - M.players[i].z)));
  ok(err < 2e-3 && M.score.join() === A.score.join() && M.players.every((q, i) => q.alive === A.players[i].alive && q.kills === A.players[i].kills), `snapshot round-trip (max error ${err.toExponential(1)})`);
  ok(JSON.stringify(s).length < 3000, `snapshot of 6 players is small (${JSON.stringify(s).length} bytes)`);
  const r = inp({ mx: -0.5, mz: 1, yaw: 2.5, pitch: -0.3, fire: true, jump: true, use: true, slot: 3, next: -1, buy: 'armour' });
  const u = unpackInput(JSON.parse(JSON.stringify(packInput(r))));
  ok(u.mx === -0.5 && u.mz === 1 && Math.abs(u.yaw - 2.5) < 1e-3 && Math.abs(u.pitch + 0.3) < 1e-3 && u.fire && u.jump && u.use && !u.ads && u.slot === 3 && u.next === -1 && u.buy === 'armour', 'input pack / unpack');
  const bad = unpackInput(['x', null, 1e9, 99, 'z', 17, 5, {}]);
  ok(Math.abs(bad.pitch) <= 1.5 && bad.slot === -1 && bad.buy === '' && bad.mx === 0, 'malformed input is clamped');
}

section('online: host e ospite su una stanza in memoria');
{
  // an in-memory pair of rooms with a fixed one-way delay in ticks
  const DELAY = 4, q = [];
  let now = 0;
  const mkRoom = (seat, isHost) => {
    const ls = {};
    return {
      isHost, mySeat: seat, rtt: { 1: DELAY * 2 * 1000 / 60 },
      on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); },
      emit(ev, ...a) { for (const f of ls[ev] || []) f(...a); },
      send(k, d) { q.push({ at: now + DELAY, to: isHost ? 1 : 0, k, d: JSON.parse(JSON.stringify(d)), from: seat }); },
      sendFast(k, d) { this.send(k, d); },
      sendTo(s, k, d) { this.send(k, d); },
    };
  };
  const host = mkRoom(0, true), guest = mkRoom(1, false), rooms = [host, guest];
  const cfg = { seed: 5, mode: 'squadre', map: 'porto', players: [{ name: 'H', team: 0 }, { name: 'G', team: 1 }] };
  const HS = new AssaltoSim(cfg), GS = new AssaltoSim(cfg);
  const H = new AsHost(host, HS, { order: [0, 1] }), G = new AsGuest(guest, GS, { me: 1 });
  const pump = () => { for (let k = q.length - 1; k >= 0; k--) if (q[k].at <= now) { const m = q.splice(k, 1)[0]; rooms[m.to].emit('msg', m.k, m.d, m.from); } };
  const tick = (hostIn, guestIn) => {
    now++; pump();
    G.push(guestIn, DT);
    const inputs = [hostIn, H.input(1)];
    HS.step(DT, inputs); for (const e of HS.ev) H.event(e); HS.ev.length = 0;
    H.update(DT); G.update(); GS.ev.length = 0;
  };
  for (let i = 0; i < 60 * 3.5; i++) tick(inp(), inp({ yaw: GS.players[1].yaw }));
  ok(G.ready && HS.state === 'live', `the guest gets snapshots, the match is live (${HS.state})`);
  const g0 = { x: HS.players[1].x, z: HS.players[1].z }, yaw = HS.players[1].yaw;
  for (let i = 0; i < 60; i++) tick(inp(), inp({ mz: 1, yaw }));
  for (let i = 0; i < 20; i++) tick(inp(), inp({ yaw }));
  const moved = Math.hypot(HS.players[1].x - g0.x, HS.players[1].z - g0.z);
  ok(moved > 2.5, `guest movement reaches the host (${moved.toFixed(2)} m)`);
  const pe = Math.hypot(HS.players[1].x - GS.players[1].x, HS.players[1].z - GS.players[1].z);
  ok(pe < 0.15, `the guest's prediction matches the host after stopping (${pe.toFixed(3)} m)`);
  // the guest shoots the host standing in front of it (on the host, with lag compensation)
  const a = HS.players[1], b = HS.players[0];
  b.x = a.x; b.z = a.z - 8; b.y = a.y; b.inv = 0; b.vx = b.vz = 0; HS.record(b);
  for (let i = 0; i < 30; i++) { b.x = a.x; b.z = a.z - 8; tick(inp({ yaw: 0 }), inp({ yaw: 0, pitch: Math.atan2(1.0 - 1.62, 8) * 0.5 })); }
  GS.players[1].guns[0] = { ...HS.players[1].guns[0] };
  const hp0 = b.hp, k0 = a.kills;
  for (let i = 0; i < 40; i++) { b.x = a.x; b.z = a.z - 8; tick(inp({ yaw: 0 }), inp({ yaw: 0, pitch: -0.07, fire: i % 6 < 3, ads: true, crouch: true })); }
  ok(b.hp < hp0 || a.kills > k0, `the host registers the guest's hits (hp ${hp0} -> ${b.hp.toFixed(0)}, kills ${a.kills})`);
  for (let i = 0; i < 20; i++) tick(inp(), inp());
  ok(GS.score.join() === HS.score.join() && GS.players[1].kills === HS.players[1].kills, `scores match on both sides (${HS.score} / ${GS.score})`);
  // the guest leaves: a bot takes the seat, and comes back
  host.emit('left', 1);
  ok(HS.players[1].bot && HS.players[1].brain, 'a disconnected guest is played by a bot');
  for (let i = 0; i < 30; i++) tick(inp(), inp({ mz: 1 }));
  ok(!HS.players[1].bot, 'the seat goes back to the guest when its inputs return');
  H.dispose(); G.dispose();
}

section('Zombi: ondate, economia, rianimazione, IA, rete');
{
  const Zm = await import('../src/assalto/modes/zombi.js');
  const { waveCount, waveHp, isBossWave, typeFor, ZCFG, PERKS, maxAlive } = Zm;
  const { dailyZombi, ZTWISTS } = await import('../src/assalto/meta.js');
  // wave scaling
  let mono = true; for (let w = 1; w < 40; w++) if (waveCount(w + 1) <= waveCount(w) || waveHp(w + 1) <= waveHp(w)) mono = false;
  ok(mono, 'zombie count and health grow every wave');
  ok(waveCount(1) >= 8 && waveCount(1) <= 12 && waveCount(10) > 3 * waveCount(1), `wave sizes (${waveCount(1)}, ${waveCount(5)}, ${waveCount(10)})`);
  ok(waveCount(5, 4) > waveCount(5, 1) * 2 && maxAlive(4) > maxAlive(1), 'co-op waves are bigger');
  ok(isBossWave(10) && isBossWave(20) && !isBossWave(9) && !isBossWave(0), 'the boss every 10 waves');
  const mix = (w, tw) => { const c = {}; for (let i = 0; i < 1000; i++) { const t = typeFor(i / 1000, w, tw); c[t] = (c[t] || 0) + 1; } return c; };
  ok(Object.keys(mix(1)).join() === 'normale', 'wave 1: only walkers');
  const m12 = mix(12); ok(m12.corridore > 100 && m12.corazzato > 50 && m12.esplosivo > 30 && m12.normale > 300, `wave 12 mixes the types ${JSON.stringify(m12)}`);
  ok(mix(1, 'corsa').corridore >= 400, 'daily twist "corsa": runners from wave 1');
  const dz = dailyZombi(new Date(2026, 4, 3)); ok(dz.key === '2026-05-03' && ZTWISTS.includes(dz.twist) && dailyZombi(new Date(2026, 4, 3)).seed === dz.seed, 'the zombie daily is fixed for the day');

  // a quiet park: no waves unless asked
  const park = (players = [{ name: 'A' }], o = {}) => { const S = new AssaltoSim({ seed: 9, mode: 'zombi', map: 'lunapark', players, ...o }); S.zb.stateT = 1e9; for (const p of S.players) p.inv = 0; drain(S); return S; };
  const hold = (S, sec, rec) => run(S, sec, () => [inp(rec)]);
  {
    const S = park(), p = S.players[0], Z = S.map.zombi;
    ok(S.zb && S.zb.areas[0] === 1 && S.zb.areas[1] === 0 && p.pts === ZCFG.startPts && p.guns[1].id === 'vespa' && !p.guns[0], 'start: Ingresso open, 500 points, the Vespa 9');
    // a gate: not enough points, then enough
    const door = Z.doors.find((d) => d.id === 'giostre');
    put(p, 23.4, 44, 0, Math.PI / 2); p.pts = 100;
    hold(S, 0.1, { use: true, yaw: Math.PI / 2 }); hold(S, 0.1, { yaw: Math.PI / 2 });
    ok(!S.zb.open.giostre && p.pts === 100 && drain(S).some((e) => e.k === 'z' && e.t === 'deny'), 'a gate stays shut without the points');
    p.pts = 2000; hold(S, 0.1, { use: true, yaw: Math.PI / 2 }); hold(S, 0.1, { yaw: Math.PI / 2 });
    ok(S.zb.open.giostre && S.zb.areas[door.area] === 1 && p.pts === 2000 - door.cost && S.world.doors.giostre.every((i) => !S.world.on[i]), 'a gate opens: points spent, area and its windows active');
    // walk through the gate (west)
    put(p, 23.4, 44, 0, Math.PI / 2); hold(S, 1.5, { mz: 1, yaw: Math.PI / 2 });
    ok(p.x < 21.5, `the gate can be walked through (x ${p.x.toFixed(2)})`);
    // wall weapon: buy, then ammo at half price
    const wb = Z.wallbuys.find((b) => b.w === 'zanzara');
    put(p, wb.x, wb.z); p.pts = 5000; drain(S);
    hold(S, 0.1, { use: true }); hold(S, 0.6, {});
    ok(p.guns[0]?.id === 'zanzara' && p.pts === 5000 - wb.cost && p.cur === 0, 'a wall weapon is bought into the main slot');
    p.guns[0].res = 0; p.guns[0].mag = 3;
    hold(S, 0.1, { use: true }); hold(S, 0.1, {});
    ok(p.guns[0].res === WEAPONS.zanzara.reserve && p.guns[0].mag === WEAPONS.zanzara.mag && p.pts === 5000 - wb.cost - Math.round(wb.cost / 2), 'the same wall weapon again: ammo at half price');
    // perks
    const pk = Z.perks.find((x) => x.id === 'mano'), pe = Z.perks.find((x) => x.id === 'pelle');
    put(p, pk.x, pk.z); p.pts = 9000;
    hold(S, 0.1, { use: true }); hold(S, 0.1, {}); hold(S, 0.1, { use: true }); hold(S, 0.1, {});
    ok(p.perks.join() === 'mano' && p.pts === 9000 - PERKS.mano.cost, 'a perk is bought once');
    S.zb.areas[1] = 1; put(p, pe.x, pe.z); hold(S, 0.1, { use: true }); hold(S, 0.1, {});
    ok(p.perks.includes('pelle') && p.maxHp === 200, 'Pelle Dura: 200 health');
    // the mystery crate
    const cr = Z.crates[S.zb.crate.at]; S.zb.crate.moveAt = 99;
    put(p, cr.x, cr.z + 1.2); p.pts = 3000; drain(S);
    hold(S, 0.1, { use: true }); hold(S, 0.1, {});
    ok(S.zb.crate.st === 'roll' && p.pts === 3000 - ZCFG.crate, 'the crate rolls');
    hold(S, 3.2, {});
    const w = S.zb.crate.w;
    ok(S.zb.crate.st === 'ready' && w && w !== 'zanzara', `the crate offers a weapon (${w})`);
    hold(S, 0.1, { use: true }); hold(S, 0.6, {});
    ok(p.guns[WEAPONS[w].slot === 1 ? 1 : 0]?.id === w && S.zb.crate.st === 'idle', 'the crate weapon is taken');
    // the crate moves after its uses and gives the points back
    S.zb.crate.moveAt = 1; S.zb.crate.uses = 0; const at0 = S.zb.crate.at; p.pts = 3000;
    hold(S, 0.1, { use: true }); hold(S, 0.1, {});
    ok(S.zb.crate.at !== at0 && p.pts === 3000, 'the crate moves to another open area and refunds');
    // barricades: a zombie tears planks off, a player repairs them for points
    const win = Z.windows.find((x) => x.id === 0), P = Zm.winPts(win);
    S.zb.planks[0] = 2; put(p, P.ix, P.iz); p.pts = 0;
    hold(S, ZCFG.repairT * 2 + 0.1, { use: true });
    ok(S.zb.planks[0] === 4 && p.pts === 2 * ZCFG.repairPts, `repairing a barricade (${S.zb.planks[0]} planks, ${p.pts} points)`);
  }
  // points per hit and per kill, zombies crumble
  {
    const S = park(), p = S.players[0];
    put(p, 32, 50, 0, 0); S.zb.wave = 1;
    S.zb.Z.push({ id: 99, type: 'normale', x: 32, y: 0, z: 44, yaw: 0, vx: 0, vz: 0, hp: 200, max: 200, h: 1.75, w: 0.3, spd: 0, ph: 'chase', t: 9, win: 0, atk: 0, cd: 9, tear: 0, node: -1, nodeT: 0, stuck: 0, lx: 32, lz: 44, chk: 0, fuse: 0, slam: 9, slamT: 0, alive: true, zombie: true, spotted: 1 });
    S.zb.left = 1;
    const pitch = Math.atan2(1.0 - 1.62, 6);
    hold(S, 0.5, { pitch }); hold(S, 0.05, { pitch, fire: true }); hold(S, 0.3, { pitch });
    ok(p.pts === ZCFG.startPts + ZCFG.hitPts, `points for a hit (${p.pts})`);
    for (let i = 0; i < 20 && S.zb.Z.length; i++) { hold(S, 0.05, { pitch, fire: true }); hold(S, 0.25, { pitch }); }
    const ev = drain(S);
    ok(!S.zb.Z.length && S.zb.kills === 1 && p.zk === 1 && ev.some((e) => e.k === 'z' && e.t === 'die'), 'the zombie crumbles to dust');
    ok(p.pts >= ZCFG.startPts + ZCFG.killPts, `points for the kill (${p.pts})`);
  }
  // down and revive
  {
    const S = park([{ name: 'A' }, { name: 'B' }]), a = S.players[0], b = S.players[1];
    put(a, 30, 50); put(b, 31, 50);
    S.damage(b, 500, null, 'zombi');
    ok(b.down && !b.alive && b.downT === ZCFG.bleed, 'at 0 health with a teammate up: down, not out');
    run(S, 1, () => [inp({ use: true }), inp()]);
    ok(b.down && a.useT > 0.2, 'reviving takes time');
    run(S, ZCFG.revive, () => [inp({ use: true }), inp()]);
    ok(b.alive && !b.down && b.hp >= 50 && b.hp < 80 && S.zb.revives === 1 && a.revives === 1, 'revived after holding E');
    // Mano Amica halves it
    S.damage(b, 500, null, 'zombi'); a.perks = ['mano'];
    run(S, ZCFG.revive / 2 + 0.2, () => [inp({ use: true }), inp()]);
    ok(b.alive, 'Mano Amica: revive in half the time');
    // bleeding out
    S.damage(b, 500, null, 'zombi'); put(a, 40, 50);
    run(S, ZCFG.bleed - 1, () => [inp(), inp()]);
    ok(b.down, 'still down before the bleed-out');
    run(S, 1.5, () => [inp(), inp()]);
    ok(!b.down && !b.alive && S.state === 'live', 'bled out: out until the next wave');
    S.zb.stateT = 0.01; run(S, 0.1, () => [inp(), inp()]);
    ok(b.alive && S.zb.wave === 1, 'back at the start of the next wave');
    // nobody standing: the end
    a.inv = b.inv = 0; S.damage(b, 500, null, 'zombi'); S.damage(a, 500, null, 'zombi');
    run(S, 0.1, () => [inp(), inp()]);
    ok(S.state === 'over' && S.result.mode === 'zombi' && S.result.wave === 1, 'the game ends when nobody is standing');
    const solo = park(); solo.damage(solo.players[0], 500, null, 'zombi'); run(solo, 0.1);
    ok(!solo.players[0].down && solo.state === 'over', 'solo: no one can revive, the run ends');
  }
  // zombies path to the player and attack; the special ones
  {
    const S = park(), p = S.players[0];
    S.zb.areas = [1, 1, 1, 1]; for (const d of S.map.zombi.doors) { S.zb.open[d.id] = true; S.world.setDoor(d.id, true); }
    put(p, 32, 50); S.zb.wave = 3; S.zb.left = 1;
    S.zb.Z.push({ id: 5, type: 'normale', x: 24, y: 0, z: 10, yaw: 0, vx: 0, vz: 0, hp: 9999, max: 9999, h: 1.75, w: 0.3, spd: 2.5, ph: 'chase', t: 0, win: 0, atk: 0, cd: 0, tear: 0, node: -1, nodeT: 0, stuck: 0, lx: 24, lz: 10, chk: 0, fuse: 0, slam: 9, slamT: 0, alive: true, zombie: true, spotted: 1 });
    let reached = -1; const z = S.zb.Z[0];
    for (let i = 0; i < 60 * 60 && reached < 0; i++) { p.hp = 100; S.step(DT, [inp()]); if (Math.hypot(z.x - p.x, z.z - p.z) < 1.5) reached = i / 60; }
    drain(S);
    ok(reached > 0 && reached < 45, `a zombie paths across the park to the player (${reached.toFixed(1)} s)`);
    let hurt = false; for (let i = 0; i < 120; i++) { S.step(DT, [inp()]); if (drain(S).some((e) => e.k === 'hit' && e.v === 0)) hurt = true; }
    ok(hurt, 'it attacks');
    // closed gates hold them in their area
    const S2 = park(), q = S2.players[0]; put(q, 32, 50); S2.zb.left = 1;
    S2.zb.Z.push({ ...z, id: 6, x: 24, z: 10, y: 0, node: -1, ph: 'chase', stuck: 0, lx: 24, lz: 10, chk: 0 });
    run(S2, 12, () => [inp()]);
    const zz = S2.zb.Z[0]; ok(!(zz.x > 22.5 && zz.x < 42 && zz.z > 34.5 && zz.z < 55), `a closed gate keeps the horde out of the Ingresso (${zz.x.toFixed(1)}, ${zz.z.toFixed(1)}, ${zz.ph})`);
    // esplosivo: pops next to a player and pushes
    const S3 = park(), r = S3.players[0]; put(r, 32, 50); S3.zb.left = 1;
    S3.zb.Z.push({ ...z, id: 7, type: 'esplosivo', x: 32, y: 0, z: 48.6, hp: 50, max: 50, w: 0.32, node: -1, ph: 'chase', atk: 0, cd: 0, fuse: 0 });
    let boom = false; for (let i = 0; i < 90; i++) { S3.step(DT, [inp()]); if (S3.ev.some((e) => e.k === 'boom')) { boom = true; break; } S3.ev.length = 0; }
    ok(boom && r.vz > 2 && r.hp < 100 && !S3.zb.Z.length, `an esplosivo pops and pushes (vz ${r.vz.toFixed(1)}, hp ${r.hp.toFixed(0)})`);
  }
  // the boss on wave 10
  {
    const S = park([{ name: 'A', bot: true }, { name: 'B', bot: true }]);
    S.zb.wave = 9; S.zb.stateT = 0.01;
    let boss = null; for (let i = 0; i < 60 * 30 && !boss; i++) { S.step(DT, []); S.ev.length = 0; for (const p of S.players) p.hp = 100; boss = S.zb.Z.find((z) => z.type === 'boss'); }
    ok(S.zb.wave === 10 && boss && boss.max >= 2400, `wave 10 brings il Domatore (${boss?.max} hp)`);
  }
  // the AI never stalls: bots clear waves on their own (health topped up)
  {
    const S = new AssaltoSim({ seed: 4, mode: 'zombi', map: 'lunapark', players: [0, 1, 2].map((i) => ({ bot: true, name: 'B' + i })) });
    let maxStuck = 0, chaseIdle = 0;
    for (let i = 0; i < 60 * 240 && S.zb.wave < 4; i++) {
      S.step(DT, []); S.ev.length = 0;
      for (const p of S.players) { p.hp = Math.max(p.hp, 80); if (p.down) { p.down = false; p.alive = true; p.hp = 100; } }
      for (const z of S.zb.Z) maxStuck = Math.max(maxStuck, z.stuck);
      if (S.zb.state === 'ondata' && S.zb.Z.length && S.zb.Z.every((z) => z.ph === 'chase' && Math.hypot(z.vx, z.vz) < 0.05 && z.atk <= 0)) chaseIdle++; else chaseIdle = 0;
      if (chaseIdle > 600) break;
    }
    ok(S.zb.wave >= 4, `bots clear waves 1-3 by themselves (wave ${S.zb.wave}, ${S.zb.kills} kills)`);
    ok(chaseIdle <= 600 && maxStuck < 8, `the horde never freezes (stuck ${maxStuck})`);
  }
  // determinism and snapshots
  {
    const mk = () => new AssaltoSim({ seed: 12, mode: 'zombi', map: 'lunapark', players: [{ bot: true }, { bot: true }] });
    const A = mk(), B = mk(); run(A, 40); run(B, 40);
    ok(A.hash() === B.hash() && A.zb.kills === B.zb.kills && A.zb.Z.length === B.zb.Z.length, 'the zombie mode is deterministic');
    const G = new AssaltoSim({ seed: 12, mode: 'zombi', map: 'lunapark', players: [{ bot: true }, { bot: true }] }); G.mirror = true;
    A.zb.open.giostre = true; A.world.setDoor('giostre', true);
    G.applySnapshot(JSON.parse(JSON.stringify(A.snapshot())));
    ok(G.zb.Z.length === A.zb.Z.length && G.zb.Z.every((z, i) => Math.abs(z.x - A.zb.Z[i].x) < 0.01 && z.type === A.zb.Z[i].type) && G.zb.wave === A.zb.wave && G.zb.open.giostre && !G.world.on[G.world.doors.giostre[0]], 'snapshots carry the horde, waves and gates');
    ok(JSON.stringify(A.snapshot()).length < 6000, `zombie snapshot size (${JSON.stringify(A.snapshot()).length} B)`);
  }
}

section('estensioni: entità/veicoli, terreno, mappe registrate');
{
  const { Vehicle, Entities, registerVehicle } = await import('../src/assalto/vehicles/base.js');
  const { makeTerrain, registerMap } = await import('../src/assalto/maps.js');
  class Carretto extends Vehicle { static kind = 'carretto'; static size = [1, 1.4, 1.8]; step(dt) { this.yaw += this.steer * dt; this.x -= Math.sin(this.yaw) * this.throttle * 8 * dt; this.z -= Math.cos(this.yaw) * this.throttle * 8 * dt; } }
  registerVehicle(Carretto);
  const mk = () => { const S = new AssaltoSim({ seed: 3, mode: 'allenamento', map: 'poligono', players: [{ name: 'Tu' }] }); S.ents = new Entities(S); return S; };
  const S = mk(), p = S.players[0];
  const car = S.ents.add(new Carretto(S, { x: p.x + 1.5, y: p.y, z: p.z }));
  ok(S.ents.use(p) && p.ride?.ent === car.id && car.seats[0] === 0, 'E enters the free seat');
  const inp = { ...blankInput(), mz: 1, yaw: p.yaw };
  for (let i = 0; i < 60; i++) { S.step(DT, [inp]); S.ents.step(DT); }
  ok(car.throttle === 1 && Math.hypot(p.x - car.seatPos(0).x, p.z - car.seatPos(0).z) < 1e-6, 'the driver input moves the vehicle and carries the seat');
  const cam = car.camera(0, 0, 0); ok(Number.isFinite(cam.x) && cam.y > car.y, 'third-person camera hook');
  const H = S.hittables[S.hittables.length - 1], r = H.ray(car.x, car.y + 0.7, car.z + 10, 0, 0, -1, 50);
  ok(r && Math.abs(r.t - (10 - 1.8)) < 1e-6, 'shots hit the vehicle through S.hittables');
  H.damage(r.id, 1e4, p, 'test'); ok(!car.alive && S.ev.some((e) => e.k === 'ent' && e.what === 'destroyed'), 'a vehicle can be destroyed');
  const G = mk(); G.ents.unpack(S.ents.pack()); const c2 = G.ents.get(car.id);
  ok(c2 instanceof Carretto && c2.x === Math.round(car.x * 1000) / 1000 && !c2.alive && c2.seats[0] === -1, 'pack/unpack rebuilds the vehicle on the guest');
  ok(!p.ride && car.seats[0] === -1 && !S.ents.use(p), 'a destroyed vehicle throws its riders out and takes nobody');
  const T = makeTerrain(65, 65, 2, (x, z) => 3 + Math.sin(x / 20) * 2 + z * 0.02);
  registerMap('collina', () => ({ id: 'collina', W: 128, D: 128, boxes: [], spawns: [[[20, 0, 20, 0]], [[100, 0, 100, 0]]], ffa: [[60, 0, 60, 0]], terrain: T, sky: ['#9fd0f0', '#e8f2f6'], fog: ['#cfe3ee', 60, 300], sun: [0.5, 1, 0.3], ground: 'grass' }));
  const S3 = new AssaltoSim({ seed: 1, mode: 'tutti', map: 'collina', players: [{ name: 'Tu' }] });
  const g = S3.world.ground(40, 40), q = S3.players[0];
  ok(Math.abs(g - (3 + Math.sin(2) * 2 + 0.8)) < 0.05, 'terrain heightfield sampling');
  q.x = 40; q.z = 40; q.y = 20; for (let i = 0; i < 180; i++) S3.step(DT, [blankInput()]);
  ok(Math.abs(q.y - S3.world.ground(q.x, q.z)) < 0.05, 'players stand on the terrain of a registered map');
}

section('sfida del giorno, livelli, store');
{
  const d1 = dailySpec(new Date(2026, 3, 1)), d2 = dailySpec(new Date(2026, 3, 1)), d3 = dailySpec(new Date(2026, 3, 2));
  ok(JSON.stringify(d1) === JSON.stringify(d2) && d1.key !== d3.key, 'the daily spec is stable for a day');
  ok(MAP_IDS.includes(d1.map) && (d1.weapon === null || WEAPONS[d1.weapon]), `daily: ${d1.twist.id} on ${d1.map} with ${d1.weapon}`);
  const S = new AssaltoSim({ seed: d1.seed, mode: 'sfida', map: d1.map, daily: d1, players: [{ name: 'Tu' }, { bot: true }, { bot: true }] });
  ok(S.target === 15 && S.ffa, 'the daily is free-for-all to 15');
  ok(levelOf(0).lv === 1 && levelOf(290).lv === 2 && levelOf(1e7).lv === 50, 'levels');
  ok(matchXp({ mode: 'squadre', kills: 10, won: true }) > matchXp({ mode: 'squadre', kills: 2 }), 'XP grows with kills and wins');
  ok(SHOP.every((it) => it.cost > 0), 'shop prices');
  for (const id in MODE_DEFS) { const m = MODE_DEFS[id]; ok(m.id === id && m.name && typeof m.setup === 'function' && m.rules?.tick && m.rules?.result, `mode ${id} has the registry shape`); }
  for (const id of [...MAP_IDS, 'poligono']) { const M = getMap(id); ok(M.boxes.length > 10 && M.spawns?.length === 2, `map ${id} data`); }
  globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } };
  const { asLoad, asSave } = await import('../src/assalto/store.js');
  localStorage.setItem('baso_assalto_v1', JSON.stringify({ xp: 500, opt: { fov: 90 } }));
  const st = asLoad(); ok(st.xp === 500 && st.opt.fov === 90 && st.opt.sr === 'bilanciato' && st.range.best === 0, 'store merges the defaults');
  asSave(st);
  void H_CROUCH; void dirOf;
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
