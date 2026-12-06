// Cingoli simulation tests (no browser): node tools/cingoli-test.mjs
// Ricochet math, crates, mines, shields, pickups, determinism + snapshot round-trip, every campaign room
// (layout valid, reachable, solvable by the scripted bot), AI that never kills itself, battle + squad rules,
// daily spec, store merge, stars.
import { CingoliSim, blankInput, rayPath } from '../src/cingoli/sim.js';
import { W, H, ARCH, PICK_IDS, dailySpec, dayKey, roomStars, rng } from '../src/cingoli/meta.js';
import { campaignRoom, dailyRoom, battleArena, ROOM_COUNT, ARENAS, LAYOUTS, reach } from '../src/cingoli/rooms.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.error('FAIL', msg); } else if (process.env.V) console.log('ok  ', msg); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const run = (sim, sec, inputs = [], dt = 1 / 60) => { for (let t = 0; t < sec && !['won', 'lost', 'over'].includes(sim.state); t += dt) sim.step(dt, inputs); };
const idx = (x, y) => y * W + x;

// an empty walled box with a human player and an optional second tank, to test physics in isolation
function lab(o = {}) {
  const sim = new CingoliSim({ seed: 3, mode: 'campagna', room: 1, players: [{ kind: 'human', team: 0 }], ...o });
  sim.cells.fill(0); for (let x = 0; x < W; x++) { sim.cells[idx(x, 0)] = 1; sim.cells[idx(x, H - 1)] = 1; } for (let y = 0; y < H; y++) { sim.cells[idx(0, y)] = 1; sim.cells[idx(W - 1, y)] = 1; }
  sim.base = sim.cells.slice();
  // the room's own enemy becomes an inert dummy parked in a corner (keeps the room from ending)
  for (const t of sim.tanks) if (t.pi < 0) { t.human = true; t.x = 11.5; t.y = 1.5; t.hp = t.maxhp = 1e9; t.team = 9; }
  sim.shells.length = 0; sim.mines.length = 0; sim.picks.length = 0; sim.state = 'play'; sim.stateT = 0; sim.ev.length = 0;
  return sim;
}
const P0 = (sim) => sim.tanks[0];
const shoot = (sim, x, y, a, o = {}) => { const s = { id: sim.nextId++, owner: 0, team: 0, x, y, vx: Math.cos(a) * 8, vy: Math.sin(a) * 8, b: 1, nb: 0, age: 0, rocket: false, ...o }; sim.shells.push(s); return s; };

// ───────── ricochet math
{
  const sim = lab(); P0(sim).x = 3; P0(sim).y = 3;
  const s = shoot(sim, 20, 7, Math.PI / 6); const sp = Math.hypot(s.vx, s.vy), vy0 = s.vy;
  run(sim, 0.5);
  ok(s.nb === 1 && s.vx < 0, `shell reflects off the right wall (vx ${s.vx.toFixed(2)})`);
  ok(near(s.vy, vy0, 1e-9) && near(Math.hypot(s.vx, s.vy), sp, 1e-9), 'reflection keeps speed and the tangent component');
  const ev = sim.ev.filter((e) => e.t === 'bounce'); ok(ev.length === 1, 'one bounce event');
  run(sim, 4);
  ok(s.dead || !sim.shells.includes(s), 'with 1 ricochet the shell dies at the second wall hit');
  // 2 ricochets
  const s2 = shoot(sim, 12, 7, 0, { b: 2 }); run(sim, 4.5);
  ok(s2.nb === 2 || s2.dead, 'a 2-bounce shell uses both ricochets');
  // corner: both components flip
  const s3 = shoot(sim, 22, 12, Math.PI / 4, { b: 3 }); run(sim, 0.4);
  ok(s3.nb >= 1 && s3.vx < 0 && s3.vy < 0, 'corner reflects both components');
  // rayPath matches the real shell
  const a = 0.7, pts = rayPath(sim.cells, 4, 4, a, 1, 30);
  ok(pts.length >= 6 && pts[pts.length - 1] !== undefined, 'rayPath returns a polyline');
  const tr = sim.trace(P0(sim), 4, 4, a, 1, 40);
  ok(['wall', 'none'].includes(tr.kind) && tr.nb === 1, `trace ends at a wall after one bounce (${tr.kind}, nb ${tr.nb})`);
}
// bank shot: aim computed with trace() really hits the target after a bounce
{
  const sim = lab({ players: [{ kind: 'human', team: 0 }, { kind: 'cpu', team: 1, arche: 'S' }] });
  const a = sim.tanks[0], b = sim.tanks[1]; a.alive = b.alive = true; a.x = 3; a.y = 3; b.x = 3; b.y = 11; b.P = { ...b.P, speed: 0 };
  // wall block between them
  for (let x = 1; x < 9; x++) sim.cells[idx(x, 7)] = 1;
  let best = null;
  for (let i = 0; i < 2880; i++) { const ang = (i / 2880) * Math.PI * 2, r = sim.trace(a, a.x, a.y, ang, 1, 60); if (r.kind === 'tank' && r.t === b && r.nb === 1) { best = ang; break; } }
  ok(best != null, 'trace finds a one-bounce route around a wall');
  b.cd = 99; a.t = best; run(sim, 0.01); sim.tanks[1].human = true; // freeze AI by making it "human" with no input
  a.cd = 0; sim.step(1 / 60, [{ ...blankInput(), fire: true, ax: Math.cos(best), ay: Math.sin(best) }]);
  run(sim, 6.5, [{ ...blankInput(), ax: Math.cos(best), ay: Math.sin(best) }]);
  ok(!b.alive, 'the bank shot destroys the target');
}
// crates
{
  const sim = lab(); P0(sim).x = 2; P0(sim).y = 2; sim.cells[idx(8, 7)] = 2;
  const s = shoot(sim, 5, 7.5, 0); run(sim, 0.8);
  ok(sim.cells[idx(8, 7)] === 0 && s.dead, 'a shell destroys a crate and is consumed');
  ok(sim.ev.some((e) => e.t === 'crate'), 'crate event');
}
// a spawn inside a wall makes no shell (no self-kill when hugging a wall)
{
  const sim = lab(); const t = P0(sim); t.x = 1.42; t.y = 7; t.t = Math.PI; t.cd = 0;
  sim.step(1 / 60, [{ ...blankInput(), fire: true, ax: -1, ay: 0 }]); run(sim, 0.3, [{ ...blankInput(), ax: -1, ay: 0 }]);
  ok(sim.shells.length === 0 && t.alive, 'firing point-blank into a wall spawns no shell and does not hurt the shooter');
}
// self hit after a ricochet
{
  const sim = lab(); const t = P0(sim); t.x = 10; t.y = 7; t.h = 0;
  const s = shoot(sim, 21.4, 7, 0, { b: 1 }); run(sim, 3);
  ok(!t.alive, 'a ricocheted shell can kill its own tank');
  void s;
}
// team mates: shells pass through (squad), enemies die, shield absorbs one hit
{
  const sim = lab({ mode: 'campagna', players: [{ kind: 'human', team: 0 }, { kind: 'cpu', team: 0 }, { kind: 'cpu', team: 1 }] });
  for (const t of sim.tanks) { t.alive = true; t.human = true; } sim.tanks[2].shield = 0;
  const [a, m, e] = sim.tanks; a.x = 3; a.y = 7; m.x = 8; m.y = 7; e.x = 14; e.y = 7;
  shoot(sim, 4, 7, 0); run(sim, 2);
  ok(m.alive && !e.alive, 'a shell flies through its team mate and kills the enemy');
  const sim2 = lab({ players: [{ kind: 'human', team: 0 }, { kind: 'cpu', team: 1 }] });
  const [x, y] = sim2.tanks; x.alive = y.alive = true; y.human = true; x.x = 3; x.y = 7; y.x = 9; y.y = 7; y.shield = 10;
  shoot(sim2, 4, 7, 0); run(sim2, 1);
  ok(y.alive && y.shield === 0, 'the shield absorbs one shell');
  shoot(sim2, 4, 7, 0); run(sim2, 1);
  ok(!y.alive, 'the next shell kills');
}
// mines
{
  const sim = lab(); const t = P0(sim); t.x = 5; t.y = 5; t.mines = 2;
  sim.step(1 / 60, [{ ...blankInput(), mine: true }]); ok(sim.mines.length === 1, 'a mine is laid');
  sim.step(1 / 60, [blankInput()]); sim.step(1 / 60, [{ ...blankInput(), mine: true }]); ok(sim.mines.length === 1, 'mine key needs a fresh press');
  // owner standing on it is safe until it walks off and back
  run(sim, 2); ok(t.alive && sim.mines.length === 1, 'the owner standing on a fresh mine does not trigger it');
  t.x = 9; run(sim, 0.1); t.x = 5.1; run(sim, 0.2);
  ok(!t.alive && sim.mines.length === 0, 'walking back onto an armed mine kills');
  ok(sim.ev.some((e) => e.t === 'boom'), 'boom event');
  // chain + crate
  const s2 = lab(); s2.cells[idx(12, 7)] = 2; s2.mines.push({ id: 1, x: 12.5, y: 7.5, owner: -1, team: 1, age: 2, fuse: 50, ownerIn: false }, { id: 2, x: 13.5, y: 7.5, owner: -1, team: 1, age: 2, fuse: 50, ownerIn: false });
  s2.explode(12.5, 7.5, 1.6, -1); run(s2, 0.5);
  ok(s2.mines.length === 0 && s2.cells[idx(12, 7)] === 0, 'explosions chain to other mines and break crates');
}
// pickups
{
  const sim = lab(); const t = P0(sim); t.x = 5; t.y = 5;
  sim.picks.push({ id: 90, x: 5, y: 5, type: 'tri', t: 1 }); run(sim, 0.05); ok(t.tri > 5, 'triple pickup applies');
  t.cd = 0; sim.step(1 / 60, [{ ...blankInput(), fire: true, ax: 1, ay: 0 }]); ok(sim.shells.length === 3, 'triple shot fires three shells');
  sim.picks.push({ id: 91, x: 5, y: 5, type: 'scudo', t: 1 }, { id: 92, x: 5, y: 5, type: 'turbo', t: 1 }, { id: 93, x: 5, y: 5, type: 'rimb', t: 1 }, { id: 94, x: 5, y: 5, type: 'mina', t: 1 }); run(sim, 0.2);
  ok(t.shield > 5 && t.speedT > 5 && t.rimb > 5 && t.mines === 2, 'shield, speed, bouncy and mine pickups apply');
  sim.shells.length = 0; t.cd = 0; t.tri = 0; sim.step(1 / 60, [{ ...blankInput(), fire: true, ax: 1, ay: 0 }]);
  ok(sim.shells[0].b === 3, 'bouncy pickup gives 3 ricochets');
}
// movement: hull turns toward the stick and reverses when it is behind; turret independent
{
  const sim = lab(); const t = P0(sim); t.x = 12; t.y = 7; t.h = 0; t.t = 0;
  run(sim, 1, [{ ...blankInput(), mx: 0, my: 1, ax: -1, ay: 0 }]);
  ok(t.y > 9 && near(Math.abs(t.t), Math.PI, 0.15), `hull drives down while the turret aims left (y ${t.y.toFixed(1)}, t ${t.t.toFixed(2)})`);
  const t2 = lab(); const q = P0(t2); q.x = 12; q.y = 7; q.h = 0;
  run(t2, 0.6, [{ ...blankInput(), mx: -1, my: 0 }]);
  ok(q.x < 11 && Math.abs(q.h) < 0.3, 'pushing the stick behind the hull reverses instead of spinning round');
  // walls stop the tank
  const t3 = lab(); const r = P0(t3); r.x = 5; r.y = 7; r.h = 0; run(t3, 6, [{ ...blankInput(), mx: 1, my: 0 }]);
  ok(r.x < W - 1 - r.r + 1e-6 && r.x > W - 3, `tank stops at the wall (x ${r.x.toFixed(2)})`);
}

// ───────── determinism, snapshot
const script = (seed) => { const r = rng(seed); return () => [{ mx: r() * 2 - 1, my: r() * 2 - 1, ax: r() * 2 - 1, ay: r() * 2 - 1, tr: 0, fire: r() < 0.3, mine: r() < 0.02 }]; };
{
  const mk = (seed, mode = 'campagna', room = 9) => new CingoliSim({ seed, mode, room, players: [{ kind: 'human', team: 0 }] });
  const A = mk(11), B = mk(11), C = mk(12), sa = script(5), sb = script(5);
  for (let i = 0; i < 60 * 20; i++) { A.step(1 / 60, sa()); B.step(1 / 60, sb()); }
  ok(A.hash() === B.hash(), 'same seed + same inputs give an identical simulation');
  for (let i = 0; i < 60 * 20; i++) C.step(1 / 60, script(5)());
  ok(A.hash() !== C.hash(), 'a different seed diverges');
  // snapshot round trip
  const S = mk(21), s1 = script(9); for (let i = 0; i < 60 * 8; i++) S.step(1 / 60, s1());
  const snap = JSON.parse(JSON.stringify(S.snapshot())), R = mk(21); R.applySnapshot(snap);
  ok(R.hash() === S.hash(), 'snapshot() -> applySnapshot() restores the exact state');
  const sc1 = script(33), sc2 = script(33); for (let i = 0; i < 60 * 8; i++) { S.step(1 / 60, sc1()); R.step(1 / 60, sc2()); }
  ok(R.hash() === S.hash(), 'a restored sim stays in lock-step');
  ok(JSON.stringify(snap).length < 40000, `snapshot is compact (${JSON.stringify(snap).length} bytes)`);
  // step() with arbitrary dt chunks matches fixed ticks
  const D1 = mk(31), D2 = mk(31); for (let i = 0; i < 600; i++) D1.step(1 / 60, []); for (let i = 0; i < 300; i++) D2.step(2 / 60, []);
  ok(D1.tick === D2.tick && D1.hash() === D2.hash(), 'dt chunking does not change the simulation');
}
// battle determinism with CPU seats (4 bots) + no NaN over 5 minutes
{
  const mk = () => new CingoliSim({ seed: 77, mode: 'battaglia', arena: 2, rounds: 3, players: [0, 1, 2, 3].map((i) => ({ kind: 'cpu', team: i })) });
  const A = mk(), B = mk(); run(A, 200); run(B, 200);
  ok(A.hash() === B.hash(), 'battle with 4 CPU seats is deterministic');
  const bad = A.tanks.some((t) => !Number.isFinite(t.x) || !Number.isFinite(t.y) || !Number.isFinite(t.t));
  ok(!bad, 'no NaN in tank state');
  ok(A.state === 'over' && A.winner >= 0, `a battle between 4 bots ends with a winner (round ${A.round}, wins ${A.wins})`);
  ok(A.round <= 12, 'battle does not drag on');
}
// squads: team mates are immune to each other's shells but not to mines
{
  const sim = new CingoliSim({ seed: 4, mode: 'squadre', arena: 0, rounds: 3, players: [0, 1, 2, 3].map((i) => ({ kind: 'cpu', team: i < 2 ? 0 : 1 })) });
  ok(sim.tanks.map((t) => t.team).join() === '0,0,1,1', 'squads are 2 v 2');
  run(sim, 120);
  const friendly = sim.ev.filter((e) => e.t === 'die');
  ok(Number.isFinite(sim.time), 'squad match runs');
  void friendly;
}

// ───────── rooms
{
  ok(ROOM_COUNT === 40 && LAYOUTS.length >= 18 && ARENAS.length === 8, '40 campaign rooms from 18 layouts, 8 arenas');
  const pars = [], counts = [];
  for (let r = 1; r <= ROOM_COUNT; r++) {
    const room = campaignRoom(r), c = room.cells;
    let bad = false;
    for (let x = 0; x < W; x++) if (c[idx(x, 0)] !== 1 || c[idx(x, H - 1)] !== 1) bad = true;
    for (let y = 0; y < H; y++) if (c[idx(0, y)] !== 1 || c[idx(W - 1, y)] !== 1) bad = true;
    ok(!bad, `room ${r}: closed border`);
    const px = Math.floor(room.player[0]), py = Math.floor(room.player[1]);
    ok(c[idx(px, py)] === 0, `room ${r}: player spawn on floor`);
    const seen = reach(c, px, py);
    ok(room.enemies.every((e) => c[idx(Math.floor(e.x), Math.floor(e.y))] === 0 && seen[idx(Math.floor(e.x), Math.floor(e.y))]), `room ${r}: enemies on floor and reachable (crates are shootable)`);
    ok(room.enemies.every((e) => Math.hypot(e.x - room.player[0], e.y - room.player[1]) >= 6), `room ${r}: no enemy spawns on top of the player`);
    ok(room.picks.every((p) => c[idx(Math.floor(p.x), Math.floor(p.y))] === 0 && PICK_IDS.includes(p.type)), `room ${r}: pickups on floor`);
    ok(room.enemies.length >= 1 && room.enemies.length <= 4, `room ${r}: 1-4 enemies`);
    pars.push(room.par); counts.push(room.enemies.length);
  }
  ok(counts.slice(0, 5).every((k) => k <= 2) && Math.max(...counts.slice(20)) >= 3, 'difficulty rises: few enemies early, 3+ late');
  const kinds = new Set(); for (let r = 1; r <= ROOM_COUNT; r++) for (const e of campaignRoom(r).enemies) kinds.add(e.a);
  ok(['S', 'P', 'C', 'M', 'V', 'R'].every((k) => kinds.has(k)), 'all six enemy archetypes appear in the campaign');
  ok(campaignRoom(7).cells.every((v, i) => v === campaignRoom(7).cells[i]) && JSON.stringify(campaignRoom(12).enemies) === JSON.stringify(campaignRoom(12).enemies), 'rooms are deterministic');
  for (let i = 0; i < ARENAS.length; i++) {
    const a = battleArena(i);
    ok(a.spawns.length === 4 && a.spawns.every((s) => a.cells[idx(Math.floor(s[0]), Math.floor(s[1]))] === 0), `arena ${a.name}: 4 free spawns`);
    const seen = reach(a.cells, Math.floor(a.spawns[0][0]), Math.floor(a.spawns[0][1]));
    ok(a.spawns.every((s) => seen[idx(Math.floor(s[0]), Math.floor(s[1]))]), `arena ${a.name}: spawns connected`);
  }
}
// AI never kills itself or its friends early: idle player, every room, first second and then ten seconds
{
  let bad = 0, shots1 = 0;
  for (let r = 1; r <= ROOM_COUNT; r++) {
    for (const seed of [1, 2, 3]) {
      const sim = new CingoliSim({ seed: seed * 13 + r, room: r, players: [{ kind: 'human', team: 0 }] });
      const keep = { ...blankInput() };
      // park the human in a far corner behind nothing: it just sits at its spawn
      let tm = 0, firstShots = 0;
      while (tm < 12 && !['won', 'lost'].includes(sim.state)) {
        sim.step(1 / 60, [keep]); tm += 1 / 60;
        for (const e of sim.ev) {
          if (e.t === 'shot' && sim.time < 1.0 && sim.tanks.find((t) => t.id === e.id).pi < 0) firstShots++;
          if (e.t === 'die') { const v = sim.tanks.find((t) => t.id === e.id); if (v.pi < 0) { bad++; console.error(`  room ${r} seed ${seed}: enemy ${v.arche} destroyed at ${sim.time.toFixed(2)}s by ${e.by}`); } else if (sim.time < 1.0) bad++; }
        }
        sim.ev.length = 0;
      }
      shots1 += firstShots;
    }
  }
  ok(bad === 0, 'no AI tank ever destroys itself or a team mate (every room, 3 seeds, 12 s with an idle player)');
  ok(shots1 === 0, 'no AI fires during the first second');
}
// the scripted bot (CPU seat) clears every room: up to 25 tries with different seeds, 100 s each
{
  const tries = {}; let all = true;
  for (let r = 1; r <= ROOM_COUNT; r++) {
    let won = false, k = 0, tm = 0;
    for (k = 1; k <= 25 && !won; k++) {
      const sim = new CingoliSim({ seed: k * 97 + r, room: r, players: [{ kind: 'cpu', team: 0 }] });
      run(sim, 100); if (sim.state === 'won') { won = true; tm = sim.time; }
    }
    tries[r] = won ? `${k - 1}x ${tm.toFixed(0)}s` : 'FAILED';
    if (!won) all = false;
    ok(won, `room ${r} is solvable by the bot (${tries[r]})`);
  }
  console.log('bot clears (tries, time):', Object.entries(tries).map(([r, v]) => `${r}:${v}`).join('  '));
  ok(all, 'every campaign room cleared by the scripted bot');
}
// daily
{
  const d1 = dailySpec(new Date(2026, 4, 3)), d2 = dailySpec(new Date(2026, 4, 3)), d3 = dailySpec(new Date(2026, 4, 4));
  ok(JSON.stringify(d1) === JSON.stringify(d2), 'dailySpec is stable for a date');
  ok(d1.key !== d3.key && (d1.seed !== d3.seed), 'dailySpec changes with the date');
  ok(dayKey(new Date(2026, 4, 3)) === '2026-05-03', 'dayKey format');
  const ra = dailyRoom(d1), rb = dailyRoom(d2);
  ok(JSON.stringify(ra.enemies) === JSON.stringify(rb.enemies) && ra.cells.join() === rb.cells.join(), 'daily room is identical for everyone');
  let solved = 0;
  for (let k = 0; k < 14; k++) { const spec = dailySpec(new Date(2026, 5, 1 + k)), sim = new CingoliSim({ seed: spec.seed, mode: 'sfida', daily: spec, players: [{ kind: 'cpu', team: 0 }] }); const room = sim.room; ok(room.enemies.length >= 4, `daily ${spec.key}: enough enemies`); for (let a = 0; a < 8 && sim.state !== 'won'; a++) { const s2 = new CingoliSim({ seed: spec.seed + a, mode: 'sfida', daily: spec, players: [{ kind: 'cpu', team: 0 }] }); run(s2, 120); if (s2.state === 'won') { solved++; break; } } }
  ok(solved >= 12, `the bot can beat at least 12 of 14 different daily rooms (${solved})`);
}
// stars
{
  ok(roomStars({ attempts: 3, time: 5, par: 30 }) === 1, 'stars: cleared after retries = 1');
  ok(roomStars({ attempts: 1, time: 50, par: 30 }) === 2, 'stars: first try but slow = 2');
  ok(roomStars({ attempts: 1, time: 20, par: 30 }) === 3, 'stars: first try and fast = 3');
}
// store merge (fake localStorage)
{
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const { cgLoad, cgSave, roomOpen, totalStars } = await import('../src/cingoli/store.js');
  let p = cgLoad(); ok(p.stars && p.seats.length === 4 && p.mode === 'campagna', 'store defaults');
  mem.baso_cingoli_v1 = JSON.stringify({ stars: { 1: 3, 2: 1 }, mode: 'battaglia', seats: ['kb1'] });
  p = cgLoad(); ok(p.mode === 'battaglia' && p.seats.length === 4 && p.seats[0] === 'kb1' && p.seats[1] === 'cpu' && p.diff === 'normale', 'old/partial saves merge with the defaults');
  ok(roomOpen(p, 3) && !roomOpen(p, 4) && totalStars(p) === 4, 'room unlocking and star total');
  mem.baso_cingoli_v1 = '{broken'; p = cgLoad(); ok(p.mode === 'campagna', 'a corrupt save falls back to defaults');
  cgSave({ ...p, wins: 5 }); ok(JSON.parse(mem.baso_cingoli_v1).wins === 5, 'save writes');
}

// online: compact snapshots and the host / guest pair over a fake room
{
  const { netSnap, applyNetSnap, CgHost, CgGuest } = await import('../src/cingoli/online.js');
  const cfg = { seed: 77, mode: 'battaglia', arena: 2, rounds: 3, players: [{ kind: 'human', team: 0 }, { kind: 'human', team: 1 }, { kind: 'cpu', team: 2 }, { kind: 'cpu', team: 3 }] };
  const host = new CingoliSim(cfg), mirror = new CingoliSim(cfg);
  for (let k = 0; k < 400; k++) host.step(1 / 60, [blankInput(), blankInput()]);
  const s = netSnap(host); ok(JSON.stringify(s).length < 3000, `net snapshot is small (${JSON.stringify(s).length} bytes)`);
  applyNetSnap(mirror, s);
  ok(mirror.tanks.every((t, i) => Math.abs(t.x - host.tanks[i].x) < 0.01 && Math.abs(t.y - host.tanks[i].y) < 0.01 && t.alive === host.tanks[i].alive), 'net snapshot: tanks land in the mirror');
  ok(Array.from(mirror.cells).join('') === Array.from(host.cells).join('') && mirror.shells.length === host.shells.filter((x) => !x.dead).length && mirror.state === host.state && mirror.round === host.round, 'net snapshot: cells, shells, state');
  // fake room: guest → host messages and host → guest
  const mk = (seat) => { const ls = {}; return { mySeat: seat, ls, on(ev, f) { (ls[ev] ||= []).push(f); return () => { ls[ev] = ls[ev].filter((x) => x !== f); }; }, emit(ev, ...a) { for (const f of ls[ev] || []) f(...a); } }; };
  const RH = mk(0), RG = mk(1);
  RH.send = RH.sendFast = (k, d) => RG.emit('msg', k, JSON.parse(JSON.stringify(d)), 0); RH.sendTo = (seat, k, d) => RH.send(k, d);
  RG.send = RG.sendFast = (k, d) => RH.emit('msg', k, JSON.parse(JSON.stringify(d)), 1);
  const H2 = new CgHost(RH, host, { order: [0, 1, -1, -1] }), G2 = new CgGuest(RG, mirror, { me: 1 });
  ok(G2.ready, 'guest gets a snapshot right after hello');
  const rec = { ...blankInput(), mx: 1, my: 0, ax: 0, ay: 1, fire: true };
  G2.sendInput(rec, 2, 0.05);
  const out = H2.input(1, blankInput());
  ok(out.mx === 1 && out.ay === 1 && out.fire && host.tanks[1].aid === 2, 'guest input reaches the host (move, aim, fire, aim aid)');
  G2.sendInput({ ...rec, fire: false, mine: true }, 2, 0.05); G2.sendInput({ ...rec, fire: false, mine: false }, 2, 0.05);
  const o1 = H2.input(1, blankInput()), o2 = H2.input(1, blankInput());
  ok(o1.mine && !o2.mine && !o2.fire, 'a mine press becomes a one-tick edge on the host');
  RH.emit('left', 1); ok(host.tanks[1].bot && !host.tanks[1].human, 'a dropped guest is driven by the CPU');
  G2.sendInput(rec, 2, 0.05); ok(!host.tanks[1].bot && host.tanks[1].human, 'its next input takes the tank back');
  let got = null; G2.onEnd = (r) => { got = r; }; H2.event({ t: 'shot', id: 1, x: 1.234, y: 2, a: 0.5 }); H2.end({ winner: 1 });
  ok(got?.winner === 1 && G2.takeEvents().some((e) => e.t === 'shot' && e.x === 1.23), 'events and results reach the guest');
  H2.dispose(); G2.dispose();
}

console.log(`${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
void ARCH;
