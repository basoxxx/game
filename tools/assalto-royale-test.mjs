// Assalto Baso — node tests of the Isola map, the terrain nav and the battle royale mode (no browser).
//   node tools/assalto-royale-test.mjs
// Isola: the build is deterministic and fast, every named place is dry land of the right biome, buildings stand on
// levelled pads, the hooks (airfield, harbour, sea, jungle) are there, players stand on the terrain and walk into
// houses and up their stairs. Terrain nav: built fast, paths between every pair of places, the floor loot of the
// buildings is reachable (upper floors included), bots on a terrain map walk a long path to its end.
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

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
