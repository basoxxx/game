// Serpentone simulation tests (no browser): node tools/serpentone-test.mjs
// Growth, boost cost, path following, body / head / wall collisions, food spill, power-ups, AI survival,
// every mode's end rule and determinism.
import { Sim, radiusOf, lengthOf, START_MASS, HS } from '../src/serpentone/sim.js';
import { dailySpec, MODES, ARENAS } from '../src/serpentone/meta.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.error('FAIL', msg); } else if (process.env.V) console.log('ok  ', msg); };
const run = (sim, sec, dt = 1 / 30) => { for (let t = 0; t < sec && !sim.over; t += dt) sim.step(dt); };
const quiet = (o = {}) => new Sim({ seed: 7, rivals: 0, ...o });

// --- growth: eating food grows mass, radius and length
{
  const s = quiet(); const p = s.players[0];
  for (let i = 0; i < s.fa.length; i++) if (s.fa[i]) s.killFood(i);
  p.input.ta = p.a;
  const m0 = p.m, L0 = p.L;
  for (let k = 1; k <= 12; k++) s.spawnFood(p.x + Math.cos(p.a) * k * 1.5, p.z + Math.sin(p.a) * k * 1.5, 2, 0xffffff);
  run(s, 2);
  ok(p.m >= m0 + 23.9, `eating 12 pellets x2 grows mass (${m0} -> ${p.m.toFixed(1)})`);
  ok(p.eaten >= 12, `eaten counter >= 12 (${p.eaten})`);
  ok(p.L > L0 && p.r >= radiusOf(m0), 'length and radius grow');
  ok(radiusOf(4000) <= 3.4 && lengthOf(1e6) < 4096 * HS, 'size caps');
}
// --- path following: the body sample at arc s lies on the recorded path and at ~s from the head along a straight run
{
  const s = quiet(); const p = s.players[0];
  p.input.ta = p.a; run(s, 1.5);
  const q = [0, 0]; p.sample(5, q);
  ok(Math.abs(Math.hypot(q[0] - p.x, q[1] - p.z) - 5) < 0.05, 'straight body: sample(5) is 5 units behind');
  // circle: body stays on the circle the head drew
  p.input.ta = null; p.input.turn = 1; run(s, 3);
  const cx = [], cz = [];
  for (let d = 1; d < 6; d += 1) { p.sample(d, q); cx.push(q[0]); cz.push(q[1]); }
  ok(cx.every((x, i) => Number.isFinite(x) && Number.isFinite(cz[i])), 'samples are finite while turning');
}
// --- boost spends length and drops food
{
  const s = quiet(); const p = s.players[0]; p.m = 100; p.input.ta = p.a; p.input.boost = true;
  const f0 = s.nFood; const x0 = p.x, z0 = p.z;
  for (let i = 0; i < s.fa.length; i++) if (s.fa[i]) s.killFood(i);
  p.x = 0; p.z = 0; p.a = 0; p.input.ta = 0;
  run(s, 1.5);
  ok(p.m < 100, `boost costs mass (${p.m.toFixed(1)})`);
  ok(s.nFood > 0, 'boost drops food behind');
  ok(p.boostT > 1.2, 'boost time tracked');
  void f0; void x0; void z0;
}
// --- head into a body: the head's owner dies, the other gets the kill, the body becomes food
{
  const s = new Sim({ seed: 3, rivals: 1 }); const p = s.players[0], r = s.snakes[1];
  for (let i = 0; i < s.fa.length; i++) if (s.fa[i]) s.killFood(i);
  r.ai = false; r.spawn(0, 0, 0, 200); r.input.ta = 0; // long rival heading +x along z=0
  run(s, 1);
  p.spawn(r.x - 8, -12, Math.PI / 2, 20); p.input.ta = Math.PI / 2; p.spawnT = 0; r.spawnT = 0; // player crosses its body
  const before = s.nFood;
  run(s, 2.5);
  ok(!p.alive || p.deaths > 0, 'player hitting a body dies');
  ok(r.kills === 1, `rival credited with the kill (${r.kills})`);
  ok(s.events.some((e) => e.t === 'die' && e.s === p.id && e.by === r.id && e.why === 'body'), 'die event names killer');
  ok(s.nFood > before, 'dead snake spills food');
}
// --- head to head: the smaller one dies
{
  const s = new Sim({ seed: 4, rivals: 1 }); const p = s.players[0], r = s.snakes[1];
  r.ai = false; p.spawn(-10, 0, 0, 80); r.spawn(10, 0, Math.PI, 30); p.input.ta = 0; r.input.ta = Math.PI; p.spawnT = r.spawnT = 0;
  run(s, 1.5);
  ok(p.alive && r.deaths === 1, 'head-on: smaller dies, bigger lives');
}
// --- wall kills
{
  const s = quiet(); const p = s.players[0]; p.spawn(s.R - 5, 0, 0, 20); p.input.ta = 0; p.spawnT = 0;
  run(s, 1.5);
  ok(p.deaths === 1 && s.events.some((e) => e.t === 'die' && e.why === 'wall'), 'the arena wall kills');
}
// --- ghost passes through bodies
{
  const s = new Sim({ seed: 3, rivals: 1 }); const p = s.players[0], r = s.snakes[1];
  r.ai = false; r.spawn(0, 0, 0, 200); r.input.ta = 0; run(s, 1);
  p.spawn(r.x - 8, -12, Math.PI / 2, 20); p.input.ta = Math.PI / 2; p.spawnT = r.spawnT = 0;
  p.power = { type: 'ghost', t: 5, dur: 5 };
  run(s, 2.5);
  ok(p.alive && p.deaths === 0, 'ghost crosses bodies unharmed');
}
// --- power-up pickup
{
  const s = quiet(); const p = s.players[0]; p.input.ta = p.a;
  s.items.push({ x: p.x + Math.cos(p.a) * 4, z: p.z + Math.sin(p.a) * 4, type: 'double', t: 0, id: 99 });
  run(s, 1);
  ok(p.power?.type === 'double' && p.powers === 1, 'power-up picked up');
  const m0 = p.m; s.spawnFood(p.x + Math.cos(p.a) * 2, p.z + Math.sin(p.a) * 2, 1, 0); run(s, 0.5);
  ok(p.m - m0 >= 1.9, 'x2 doubles food value');
}
// --- respawn in Classica; one life in Sopravvivenza; battle ring shrinks and ends with one survivor
{
  const s = quiet(); const p = s.players[0]; s.kill(p, null, 'test'); run(s, 3);
  ok(p.alive && p.deaths === 1 && p.m < START_MASS + 15, `classica: player respawns small (${p.m.toFixed(1)})`);
  const v = new Sim({ seed: 5, mode: 'sopravvivenza' }); v.kill(v.players[0], null, 'test'); run(v, 0.2);
  ok(v.over && v.result.why === 'dead', 'sopravvivenza ends on death');
  const b = new Sim({ seed: 6, mode: 'battaglia', diff: 'difficile' }); b.autopilot(b.players[0]);
  run(b, 60);
  ok(b.ring < b.R, `battaglia: the ring closes (${b.ring.toFixed(0)}/${b.R})`);
  run(b, 400);
  ok(b.over, `battaglia ends (${b.result?.why}, t=${b.time.toFixed(0)}s, alive ${b.snakes.filter((x) => x.alive).length})`);
}
// --- classica ends on time with a ranking; AI survive reasonably and grow
{
  const s = new Sim({ seed: 11, mode: 'classica', diff: 'normale' }); s.autopilot(s.players[0]);
  const t0 = performance.now();
  run(s, 200, 1 / 30);
  const ms = performance.now() - t0;
  ok(s.over && s.result.why === 'time' && s.result.ranking.length === 12, 'classica ends on time with 12 ranked');
  const deaths = s.snakes.reduce((a, x) => a + x.deaths, 0);
  ok(deaths < 60, `AI deaths in 3 min reasonable (${deaths})`);
  ok(Math.max(...s.snakes.map((x) => x.best)) > 150, `someone grows big (${Math.max(...s.snakes.map((x) => x.best)).toFixed(0)})`);
  ok(ms < 15000, `3 simulated minutes in ${ms.toFixed(0)} ms`);
  console.log(`  classica 3 min: ${ms.toFixed(0)} ms, deaths ${deaths}, kills ${s.snakes.reduce((a, x) => a + x.kills, 0)}, best ${Math.max(...s.snakes.map((x) => x.best)).toFixed(0)}, player pos ${s.result.players[0].pos}`);
  // difficulty: an obstacle course of big scripted circling snakes; nobody crashes into them, harder rivals eat more
  const course = (d) => {
    let crashes = 0, eaten = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const q = new Sim({ seed, diff: d, rivals: 10, missions: false });
      q.kill(q.players[0], null, 'x'); q.players[0].respawnT = 1e9;
      const S = q.snakes.slice(1);
      S.slice(0, 6).forEach((s, i) => { s.ai = false; s.spawn(Math.cos(i) * 70, Math.sin(i) * 70, i, 400); s.input.turn = i & 1 ? 0.35 : -0.35; });
      for (let t = 0; t < 60; t += 1 / 30) { q.step(1 / 30); for (const e of q.events) if (e.t === 'die' && q.snakes[e.s].ai && (e.by < 0 || !q.snakes[e.by].ai)) crashes++; q.events.length = 0; for (const s of S.slice(0, 6)) if (!s.alive) s.respawnT = 1e9; }
      eaten += S.slice(6).reduce((a, s) => a + s.eaten, 0);
    }
    return { crashes, eaten };
  };
  const E = course('facile'), H = course('difficile');
  ok(H.crashes <= 3 && E.crashes <= 4, `rivals dodge big bodies and the wall (crashes: hard ${H.crashes}, easy ${E.crashes})`);
  ok(H.eaten > E.eaten, `hard rivals eat more (${H.eaten} vs ${E.eaten})`);
  // a free-for-all of rivals only: a sharper pack must not die more often than the normal one (hunting each other)
  const pack = (d) => { let n = 0; for (const seed of [1, 2, 3, 4]) { const q = new Sim({ seed, mode: 'classica', diff: d, missions: false }); q.kill(q.players[0], null, 'x'); q.players[0].respawnT = 1e9; for (let t = 0; t < 90; t += 1 / 30) { q.step(1 / 30); for (const e of q.events) if (e.t === 'die' && q.snakes[e.s].ai) n++; q.events.length = 0; } } return n; };
  const dn = pack('normale'), dh = pack('difficile');
  ok(dh <= dn * 1.1 + 2, `hard rivals do not die more than normal ones (${dh} vs ${dn})`);
}
// --- duo: two players, both respawn
{
  const s = new Sim({ seed: 8, mode: 'duo' });
  ok(s.players.length === 2 && s.snakes.length === 2 + MODES.duo.rivals, 'duo has two players');
  run(s, 5);
  ok(s.players.every((p) => p.alive || p.respawnT > 0), 'duo players alive or respawning');
}
// --- determinism: same seed, same story
{
  const a = new Sim({ seed: 42 }), b = new Sim({ seed: 42 });
  a.autopilot(a.players[0]); b.autopilot(b.players[0]);
  run(a, 30); run(b, 30);
  ok(a.snakes.every((s, i) => s.x === b.snakes[i].x && s.m === b.snakes[i].m), 'deterministic for a seed');
}
// --- daily spec and every arena / mode boots
{
  const d1 = dailySpec(new Date(2026, 10, 19)), d2 = dailySpec(new Date(2026, 10, 19)), d3 = dailySpec(new Date(2026, 10, 20));
  ok(JSON.stringify(d1) === JSON.stringify(d2) && d1.key !== d3.key, 'daily spec stable per day');
  for (const ar of Object.keys(ARENAS)) for (const m of Object.keys(MODES)) { const s = new Sim({ seed: 2, arena: ar, mode: m, twist: d1.twist }); run(s, 2); ok(!s.over && s.nFood > 100, `${m} @ ${ar} runs`); }
  ok(new Sim({ seed: 1 }).missions.length === 3, 'three missions');
}
// --- near miss: grazing a rival's body (within r*1.5, outside the kill radius) refunds a little length once per ~1.2 s; farther or closer does not
{
  const setup = (off) => {
    const s = new Sim({ seed: 3, rivals: 1, missions: false }); const p = s.players[0], r = s.snakes[1];
    r.ai = false; r.spawn(0, 0, 0, 200); r.input.ta = 0; run(s, 1);
    p.spawn(r.x - 14, r.z + off, 0, 20); p.input.ta = 0; p.spawnT = r.spawnT = 0;
    return { s, p, m0: p.m };
  };
  const pass = (off) => { const c = setup(off); run(c.s, 1.2); return { p: c.p, gain: c.p.m - c.m0 }; };
  const a = pass(2.4), far = pass(3.4), hit = pass(1.5);
  ok(a.p.alive && a.p.near === 1 && a.gain >= 1.4, `near miss counted with a length refund (near ${a.p.near}, +${a.gain.toFixed(1)})`);
  ok(far.p.near === 0 && far.p.alive, 'a wide pass is not a near miss');
  ok(!hit.p.alive && hit.p.near === 0, 'a collision is not a near miss');
  const c = setup(2.4); c.s.missions = [{ id: 'near', n: 1, coins: 5, text: 't', have: 0, done: false }]; run(c.s, 1.2);
  ok(c.s.missions[0].done, 'the "near" mission completes');
}

// --- Vulcano: an erupting vent shrinks whoever sits on it (never kills); a quiet vent does nothing; the AI steers around erupting vents
{
  const s = new Sim({ seed: 5, rivals: 0, arena: 'vulcano', missions: false }), p = s.players[0];
  ok(s.zones.length >= 5 && s.zones.every((q) => q.kind === 'lava'), `vulcano has lava vents (${s.zones.length})`);
  const q = s.zones[0]; for (let i = 0; i < s.fa.length; i++) if (s.fa[i]) s.killFood(i);
  s.time = VENT_ON_T(q, s, 1); p.spawn(q.x, q.z, 0, 80); p.spawnT = 0; p.input.ta = null; p.m = 80;
  s.refill = () => {};
  const m0 = p.m; s.hazards(0.5);
  ok(s.zoneLevel(q) === 1 && p.m < m0 - 2, `erupting vent shrinks (${m0} -> ${p.m.toFixed(1)})`);
  ok(s.events.some((e) => e.t === 'burn'), 'burn event');
  s.time = VENT_ON_T(q, s, 0); const m1 = p.m; s.hazards(0.5);
  ok(s.zoneLevel(q) === 0 && p.m === m1, 'quiet vent is harmless');
  p.m = 11; s.time = VENT_ON_T(q, s, 1); s.hazards(5);
  ok(p.alive && p.m >= START_MASS * 0.9 - 1e-6, 'lava never kills outright (mass floor)');
  const na = new Sim({ seed: 5, rivals: 0 }); ok(na.zones.length === 0, 'no hazards in other arenas');
}
function VENT_ON_T(q, s, on) { // a sim time at which vent q is erupting (1) or fully quiet (0)
  for (let t = 0; t < 10; t += 0.05) { s.time = t; const l = s.zoneLevel(q); if (on ? l === 1 : l === 0) return t; }
  return 0;
}
// --- Ghiaccio: ice patches cut the turn rate
{
  const turn = (arena) => {
    const s = new Sim({ seed: 9, rivals: 0, arena, missions: false }), p = s.players[0];
    for (let i = 0; i < s.fa.length; i++) if (s.fa[i]) s.killFood(i);
    const q = s.zones[0]; if (q) p.spawn(q.x, q.z, 0, 20); else p.spawn(0, 0, 0, 20);
    p.spawnT = 0; p.input.ta = Math.PI / 2; s.time = 0;
    s.step(1 / 30); s.step(1 / 30); s.step(1 / 30);
    return { a: p.a, slip: p.slip, s };
  };
  const g = turn('ghiaccio'), n = turn('giardino');
  ok(g.s.zones.length >= 5 && g.s.zones.every((z) => z.kind === 'ice'), 'ghiaccio has ice patches');
  ok(g.slip === true && g.a < n.a * 0.6, `ice cuts turn rate (${g.a.toFixed(3)} vs ${n.a.toFixed(3)})`);
}
// --- big food pile finder
{
  const s = quiet(); for (let i = 0; i < s.fa.length; i++) if (s.fa[i]) s.killFood(i);
  ok(s.bigPile(40) === null, 'no pile when empty');
  for (let k = 0; k < 30; k++) s.spawnFood(60 + (k % 5), -40 + Math.floor(k / 5), 3, 0xffffff);
  const b = s.bigPile(40); ok(b && Math.abs(b.x - 62) < 8 && Math.abs(b.z + 38) < 8 && b.v >= 80, `finds the pile (${b && b.x.toFixed(0)},${b && b.z.toFixed(0)} v${b && b.v})`);
}
// --- touch steering: releasing the button goes straight, it does not finish another 1.2 rad of turn
{
  const s = quiet(), p = s.players[0]; p.ai = false; s.place(p, 40); p.a = p.ta = 0; p.x = p.z = 0;
  const run = (turn, secs) => { p.input = { ta: null, turn, boost: false }; for (let t = 0; t < secs; t += 1 / 60) s.move(p, 1 / 60); };
  run(1, 0.15); const a = p.a; run(0, 0.6);
  ok(a > 0.2 && Math.abs(p.a - a) < 0.02, `steering stops on release (${a.toFixed(2)} → ${p.a.toFixed(2)})`);
  p.input = { ta: 1, turn: 0, boost: false }; s.move(p, 1 / 60); p.input.ta = null; for (let t = 0; t < 1; t += 1 / 60) s.move(p, 1 / 60);
  ok(Math.abs(p.a - 1) < 0.02, 'a stick heading is still completed after letting go');
}
// --- comeback: a player starts again with a fifth of the lost length (capped), never less than the start
{
  for (const [m, want] of [[20, START_MASS], [500, 100], [4000, 250]]) {
    const s = quiet(), p = s.players[0]; p.m = m; s.kill(p, null, 'wall'); p.respawnT = 0.01; s.waitRespawn(p, 1);
    ok(p.alive && p.m === want, `lost at ${m} → back with ${p.m}`);
  }
}
console.log(`${n - fails}/${n} ok`);
process.exit(fails ? 1 : 0);
