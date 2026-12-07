// Assalto Baso — node tests of the vehicle framework (src/assalto/vehicles/*), the jeep and the armoured car,
// and the Conquista mode. No browser.   node tools/assalto-veicoli-test.mjs
// Physics invariants (rests on the terrain, never sinks into it, top speed, grip, no tunneling through a thin
// wall at full speed, crash damage, flip-back, determinism), seat rules (driver first, teams, seat changes,
// leaving beside the hull, who may shoot, hidden riders), damage states (smoke, fire, blast, crew, wreck, pad
// respawn, abandoned vehicles going home), gear (pickups, lock-on, homing rockets, mines that only vehicles set
// off), mounted guns (aim, damage, heat), the bot driver reaching a goal, net pack/unpack and a guest driving
// over an in-memory room (prediction + reconciliation).
import { AssaltoSim, DT, blankInput } from '../src/assalto/sim.js';
import { makeTerrain, registerMap } from '../src/assalto/maps.js';
import { registerMode, MODE_DEFS } from '../src/assalto/modes/index.js';
import { Entities, VEHICLE_TYPES, registerVehicle } from '../src/assalto/vehicles/base.js';
import { Wheeled } from '../src/assalto/vehicles/wheeled.js';
import { VWEAPONS } from '../src/assalto/vehicles/weapons.js';
import { terrainNav } from '../src/assalto/vehicles/terrainnav.js';
import { Jeep } from '../src/assalto/vehicles/jeep.js';
import { Blindo } from '../src/assalto/vehicles/blindo.js';
import { AsHost, AsGuest } from '../src/assalto/online.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const drain = (S) => { const e = S.ev.slice(); S.ev.length = 0; return e; };
const only = process.env.ONLY;
const want = (k) => !only || only.split(',').includes(k);

// ───────── a test vehicle, map and mode
class Prova extends Wheeled {
  static kind = 'prova'; static NAME = 'Prova';
  static size = [1.0, 1.7, 2.2]; static hp = 500;
  static RESIST = { bullet: 0.5, blast: 1 };
  static SEATS = [
    { dx: -0.45, dy: 1.25, dz: 0.1, role: 'drive', camera: 'third' },
    { dx: 0, dy: 1.9, dz: 1.2, role: 'gun', camera: 'third', weapon: 'mitragliera', mount: [0, 2.0, 1.2], hidden: false },
    { dx: 0.45, dy: 1.25, dz: 0.1, role: 'passenger', camera: 'third', shoot: true },
    { dx: 0.45, dy: 1.25, dz: 1.4, role: 'passenger', camera: 'third', hidden: true },
  ];
}
registerVehicle(Prova);
// 300 x 300: flat in the west half (x < 120), hills in the east; a thin wall at x = 100 (z 60..120), a kerb
const hills = (x, z) => (x < 120 ? 2 : 2 + Math.min(1, (x - 120) / 30) * (5 * Math.sin(x / 23) * Math.cos(z / 19) + 4));
registerMap('provaterra', () => ({
  id: 'provaterra', W: 300, D: 300, sky: ['#9fd0f0', '#e8f2f6'], fog: ['#cfe3ee', 80, 300], sun: [0.5, 1, 0.3], ground: 'grass',
  terrain: makeTerrain(151, 151, 2, hills),
  boxes: [
    { a: [100, 2, 60], b: [100.3, 5, 120], m: 'wall', mask: 3 },
    { a: [40, 2, 150], b: [46, 2.3, 156], m: 'concrete', mask: 3 },
  ],
  spawns: [[[20, 20, 0]], [[60, 20, 0]]], ffa: [[20, 20], [60, 20]], sites: {},
}));
const RULES = {
  respawnDelay: 2, spawnProtect: 0, needNav: true,
  nav: (S) => terrainNav(S.map, S.world),
  init(S) { S.state = 'live'; S.liveAt = 0; S.target = 999; S.timeLimit = 1e9; S.finish = () => {}; new Entities(S); for (const p of S.players) { const s = S.map.spawns[p.team & 1][0]; S.spawnAt(p, s[0] + p.i * 1.2, null, s[1], 0); } },
  tick() {}, post(S, dt) { S.ents.step(dt); },
  use(S, p, held, pressed) { if (pressed) S.ents.use(p); },
  spawn(S, p) { const s = S.map.spawns[p.team & 1][0]; S.spawnAt(p, s[0], null, s[1], 0); },
  respawn: () => true, onKill() {}, result: () => ({ mode: 'provaveicoli' }),
  frozen: () => false,
};
registerMode({ id: 'provaveicoli', name: 'Prova', setup: (S) => RULES.init(S), rules: RULES, net: { snap: (S) => S.ents.pack(), apply: (S, d) => S.ents.unpack(d) } });
const mk = (n = 2, o = {}) => {
  const S = new AssaltoSim({ seed: o.seed ?? 7, mode: 'provaveicoli', map: 'provaterra', players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, team: o.teams ? o.teams[i] : i % 2, bot: !!o.bots?.[i] })), ...o });
  for (const p of S.players) p.inv = 0;
  drain(S);
  return S;
};
const veh = (S, x, z, yaw = 0, team = -1, C = Prova) => S.ents.add(new C(S, { x, z, yaw, team }));
const run = (S, sec, f) => { for (let i = 0; i < Math.round(sec / DT); i++) S.step(DT, typeof f === 'function' ? f(i) : f || []); };
const put = (p, x, z) => { p.x = x; p.z = z; p.y = 2; p.vx = p.vy = p.vz = 0; p.ground = true; };

if (want('fisica')) {
  section('fisica: terreno, velocità, presa, muri, ribaltamento, determinismo');
  const S = mk(1), p = S.players[0], e = veh(S, 30, 40, Math.PI);
  run(S, 1.5);
  ok(Math.abs(e.y - 2) < 0.02 && Math.abs(e.pitch) < 0.01 && Math.abs(e.roll) < 0.01, `rests flat on the ground (y ${e.y.toFixed(3)})`);
  put(p, 28.4, 40); S.ents.use(p);
  ok(p.ride?.ent === e.id && p.ride.k === 0, 'E takes the driver seat');
  let vmax = 0;
  run(S, 9, () => { vmax = Math.max(vmax, e.speed); return [inp({ mz: 1, yaw: p.yaw })]; });
  ok(vmax > Prova.ENGINE.vmax * 0.85 && vmax <= Prova.ENGINE.vmax * 1.01, `reaches but does not pass the top speed (${vmax.toFixed(1)} m/s)`);
  // turning at speed: lateral slip stays bounded, the handbrake lets it slide more
  e.reset(30, 2, 250, -Math.PI / 2); S.ents.use(p); S.ents.use(p); put(p, 30, 252); S.ents.use(p);
  run(S, 3, () => [inp({ mz: 1, yaw: p.yaw })]);
  let slip = 0, slipHb = 0, yaw0 = e.yaw;
  const lat = () => Math.abs(Math.cos(e.yaw) * e.vx - Math.sin(e.yaw) * e.vz);
  run(S, 1.2, () => { slip = Math.max(slip, lat()); return [inp({ mz: 1, mx: -1, yaw: p.yaw })]; });
  ok(Math.abs(e.yaw - yaw0) > 0.8 && slip < 4, `steers with grip (turned ${(e.yaw - yaw0).toFixed(2)} rad, slip ${slip.toFixed(2)} m/s)`);
  run(S, 2, () => [inp({ mz: 1, yaw: p.yaw })]);
  run(S, 0.8, () => { slipHb = Math.max(slipHb, lat()); return [inp({ mz: 1, mx: 1, jump: true, yaw: p.yaw })]; });
  ok(slipHb > slip, `the handbrake slides more (${slipHb.toFixed(2)} > ${slip.toFixed(2)} m/s)`);
  // hills: never below the ground, four wheels follow it
  e.reset(125, S.world.ground(125, 150), 150, -Math.PI / 2); S.ents.use(p); S.ents.use(p); put(p, 125, 152); S.ents.use(p);
  let under = 0, maxPitch = 0;
  const g4 = [0, 0, 0, 0];
  run(S, 8, (i) => { e.contact(g4); const gc = (g4[0] + g4[1] + g4[2] + g4[3]) / 4; under = Math.max(under, gc - e.y); maxPitch = Math.max(maxPitch, Math.abs(e.pitch)); return [inp({ mz: 1, mx: Math.sin(i / 50) * 0.4, yaw: p.yaw })]; });
  ok(under < 0.02 && e.x > 160, `crosses the hills without sinking into them (worst ${under.toFixed(3)} m, x ${e.x.toFixed(0)})`);
  ok(maxPitch > 0.05, `pitches with the slopes (${maxPitch.toFixed(2)} rad)`);
  // no tunneling: full speed into the thin wall at x = 100
  e.reset(40, 2, 90, -Math.PI / 2); S.ents.use(p); S.ents.use(p); put(p, 40, 92); S.ents.use(p);
  let through = false, inside = false, crash = false;
  run(S, 7, () => { if (e.x > 100.15) through = true; if (e.blocked(e.x, e.z, e.yaw)) inside = true; for (const v of S.ev) if (v.k === 'ent' && v.what === 'crash') crash = true; return [inp({ mz: 1, sprint: true, yaw: p.yaw })]; });
  ok(!through && !inside, `a 30 cm wall stops it at full speed (x ${e.x.toFixed(2)}, never inside: ${!inside})`);
  ok(crash && e.hp < e.maxHp, `crashing hurts (${Math.round(e.hp)} hp)`);
  // flip-back
  e.reset(40, 2, 200, 0); e.roll = 2.7; e.y = 2;
  let flipped = false; drain(S);
  run(S, Prova.FLIP_T + 1.5, () => { if (S.ev.some((v) => v.k === 'ent' && v.what === 'flip')) flipped = true; return []; });
  ok(flipped && Math.abs(e.roll) < 0.05, `rights itself after a few seconds on its roof (roll ${e.roll.toFixed(2)})`);
  // determinism
  const sim2 = () => { const T = mk(1, { seed: 3 }), q = T.players[0], c = veh(T, 30, 40, 0.3); put(q, 31.6, 40); T.ents.use(q); run(T, 5, (i) => [inp({ mz: 1, mx: Math.sin(i / 30), jump: i % 90 > 70, yaw: q.yaw })]); return [c.x, c.z, c.yaw, c.vx].map((v) => v.toFixed(6)).join(); };
  ok(sim2() === sim2(), 'same inputs, same drive (deterministic)');
}

if (want('posti')) {
  section('posti: guida, squadre, cambio posto, uscita, chi spara, nascosti');
  const S = mk(4, { teams: [0, 0, 1, 1] }), [a, b, c, d] = S.players, e = veh(S, 30, 60, 0);
  put(a, 31.7, 60); put(b, 28.3, 60); put(c, 30, 63); put(d, 30, 57);
  ok(S.ents.use(a) && a.ride.k === 0 && e.team === 0, 'the first one in drives and the vehicle takes its team');
  ok(S.ents.use(b) && b.ride.k === 1, 'the next one takes the gun before a bench');
  ok(!S.ents.use(c) && !c.ride, 'an enemy cannot climb into a crewed vehicle');
  run(S, 0.1, [inp({ yaw: a.yaw }), inp({ slot: 4, yaw: b.yaw })]);
  ok(b.ride.k === 3 && e.seats[3] === b.i && e.seats[1] === -1, 'a number key changes seat (4 -> the back bench)');
  S.step(DT, [inp({ yaw: a.yaw }), inp({ next: 1, yaw: b.yaw })]);
  ok(b.ride.k === 1, `next takes the next free seat (${b.ride.k})`);
  // riders follow their seats; crew seats do not fire personal weapons, shooting seats do
  run(S, 1, [inp({ mz: 1, yaw: a.yaw }), inp({ yaw: b.yaw })]);
  const s0 = e.seatPos(0);
  ok(Math.hypot(a.x - s0.x, a.z - s0.z) < 1e-6 && e.speed > 2, 'the driver rides on its seat');
  const shots0 = a.shots;
  run(S, 0.3, [inp({ fire: true, yaw: a.yaw }), inp({ yaw: b.yaw })]);
  ok(a.shots === shots0, 'the driver does not shoot its own weapon');
  run(S, 1.5, [inp({ jump: true, yaw: a.yaw })]);
  S.ents.use(b); const sp2 = e.toWorld(Prova.size[0] + 0.8, 0); put(b, sp2.x, sp2.z); S.ents.use(b);
  ok(b.ride, 'back in');
  b.ride && e.switchSeat(b, 2);
  const sb = b.shots;
  run(S, 0.4, [inp({ yaw: a.yaw }), inp({ fire: true, yaw: b.yaw })]);
  ok(b.ride?.k === 2 && b.shots > sb, `a passenger on a shooting seat fires its own weapon (${b.shots - sb} shots)`);
  // leaving: beside the hull, outside it and outside the walls
  S.ents.use(a);
  const o = e.toLocal(a.x, a.z, {});
  ok(!a.ride && (Math.abs(o.x) > Prova.size[0] || Math.abs(o.z) > Prova.size[2]) && S.world.overlaps(a.x - 0.3, a.y + 0.05, a.z - 0.3, a.x + 0.3, a.y + 1.7, a.z + 0.3, 1) < 0, `E leaves beside the hull (local ${o.x.toFixed(2)}, ${o.z.toFixed(2)})`);
  // the empty vehicle: an enemy can take it (it changes side)
  S.ents.use(b);
  put(c, e.x + 2.2, e.z); ok(S.ents.use(c) && e.team === 1, 'an empty vehicle can be taken by the other team');
  // hidden seat: shots cannot reach the rider
  S.ents.use(c); put(d, e.x - 2.2, e.z); S.ents.use(d); S.ents.get(e.id).switchSeat(d, 3); S.ents.placeRiders(e);
  ok(d.ride.hidden, 'the back bench is inside the hull');
  const H = S.hittables[0];
  put(a, e.x, e.z - 12); a.yaw = 0; a.pitch = 0;
  const hp0 = d.hp;
  for (let k = 0; k < 20; k++) S.hitscan(a, d.x, d.y + 0.8, d.z - 6, 0, 0, 1, { id: 'grifone', dmg: 30, fall: [99, 99, 1], head: 1, range: 50 });
  ok(d.hp === hp0 && e.hp < e.maxHp, 'bullets hit the hull, not the rider hidden inside');
  void H;
}

if (want('danni')) {
  section('danni: fumo, fuoco, esplosione, equipaggio, relitto, piazzola');
  const S = mk(2, { teams: [0, 1] }), [a, b] = S.players;
  const e = S.ents.addPad({ kind: 'prova', team: 1, x: 40, z: 100, yaw: 0, delay: 5 });
  put(b, 41.7, 100); S.ents.use(b);
  put(a, 40, 80);
  e.damage(e.maxHp * 0.55, a, 'razzo');
  ok(e.smoking && !e.burning, 'under half health it smokes');
  e.damage(e.maxHp * 0.25, a, 'razzo');
  ok(e.burning && e.alive, 'under a quarter it burns');
  drain(S);
  let t = 0; while (e.alive && t < 10) { run(S, 0.1); t += 0.1; }
  const ev = drain(S);
  ok(!e.alive && t < 8, `a burning vehicle blows up by itself (${t.toFixed(1)} s)`);
  ok(ev.some((v) => v.k === 'boom') && !b.alive && !b.ride && a.vkills === 1, 'the blast tags out the crew and credits the attacker');
  run(S, Prova.WRECK + 0.2);
  ok(e.gone, 'the wreck is cleared');
  run(S, 5.5);
  ok(e.alive && !e.gone && Math.hypot(e.x - 40, e.z - 100) < 0.01 && e.hp === e.maxHp && e.team === 1, 'a fresh one comes back on its pad');
  // abandoned far away for long: back home
  e.x = 150; e.z = 40; e.y = S.world.ground(150, 40); e.idleT = 0;
  run(S, 61);
  ok(Math.hypot(e.x - 40, e.z - 100) < 0.01, 'left empty far from its pad for a minute, it goes back home');
  // friendly fire does nothing
  const hp = e.hp; put(b, 40, 120); b.alive = true; e.damage(100, b, 'grifone');
  ok(e.hp === hp, 'its own team cannot damage it');
}

if (want('armi')) {
  section('armi: raccolta, aggancio, razzi a ricerca, mine, mitragliera');
  const S = mk(2, { teams: [0, 1] }), [a, b] = S.players;
  const P = S.ents.addPickup({ kind: 'razzo', x: 20, z: 140 });
  put(a, 20, 139.5); run(S, 0.1);
  ok(a.guns[2]?.id === 'razzo' && a.cur === 2 && P.t > 0, 'walking over the crate gives the Martello (selected)');
  // b drives an enemy vehicle across a's sight
  const e = veh(S, 60, 120, Math.PI / 2, 1); put(b, 61.7, 120); S.ents.use(b);
  put(a, 20, 120); a.yaw = -Math.PI / 2; a.pitch = 0;
  const aim = () => { const dx = e.x - a.x, dz = e.z - a.z; return Math.atan2(-dx, -dz); };
  let locked = false; drain(S);
  run(S, 1.4, () => { if (S.ev.some((v) => v.k === 'ent' && v.what === 'lock')) locked = true; return [inp({ ads: true, yaw: aim(), pitch: Math.atan2(e.y + 1 - S.eye(a), Math.hypot(e.x - a.x, e.z - a.z)) }), inp({ mz: 0.4, mx: 0.3, yaw: b.yaw })]; });
  ok(locked && S.ents.lockOf(a)?.e === e, 'aiming at an enemy vehicle locks it');
  const hp0 = e.hp;
  run(S, 0.1, [inp({ ads: true, fire: true, yaw: aim() }), inp({ mz: 1, mx: 0.5, yaw: b.yaw })]);
  ok(S.ents.rockets.length === 1 && S.ents.rockets[0].lock === e.id, 'the rocket leaves locked on it');
  let t = 0; while (S.ents.rockets.length && t < 4) { run(S, 0.05, [inp({ ads: true, yaw: aim() }), inp({ mz: 1, mx: 0.6, yaw: b.yaw })]); t += 0.05; }
  ok(e.hp < hp0 - 300 || !e.alive, `it follows the turning vehicle and hits it (${Math.round(hp0)} -> ${Math.round(e.hp)})`);
  // an unlocked rocket flies straight
  a.guns[2] = { id: 'razzo', mag: 1, res: 1, r: 0 }; a.cur = 2; a.switchT = 0; a.fireCd = 0; S.ents.locks.clear();
  run(S, 0.05, [inp({ fire: true, yaw: 0, pitch: 0.05 })]);
  const r = S.ents.rockets[0];
  ok(r && !r.lock && Math.abs(r.vx) < 2, 'without a lock the rocket flies straight');
  run(S, 3);
  // mines
  const M = mk(2, { teams: [0, 1] }), [m0, m1] = M.players;
  m0.guns[2] = { id: 'tagliola', mag: 1, res: 2, r: 0 }; m0.cur = 2; m0.switchT = 0;
  put(m0, 30, 200); m0.yaw = Math.PI / 2;
  M.step(DT, [inp({ fire: true, yaw: Math.PI / 2 })]);
  ok(M.ents.mines.length === 1, 'the Tagliola is laid on the ground');
  const mn = M.ents.mines[0];
  run(M, 2);
  put(m1, mn.x, mn.z); run(M, 0.5);
  ok(M.ents.mines.length === 1 && m1.hp === 100, 'people walk over a mine safely');
  put(m1, mn.x, mn.z + 30);
  const ally = veh(M, mn.x + 6, mn.z, Math.PI / 2, 0); put(m0, mn.x + 6, mn.z + 1.8); M.ents.use(m0);
  run(M, 1.2, [inp({ mz: 1, yaw: m0.yaw })]);
  ok(M.ents.mines.length === 1 && ally.hp === ally.maxHp, `a friendly vehicle does not set it off (${ally.x.toFixed(1)})`);
  M.ents.use(m0); ally.x = 10;
  const foe = veh(M, mn.x + 8, mn.z, Math.PI / 2, 1); put(m1, mn.x + 8, mn.z + 1.8); M.ents.use(m1);
  run(M, 2.5, [inp(), inp({ mz: 1, yaw: m1.yaw })]);
  ok(M.ents.mines.length === 0 && foe.hp < foe.maxHp * 0.4, `an enemy vehicle sets it off (${Math.round(foe.hp)} hp)`);
  // the mounted gun: aims and hits, heats up
  const G = mk(2, { teams: [0, 1] }), [g0, g1] = G.players, tv = veh(G, 40, 40, 0, 0);
  put(g0, 41.7, 40); G.ents.use(g0); G.ents.get(tv.id).switchSeat(g0, 1);
  put(g1, 40, 20); g1.inv = 0;
  const mp = tv.mountPos(1), ay = Math.atan2(-(g1.x - mp.x), -(g1.z - mp.z)), ap = Math.atan2(g1.y + 1.1 - mp.y, Math.hypot(g1.x - mp.x, g1.z - mp.z));
  let over = false;
  run(G, 4, () => { if (tv.guns[1].over) over = true; return [inp({ fire: true, yaw: ay, pitch: ap }), inp({ yaw: g1.yaw })]; });
  ok(Math.abs(tv.guns[1].yaw - ay) < 0.02, 'the turret turns to the gunner\'s aim');
  ok(g1.deaths >= 1 || g1.hp < 100, `the mitragliera hits (${g1.deaths} out, hp ${Math.round(g1.hp)})`);
  ok(over, 'holding the trigger overheats it');
}

if (want('autista')) {
  section('autista bot: arriva alla meta');
  const S = mk(1, { bots: [true] }), p = S.players[0], e = veh(S, 30, 40, 0, 0);
  put(p, 31.7, 40); S.ents.use(p);
  S.rules.vehicleGoal = () => ({ x: 200, z: 230, r: 8 });
  let t = 0; while (t < 60 && Math.hypot(e.x - 200, e.z - 230) > 9) { run(S, 0.5); t += 0.5; }
  ok(Math.hypot(e.x - 200, e.z - 230) <= 9.5 && p.ride, `drives around the wall and over the hills to the goal (${t.toFixed(1)} s, at ${e.x.toFixed(0)},${e.z.toFixed(0)})`);
  run(S, 3);
  ok(e.speed < 1, `and stops there (${e.speed.toFixed(2)} m/s)`);
  delete S.rules.vehicleGoal;
}

if (want('rete')) {
  section('rete: pack/unpack, un ospite guida (predizione e riconciliazione)');
  const S = mk(2, { teams: [0, 1] }), e = veh(S, 30, 40, 0, 0);
  const [a] = S.players; put(a, 31.7, 40); S.ents.use(a); run(S, 1, [inp({ mz: 1, yaw: a.yaw })]);
  S.ents.addPickup({ kind: 'tagliola', x: 10, z: 10 });
  const G = mk(2, { teams: [0, 1] }); G.mirror = true;
  G.ents.unpack(JSON.parse(JSON.stringify(S.ents.pack())));
  const e2 = G.ents.get(e.id);
  ok(e2 && Math.abs(e2.x - e.x) < 0.002 && Math.abs(e2.yaw - e.yaw) < 0.002 && e2.seats[0] === a.i && G.players[a.i].ride?.ent === e.id, 'pack/unpack: pose, seats and the riders');
  // a guest drives over an in-memory room with a delay
  const DELAY = 5, q = []; let now = 0;
  const mkRoom = (seat, isHost) => { const ls = {}; return { isHost, mySeat: seat, rtt: { 1: DELAY * 2 * 1000 / 60 }, on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); }, emit(ev, ...x) { for (const f of ls[ev] || []) f(...x); }, send(k, d) { q.push({ at: now + DELAY, to: isHost ? 1 : 0, k, d: JSON.parse(JSON.stringify(d)), from: seat }); }, sendFast(k, d) { this.send(k, d); }, sendTo(s, k, d) { this.send(k, d); } }; };
  const host = mkRoom(0, true), guest = mkRoom(1, false), rooms = [host, guest];
  const cfg = { seed: 9, mode: 'provaveicoli', map: 'provaterra', players: [{ name: 'H', team: 0 }, { name: 'G', team: 0 }] };
  const HS = new AssaltoSim(cfg), GS = new AssaltoSim(cfg);
  const hv = veh(HS, 50, 50, 0, 0); veh(GS, 50, 50, 0, 0);
  const H = new AsHost(host, HS, { order: [0, 1] }), Gu = new AsGuest(guest, GS, { me: 1 });
  const pump = () => { for (let k = q.length - 1; k >= 0; k--) if (q[k].at <= now) { const m = q.splice(k, 1)[0]; rooms[m.to].emit('msg', m.k, m.d, m.from); } };
  const tick = (gi) => { now++; pump(); Gu.push(gi, DT); HS.step(DT, [inp({ yaw: HS.players[0].yaw }), H.input(1)]); for (const v of HS.ev) H.event(v); HS.ev.length = 0; H.update(DT); Gu.update(); GS.ev.length = 0; };
  const gp = HS.players[1]; put(gp, 51.7, 50); HS.record(gp);
  for (let i = 0; i < 30; i++) tick(inp({ yaw: 0 }));
  tick(inp({ use: true, yaw: 0 }));
  for (let i = 0; i < 30; i++) tick(inp({ yaw: 0 }));
  ok(HS.players[1].ride?.ent === hv.id && GS.players[1].ride?.ent === hv.id, 'the guest\'s E puts it in the driver seat on both sides');
  let worst = 0;
  for (let i = 0; i < 240; i++) {
    tick(inp({ mz: 1, mx: i > 120 ? 0.6 : 0, yaw: 0 }));
    const gv = GS.ents.get(hv.id);
    if (i > 20) worst = Math.max(worst, Math.hypot(gv.x + gv.err.x - hv.x, gv.z + gv.err.z - hv.z) - hv.speed * (DELAY * 2 + 2) / 60);
  }
  for (let i = 0; i < 90; i++) tick(inp({ jump: true, yaw: 0 }));
  const gv = GS.ents.get(hv.id), moved = Math.hypot(hv.x - 50, hv.z - 50);
  ok(moved > 40, `the guest's driving reaches the host (${moved.toFixed(1)} m)`);
  ok(Math.hypot(gv.x - hv.x, gv.z - hv.z) < 0.15 && Math.abs(gv.yaw - hv.yaw) < 0.02, `after stopping, the predicted vehicle matches the host (${Math.hypot(gv.x - hv.x, gv.z - hv.z).toFixed(3)} m)`);
  ok(worst < 1.5, `while driving the prediction stays ahead by about the latency (worst extra ${worst.toFixed(2)} m)`);
  H.dispose(); Gu.dispose();
}

if (want('mezzi')) {
  section('mezzi: Grillo (jeep) e Tasso (blindato)');
  const top = (C) => {
    const T = mk(1), q = T.players[0], c = veh(T, 30, 30, Math.PI, -1, C), o = c.toWorld(C.size[0] + 0.8, 0);
    run(T, 1); put(q, o.x, o.z); T.ents.use(q);
    let v = 0, under = 0; const g4 = [0, 0, 0, 0];
    run(T, 9, () => { v = Math.max(v, c.speed); return [inp({ mz: 1, yaw: q.yaw })]; });
    c.reset(125, T.world.ground(125, 150), 150, -Math.PI / 2); T.ents.use(q); put(q, 125, 150 + C.size[0] + 0.8); T.ents.use(q);
    run(T, 7, (i) => { c.contact(g4); under = Math.max(under, (g4[0] + g4[1] + g4[2] + g4[3]) / 4 - c.y); return [inp({ mz: 1, mx: Math.sin(i / 40) * 0.3, yaw: q.yaw })]; });
    return { v, under, x: c.x, rider: !!q.ride };
  };
  const J = top(Jeep), B = top(Blindo);
  ok(J.v > Jeep.ENGINE.vmax * 0.85 && J.v <= Jeep.ENGINE.vmax * 1.01, `the Grillo reaches its top speed (${J.v.toFixed(1)} m/s)`);
  ok(B.v > Blindo.ENGINE.vmax * 0.85 && B.v < J.v, `the Tasso is slower (${B.v.toFixed(1)} < ${J.v.toFixed(1)} m/s)`);
  ok(J.under < 0.02 && B.under < 0.02 && J.x > 150 && B.x > 145 && J.rider && B.rider, `both cross the hills without sinking (${J.under.toFixed(3)} / ${B.under.toFixed(3)} m, x ${J.x.toFixed(0)} / ${B.x.toFixed(0)}, riders ${J.rider} / ${B.rider})`);

  const S = mk(6, { teams: [0, 0, 0, 0, 1, 0] }), [a, b, c, d, f, g] = S.players;
  const j = veh(S, 30, 40, Math.PI, -1, Jeep), t = veh(S, 70, 40, Math.PI, -1, Blindo);
  run(S, 1);
  ok(Math.abs(j.y - 2) < 0.03 && Math.abs(t.y - 2) < 0.03, `both rest on the ground (${j.y.toFixed(3)}, ${t.y.toFixed(3)})`);
  const side = (e) => e.toWorld(e.constructor.size[0] + 0.8, 0);
  for (const p of [a, b, c, d]) { const o = side(j); put(p, o.x, o.z); S.ents.use(p); }
  ok(j.seats.join() === [a.i, b.i, c.i, d.i].join(), `four aboard the Grillo (${j.seats.join()})`);
  const fires = [a, b, c, d].map((p) => S.ents.ride(p, inp({ fire: true, yaw: p.yaw })).fire);
  ok(!fires[0] && fires[1] && fires[2] && fires[3], `on the Grillo the driver drives, the three others shoot (${fires.join()})`);
  ok([a, b, c, d].every((p) => !p.ride.hidden), 'nobody is hidden on the open jeep');
  { const o = side(t); put(g, o.x, o.z); S.ents.use(g); }
  ok(g.ride?.ent === t.id && g.ride.k === 0 && g.ride.hidden, 'the Tasso driver sits inside the hull');
  t.switchSeat(g, 1); S.ents.placeRiders(t);
  ok(g.ride.k === 1 && t.seat(1).weapon === 'mitragliera' && g.ride.hidden, 'the turret seat works the Mitragliera from inside');
  // bullets barely scratch it, a blast does real damage
  const hp0 = t.hp;
  for (let i = 0; i < 20; i++) t.damage(30, f, 'grifone');
  const bullets = hp0 - t.hp;
  S.explode(t.x + 2, t.y + 1, t.z, 140, 5, f, 'razzo');
  const blast = hp0 - bullets - t.hp;
  ok(bullets < 50 && blast > 80, `armour: 20 rifle hits ${bullets.toFixed(0)} hp, one rocket blast ${blast.toFixed(0)} hp`);
  // the turret hits an enemy in front of it
  t.yaw = Math.PI; put(f, t.x, t.z + 18);
  const m = t.mountPos(1), fy = f.y + 1.1;
  const ay = Math.atan2(-(f.x - m.x), -(f.z - m.z)), ap = Math.atan2(fy - m.y, Math.hypot(f.x - m.x, f.z - m.z));
  const fh = f.hp;
  run(S, 1.5, () => { const r = []; r[g.i] = inp({ fire: true, yaw: ay, pitch: ap }); return r; });
  ok(f.hp < fh || !f.alive, `the turret gunner hits an enemy (${fh} -> ${f.alive ? Math.round(f.hp) : 'down'})`);
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
export { VEHICLE_TYPES, VWEAPONS, MODE_DEFS };
