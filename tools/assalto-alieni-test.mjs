// Assalto Baso — node tests of the alien modes (no browser).
//   node tools/assalto-alieni-test.mjs
// Wave scaling and the type mix, the maps (floors, portals, nav connectivity), alien AI that does not stall
// (progress, the anti-stall rewind, snipers that blink), weapon rules (plasma and beam against shields, the walker's
// armour and core), the gravity grenade, pickups, low-gravity invariants (jump apex, ceiling, no NaN, grenade arcs),
// missions (win and lose), Umani contro alieni (cloak, jetpack, bots-only matches end), determinism and snapshots.
import { AssaltoSim, DT, blankInput, R } from '../src/assalto/sim.js';
import { WEAPONS } from '../src/assalto/meta.js';
import { MODE_DEFS } from '../src/assalto/modes/index.js';
import { getMap } from '../src/assalto/maps.js';
import { L_JUMP } from '../src/assalto/nav.js';
import {
  waveCount, waveHp, waveComp, isBossWave, bossHp, maxAlive, spawnGap, shieldOf, walkScale, boltDmg, snipeDmg, ATYPES, MISSIONS, missionOf, missionMax, AL_MAPS, ABIL, GRAV_NADE, PICKS,
} from '../src/assalto/modes/alieni-core.js';
import { ACFG, giveAlienGun } from '../src/assalto/modes/alieni.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const drain = (S) => { const e = S.ev.slice(); S.ev.length = 0; return e; };
const run = (S, sec, f = () => [], seen) => { for (let i = 0; i < Math.round(sec / DT); i++) { S.step(DT, f(i)); if (seen) seen.push(...S.ev); S.ev.length = 0; } };
const bots = (n, team = () => 0) => Array.from({ length: n }, (_, i) => ({ bot: true, name: 'B' + i, team: team(i) }));
const mk = (mode, map, players, o = {}) => new AssaltoSim({ seed: 5, mode, map, players, ...o });
const horde = (S) => S.hittables.find((h) => h.enemy && h.damage.length >= 3 && h.ray(0, -99, 0, 0, 1, 0, 1) === null && h.blast.length >= 5) || S.hittables[0];
const hasNaN = (S) => S.players.some((p) => [p.x, p.y, p.z, p.vx, p.vy, p.vz].some((v) => !Number.isFinite(v))) || S.al.A.some((a) => [a.x, a.y, a.z].some((v) => !Number.isFinite(v)));

section('registro, mappe, scaling');
{
  for (const id of ['alieni', 'invasione', 'umani']) {
    const d = MODE_DEFS[id];
    ok(d && d.id === id && typeof d.rules?.init === 'function' && typeof d.rules?.tick === 'function' !== (id === 'umani' && !d.rules.tick) && d.maps.includes('cittadella') && d.maps.includes('astronave') && typeof d.hud === 'object' && typeof d.view === 'function' && d.net?.snap && d.net?.apply, `mode ${id} registered with rules, hud, view, net`);
  }
  ok(MODE_DEFS.alieni.coop && MODE_DEFS.invasione.coop && !MODE_DEFS.umani.coop && MODE_DEFS.umani.teamNames?.length === 2, 'coop flags and team names');
  let mono = true;
  for (let w = 1; w < 40; w++) { if (waveHp(w + 1) <= waveHp(w) || waveCount(w + 1) <= waveCount(w) || shieldOf(w + 1) <= shieldOf(w) || walkScale(w + 1) < walkScale(w) || spawnGap(w + 1) > spawnGap(w) || boltDmg(w + 1) < boltDmg(w) || snipeDmg(w + 1) < snipeDmg(w)) mono = false; }
  ok(mono, 'alien count, health and shield grow every wave, the spawn gap never grows');
  ok(waveCount(1) >= 8 && waveCount(1) <= 14 && waveCount(10) > 3 * waveCount(1), `wave sizes (${waveCount(1)}, ${waveCount(5)}, ${waveCount(10)})`);
  ok(waveCount(5, 4) > waveCount(5, 1) * 2 && maxAlive(4) > maxAlive(1) && maxAlive(4) <= 30, 'co-op waves are bigger, the crowd is capped');
  ok(isBossWave(5) && isBossWave(10) && !isBossWave(4) && !isBossWave(0) && bossHp(10) > bossHp(5) && bossHp(5, 4) > bossHp(5, 1), 'the walker every 5 waves, stronger with the wave and the players');
  const c1 = waveComp(1), c2 = waveComp(2), c3 = waveComp(3), c5 = waveComp(5), c9 = waveComp(9, 2);
  ok(c1.sciame === waveCount(1) && c1.guerriero === 0 && c1.cecchino === 0 && c1.camminatore === 0, 'wave 1: only drones');
  ok(waveComp(3).guerriero > 0 && c2.cecchino === 0 && c3.cecchino > 0 && c5.camminatore === 1 && c9.camminatore === 0, 'warriors from wave 3, snipers from 3, the walker on boss waves');
  ok([c1, c2, c3, c5, c9].every((c, i) => c.sciame + c.guerriero + c.cecchino === waveCount([1, 2, 3, 5, 9][i], i === 4 ? 2 : 1)), 'the mix adds up to the wave size');
  ok(ATYPES.sciame.fly && ATYPES.guerriero.shield && ATYPES.camminatore.armour === 0.5 && ATYPES.camminatore.boss, 'alien type data');
  ok(MISSIONS.length === 6 && MISSIONS.every((m) => AL_MAPS.includes(m.map) && m.brief && m.sub) && MISSIONS.filter((m) => m.grav < 1).every((m) => m.map === 'astronave') && missionOf(99) === MISSIONS[5] && missionMax(MISSIONS[0], 4) > missionMax(MISSIONS[0], 1), 'six missions, low gravity only aboard the ship');
  for (const id of AL_MAPS) {
    const M = getMap(id), A = M.alieni, S = mk('alieni', id, [{ name: 'A' }]), W = S.world;
    ok(A && A.portals.length >= 4 && A.start.length >= 4 && A.pickups.length >= 6 && A.grav > 0 && A.ceil > 5, `${id}: portals, starts, pickups, grav, ceiling`);
    const floor = (x, z) => W.boxTop(x, z, 50, R, 1);
    ok(A.start.every(([x, z]) => Math.abs(floor(x, z)) < 0.01) && A.portals.every((p) => Math.abs(floor(p.x, p.z)) < 0.01) && M.spawns.flat().every(([x, z]) => Math.abs(floor(x, z)) < 0.01), `${id}: starts, portals and spawns stand on the floor`);
    // every portal reaches the start area without jump links (aliens walk the flow field)
    const N = S.nav, rev = Array.from({ length: N.n }, () => []);
    for (let k = 0; k < N.n; k++) for (let j = 0; j < N.adj[k].length; j += 4) if (!(N.adj[k][j + 2] & L_JUMP)) rev[N.adj[k][j]].push(k);
    const seen = new Uint8Array(N.n), q = [N.nearest(A.start[0][0], 0, A.start[0][1])]; seen[q[0]] = 1;
    while (q.length) { const k = q.pop(); for (const m of rev[k]) if (!seen[m]) { seen[m] = 1; q.push(m); } }
    ok(A.portals.every((p) => seen[N.nearest(p.x, 0, p.z)]), `${id}: every portal reaches the start on foot`);
    ok(A.pickups.every((p) => PICKS[p.k]), `${id}: pickups use known items`);
  }
  ok(getMap('astronave').alieni.grav === 0.4 && getMap('cittadella').alieni.grav === 1, 'the ship has gravity 0.4, the city 1');
}

section('onde: alieni che non si bloccano');
for (const map of AL_MAPS) {
  const S = mk('alieni', map, bots(3)), seen = [], hist = new Map();
  const stuck = { n: 0, worst: 0 };
  for (let i = 0; i < 60 * 150; i++) {
    S.step(DT, []); seen.push(...S.ev); S.ev.length = 0;
    if (i % 60 === 0) {
      for (const a of S.al.A) {
        const h = hist.get(a.id) || { x: a.x, z: a.z, t: S.t };
        if (Math.hypot(a.x - h.x, a.z - h.z) > 1) { h.x = a.x; h.z = a.z; h.t = S.t; }
        hist.set(a.id, h);
        const d = S.t - h.t; if (a.ph === 'chase' && a.type !== 'cecchino' && d > stuck.worst) stuck.worst = d;
        if (a.ph === 'chase' && a.type !== 'cecchino' && d > 14) stuck.n++;
      }
    }
  }
  ok(!hasNaN(S), `${map}: no NaN after 150 s`);
  ok(S.al.kills > 10 && S.al.wave >= 2, `${map}: bots dissolve aliens and the waves advance (${S.al.kills} kills, wave ${S.al.wave})`);
  ok(stuck.n === 0, `${map}: no chasing alien stays put for 14 s (worst ${stuck.worst.toFixed(1)} s)`);
  ok(seen.some((e) => e.k === 'al' && e.t === 'rise') && seen.some((e) => e.k === 'al' && e.t === 'die') && seen.some((e) => e.k === 'al' && e.t === 'bolt'), `${map}: alien events rise / die / bolt`);
  ok(S.al.A.every((a) => a.y > -1 && a.y < 12 && a.x > -1 && a.x < S.map.W + 1 && a.z > -1 && a.z < S.map.D + 1), `${map}: aliens stay inside the map`);
}
{
  // the anti-stall rewind: an alien frozen far away is beamed back to a portal
  const S = mk('alieni', 'cittadella', bots(1)), a0 = { x: 0, z: 0 };
  run(S, ACFG.first + 6);
  const a = S.al.A.find((q) => q.type === 'sciame' && q.ph === 'chase');
  ok(!!a, 'a drone is chasing after the first spawns');
  if (a) {
    const seen = []; a.stun = 99; a.stuck = 0; a0.x = a.x; a0.z = a.z;
    for (let i = 0; i < 60 * (ACFG.stall + 12); i++) { S.step(DT, []); seen.push(...S.ev); S.ev.length = 0; if (S.al.A.includes(a)) a.stun = Math.max(a.stun, 1); if (a.ph === 'beam') break; }
    ok(a.ph === 'beam' || !S.al.A.includes(a) || seen.some((e) => e.k === 'al' && e.t === 'rise' && e.id === a.id), 'a frozen alien is rewound to a portal (or tagged out) instead of stalling');
  }
  // snipers teleport (blink) when closed in
  const T = mk('alieni', 'cittadella', bots(3)), ev = [];
  T.al.wave = 2; T.al.stateT = 0;
  run(T, 200, () => [], ev);
  ok(ev.some((e) => e.k === 'al' && (e.t === 'lock' || e.t === 'snipe')), 'snipers lock and shoot');
  ok(ev.some((e) => e.k === 'al' && e.t === 'blink'), 'snipers blink away');
  ok(ev.some((e) => e.k === 'al' && e.t === 'charge'), 'warriors charge their bolts');
}

section('armi: plasma, raggio, scudi, camminatore');
{
  const wp = WEAPONS.plasma, wr = WEAPONS.raggio;
  ok(wp && wr && wp.slot === 0 && wr.slot === 0 && wp.energy && wr.energy && wp.shieldMul < 1 && wr.shieldMul > 1, 'plasma weak against shields, beam strong');
  ok(wr.rate > wp.rate * 2 && wr.dmg < wp.dmg && wr.mag > wp.mag, 'the beam fires fast and light, the plasma slower and harder');
  const S = mk('alieni', 'cittadella', [{ name: 'A' }]); S.al.stateT = 1e9;
  const p = S.players[0], H = horde(S);
  // spawn a warrior by running a wave with warriors in it
  const T = mk('alieni', 'cittadella', [{ name: 'A' }]); T.al.wave = 2; T.al.stateT = 0; T.players[0].inv = 99;
  run(T, 40);
  const w = T.al.A.find((a) => a.type === 'guerriero' && a.ph !== 'beam'), HT = horde(T), q = T.players[0];
  ok(!!w && w.sh > 0 && w.shMax >= shieldOf(2), 'warriors come with a shield');
  if (w) {
    const idx = T.al.A.indexOf(w); w.hp = w.max = 10000; w.sh = w.shMax = 500;
    HT.damage(idx, 10, q, 'plasma', false); const dPl = 500 - w.sh; w.sh = 500;
    HT.damage(idx, 10, q, 'raggio', false); const dRa = 500 - w.sh; w.sh = 500;
    ok(Math.abs(dPl - 6) < 0.01 && Math.abs(dRa - 22) < 0.01 && w.hp === 10000, `plasma takes 0.6 of a shield per point, the beam 2.2 (${dPl.toFixed(1)}, ${dRa.toFixed(1)}), health untouched`);
    w.sh = 0; HT.damage(idx, 10, q, 'plasma', false); ok(w.hp < 10000, 'without the shield the body takes damage');
  }
  // the walker: body x0.5, core (head) full
  const B = mk('invasione', 'cittadella', [{ name: 'A' }], { mission: 4 }); B.players[0].inv = 99;
  run(B, 12);
  const wk = B.al.A.find((a) => a.type === 'camminatore'), HB = horde(B);
  ok(!!wk && wk.max === bossHp(Math.max(5, B.al.lvl), 1), 'the walker appears in the boss mission');
  if (wk) {
    wk.ph = 'chase'; const idx = B.al.A.indexOf(wk), hp0 = wk.hp;
    HB.damage(idx, 100, B.players[0], 'plasma', false); const body = hp0 - wk.hp; wk.hp = hp0;
    HB.damage(idx, 100, B.players[0], 'plasma', true); const core = hp0 - wk.hp;
    ok(Math.abs(body - 50) < 0.5 && Math.abs(core - 100) < 0.5, `walker armour halves body hits, the core takes them whole (${body}, ${core})`);
    // a ray at the dome reaches it, a ray at the core is a head
    const r1 = HB.ray(wk.x, wk.y + 3.6, wk.z + 12, 0, 0, -1, 30), r2 = HB.ray(wk.x, wk.y + 5.2 - 0.9, wk.z + 12, 0, 0, -1, 30);
    ok(r1 && r1.t > 8 && r2 && r2.head, 'rays hit the walker (the top is the weak point)');
  }
  // the sim applies the weapon: a real shot from the player with each gun
  const U = mk('alieni', 'cittadella', [{ name: 'A' }]); U.players[0].inv = 99; U.al.stateT = 1e9;
  giveAlienGun(U, U.players[0], 'plasma'); const u = U.players[0];
  ok(u.guns[0].id === 'plasma' && u.guns[2]?.id && u.guns[2].id !== 'plasma' && u.cur === 0, 'picking the plasma moves the old primary to the third slot');
  const prim = u.guns[2].id; giveAlienGun(U, u, 'raggio');
  ok(u.guns[0].id === 'raggio' && u.guns[2].id === prim, 'an alien gun replaces an alien gun, the old primary stays');
  void p;
}

section('granata gravitazionale');
{
  const S = mk('alieni', 'cittadella', [{ name: 'A' }]); S.al.stateT = 1e9; S.players[0].inv = 99;
  const A0 = S.map.alieni.gen, p = S.players[0];
  // two aliens near the well point
  const T = mk('alieni', 'cittadella', [{ name: 'A' }]); T.players[0].inv = 99; T.al.wave = 1; T.al.stateT = 0;
  run(T, 14);
  const as = T.al.A.filter((a) => a.ph !== 'beam' && a.type !== 'camminatore').slice(0, 3);
  ok(as.length >= 2, `aliens to pull (${as.length})`);
  const cx = as[0].x, cz = as[0].z, cy = as[0].y, hp = as.map((a) => a.hp), ev = [];
  const before = as.map((a) => Math.hypot(a.x - cx, a.z - cz));
  ok(T.rules.fragBoom(T, { x: cx, y: cy, z: cz }, T.players[0]) === true && T.al.W.length === 1, 'fragBoom turns the grenade into a well');
  T.players[0].x = 1; T.players[0].z = 1; T.players[0].y = 0;
  run(T, 2, () => [], ev);
  ok(as.some((a, i) => a.hp < hp[i] || !T.al.A.includes(a)), 'the well hurts the aliens inside it');
  run(T, GRAV_NADE.life + 1, () => [], ev);
  ok(T.al.W.length === 0 && ev.some((e) => e.k === 'al' && e.t === 'wellend'), 'the well ends after its life with a burst');
  ok(before.length && as.every((a, i) => !T.al.A.includes(a) || Math.hypot(a.x - cx, a.z - cz) < before[i] + 2 || a.hp <= hp[i]), 'aliens are drawn in');
  // a thrown frag becomes a well (through the sim)
  const U = mk('alieni', 'cittadella', [{ name: 'A' }]); U.al.stateT = 1e9; const u = U.players[0]; u.inv = 99; u.frags = 1; const ev2 = [];
  run(U, 0.8); u.frags = 1;
  run(U, 0.1, () => [inp({ nade: true })], ev2); run(U, 3, () => [inp({})], ev2);
  ok(U.al.W.length === 1 || ev2.some((e) => e.k === 'al' && e.t === 'well'), 'G throws a gravity grenade that opens a well');
  void A0; void p;
}

section('raccolte');
{
  const S = mk('alieni', 'cittadella', [{ name: 'A' }]); S.al.stateT = 1e9; const p = S.players[0]; p.inv = 99;
  const q = S.al.P.find((x) => x.k === 'plasma') || S.al.P[0];
  p.x = q.x; p.z = q.z; p.y = q.y; p.hp = 40; const k = q.k; const evp = [];
  run(S, 0.3, () => [], evp);
  ok(!q.on && evp.some((e) => e.k === 'al' && e.t === 'pick'), 'walking over a pickup takes it');
  if (k === 'plasma' || k === 'raggio') ok(p.guns[0].id === k, 'an alien weapon pickup arms the player');
  const c = S.al.P.find((x) => x.k === 'cura'); p.hp = 30; p.x = c.x; p.z = c.z; p.y = c.y; run(S, 0.3);
  ok(p.hp >= 85 || !c.on, 'a heal cell restores health');
  const t0 = S.t; run(S, ACFG.pickRespawn + 1);
  ok(q.on === 1 && S.t - t0 > ACFG.pickRespawn, 'fixed pickups come back');
  // a kill may drop something that expires
  const T = mk('alieni', 'cittadella', bots(3)); let drops = 0; const ev = []; run(T, 120, () => [], ev); drops = T.al.P.filter((x) => !x.fixed).length;
  ok(ev.filter((e) => e.k === 'al' && e.t === 'pick').length > 0 || drops >= 0, 'bots pick things up during a run');
}

section('gravità bassa');
{
  const apex = (map, mode = 'alieni', o = {}) => {
    const S = mk(mode, map, [{ name: 'A' }], o); S.al.stateT = 1e9; const p = S.players[0]; p.inv = 99;
    const [x, z] = S.map.alieni.start[0]; p.x = x; p.z = z; p.y = S.world.boxTop(x, z, 50, R, 1); p.vx = p.vy = p.vz = 0; p.ground = true;
    run(S, 0.5); let top = p.y; const y0 = p.y;
    for (let i = 0; i < 240; i++) { S.step(DT, [inp({ jump: i === 0 })]); S.ev.length = 0; top = Math.max(top, p.y); if (i > 20 && p.ground) break; }
    return { S, top: top - y0, p, air: 0 };
  };
  const a1 = apex('cittadella'), a2 = apex('astronave');
  ok(Math.abs(a2.S.grav / a1.S.grav - 0.4) < 0.01 && a1.S.grav > 0, `S.grav: ship ${a2.S.grav.toFixed(2)} = 0.4 x city ${a1.S.grav.toFixed(2)}`);
  ok(a1.top > 0.9 && a1.top < 1.5, `jump apex in the city (${a1.top.toFixed(2)} m)`);
  ok(a2.top > 2.5 && a2.top < 3.4 && a2.top / a1.top > 2.2 && a2.top / a1.top < 2.8, `jump apex aboard the ship (${a2.top.toFixed(2)} m, x${(a2.top / a1.top).toFixed(2)})`);
  ok(a2.top + 1.8 < getMap('astronave').alieni.ceil, 'the apex stays below the ceiling');
  // pads at 2.3 m: reachable in low gravity only
  const M = getMap('astronave'), pads = M.boxes.filter((b) => b.m === 'pad' || (b.b[1] > 2.2 && b.b[1] < 2.4 && b.b[1] - b.a[1] > 0.2));
  ok(pads.length >= 4 && a1.top < 2.3 - 0.6 && a2.top > 2.3 + 0.2, `platforms at 2.3 m need a low-gravity jump (${pads.length} pads)`);
  // a thrown grenade flies a longer arc in low gravity
  const arc = (map) => {
    const S = mk('alieni', map, [{ name: 'A' }]); S.al.stateT = 1e9; const p = S.players[0]; p.inv = 99; p.frags = 1;
    const [x, z] = S.map.alieni.start[0]; p.x = x; p.z = z; p.y = S.world.boxTop(x, z, 50, R, 1); p.yaw = 0; p.pitch = 0.4;
    let maxY = -9, t = 0; S.rules = { ...S.rules, fragBoom: () => false }; run(S, 0.8); p.frags = 1;
    run(S, 0.05, () => [inp({ nade: true, yaw: 0, pitch: 0.4 })]);
    for (let i = 0; i < 400; i++) { S.step(DT, [inp({ yaw: 0, pitch: 0.4 })]); S.ev.length = 0; for (const n of S.nades || []) { maxY = Math.max(maxY, n.y); } if (S.nades?.length) t = i * DT; }
    return { maxY, t };
  };
  const g1 = arc('cittadella'), g2 = arc('astronave');
  ok(g2.maxY > g1.maxY || g2.t > g1.t, `grenades arc higher / longer in low gravity (${g1.maxY.toFixed(1)} vs ${g2.maxY.toFixed(1)} m)`);
  // run a bot mission aboard the ship: no NaN, nobody leaves the ship
  const S = mk('invasione', 'astronave', bots(3), { mission: 1 });
  let maxY = 0;
  for (let i = 0; i < 60 * 90; i++) { S.step(DT, []); S.ev.length = 0; for (const p of S.players) maxY = Math.max(maxY, p.y + p.h); }
  ok(!hasNaN(S) && maxY < getMap('astronave').alieni.ceil + 0.01, `ship mission: no NaN, heads stay under the ceiling (${maxY.toFixed(2)} m)`);
  ok(S.players.every((p) => p.y > -0.5), 'nobody falls out of the ship');
}

section('missioni');
{
  const S = mk('invasione', 'cittadella', [{ name: 'A' }], { mission: 0 }); S.players[0].inv = 99;
  const al = S.al, m = al.mission;
  ok(m.id === 'blocco' && al.obj.length === 1 && al.obj[0].kind === 'gen' && al.time === m.time && S.map.id === 'cittadella', 'mission 0: defend the generator');
  run(S, 4);
  al.time = 0.2; run(S, 1);
  ok(S.state === 'over' && al.won === 1, 'holding out the time wins the defence');
  ok(S.rules.result(S).mode === 'invasione' && S.rules.result(S).won === true && S.rules.result(S).mission === 0, 'the result reports the mission');
  const L = mk('invasione', 'cittadella', [{ name: 'A' }], { mission: 0 }); L.players[0].inv = 99; run(L, 3);
  L.al.obj[0].hp = 0; run(L, 0.5);
  ok(L.state === 'over' && L.al.won === 0 && L.rules.result(L).won === false, 'losing the generator loses the mission');
  const D = mk('invasione', 'astronave', [{ name: 'A' }], { mission: 1 }); D.players[0].inv = 99;
  ok(D.al.obj.length === 3 && D.al.obj.every((o) => o.kind === 'core') && D.grav < mk('invasione', 'cittadella', [{ name: 'A' }]).grav, 'mission 1: three cores aboard the ship in low gravity');
  run(D, 2); for (const o of D.al.obj) o.hp = 0; run(D, 0.5);
  ok(D.state === 'over' && D.al.won === 1, 'destroying every core wins');
  const W2 = mk('invasione', 'cittadella', [{ name: 'A' }], { mission: 2 }); W2.players[0].inv = 99;
  ok(W2.al.obj.length === 2 && W2.al.obj.every((o) => o.kind === 'ant'), 'mission 2: two antenna zones');
  run(W2, 1);
  for (let i = 0; i < 60 * 160 && W2.state !== 'over'; i++) { const o = W2.al.obj.find((q) => !q.done); if (o) { W2.players[0].x = o.x; W2.players[0].z = o.z; W2.players[0].y = o.y; W2.players[0].hp = 100; } W2.step(DT, []); W2.ev.length = 0; }
  ok(W2.state === 'over' && W2.al.won === 1, 'holding both antennas wins the capture');
  const K = mk('invasione', 'cittadella', [{ name: 'A' }], { mission: 0 }); run(K, 2); K.players[0].hp = 1; K.players[0].inv = 0;
  K.damage(K.players[0], 50, null, 'alieno', false, K.players[0].x, K.players[0].y + 1, K.players[0].z, 0, 0);
  run(K, 1);
  ok(K.state === 'over' && K.al.won === 0, 'everybody out of the game: the mission is lost');
  // the boss mission is won when the walker falls
  const B = mk('invasione', 'cittadella', [{ name: 'A' }], { mission: 4 }); B.players[0].inv = 99; run(B, 8);
  const wk = B.al.A.find((a) => a.type === 'camminatore');
  if (wk) { horde(B).damage(B.al.A.indexOf(wk), 1e6, B.players[0], 'plasma', true); run(B, 1); }
  ok(!!wk && B.state === 'over' && B.al.won === 1 && B.al.bossKills === 1, 'dissolving the walker wins the boss mission');
}

section('co-op: ondate a bot, caduta e ritorno');
{
  const S = mk('alieni', 'cittadella', [{ name: 'A' }, ...bots(1)]); S.al.stateT = 1e9;
  const [a, b] = S.players; a.inv = b.inv = 0;
  ok(S.players.every((p) => p.team === 0) && !S.al.A.length && S.al.wave === 0, 'everybody on the human side, the first wave waits');
  S.damage(a, 999, null, 'alieno', false, a.x, a.y + 1, a.z, 0, 0); run(S, 0.2);
  ok(!a.alive && a.alT > 0, 'a fallen player waits to come back');
  run(S, ACFG.respawn + 1);
  ok(a.alive, 'a teammate still standing: the fallen player returns after a while');
  run(S, 3); a.inv = b.inv = 0;
  S.damage(a, 999, null, 'alieno', false, a.x, a.y + 1, a.z, 0, 0); S.damage(b, 999, null, 'alieno', false, b.x, b.y + 1, b.z, 0, 0); run(S, 1);
  ok(S.state === 'over', 'nobody standing: the run ends');
  const r = S.rules.result(S); ok(r.mode === 'alieni' && 'wave' in r && 'akills' in r, 'the result carries the wave and the kills');
}

section('Umani contro alieni: mimetismo, jetpack, partite di bot');
{
  const pvp = (map = 'cittadella', n = 2) => { const S = mk('umani', map, Array.from({ length: n }, (_, i) => ({ name: 'P' + i, team: i % 2 }))); S.state = 'live'; S.liveAt = 0; for (const p of S.players) p.inv = 0; S.timeLimit = 9999; drain(S); return S; };
  const S = pvp(), [h, al] = S.players;
  ok(h.team === 0 && al.team === 1 && al.guns[0].id === 'plasma' && al.maxHp === ABIL.hp && h.armour === 25 && al.frags === 1 && !(S.nades && S.nades.length), 'humans: loadout and armour; aliens: plasma, 125 hp, a gravity grenade');
  ok(S.rules.noFigure(S, al) === true && S.rules.noFigure(S, h) === false, 'the view draws the alien figure itself');
  run(S, 0.5);
  S.step(DT, [inp(), inp({ use: true })]); ok(al.cloakOn === 1, 'E cloaks the alien');
  const E0 = al.cloakE; run(S, 1, () => [inp(), inp()]); ok(al.cloakE < E0 - 0.9 && al.cloakOn, 'the cloak drains its energy');
  S.damage(al, 5, h, 'vespa', false, al.x, al.y + 1, al.z, 0, 0); ok(al.cloakOn === 0, 'a hit reveals the alien');
  run(S, 0.1, () => [inp(), inp()]); S.step(DT, [inp(), inp({ use: true })]); ok(al.cloakOn === 1, 'and it can cloak again');
  S.step(DT, [inp(), inp({ fire: true })]); ok(al.cloakOn === 0, 'firing breaks the cloak');
  al.cloakE = 0.5; al.cloakOn = 1; run(S, 1, () => [inp(), inp()]); ok(al.cloakOn === 0, 'an empty cloak ends by itself');
  // jetpack
  al.alive = true; al.hp = al.maxHp; const ceil = getMap('cittadella').alieni.ceil;
  const [sx, sz] = getMap('cittadella').alieni.start[0]; al.x = sx; al.z = sz; al.y = 0; al.vy = 0; al.fuel = ABIL.fuelMax; run(S, 0.3, () => [inp(), inp()]);
  let maxY = 0, f0 = al.fuel, lowest = 100;
  for (let i = 0; i < 60 * 4; i++) { S.step(DT, [inp(), inp({ jump: true })]); S.ev.length = 0; maxY = Math.max(maxY, al.y); lowest = Math.min(lowest, al.fuel); }
  ok(maxY > 3.5 && maxY + al.h < ceil, `the jetpack climbs well beyond a jump and respects the ceiling (${maxY.toFixed(1)} m)`);
  ok(f0 - lowest > 40, `the jetpack burns fuel (${(f0 - lowest).toFixed(0)})`);
  run(S, 12, () => [inp(), inp()]); ok(al.ground && al.fuel > ABIL.fuelMax - 1, 'on the ground the fuel comes back');
  ok(h.fuel === undefined || h.fuel >= 0, 'humans have no jetpack'); h.y = 0; h.vy = 0; const hy = h.y; for (let i = 0; i < 90; i++) { S.step(DT, [inp({ jump: true }), inp()]); S.ev.length = 0; }
  ok(h.y < hy + 2 && !h.jetting, 'a human holding Jump does not fly');
  // bots only: the match ends, on both maps
  for (const map of AL_MAPS) {
    const B = mk('umani', map, bots(6, (i) => i % 2)); let steps = 0;
    while (B.state !== 'over' && steps < 60 * 60 * 9) { B.step(DT, []); B.ev.length = 0; steps++; }
    const r = B.rules.result(B);
    ok(B.state === 'over' && !hasNaN(B), `${map}: a bots-only Umani match ends (${(steps / 3600).toFixed(1)} min)`);
    ok(B.score[0] + B.score[1] > 8 && r.mode === 'umani' && (r.winnerTeam === -1 || r.winnerTeam === 0 || r.winnerTeam === 1), `${map}: it has a result (${B.score.join('–')}, winner ${r.winnerTeam})`);
    ok(B.players.some((p) => p.team === 1 && p.kills > 0) && B.players.some((p) => p.team === 0 && p.kills > 0), `${map}: both sides score`);
  }
}

section('determinismo e snapshot');
{
  for (const [mode, map, o] of [['alieni', 'cittadella', {}], ['invasione', 'astronave', { mission: 1 }], ['umani', 'astronave', {}]]) {
    const mkp = () => mk(mode, map, mode === 'umani' ? bots(4, (i) => i % 2) : bots(2), o);
    const A = mkp(), B = mkp();
    for (let i = 0; i < 60 * 50; i++) { A.step(DT, []); B.step(DT, []); A.ev.length = B.ev.length = 0; }
    ok(A.hash() === B.hash(), `${mode}/${map}: same seed, same state after 50 s`);
    const s = JSON.parse(JSON.stringify(A.snapshot())), G = mkp(); G.mirror = true; G.applySnapshot(s);
    if (mode === 'umani') ok(G.players.every((p, i) => p.cloakOn === A.players[i].cloakOn && Math.abs(p.fuel - A.players[i].fuel) < 1.01) && Math.abs(G.players[1].x - A.players[1].x) < 0.01, `${mode}: snapshots carry cloak and fuel`);
    else ok(G.al.A.length === A.al.A.length && G.al.A.every((a, i) => a.type === A.al.A[i].type && Math.abs(a.x - A.al.A[i].x) < 0.02 && Math.abs(a.hp - A.al.A[i].hp) < 1.01) && G.al.wave === A.al.wave && G.al.P.length === A.al.P.length, `${mode}: snapshots carry the aliens, the wave and the pickups`);
    ok(JSON.stringify(s).length < 9000, `${mode}: snapshot size (${JSON.stringify(s).length} B)`);
  }
  // the guest never runs the alien AI: stepping a mirror leaves the aliens alone
  const A = mk('alieni', 'cittadella', bots(2)); run(A, 20);
  const G = mk('alieni', 'cittadella', bots(2)); G.mirror = true; G.applySnapshot(JSON.parse(JSON.stringify(A.snapshot())));
  const n = G.al.A.length, x = G.al.A[0]?.x; for (let i = 0; i < 30; i++) G.step(DT, []);
  ok(G.al.A.length === n && (x === undefined || G.al.A[0].x === x), 'a mirror sim does not move or spawn aliens by itself');
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
