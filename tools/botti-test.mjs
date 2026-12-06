// Botti — node tests of the simulation, levels and CPU player (no browser).
//   node tools/botti-test.mjs
// Determinism and snapshot round-trip, blast rules (walls, crates, items, shield), chain reactions, kick, remote,
// sudden death, every adventure level structurally sound AND cleared by the autopilot, the CPU never kills
// itself with its own bomb when alone, full CPU battles finish at every difficulty, daily spec, store merge.
import { BottiSim, idx } from '../src/botti/sim.js';
import { W, H, FUSE, FLAME_T, CHAIN_T, TICK, LEVELS, dailySpec, levelStars, ITEMS } from '../src/botti/meta.js';
import { adventureLevel, dailyLevel, battleArena, connected } from '../src/botti/levels.js';
import { ARENAS } from '../src/botti/meta.js';
import { dangerMap } from '../src/botti/ai.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) { passes++; } else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const run = (S, sec, inputs = []) => { for (let i = 0; i < Math.round(sec * 60); i++) S.tick(inputs); };
const drain = (S) => { const e = S.ev.slice(); S.ev.length = 0; return e; };

// an empty test arena: border walls only, two players far apart, no crates
function lab(o = {}) {
  const S = new BottiSim({ seed: 5, mode: 'battaglia', arena: 'aperta', rounds: 9, roundTime: 999, players: [{ kind: 'human' }, { kind: 'human' }], ...o });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const b = x === 0 || y === 0 || x === W - 1 || y === H - 1; S.cells[idx(x, y)] = b ? 1 : 0; S.hidden[idx(x, y)] = 0; S.items[idx(x, y)] = 0; }
  S.state = 'play'; S.stT = 0; drain(S);
  const put = (p, x, y) => { p.x = x + 0.5; p.y = y + 0.5; };
  put(S.players[0], 1, 1); put(S.players[1], W - 2, H - 2);
  S.players.forEach((p) => { p.range = 2; p.bombs = 3; });
  return { S, put };
}
const bomb = (S, p, x, y) => { S.players[p].x = x + 0.5; S.players[p].y = y + 0.5; return S.placeBomb(S.players[p], x, y); };

section('determinismo e snapshot');
{
  const mk = (seed) => new BottiSim({ seed, mode: 'battaglia', arena: 'classica', rounds: 3, diff: 'difficile', players: [0, 1, 2, 3].map(() => ({ kind: 'cpu' })) });
  const a = mk(42), b = mk(42), c = mk(43);
  run(a, 40); run(b, 40); run(c, 40);
  ok(a.hash() === b.hash(), 'same seed -> same state after 40 s');
  ok(a.hash() !== c.hash(), 'different seed -> different state');
  // full snapshot restore then continue identically
  const s = a.snapshot(true), d = mk(42); d.applySnapshot(JSON.parse(JSON.stringify(s)));
  d.players.forEach((p, i) => { p.ai = null; a.players[i].ai = null; p.used = a.players[i].used; });
  ok(d.hash() === a.hash(), 'snapshot round-trip reproduces the hash');
  run(a, 10); run(d, 10);
  ok(d.hash() === a.hash(), 'restored sim keeps running in lockstep');
  const light = JSON.stringify(a.snapshot());
  ok(light.length < 2500, `network snapshot is small (${light.length} bytes)`);
  const adv1 = new BottiSim({ seed: 7, mode: 'avventura', level: 9, players: [{ kind: 'cpu' }] }), adv2 = new BottiSim({ seed: 7, mode: 'avventura', level: 9, players: [{ kind: 'cpu' }] });
  adv1.autopilot(0); adv2.autopilot(0); run(adv1, 30); run(adv2, 30);
  ok(adv1.hash() === adv2.hash(), 'adventure with enemies is deterministic');
  // step() with uneven frame times equals the same number of fixed ticks
  const e = mk(9), f = mk(9); let n = 0; for (let i = 0; i < 300; i++) n += e.step([0.013, 0.021, 0.017, 0.033][i % 4]); for (let i = 0; i < n; i++) f.tick([]);
  ok(e.hash() === f.hash(), 'variable dt accumulates into fixed ticks');
}

section('regole delle esplosioni');
{
  const { S } = lab();
  S.cells[idx(5, 3)] = 1; S.cells[idx(3, 5)] = 2; S.hidden[idx(3, 5)] = 2; S.items[idx(4, 3)] = 1;
  bomb(S, 0, 3, 3); S.players[0].x = 1.5; S.players[0].y = 1.5; S.players[0].range = 3;
  S.bombs[0].range = 3;
  run(S, FUSE + 0.05);
  const ev = drain(S), boom = ev.find((e) => e.t === 'boom');
  ok(boom && boom.x === 3 && boom.y === 3, 'the bomb goes off after its fuse');
  ok(S.fire[idx(4, 3)] > 0 && S.fire[idx(5, 3)] === 0 && S.fire[idx(6, 3)] === 0, 'the blast stops at a wall');
  ok(S.cells[idx(3, 5)] === 3 && S.fire[idx(3, 6)] === 0, 'a crate burns and stops the blast');
  ok(S.fire[idx(3, 0)] === 0 && S.fire[idx(1, 3)] > 0 && S.fire[idx(0, 3)] === 0, 'range in every direction, never through the border');
  ok(S.items[idx(4, 3)] === 0 && ev.some((e) => e.t === 'burnItem'), 'a power-up in the blast is destroyed');
  run(S, FLAME_T + 0.05);
  ok(S.cells[idx(3, 5)] === 0 && S.items[idx(3, 5)] === 2, 'the burnt crate reveals its power-up');
  ok(S.fire[idx(3, 3)] === 0, 'flames fade');
  ok(S.players[0].used === 0, 'the bomb returns to its owner');
  // flames kill, the shield saves once
  const L2 = lab(), S2 = L2.S; L2.put(S2.players[1], 6, 1); S2.players[1].shield = 1;
  bomb(S2, 0, 5, 1); S2.players[0].x = 3.5; S2.players[0].y = 3.5;
  run(S2, FUSE + 0.1);
  ok(S2.players[1].alive && !S2.players[1].shield && drain(S2).some((e) => e.t === 'shield'), 'the shield absorbs a blast');
  bomb(S2, 0, 5, 1); S2.players[0].x = 3.5; S2.players[0].y = 3.5; S2.players[1].inv = 0;
  run(S2, FUSE + 0.1);
  ok(!S2.players[1].alive, 'a second blast kills');
  ok(S2.players[0].kills === 1, 'the kill is credited to the bomber');
  // walls stop movement, bombs block once you have left them
  const L3 = lab(), S3 = L3.S, p = S3.players[0]; L3.put(p, 3, 3);
  S3.placeBomb(p, 3, 3);
  run(S3, 0.4, [{ mx: 1, my: 0 }]);
  ok(p.x > 4.2, 'you can walk off your own bomb');
  run(S3, 0.5, [{ mx: -1, my: 0 }]);
  ok(Math.round(p.x - 0.5) === 4, 'once off, the bomb blocks you');
}

section('reazioni a catena');
{
  const { S } = lab();
  bomb(S, 0, 3, 3); bomb(S, 0, 5, 3); bomb(S, 0, 5, 6);
  S.bombs[1].fuse = 9; S.bombs[2].fuse = 9; S.bombs[1].range = 3;
  S.players[0].x = 9.5; S.players[0].y = 9.5;
  const t0 = S.tickN; let times = [];
  for (let i = 0; i < 200 && times.length < 3; i++) { S.tick([]); for (const e of drain(S)) if (e.t === 'boom') times.push([S.tickN - t0, e.x, e.y, e.chain]); }
  ok(times.length === 3, `three bombs went off in a chain (${times.length})`);
  ok(times[0] && times[0][1] === 3 && times[1][1] === 5 && times[1][2] === 3 && times[2][2] === 6, 'in the right order: 3,3 -> 5,3 -> 5,6');
  const d1 = times[1][0] - times[0][0], d2 = times[2][0] - times[1][0];
  ok(Math.abs(d1 * TICK - CHAIN_T) < 2.5 * TICK && Math.abs(d2 * TICK - CHAIN_T) < 2.5 * TICK, `each link waits about CHAIN_T (${d1}, ${d2} ticks)`);
  // the danger map sees the chain coming
  const L = lab(), T = L.S; bomb(T, 0, 3, 3); bomb(T, 0, 5, 3); T.bombs[1].fuse = 9; T.bombs[0].fuse = 1;
  const D = dangerMap(T);
  ok(D.start[idx(5, 5)] < 1.2 && D.start[idx(5, 5)] > 0.9, 'the CPU danger map follows chain reactions');
}

section('calcio, telecomando, scudo');
{
  const { S, put } = lab(); const p = S.players[0]; p.kick = true; put(p, 2, 3);
  S.placeBomb(S.players[1], 4, 3); S.bombs[0].fuse = 9; S.players[1].x = 12.5; S.players[1].y = 11.5;
  run(S, 0.5, [{ mx: 1, my: 0 }]); run(S, 1.5);
  ok(drain(S).some((e) => e.t === 'kick'), 'walking into a bomb with the kick power kicks it');
  ok(S.bombs[0].cx === W - 2 && S.bombs[0].kx === 0, `the kicked bomb slides until it is blocked (at ${S.bombs[0].cx})`);
  const L = lab(), R = L.S, q = R.players[0]; q.remote = true; L.put(q, 3, 3);
  R.placeBomb(q, 3, 3); L.put(q, 8, 8);
  run(R, FUSE + 1);
  ok(R.bombs.length === 1, 'a remote bomb waits');
  R.tick([{ act: true }]); R.tick([{ act: false }]); R.tick([]);
  ok(R.bombs.length === 0 && drain(R).some((e) => e.t === 'boom'), 'the action button sets it off');
  // power-ups
  const L4 = lab(), P = L4.S, pp = P.players[0]; L4.put(pp, 3, 3);
  for (const [k, it] of [[4, 1], [5, 2], [6, 3], [7, 4], [8, 5], [9, 6]]) P.items[idx(k, 3)] = it;
  const b0 = pp.bombs, r0 = pp.range;
  run(P, 2.5, [{ mx: 1, my: 0 }]);
  ok(pp.bombs === b0 + 1 && pp.range === r0 + 1 && pp.speed === 1 && pp.kick && pp.remote && pp.shield === 1, 'every power-up does its job');
  ok(Object.keys(ITEMS).length === 6, 'six power-ups');
}

section('morte improvvisa e fine round');
{
  const S = new BottiSim({ seed: 3, mode: 'battaglia', arena: 'classica', rounds: 2, roundTime: 5, players: [{ kind: 'human' }, { kind: 'human' }] });
  run(S, 1.7); ok(S.state === 'play', 'intro then play');
  run(S, 6);
  const ev = drain(S);
  ok(S.hurry && ev.some((e) => e.t === 'hurry') && ev.some((e) => e.t === 'fall'), 'after the round time the arena shrinks');
  run(S, 60);
  ok(S.state === 'roundEnd' || S.round === 2, `the falling blocks end the round (${S.state}, round ${S.round})`);
  ok(S.wins.reduce((a, b) => a + b, 0) <= S.round, 'at most one win per round');
  // last one standing
  const T = new BottiSim({ seed: 4, mode: 'battaglia', arena: 'aperta', rounds: 1, players: [{ kind: 'human' }, { kind: 'human' }, { kind: 'human' }] });
  run(T, 1.7); T.players[1].alive = false; T.players[2].alive = false; run(T, 1);
  ok(T.state === 'roundEnd' && T.wins[0] === 1, 'the last one standing wins the round');
  run(T, 3); ok(T.state === 'over' && T.winner === 0, 'reaching the target wins the match');
}

section('livelli dell’avventura (struttura)');
{
  ok(LEVELS === 24, '24 levels');
  for (let n = 1; n <= LEVELS; n++) {
    const L = adventureLevel(n), boss = n % 6 === 0;
    const bad = [];
    if (!connected(L.cells)) bad.push('not connected');
    for (const [x, y] of [[1, 1], [2, 1], [1, 2]]) if (L.cells[idx(x, y)] !== 0) bad.push('spawn pocket');
    if (!boss && (!L.door || L.cells[idx(L.door[0], L.door[1])] !== 2)) bad.push('door not under a crate');
    if (boss !== !!L.boss) bad.push('boss');
    if (!L.enemies.length && !boss) bad.push('no enemies');
    for (const e of L.enemies) if (Math.abs(e.x - 1) + Math.abs(e.y - 1) < 5) bad.push('enemy near start');
    if (L.cells.filter((c) => c === 2).length < 8) bad.push('few crates');
    const again = adventureLevel(n); if (again.cells.join() !== L.cells.join()) bad.push('not deterministic');
    ok(!bad.length, `level ${n}: ${bad.join(', ')}`);
  }
  for (const A of ARENAS) for (const seed of [1, 2, 3]) { const L = battleArena(A.id, seed, 4); ok(connected(L.cells) && L.spawns.every(([x, y]) => L.cells[idx(x, y)] === 0), `arena ${A.id} seed ${seed} connected with free spawns`); }
}

section('ogni livello si può finire (autopilota)');
{
  let tot = 0;
  for (let n = 1; n <= LEVELS; n++) {
    let won = 0, tries = 0, t = 0;
    for (let seed = 1; seed <= 6 && won < 1; seed++) {
      const S = new BottiSim({ seed, mode: 'avventura', level: n, players: [{ kind: 'cpu' }] }); S.autopilot(0); tries++;
      let k = 0; while (!S.done && k < 60 * 300) { S.tick([]); S.ev.length = 0; k++; }
      if (S.state === 'won') { won++; t = S.time; }
    }
    tot += tries;
    ok(won > 0, `level ${n} cleared by the autopilot`);
    if (won) process.stdout.write(`  ${n}:${t.toFixed(0)}s/${tries}`);
  }
  console.log(`\n  (${tot} runs)`);
  const d = dailySpec(new Date(2026, 4, 3)), L = dailyLevel(d);
  ok(connected(L.cells) && L.door && L.enemies.length >= 2, 'daily level is sound');
  const S = new BottiSim({ seed: d.seed, mode: 'sfida', daily: d, players: [{ kind: 'cpu' }] }); S.autopilot(0);
  let k = 0; while (!S.done && k < 60 * 300) { S.tick([]); S.ev.length = 0; k++; }
  ok(S.state === 'won' || S.state === 'lost', `daily challenge plays to an end (${S.state})`);
}

section('la CPU non si fa saltare da sola');
{
  let deaths = 0, bombs = 0;
  for (const diff of ['facile', 'normale', 'difficile']) for (let seed = 1; seed <= 14; seed++) {
    const S = new BottiSim({ seed, mode: 'battaglia', arena: ARENAS[seed % ARENAS.length].id, rounds: 1, diff, roundTime: 999, players: [{ kind: 'cpu' }, { kind: 'human' }] });
    const dummy = S.players[1]; dummy.x = W - 1.5; dummy.y = H - 1.5;
    for (let n = 0; n < 60 * 50 && S.players[0].alive; n++) { dummy.inv = 1e9; S.tick([]); for (const e of drain(S)) { if (e.t === 'place' && e.p === 0) bombs++; if (e.t === 'die' && e.p === 0) deaths++; } }
  }
  ok(deaths === 0, `a lone CPU never dies by its own bombs (${deaths} deaths)`);
  ok(bombs > 120, `and it does drop bombs (${bombs})`);
}

section('battaglie tra CPU');
{
  for (const diff of ['facile', 'normale', 'difficile']) {
    let done = 0, rounds = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const S = new BottiSim({ seed, mode: 'battaglia', arena: ARENAS[seed].id, rounds: 2, diff, players: [0, 1, 2, 3].map(() => ({ kind: 'cpu' })) });
      let n = 0; while (S.state !== 'over' && n < 60 * 60 * 10) { S.tick([]); for (const e of drain(S)) if (e.t === 'roundEnd') rounds++; n++; }
      if (S.state === 'over' && S.winner >= 0) done++;
      ok(S.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), 'no NaN');
    }
    ok(done === 3, `${diff}: 4-CPU matches reach a winner (${done}/3, ${rounds} rounds)`);
  }
  // difficile beats facile more often than not
  let hard = 0, easy = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const S = new BottiSim({ seed, mode: 'battaglia', arena: 'classica', rounds: 1, diff: 'facile', players: [{ kind: 'cpu' }, { kind: 'cpu' }] });
    const h = seed % 2; S.players[h].diff = 'difficile'; // per-seat skill override
    let n = 0; while (S.state !== 'over' && n < 60 * 60 * 4) { S.tick([]); S.ev.length = 0; n++; }
    if (S.winner === h) hard++; else if (S.winner === 1 - h) easy++;
  }
  ok(hard > easy, `difficile >= facile in duels (${hard}-${easy})`);
}

section('sfida del giorno, stelle, salvataggi');
{
  const a = dailySpec(new Date(2026, 0, 15)), b = dailySpec(new Date(2026, 0, 15)), c = dailySpec(new Date(2026, 0, 16));
  ok(a.key === b.key && a.seed === b.seed && a.twist.id === b.twist.id, 'dailySpec is stable for a date');
  ok(a.key !== c.key, 'and changes the next day');
  ok(levelStars({ deaths: 0, time: 10, par: 20 }) === 3 && levelStars({ deaths: 0, time: 30, par: 20 }) === 2 && levelStars({ deaths: 2, time: 10, par: 20 }) === 1, 'stars');
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
  const { btLoad, btSave, levelOpen } = await import('../src/botti/store.js');
  mem.baso_botti_v1 = JSON.stringify({ stars: { 1: 2 }, seats: ['pad0'], chars: [3, 9] });
  const p = btLoad();
  ok(p.stars[1] === 2 && p.seats[0] === 'pad0' && p.seats[1] === 'cpu' && p.chars[0] === 3 && p.chars[1] === 1 && p.diff === 'normale', 'store merges old saves with defaults');
  ok(levelOpen(p, 2) && !levelOpen(p, 3), 'levels unlock in order');
  btSave({ ...p, wins: 3 }); ok(btLoad().wins === 3, 'store saves');
  mem.baso_botti_v1 = '{broken'; ok(btLoad().games === 0, 'a broken save falls back to defaults');
}

console.log(fails ? `\n✗ ${fails} failed, ${passes} passed` : `\n✓ Botti: ${passes} checks passed`);
process.exit(fails ? 1 : 0);
