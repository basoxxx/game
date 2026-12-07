// Assalto Baso — node tests of the Isola map, the terrain nav and the battle royale mode (no browser).
//   node tools/assalto-royale-test.mjs
// Isola: the build is deterministic and fast, every named place is dry land of the right biome, buildings stand on
// levelled pads, the hooks (airfield, harbour, sea, jungle) are there, players stand on the terrain and walk into
// houses and up their stairs. Terrain nav: built fast, paths between every pair of places, the floor loot of the
// buildings is reachable (upper floors included), bots on a terrain map walk a long path to its end.
// Ultimo in Piedi (battle royale): the flyover, jump, glide and landing (also on a marked spot), the zone phases and
// damage, deterministic loot, pick-ups, the three weapon slots and the ammo pool, medkits, drops on elimination,
// bots-only matches (solo and pairs) that always end with one winner and a full ranking, online with two guests
// over an in-memory room (snapshots per guest with interest management, the guest's jump, the shared loot).
import { AssaltoSim, DT, blankInput } from '../src/assalto/sim.js';
import { getMap } from '../src/assalto/maps.js';
import { World } from '../src/assalto/world.js';
import { navFor } from '../src/assalto/nav.js';
import { ISOLA, buildIsola } from '../src/assalto/maps/isola.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);

section('Isola: costruzione, biomi, agganci');
const M = getMap('isola');
{
  ok(M.W === ISOLA.W && M.terrain.w === ISOLA.N && M.terrain.col?.length === ISOLA.N * ISOLA.N * 3, 'a 1024 m heightfield with ground colours');
  const M2 = buildIsola();
  let same = M2.boxes.length === M.boxes.length && M2.loot.length === M.loot.length && M2.props.length === M.props.length;
  for (let i = 0; same && i < M.terrain.h.length; i += 97) same = M.terrain.h[i] === M2.terrain.h[i];
  ok(same, 'the island is deterministic (two builds are identical)');
  ok(M2.buildMs < 1500, `built in ${M2.buildMs} ms`);
  ok(M.boxes.length > 1500 && M.loot.length > 250 && M.props.length > 800, `${M.boxes.length} boxes, ${M.loot.length} loot spots, ${M.props.length} props`);
  const W = new World(M);
  const want = { town: 'town', fields: 'fields', forest: 'forest', hills: 'hills', airfield: 'airfield', harbour: 'harbour', jungle: 'jungle' };
  for (const p of M.places) ok(W.ground(p.x, p.z) > 0.5 && M.biomeAt(p.x, p.z) === want[p.id], `${p.name}: dry ${M.biomeAt(p.x, p.z)} at ${W.ground(p.x, p.z).toFixed(1)} m`);
  ok(M.biomeAt(512, 20) === 'sea' && W.ground(512, 20) < -5 && M.biomeAt(512, 512) !== 'sea', 'sea round the island, deep past the shelf');
  const H = M.hooks;
  ok(H.airfield?.runway && Math.abs(W.ground((H.airfield.runway.x0 + H.airfield.runway.x1) / 2, (H.airfield.runway.z0 + H.airfield.runway.z1) / 2) - H.airfield.y) < 0.05, 'airfield hook: a flat runway');
  ok(H.harbour?.pier && H.harbour.docks.length && W.ground(H.harbour.docks[0].x, H.harbour.docks[0].z) < -0.3, 'harbour hook: a pier and docks in the water');
  ok(H.sea?.y === 0 && H.jungle?.r > 50, 'sea and jungle hooks');
  // pads: the foundation tops sit on levelled ground
  let worst = 0;
  for (const b of M.rects) { const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2; for (const [x, z] of [[b.x0 - 1, cz], [b.x1 + 1, cz], [cx, b.z0 - 1], [cx, b.z1 + 1]]) worst = Math.max(worst, Math.abs(W.ground(x, z) - b.y)); }
  ok(worst < 0.6, `the ground round every building is level with its floor (worst ${worst.toFixed(2)} m)`);
  ok(M.biomeAt && M.heightAt && typeof M.view === 'function' && typeof M.navBuild === 'function', 'map hooks for the view and the nav');
}

section('Isola: movimento sul terreno, case e scale');
{
  const S = new AssaltoSim({ seed: 2, mode: 'tutti', map: 'isola', players: [{ name: 'Tu' }] });
  const p = S.players[0], W = S.world;
  S.state = 'live';
  // drop onto a hill and stand
  p.x = 716; p.z = 330; p.y = 80; p.vy = 0;
  for (let i = 0; i < 360; i++) S.step(DT, [inp()]);
  ok(p.alive && Math.abs(p.y - W.ground(p.x, p.z)) < 0.05, `stands on the hillside (y ${p.y.toFixed(2)})`);
  // a two-floor house: walk in through the front door and up the stairs
  const b = M.rects.find((r) => r.k === 'house' && r.floors === 2 && r.town);
  const door = { x: b.x0 + (b.x1 - b.x0) * 0.55, z: b.z0 - 2 };
  const nav = S.nav || navFor(S.map, S.world);
  const inside = nav.nearest(b.x0 + 1.0, b.y + 3.1, b.z0 + 2, 3);
  ok(inside >= 0 && nav.y[inside] > b.y + 2.5, `a node on the upper floor (${inside >= 0 ? nav.y[inside].toFixed(2) : '-'})`);
  const from = nav.nearest(door.x, W.ground(door.x, door.z), door.z), path = nav.path(from, inside);
  ok(!!path && path.length > 5, `a path from the street to the upper floor (${path?.length} nodes)`);
  // follow it with the bot path follower
  const { Bot } = await import('../src/assalto/bots.js');
  p.x = nav.x[from]; p.z = nav.z[from]; p.y = nav.y[from]; p.vx = p.vz = p.vy = 0; p.bot = true; p.brain = new Bot(S, p); S.nav = nav;
  S.botGoal = () => ({ x: nav.x[inside], y: nav.y[inside], z: nav.z[inside], r: 0.8 });
  let reached = false;
  for (let i = 0; i < 60 * 40 && !reached; i++) { S.step(DT, []); if (p.y > b.y + 2.6 && Math.hypot(p.x - nav.x[inside], p.z - nav.z[inside]) < 1.5) reached = true; }
  ok(reached, `a bot walks in and climbs to the upper floor (at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)})`);
}

section('nav del terreno: rapida, collegata, bottino raggiungibile');
{
  const W = new World(M);
  const t0 = Date.now(), N = navFor(M, W), ms = Date.now() - t0;
  ok(N.terrain && N.n > 30000 && N.nCoarse > 20000, `${N.n} nodes (${N.nCoarse} coarse) in ${N.buildMs ?? ms} ms`);
  ok((N.buildMs ?? ms) < 4000, 'built in a few seconds at most');
  const P = M.places, src = N.nearest(P[0].x, W.ground(P[0].x, P[0].z), P[0].z), F = N.flow([src]);
  let all = true;
  for (const q of P) { const k = N.nearest(q.x, W.ground(q.x, q.z), q.z); if (k < 0 || F[k] > 1e8) { all = false; console.log('   unreachable place', q.id); } }
  ok(all, 'every named place is connected to the town');
  let t = Date.now(), n = 0;
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const a = N.nearest(P[i].x, W.ground(P[i].x, P[i].z), P[i].z), b = N.nearest(P[j].x, W.ground(P[j].x, P[j].z), P[j].z); if (N.path(a, b)) n++; }
  ok(n === P.length * (P.length - 1) / 2, `A* between every pair of places (${n}, ${Date.now() - t} ms)`);
  // loot inside buildings: a connected node within 1.5 m at the same floor
  let bad = 0, tot = 0;
  for (const l of M.loot) {
    const b = M.rects.find((r) => l.x >= r.x0 && l.x <= r.x1 && l.z >= r.z0 && l.z <= r.z1); if (!b) continue;
    tot++;
    const k = N.nearest(l.x, l.y, l.z);
    if (k < 0 || F[k] > 1e8 || Math.hypot(N.x[k] - l.x, N.z[k] - l.z) > 1.5 || Math.abs(N.y[k] - l.y) > 0.6) bad++;
  }
  ok(bad === 0 && tot > 150, `every indoor loot spot is reachable (${tot - bad}/${tot})`);
  t = Date.now();
  for (let i = 0; i < 200; i++) N.nearest(100 + i * 4, 5, 300 + i * 2);
  ok(Date.now() - t < 200, 'nearest() is cheap');
}

// ───────────────────────────── the battle royale mode
const { ZONE_PHASES, DMG_EVERY, zoneInit, zoneStart, zoneTick } = await import('../src/assalto/royale/zone.js');
const { Loot, RARITY } = await import('../src/assalto/royale/loot.js');
const { planeAt } = await import('../src/assalto/royale/flight.js');
const { AsHost, AsGuest } = await import('../src/assalto/online.js');
const { matchXp, MODES } = await import('../src/assalto/meta.js');
const { MODE_DEFS } = await import('../src/assalto/modes/index.js');
const humans = (n) => Array.from({ length: n }, (_, i) => ({ name: 'G' + i }));
const bots = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ bot: true, name: 'B' + (from + i) }));
const run = (S, secs, inputs = () => []) => { for (let i = 0; i < secs * 60 && S.state !== 'over'; i++) { S.step(DT, inputs(i)); S.ev.length = 0; } };

section('Ultimo in Piedi: registro, partenza, aereo e lancio');
{
  ok(MODE_DEFS.royale && MODES.royale && typeof MODE_DEFS.royale.view === 'function', 'the mode is registered (sim registry, menu entry, view plugin)');
  const S = new AssaltoSim({ seed: 4, mode: 'royale', map: 'isola', players: humans(3), ext: { brSpeed: 1 } });
  ok(S.players.every((p) => p.alive && p.brPh === 0 && p.guns.every((g) => !g) && p.cur === 3 && p.armour === 0), 'everyone starts on the plane with the knife only');
  ok(S.ffa && new Set(S.players.map((p) => p.team)).size === 3, 'solo: every player is a team of their own');
  run(S, 4.5);
  ok(S.state === 'live', 'the plane takes off after the intro');
  const p = S.players[0], q = S.players[1], P = S.br.plane;
  const a0 = planeAt(S);
  ok(Math.hypot(p.x - a0.x, p.z - a0.z) < 0.5 && Math.abs(p.y - (P.y - 2.5)) < 0.1, 'players ride along the flyover line');
  // player 1 marks a spot on the line, player 0 jumps by hand, player 2 waits for the end of the line
  const mu = 0.5, mx = Math.round(P.ax + (P.bx - P.ax) * mu), mz = Math.round(P.az + (P.bz - P.az) * mu);
  let jumpAt = -1;
  run(S, 8, (i) => { const r = [inp({ yaw: p.yaw }), inp({ yaw: q.yaw, buy: i === 0 ? `m:${mx},${mz}` : '' }), inp()]; if (i >= 300 && i < 304) { r[0].jump = true; if (jumpAt < 0) jumpAt = S.t; } return r; });
  ok(q.brMark && q.brMark[0] === mx && q.brMark[1] === mz, `the map mark arrives through the input (${q.brMark})`);
  ok(p.brPh === 1 || p.brPh === 2, `a press of jump leaves the plane (phase ${p.brPh})`);
  let landed = -1;
  for (let i = 0; i < 60 * 70 && landed < 0; i++) { S.step(DT, [inp({ yaw: p.yaw, mz: 1 }), inp({ yaw: q.yaw }), inp()]); S.ev.length = 0; if (p.brPh === 3) landed = S.t; }
  ok(landed > 0 && p.ground && Math.abs(p.y - S.world.boxTop(p.x, p.z, p.y + 0.1)) < 0.05, `free fall, parachute, landing (${(landed - jumpAt).toFixed(1)} s after the jump)`);
  run(S, 60);
  ok(q.brPh === 3 && Math.hypot(q.x - mx, q.z - mz) < 45, `the marked spot drops you over it (landed ${Math.hypot(q.x - mx, q.z - mz).toFixed(0)} m away)`);
  ok(S.players[2].brPh === 3, 'the end of the line drops whoever is left');
  ok(S.players.every((r) => r.brPh === 3 && r.y > -1.5), 'everyone is on foot, on the island');
}

section('Ultimo in Piedi: la zona, fasi e danno');
{
  // the phases: every next circle inside the current one, on land, shrinking to 0
  const S = new AssaltoSim({ seed: 9, mode: 'royale', map: 'isola', players: humans(2), ext: { brSpeed: 1 } });
  const Z = zoneInit(S, 512, 512, 560);
  zoneStart(S, Z);
  let okIn = true, okLand = true;
  const radii = [];
  for (let ph = 0; ph < ZONE_PHASES.length; ph++) {
    if (Z.ph !== ph || Z.st !== 'wait') { okIn = false; break; }
    if (Math.hypot(Z.nx - Z.x, Z.nz - Z.z) + Z.nr > Z.r + 1e-6) okIn = false;
    if (Z.nr > 20 && S.world.ground(Z.nx, Z.nz) < 0.3) okLand = false;
    radii.push(Z.nr);
    const P = ZONE_PHASES[ph];
    zoneTick(S, Z, P.wait - 0.01); if (Z.st !== 'wait') okIn = false;
    zoneTick(S, Z, 0.02); if (Z.st !== 'shrink') okIn = false;
    zoneTick(S, Z, P.shrink / 2); const mid = Z.r;
    if (!(mid < Z.ar && mid > Z.nr)) okIn = false;
    zoneTick(S, Z, P.shrink / 2 + 0.01);
  }
  ok(okIn, 'every circle fits in the one before; the wait announces it, the shrink slides to it');
  ok(okLand, 'the circles are centred on dry land');
  ok(Z.st === 'end' && Z.r === 0 && radii.join() === ZONE_PHASES.map((P) => P.r).join(), `the last circle is a point (${radii.join(' → ')})`);
  // damage: outside every half second at the phase's rate, armour does not help; inside nothing
  const T = new AssaltoSim({ seed: 9, mode: 'royale', map: 'isola', players: humans(2), ext: { brSpeed: 1 } });
  run(T, 4.2);
  for (const p of T.players) { p.brPh = 3; p.ground = true; p.vx = p.vy = p.vz = 0; }
  const Zt = T.br.zone;
  const [a, b] = T.players;
  Object.assign(Zt, { ph: 2, st: 'wait', t: 30, x: 540, z: 600, r: 40, ax: 540, az: 600, ar: 40, nx: 540, nz: 600, nr: 20, dps: 4 });
  T.br.plane.t0 = -1e6;   // the plane has gone
  a.x = 540; a.z = 600; a.y = T.world.boxTop(540, 600, 50); b.x = 640; b.z = 600; b.y = T.world.boxTop(640, 600, 50); b.armour = 100;
  const hpA = a.hp, hpB = b.hp;
  run(T, 3, () => [inp({ yaw: a.yaw }), inp({ yaw: b.yaw })]);
  ok(a.hp === hpA, 'inside the circle: no damage');
  ok(Math.abs((hpB - b.hp) - 4 * 3) <= 4 * DMG_EVERY / 60 + 0.01 && b.armour === 100, `outside: ${(hpB - b.hp).toFixed(1)} in 3 s at 4/s, armour untouched`);
  b.hp = 3; run(T, 1, () => [inp({ yaw: a.yaw }), inp({ yaw: b.yaw })]);
  ok(!b.alive && T.state === 'over' && T.br.win === a.team, 'the zone eliminates; the last one standing wins');
  const r = T.result;
  ok(r.winnerP === 0 && r.order[0] === 0 && r.places[1] === 2, `result: winner, order, places (${r.places})`);
  const xpWin = matchXp({ ...r, me: 0, kills: 0, won: true }), xpLast = matchXp({ ...r, me: 1, kills: 0, won: false });
  ok(xpWin > xpLast && xpLast >= 40, `XP by placement (${xpWin} / ${xpLast})`);
}

section('Ultimo in Piedi: bottino deterministico, raccolta, slot');
{
  const L1 = new Loot(M, 77), L2 = new Loot(M, 77), L3 = new Loot(M, 78);
  ok(L1.n0 > M.loot.length && L1.sig() === L2.sig(), `same seed, same loot (${L1.n0} items on ${M.loot.length} spots)`);
  ok(L1.sig() !== L3.sig(), 'another seed, other loot');
  const rar = [0, 0, 0, 0], kinds = {};
  for (const it of L1.it) { kinds[it.k] = (kinds[it.k] || 0) + 1; if (it.k === 'g') rar[it.r]++; }
  ok(rar.every((n) => n > 0) && rar[0] > rar[1] && rar[1] > rar[2] && rar[2] > rar[3], `rarities ${RARITY.map((x, i) => `${x.name} ${rar[i]}`).join(', ')}`);
  ok(['g', 'a', 'c', 'm', 'f', 's'].every((k) => kinds[k] > 0), `every kind of item (${JSON.stringify(kinds)})`);
  // the match's loot does not depend on what else used the PRNG
  const S1 = new AssaltoSim({ seed: 21, mode: 'royale', map: 'isola', players: humans(2) });
  const S2 = new AssaltoSim({ seed: 21, mode: 'royale', map: 'isola', players: [...humans(1), ...bots(7)] });
  ok(S1.br.loot.sig() === S2.br.loot.sig(), 'the loot of a seed is the same whatever the players');
  // pick-ups
  const S = S1; run(S, 4.2);
  const p = S.players[0], L = S.br.loot; p.brPh = 3;
  const gy = S.world.boxTop(530, 590, 50);
  const put = (o) => L.add({ x: 530, y: gy, z: 590, ...o });
  p.x = 530; p.z = 590; p.y = gy; p.ground = true; p.vx = p.vy = p.vz = 0;
  const g1 = put({ k: 'g', w: 'grifone', r: 2, mag: 37 }), am = put({ k: 'a', c: 'medie', n: 30 }), ar = put({ k: 'c', v: 75 }), md = put({ k: 'm', n: 1 });
  run(S, 0.3, () => [inp({ yaw: p.yaw })]);
  ok(p.brA.medie === 30 && p.armour === 75 && p.brMed === 1 && !L.it[am.id] && !L.it[ar.id] && !L.it[md.id], 'ammo, armour and medkits are picked up by walking over them');
  ok(L.it[g1.id] && !p.guns[0], 'guns stay on the floor until E');
  run(S, 0.1, (i) => [inp({ yaw: p.yaw, use: i < 3 })]);
  ok(p.guns[0]?.id === 'grifone' && p.guns[0].r === 2 && p.cur === 0 && p.guns[0].res === 30, `E takes the gun into the first slot (${p.guns[0]?.id}, reserve ${p.guns[0]?.res})`);
  put({ k: 'g', w: 'tuono', r: 0, mag: 7 }); run(S, 0.2, (i) => [inp({ yaw: p.yaw, use: i < 3 })]);
  put({ k: 'g', w: 'airone', r: 1, mag: 5 }); run(S, 0.2, (i) => [inp({ yaw: p.yaw, use: i < 3 })]);
  ok(p.guns.map((g) => g?.id).join() === 'grifone,tuono,airone', `three weapon slots (${p.guns.map((g) => g?.id)})`);
  run(S, 0.6, (i) => [inp({ yaw: p.yaw, slot: i === 0 ? 1 : -1 })]);
  put({ k: 'g', w: 'zanzara', r: 3, mag: 38 }); run(S, 0.2, (i) => [inp({ yaw: p.yaw, use: i < 3 })]);
  let dropped = null; L.near(p.x, p.z, 3, (it) => { if (it.k === 'g' && it.w === 'tuono') dropped = it; });
  ok(p.guns[1]?.id === 'zanzara' && p.guns[1].r === 3 && dropped, 'a fourth gun swaps with the one in hand, which drops');
  // the ammo pool: firing and reloading the grifone takes medium rounds
  run(S, 0.6, (i) => [inp({ yaw: p.yaw, slot: i === 0 ? 0 : -1 })]);
  const before = p.brA.medie;
  run(S, 1.2, (i) => [inp({ yaw: p.yaw, pitch: -1, fire: i < 30 })]);
  run(S, 4, (i) => [inp({ yaw: p.yaw, reload: i < 3 })]);
  ok(p.brA.medie < before && p.guns[0].res === p.brA.medie, `reloading draws from the pool (${before} → ${p.brA.medie})`);
  // healing: hold E 3 s
  p.x += 4; p.hp = 40; const meds = p.brMed;
  run(S, 3.3, () => [inp({ yaw: p.yaw, use: true })]);
  ok(p.hp === 90 && p.brMed === meds - 1, `a medkit: hold E for 3 s, +50 (${p.hp})`);
  // elimination: everything drops
  const n0 = L.count(); S.kill(p, S.players[1], 'grifone');
  let near = 0; L.near(p.x, p.z, 5, () => { near++; });
  ok(L.count() - n0 >= 5 && near >= 5 && p.guns.every((g) => !g), `an eliminated player drops what they carried (${L.count() - n0} items)`);
}

section('Ultimo in Piedi: partite di soli bot (sempre un vincitore)');
{
  const cases = [[16, 3, false], [24, 4, false], [16, 5, true], [20, 6, true]];
  for (const [n, seed, duo] of cases) {
    const t0 = Date.now();
    const S = new AssaltoSim({ seed, mode: 'royale', map: 'isola', players: bots(n), ext: { brSpeed: 2, duo } });
    run(S, 600);
    const r = S.result, alive = S.players.filter((p) => p.alive), T = new Set(alive.map((p) => p.team));
    const pl = [...new Set(S.players.map((p) => r.places[p.i]))].sort((a, b) => a - b);
    const teams = duo ? n / 2 : n;
    ok(S.state === 'over' && T.size <= 1 && S.br.win >= 0 && (T.size === 0 || T.has(S.br.win)), `${n} bots${duo ? ' in pairs' : ''} (seed ${seed}): one winner (${duo ? 'pair' : 'player'} ${S.br.win}) at ${S.t.toFixed(0)} s, ${Date.now() - t0} ms`);
    ok(pl.length === teams && pl[0] === 1 && pl[pl.length - 1] === teams, `placements 1..${teams}, one per ${duo ? 'pair' : 'player'}`);
    const kills = S.players.reduce((s, p) => s + p.kills, 0), shots = S.players.reduce((s, p) => s + p.shots, 0);
    ok(kills >= 2 && shots > 20, `the bots loot and fight (${kills} eliminations, ${shots} shots)`);
  }
  // deterministic
  const A = new AssaltoSim({ seed: 12, mode: 'royale', map: 'isola', players: bots(16), ext: { brSpeed: 3 } }), B2 = new AssaltoSim({ seed: 12, mode: 'royale', map: 'isola', players: bots(16), ext: { brSpeed: 3 } });
  run(A, 70); run(B2, 70);
  ok(A.hash() === B2.hash() && A.br.loot.sig() === B2.br.loot.sig(), 'same seed: the same match');
}

section('Ultimo in Piedi online: istantanee per ospite (interesse), ospite in volo');
{
  const DELAY = 3, q = [];
  let now = 0;
  const sizes = { bytes: 0, n: 0 };
  const mkRoom = (seat, isHost, peers) => {
    const ls = {};
    return {
      isHost, mySeat: seat, rtt: { 1: 100, 2: 100 },
      on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); },
      emit(ev, ...a) { for (const f of ls[ev] || []) f(...a); },
      send(k, d) { for (const to of peers) q.push({ at: now + DELAY, to, k, d: JSON.stringify(d), from: seat }); },
      sendFast(k, d) { this.send(k, d); },
      sendTo(s, k, d) { q.push({ at: now + DELAY, to: s, k, d: JSON.stringify(d), from: seat }); },
      sendFastTo(s, k, d) { const j = JSON.stringify(d); if (k === 'w') { sizes.bytes += j.length; sizes.n++; } q.push({ at: now + DELAY, to: s, k, d: j, from: seat }); },
    };
  };
  const rooms = [mkRoom(0, true, [1, 2]), mkRoom(1, false, [0]), mkRoom(2, false, [0])];
  const cfg = { seed: 31, mode: 'royale', map: 'isola', players: [{ name: 'H' }, { name: 'G1' }, { name: 'G2' }, ...bots(13)], ext: { brSpeed: 2 } };
  const HS = new AssaltoSim(cfg), G1 = new AssaltoSim(cfg), G2 = new AssaltoSim(cfg);
  const H = new AsHost(rooms[0], HS, { order: [0, 1, 2, ...Array(13).fill(-1)] });
  const GA = new AsGuest(rooms[1], G1, { me: 1 }), GB = new AsGuest(rooms[2], G2, { me: 2 });
  ok(G1.br.loot.sig() === HS.br.loot.sig(), 'the guests generate the same loot as the host');
  const pump = () => { for (let k = 0; k < q.length; k++) if (q[k].at <= now) { const m = q.splice(k--, 1)[0]; rooms[m.to].emit('msg', m.k, JSON.parse(m.d), m.from); } };
  const tick = (hi, g1, g2) => {
    now++; pump();
    GA.push(g1, DT); GB.push(g2, DT);
    HS.step(DT, [hi, H.input(1), H.input(2)]); for (const e of HS.ev) H.event(e); HS.ev.length = 0;
    H.update(DT); GA.update(); GB.update(); G1.ev.length = 0; G2.ev.length = 0;
  };
  const y1 = () => G1.players[1].yaw, y2 = () => G2.players[2].yaw;
  for (let i = 0; i < 60 * 6; i++) tick(inp(), inp({ yaw: y1() }), inp({ yaw: y2() }));
  ok(GA.ready && HS.state === 'live' && G1.state === 'live', 'guests get snapshots, the match is live');
  ok(Math.hypot(G1.players[1].x - HS.players[1].x, G1.players[1].z - HS.players[1].z) < 6, 'the guest rides the plane with the host');
  // guest 1 jumps
  for (let i = 0; i < 20; i++) tick(inp(), inp({ yaw: y1(), jump: i < 4 }), inp({ yaw: y2() }));
  for (let i = 0; i < 30; i++) tick(inp(), inp({ yaw: y1() }), inp({ yaw: y2() }));
  ok(HS.players[1].brPh >= 1 && G1.players[1].brPh >= 1 && HS.players[2].brPh === 0, `the guest's jump reaches the host, the other guest stays on board (${HS.players[1].brPh}/${G1.players[1].brPh}/${HS.players[2].brPh})`);
  for (let i = 0; i < 60 * 40; i++) tick(inp(), inp({ yaw: y1(), mz: 1 }), inp({ yaw: y2() }));
  const e = Math.hypot(G1.players[1].x - HS.players[1].x, G1.players[1].z - HS.players[1].z);
  ok(HS.players[1].brPh === 3 && G1.players[1].brPh === 3 && e < 1, `the guest glides and lands as the host sees it (${e.toFixed(2)} m)`);
  ok(G1.br.zone.st !== 'idle' && Math.abs(G1.br.zone.r - HS.br.zone.r) < 3, 'the zone reaches the guests');
  // interest: guest 1 is told only about the players near it
  const p1 = HS.players[1];
  const far = HS.players.filter((q2, i) => i !== 1 && q2.alive && Math.hypot(q2.x - p1.x, q2.z - p1.z) > 320);
  const hidden = far.filter((q2) => !G1.players[q2.i].alive).length;
  ok(far.length > 0 && hidden === far.length, `far players are left out of the guest's snapshots (${hidden}/${far.length} hidden)`);
  const full = JSON.stringify(H.snapshot()).length, per = sizes.bytes / Math.max(1, sizes.n);
  ok(per < full * 0.8, `interest management: ${Math.round(per)} bytes per guest snapshot instead of ${full}`);
  // loot taken on the host vanishes for the guests (the taken mask)
  const L = HS.br.loot; let id = -1; for (let i = 0; i < L.n0; i++) if (L.it[i]) { id = i; break; }
  L.remove(id); for (let i = 0; i < 10; i++) tick(inp(), inp({ yaw: y1() }), inp({ yaw: y2() }));
  ok(!G1.br.loot.it[id] && !G2.br.loot.it[id], 'loot taken on the host disappears for every guest');
  H.dispose(); GA.dispose(); GB.dispose();
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
