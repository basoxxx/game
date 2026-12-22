// Unit tests for the Territorio logic (capture, fill, eliminations, power-ups, determinism).
//   node tools/territorio-test.mjs
import assert from 'node:assert/strict';
import { Sim, OBST, TEAM0, COMBO_MIN } from '../src/territorio/sim.js';
import { buildObstacles, MAPS, dailySpec, pickMissions } from '../src/territorio/meta.js';
import { rng } from '../src/territorio/sim.js';

let n = 0;
const test = (name, f) => { f(); n++; console.log('ok', name); };
const human = (name, extra = {}) => ({ name, human: true, ...extra });
// a sim where every player is human-steered (no AI), no power-ups, players at given spots
const make = (spots, o = {}) => new Sim({ w: 40, h: 40, seed: 3, players: spots.map((_, i) => human('P' + i, o.team ? { team: o.team[i] } : {})), spawns: spots, powers: false, respawn: {}, ...o });
const drive = (s, p, ang, secs) => { p.want = p.ang = ang; for (let t = 0; t < secs; t += 1 / 60) s.step(1 / 60); };
const R = 0, D = Math.PI / 2, L = Math.PI, U = -Math.PI / 2;
const countOwn = (s, land) => s.own.reduce((a, o) => a + (o === land), 0);
// every owned cell lies inside its land's bounding box (the box may be larger, never smaller)
const boxes = (s) => { for (let c = 0; c < s.own.length; c++) { const l = s.own[c]; if (!l || l === OBST) continue; const i = c % s.W, j = (c / s.W) | 0, b = s.box.subarray(l * 4, l * 4 + 4); assert.ok(i >= b[0] && j >= b[1] && i <= b[2] && j <= b[3], `cell ${i},${j} outside the box of land ${l}`); } };
const recount = (s) => { const c = new Int32Array(256); for (const o of s.own) c[o]++; for (let i = 0; i < 256; i++) assert.equal(c[i], s.count[i], `count of ${i}`); };

test('starting land is a disc of the player id', () => {
  const s = make([[10.5, 10.5]]);
  const p = s.players[0];
  assert.ok(countOwn(s, 1) >= 25 && countOwn(s, 1) <= 45, `start area ${countOwn(s, 1)}`);
  assert.equal(s.own[s.idx(10, 10)], 1);
  assert.ok(p.alive && !p.out);
  recount(s);
});

test('leaving the land leaves a 4-connected trail; closing the loop captures the enclosed area', () => {
  const s = make([[10.5, 10.5]]);
  const p = s.players[0], before = s.count[1];
  drive(s, p, R, 1.4); // out to the right
  assert.ok(p.out && p.trail.length >= 5, 'trail grows outside');
  for (const c of p.trail) assert.equal(s.trail[c], 1);
  drive(s, p, D, 1.4);
  drive(s, p, L, 1.4);
  assert.ok(p.out);
  drive(s, p, U, 1.6); // back into the land
  assert.ok(!p.out && p.trail.length === 0, 'trail closed');
  const gained = s.count[1] - before;
  assert.ok(gained > 60, `captured ${gained}`);
  // no trail cell remains anywhere
  assert.equal(s.trail.reduce((a, t) => a + (t ? 1 : 0), 0), 0);
  // the inside of the loop is ours
  assert.equal(s.own[s.idx(16, 16)], 1);
  recount(s);
});

test('diagonal movement still makes a 4-connected trail (no corner leaks)', () => {
  const s = make([[8.5, 8.5]]);
  const p = s.players[0];
  drive(s, p, Math.PI / 4, 1.2);
  const cells = p.trail.map((c) => [c % s.W, (c / s.W) | 0]);
  for (let i = 1; i < cells.length; i++) {
    const d = Math.abs(cells[i][0] - cells[i - 1][0]) + Math.abs(cells[i][1] - cells[i - 1][1]);
    assert.equal(d, 1, `step ${i} is 4-connected`);
  }
});

test('capture by flood fill: obstacles stay, enclosed rival land is taken, board edge is not a wall', () => {
  const s = make([[10.5, 10.5], [30.5, 30.5]]);
  const own = s.own, W = s.W, p = s.players[0];
  // hand-made trail from the land boundary around a box 14..22 x 8..14, with an obstacle and rival land inside
  own[s.idx(18, 11)] = OBST; s.count[0]--; s.count[OBST]++;
  s.setOwn(s.idx(19, 12), 2);
  const path = [];
  for (let i = 14; i <= 22; i++) path.push(s.idx(i, 8));
  for (let j = 9; j <= 14; j++) path.push(s.idx(22, j));
  for (let i = 21; i >= 14; i--) path.push(s.idx(i, 14));
  for (const c of path) { s.trail[c] = 1; }
  p.trail = path; p.out = true;
  // the last cell of the land the trail starts and ends next to: column 13 is land (x 13, rows 8..14)
  for (let j = 8; j <= 14; j++) s.setOwn(s.idx(13, j), 1);
  s.capture(p);
  assert.equal(own[s.idx(18, 11)], OBST, 'obstacle untouched');
  assert.equal(own[s.idx(19, 12)], 1, 'rival land inside taken');
  assert.equal(own[s.idx(17, 10)], 1, 'inside filled');
  assert.equal(own[s.idx(23, 11)], 0, 'outside untouched');
  recount(s);
  // a loop along the board edge: the strip between the trail and the edge is NOT enclosed
  const t = make([[3.5, 20.5]]), q = t.players[0];
  const strip = []; for (let j = 15; j >= 1; j--) strip.push(t.idx(4, j)); // up along x = 4 to near the edge
  for (const c of strip) t.trail[c] = 1;
  q.trail = strip; q.out = true;
  for (let i = 0; i <= 4; i++) t.setOwn(t.idx(i, 0), 1); // a land row on the top edge
  for (let j = 0; j <= 16; j++) t.setOwn(t.idx(0, j), 1); // a thin land column at the left edge
  for (let i = 0; i <= 4; i++) t.setOwn(t.idx(i, 16), 1); // and a row closing the bottom
  t.capture(q);
  // cells between x=1..3 rows 1..15 are enclosed by own land and trail on all sides → captured
  assert.equal(t.own[t.idx(2, 8)], 1);
  // cells right of the trail are open to the rest of the board
  assert.equal(t.own[t.idx(10, 8)], 0);
  recount(t);
});

test('crossing a rival trail eliminates the rival and its land becomes neutral', () => {
  const s = make([[8.5, 10.5], [20.5, 30.5]]);
  const [a, b] = s.players;
  drive(s, b, U, 1.8); // b goes up out of its land, leaving a vertical trail at x = 20
  assert.ok(b.out && b.trail.length > 4);
  const bLand = s.count[2];
  assert.ok(bLand > 0);
  // a drives right across b's trail
  for (let t = 0; t < 2.5 && b.alive; t += 1 / 60) { a.want = a.ang = R; b.want = b.ang = U; s.step(1 / 60); if (b.y < 6) b.want = b.ang = D; }
  assert.ok(!b.alive, 'b eliminated');
  assert.equal(a.kills, 1);
  assert.equal(s.count[2], 0, 'b land cleared');
  assert.ok(!s.trail.some((t) => t === 2), 'b trail cleared');
  recount(s);
});

test('self cut eliminates, a shield prevents it', () => {
  const s = make([[8.5, 8.5]]);
  const p = s.players[0];
  p.shield = 0;
  drive(s, p, R, 1.2); drive(s, p, D, 0.6); drive(s, p, L, 0.5); drive(s, p, U, 0.8);
  assert.ok(!p.alive, 'cut own trail');
  const t = make([[8.5, 8.5]]), q = t.players[0];
  q.shield = 99;
  drive(t, q, R, 1.2); drive(t, q, D, 0.6); drive(t, q, L, 0.5); drive(t, q, U, 0.8);
  assert.ok(q.alive, 'shielded');
});

test('head-on: the one outside its land loses', () => {
  const s = make([[8.5, 20.5], [30.5, 20.5]]);
  const [a, b] = s.players;
  a.shield = b.shield = 0;
  // b waits at home; a runs into b's land
  for (let t = 0; t < 5 && a.alive && b.alive; t += 1 / 60) { a.want = a.ang = R; b.want = b.ang = L; b.frozen = 1; s.step(1 / 60); }
  assert.ok(!a.alive && b.alive, 'a (outside) lost the head-on');
});

test('team mates do not cut each other; team land is shared', () => {
  const s = make([[8.5, 10.5], [20.5, 30.5]], { teams: true, team: [0, 0] });
  const [a, b] = s.players;
  assert.equal(a.land, TEAM0); assert.equal(b.land, TEAM0);
  drive(s, b, U, 1.8);
  for (let t = 0; t < 2.5; t += 1 / 60) { a.want = a.ang = R; b.want = b.ang = U; s.step(1 / 60); if (b.y < 6) b.want = b.ang = D; }
  assert.ok(b.alive, 'team mate not cut');
  recount(s);
});

test('a rival left without land is out; a capture that swallows a power-up takes it', () => {
  const s = make([[10.5, 10.5], [30.5, 30.5]]);
  const [a, b] = s.players;
  // give all of b's land to a by hand, then a capture runs the check
  for (let c = 0; c < s.own.length; c++) if (s.own[c] === 2) s.setOwn(c, 1);
  a.trail = [s.idx(15, 15)]; s.trail[s.idx(15, 15)] = 1; s.setOwn(s.idx(15, 14), 1);
  s.powers.push({ x: 15.5, y: 15.5, kind: 'turbo', life: 10, id: 1 });
  s.capture(a);
  assert.ok(!b.alive && s.events.some((e) => e.type === 'kill' && e.why === 'land'));
  assert.ok(a.turbo > 0, 'turbo taken by capture');
});

test('power-ups: gelo freezes foes, turbo speeds up', () => {
  const s = make([[10.5, 10.5], [20.5, 10.5]]);
  const [a, b] = s.players;
  s.take(a, { x: 10, y: 10, kind: 'gelo' });
  assert.ok(b.frozen > 0 && a.frozen === 0);
  const x0 = b.x; b.want = b.ang = R; s.step(0.5); assert.equal(b.x, x0, 'frozen does not move');
  s.take(a, { x: 10, y: 10, kind: 'turbo' });
  assert.ok(s.speedOf(a) > 7);
});

test('respawn after an elimination in battle mode', () => {
  const s = make([[8.5, 8.5]], { respawn: { human: true } });
  const p = s.players[0];
  s.kill(p, null, 'test');
  assert.ok(!p.alive && p.respawnT > 0);
  for (let t = 0; t < 3.2; t += 0.1) s.step(0.1);
  assert.ok(p.alive && s.count[1] > 20);
  recount(s);
});

test('timer, target and end of the match', () => {
  const s = new Sim({ w: 40, h: 40, seed: 9, players: [human('A'), { name: 'B' }], time: 2, respawn: { ai: true } });
  for (let t = 0; t < 3; t += 0.1) s.step(0.1);
  assert.ok(s.over && s.why === 'time');
  const u = make([[10.5, 10.5]], { target: 0.02 });
  u.step(0.01);
  assert.ok(u.over && u.why === 'target');
});

test('AI matches are deterministic for a seed and keep the counters consistent', () => {
  const run = () => {
    const obst = buildObstacles('laghi', 80, 80, 42);
    const s = new Sim({ w: 80, h: 80, seed: 42, obstacles: obst, players: Array.from({ length: 6 }, (_, i) => ({ name: 'R' + i, persona: ['prudente', 'avido', 'cacciatore', 'furbo', 'pazzo', 'furbo'][i] })), respawn: { ai: true }, time: 60 });
    let kills = 0, caps = 0;
    while (!s.over) { s.step(1 / 30); for (const e of s.events) { if (e.type === 'kill') kills++; if (e.type === 'capture') caps++; } s.events.length = 0; }
    recount(s); boxes(s);
    return { sig: s.players.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${s.count[p.land]}`).join('|'), kills, caps };
  };
  const a = run(), b = run();
  assert.equal(a.sig, b.sig);
  assert.ok(a.caps > 30, `AI captures (${a.caps})`);
});

test('a rival out in the open inside the closed area is walled in: kill, "enclosed" event, land back to neutral; shielded or at home it survives', () => {
  const loop = (setup) => {
    const s = make([[10.5, 10.5], [30.5, 30.5]]); const p = s.players[0], q = s.players[1];
    p.shield = 0; q.shield = 0; q.frozen = 100;
    setup(s, q);
    drive(s, p, R, 1.4); drive(s, p, D, 1.4); drive(s, p, L, 1.4); drive(s, p, U, 1.6);
    assert.ok(!p.out, 'loop closed');
    return { s, p, q };
  };
  // q parked outside its land in the middle of the loop
  const park = (s, q) => { q.x = 16.5; q.y = 16.5; q.cell = s.idx(16, 16); q.out = true; q.trail = [q.cell]; s.trail[q.cell] = q.id; };
  let r = loop(park);
  assert.ok(!r.q.alive && r.p.kills === 1, 'walled in rival is out');
  assert.equal(r.s.events.filter((e) => e.type === 'kill' && e.why === 'enclosed').length, 1);
  assert.equal(r.s.count[r.q.land], 0); assert.equal(r.s.trail[r.s.idx(16, 16)], 0);
  recount(r.s); boxes(r.s);
  r = loop((s, q) => { park(s, q); q.shield = 50; });
  assert.ok(r.q.alive && r.p.kills === 0, 'a shield survives the enclosure');
  r = loop((s, q) => { q.x = 16.5; q.y = 16.5; q.cell = s.idx(16, 16); q.out = false; });
  assert.ok(r.q.alive, 'a rival standing on its own land is not killed');
  // team mates are never enclosed
  const s = make([[10.5, 10.5], [30.5, 30.5]], { team: [0, 0], teams: true }); const p = s.players[0], q = s.players[1];
  p.shield = 0; q.shield = 0; q.frozen = 100; park(s, q);
  drive(s, p, R, 1.4); drive(s, p, D, 1.4); drive(s, p, L, 1.4); drive(s, p, U, 1.6);
  assert.ok(q.alive, 'team mate survives');
});

test('meta: every arena builds, the daily arena is stable for a day, missions are three', () => {
  for (const m of Object.keys(MAPS)) { const o = buildObstacles(m, 96, 96, 7); assert.equal(o.length, 96 * 96); }
  const d = new Date(2026, 10, 19);
  assert.deepEqual(dailySpec(d), dailySpec(new Date(2026, 10, 19, 22)));
  assert.equal(pickMissions(rng(1), 'battaglia').length, 3);
});

test('capture combo: closes within the window chain the multiplier (x1, x2, ... capped), a late close or a death resets it', () => {
  const s = make([[10.5, 10.5]]); const p = s.players[0];
  const loop = (t = 1.4) => { drive(s, p, R, t); drive(s, p, D, t); drive(s, p, L, t); drive(s, p, U, t + 0.2); };
  const caps = () => { const c = s.events.filter((e) => e.type === 'capture' && e.n > 0); s.events.length = 0; return c; };
  s.events.length = 0; loop(); let c = caps();
  assert.equal(c.length, 1); assert.equal(c[0].combo, 1); assert.equal(c[0].mult, 1); assert.equal(c[0].pts, c[0].n);
  loop(); c = caps(); // the second loop starts right away: well inside the window
  assert.ok(c.length >= 1 && c[c.length - 1].combo >= 2 && c[c.length - 1].mult >= 2, `second close chains (${JSON.stringify(c.map((e) => e.combo))})`);
  assert.equal(c[0].pts, c[0].n * c[0].mult);
  assert.ok(p.points > 0 && p.bestCombo >= 2);
  p.combo = 9; p.comboAt = s.t; loop(2.2); c = caps(); assert.ok(c[0].mult === 5 && c[0].combo >= 10, 'multiplier is capped at 5');
  // a pause longer than the window: back to x1
  p.comboAt = s.t - 100; p.combo = 3; loop(3); c = caps(); assert.equal(c[0].combo, 1, 'late close restarts the combo');
});

test('small bites: worth their cells, but they neither chain nor break the combo', () => {
  const s = make([[10.5, 10.5]]), p = s.players[0];
  const bite = (cells) => { for (const c of cells) s.trail[c] = 1; p.trail = cells; p.out = true; s.events.length = 0; s.capture(p); return s.events.find((e) => e.type === 'capture'); };
  p.combo = 3; p.comboAt = s.t; p.points = 0;
  let e = bite([s.idx(14, 10), s.idx(15, 10)]);
  assert.equal(e.n, 2); assert.equal(e.mult, 1); assert.equal(p.combo, 3); assert.equal(p.points, 2);
  e = bite(Array.from({ length: COMBO_MIN }, (_, k) => s.idx(16 + k, 10)));
  assert.equal(e.combo, 4); assert.equal(e.mult, 4);
});

test('back on the first cell of the trail closes the loop instead of cutting it', () => {
  const s = make([[10.5, 10.5]]), p = s.players[0]; p.shield = 0;
  const T = [[14, 10], [15, 10], [16, 10], [16, 11], [16, 12], [15, 12], [14, 12], [14, 11]].map(([i, j]) => s.idx(i, j));
  for (const c of T) s.trail[c] = 1; p.trail = T; p.out = true; p.cell = T[T.length - 1];
  s.enter(p, T[0]);
  assert.ok(p.alive && !p.trail.length && s.own[s.idx(15, 11)] === p.land);
  const q = make([[10.5, 10.5]]), r = q.players[0]; r.shield = 0;
  for (const c of T) q.trail[c] = 1; r.trail = T.slice(); r.out = true; r.cell = T[T.length - 1];
  q.enter(r, T[1]); assert.ok(!r.alive, 'any other cell is still a cut');
});

test('rivals know their own trail: hardly any self-cut, on any difficulty', () => {
  for (const ai of ['facile', 'normale', 'difficile']) for (const m of ['prato', 'cantiere']) {
    let self = 0, kills = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const w = 104, s = new Sim({ w, h: w, seed, ai, obstacles: buildObstacles(m, w, w, seed), players: Array.from({ length: 8 }, (_, i) => ({ name: 'R' + i, persona: ['prudente', 'avido', 'cacciatore', 'furbo', 'pazzo'][i % 5] })), respawn: { ai: true }, time: 120 });
      while (!s.over) { s.step(1 / 30); for (const e of s.events) if (e.type === 'kill') { kills++; if (e.why === 'self') self++; } s.events.length = 0; }
    }
    assert.ok(self <= 4, `${m} ${ai}: ${self} self-cuts`); assert.ok(kills >= 3, `${m} ${ai}: still a fight (${kills})`);
  }
});

test('new maps: Isole and Labirinto are fully connected and leave enough room', () => {
  for (const m of ['isole', 'labirinto']) for (const w of [90, 96, 104, 112]) {
    const o = buildObstacles(m, w, w, 11), free = o.reduce((a, v) => a + (v ? 0 : 1), 0);
    assert.ok(free / o.length > 0.25, `${m} ${w}: free ${(free / o.length).toFixed(2)}`);
    const st = o.findIndex((v) => !v), seen = new Uint8Array(o.length), q = [st]; seen[st] = 1; let c = 0;
    while (q.length) { const k = q.pop(); c++; const x = k % w, y = (k / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= w) continue; const j = Y * w + X; if (!o[j] && !seen[j]) { seen[j] = 1; q.push(j); } } }
    assert.equal(c, free, `${m} ${w}: all free cells reachable`);
  }
  for (const m of ['isole', 'labirinto']) {
    const w = 96, s = new Sim({ w, h: w, seed: 5, spawnR: MAPS[m].spawnR, obstacles: buildObstacles(m, w, w, 5), players: Array.from({ length: 8 }, (_, i) => ({ name: 'R' + i, persona: 'furbo' })), respawn: { ai: true }, time: 30 });
    assert.ok(s.players.every((p) => s.count[p.land] >= 25), `${m}: every player starts on a proper patch (${s.players.map((p) => s.count[p.land]).join(',')})`);
    let caps = 0; while (!s.over) { s.step(1 / 30); for (const e of s.events) if (e.type === 'capture') caps++; s.events.length = 0; }
    assert.ok(caps > 3, `${m}: AI plays (${caps} captures)`);
  }
});

console.log(`\n${n} tests passed`);
