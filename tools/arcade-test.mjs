// Arcade Baso — node logic tests: collisions, scoring, combo, the four simulations end to end with
// their autopilots (plus Disco Baso and Vola Baso), Rimbalzo levels solvable and clearable, Corri rows always passable, Labirinto mazes
// connected / symmetric / braided and completable.   node tools/arcade-test.mjs
import { hitCC, hitCB, rng } from '../src/arcade/rng.js';
import { AstroSim, SECTORS } from '../src/arcade/astro.js';
import { RimbalzoSim, levelDef, genLevel, validate, reachable, parseRows, LEVEL_COUNT, breakable } from '../src/arcade/rimbalzo.js';
import { CorriSim, rowGen, passable, newMission, missionText } from '../src/arcade/corri.js';
import { LabirintoSim, genMaze, mazeInfo, MW, MH } from '../src/arcade/labirinto.js';
import { DiscoSim, L as DL, WD as DW, GAP as DGAP } from '../src/arcade/disco.js';
import { VolaSim, H as VH, POWERS } from '../src/arcade/vola.js';
import { TorreSim, HALF as TH, BASE_W as TBW } from '../src/arcade/torre.js';
import { dailySpec, dailyGame, GAMES, GAME_IDS, TWISTS } from '../src/arcade/meta.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log('FAIL', msg); } };
const t0 = Date.now();

// ---------- geometry
ok(hitCC(0, 0, 1, 1.5, 0, 0.6), 'circles touching overlap');
ok(!hitCC(0, 0, 1, 2.1, 0, 1), 'circles apart');
ok(hitCB(0, 0, 1, 1.5, 0, 0.6, 0.6), 'circle vs box side');
ok(!hitCB(0, 0, 1, 1.5, 1.5, 0.6, 0.6), 'circle misses box corner');
ok(hitCB(5, 5, 0.1, 5, 5, 1, 1), 'circle inside box');
{ const a = rng(42), b = rng(42); ok(a() === b() && a.int(1, 6) === b.int(1, 6), 'rng deterministic'); }

// ---------- daily
{ const d1 = dailySpec(new Date(2026, 10, 19)), d2 = dailySpec(new Date(2026, 10, 19)), d3 = dailySpec(new Date(2026, 10, 20));
  ok(d1.seed === d2.seed && d1.game === d2.game, 'daily stable for a date'); ok(d1.game !== d3.game, 'daily game rotates');
  ok(GAME_IDS.every((g) => GAMES[g].coins(10000) > 0), 'coin payouts');
  // the rotation is append-only: dates before the Disco / Vola epoch keep their original game and twist
  const was = (y, m, d) => { const q = dailySpec(new Date(y, m, d)); return `${q.key} ${q.game}/${q.twist.id}`; };
  ok(was(2026, 10, 19) === '2026-11-19 astro/tempesta' && was(2026, 10, 20) === '2026-11-20 rimbalzo/veloce' && was(2026, 11, 1) === '2026-12-01 astro/arsenale' && was(2026, 11, 5) === '2026-12-05 astro/unavita' && was(2026, 11, 6) === '2026-12-06 rimbalzo/multi', 'daily unchanged for past dates');
  const legacy = ['astro', 'rimbalzo', 'corri', 'labirinto']; let legacyOk = true;
  for (let i = 0; i < 500; i++) { const dt = new Date(2025, 5, 1 + i); if (dt >= new Date(2026, 11, 7)) break; if (dailySpec(dt).game !== legacy[Math.floor(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()) / 86400000) % 4]) legacyOk = false; }
  ok(legacyOk, 'every date before 7 Dec 2026 keeps the four-game rotation');
  const seen = new Set(); for (let i = 0; i < 6; i++) seen.add(dailySpec(new Date(2026, 11, 7 + i)).game);
  ok(seen.size === 6 && !seen.has('torre'), 'the 7-14 Dec rotation cycles through the six games of that epoch');
  const seen7 = new Set(); for (let i = 0; i < 7; i++) seen7.add(dailySpec(new Date(2026, 11, 14 + i)).game);
  ok(seen7.size === GAME_IDS.length && GAME_IDS.length === 7 && seen7.has('torre'), 'from 14 Dec the rotation cycles through all seven games');
  ok(GAME_IDS.every((g) => TWISTS[g]?.length >= 3), 'every game has daily twists'); ok(dailyGame(0) === 'astro', 'rotation index is stable'); }

// ---------- Astro Baso
{
  const s = new AstroSim({ seed: 3 });
  // combo multiplier: kills in a row raise it, a hit resets it
  for (let i = 0; i < 13; i++) { const e = s.spawn({ type: 'dardo', x: 40, y: 100, p: { vy: 0, turnY: -1, side: 1 } }); s.damage(e, 99); }
  ok(s.mult === 3 && s.chain === 13, `combo x3 after 13 kills (x${s.mult})`);
  const sc = s.score; const e = s.spawn({ type: 'dardo', x: 40, y: 100, p: { vy: 0, turnY: -1, side: 1 } }); s.damage(e, 99);
  ok(s.score - sc === 100 * 3, `kill scored with multiplier (${s.score - sc})`);
  s.ships[0].inv = 0; s.ebullets.push({ x: s.ships[0].x, y: s.ships[0].y, vx: 0, vy: 0, r: 1.2 }); s.collide();
  ok(!s.ships[0].alive && s.ships[0].lives === 2 && s.mult === 1, 'bullet kills ship, resets combo');
  // shield absorbs
  const s2 = new AstroSim({ seed: 4 }); const sh = s2.ships[0]; sh.inv = 0; s2.pick(sh, 'S'); s2.ebullets.push({ x: sh.x, y: sh.y, vx: 0, vy: 0, r: 1 }); s2.collide();
  ok(sh.alive && sh.shield === 0, 'shield absorbs one hit');
  s2.pick(sh, 'P'); s2.pick(sh, 'P'); ok(sh.weapon === 2, 'weapon power-up');
  // bomb clears bullets
  for (let i = 0; i < 30; i++) s2.ebullets.push({ x: 10 + i, y: 80, vx: 0, vy: -10, r: 1 });
  sh.bombs = 1; s2.bomb(sh); ok(!s2.ebullets.length && sh.bombs === 0, 'bomb clears the screen');
  // full run with an invulnerable pilot: three sectors and three bosses
  const g = new AstroSim({ seed: 11, god: true, weapon: 4 }); g.ships[0].auto = true;
  let bossesSeen = new Set();
  for (let i = 0; i < 60 * 900 && !g.over; i++) { g.step(1 / 60); if (g.boss) bossesSeen.add(g.boss.kind); if (g.events.length > 500) g.events.length = 0; }
  ok(g.over && g.win && g.bossKills === 3, `astro completes 3 sectors (over=${g.over} win=${g.win} bosses=${g.bossKills} sector=${g.sector} wave=${g.wave} t=${Math.round(g.time)})`);
  ok(bossesSeen.size === SECTORS.length, 'all three bosses appear');
  // a real (mortal) autopilot game ends
  const m = new AstroSim({ seed: 5 }); m.ships[0].auto = true;
  for (let i = 0; i < 60 * 900 && !m.over; i++) { m.step(1 / 60); m.events.length = 0; }
  ok(m.over && m.result.score > 0, `astro mortal run ends with a score (${m.result?.score}, sector ${m.sector + 1} wave ${m.wave})`);
  // co-op: two ships, game over only when both are out
  const c = new AstroSim({ seed: 6, players: 2 }); c.ships[0].lives = 1; c.ships[0].inv = 0; c.hurt(c.ships[0]); c.step(0.1);
  ok(!c.over && c.ships[1].alive, 'co-op continues with one ship');
}

// ---------- Rimbalzo
{
  let bad = [];
  for (let l = 1; l <= LEVEL_COUNT; l++) { const L = levelDef(l); if (!validate(L.cells)) bad.push(l); }
  ok(LEVEL_COUNT >= 40 && !bad.length, `48 levels all solvable (bad: ${bad.join(',')})`);
  let gbad = 0; for (let s = 1; s <= 300; s++) if (!validate(genLevel(s, (s % 10) / 10).cells)) gbad++;
  ok(!gbad, `generator: 300 seeds solvable (${gbad} bad)`);
  ok(!reachable(parseRows(['MMMMMMMMMMMMM', 'M11111111111M', 'MMMMMMMMMMMMM'])), 'enclosed bricks detected as unsolvable');
  // paddle bounce angle depends on the hit point
  const s = new RimbalzoSim({ seed: 1 }); const b = s.balls[0]; s.launch(b);
  b.x = s.paddle.x + s.paddle.w / 2 - 0.5; b.y = 11.5; b.vx = 0; b.vy = -60; s.moveBall(b, 0.001);
  ok(b.vy > 0 && b.vx > 20, `right edge sends the ball right (${b.vx.toFixed(1)})`);
  // brick hit scores and breaks
  const s2 = new RimbalzoSim({ seed: 2 }); const br = s2.bricks.find((q) => q.v === 1); const sc = s2.score; s2.hitBrick(br, 1);
  ok(!br.alive && s2.score > sc && s2.left === s2.bricks.filter((q) => breakable(q.v)).length - 1, 'brick breaks and scores');
  // explosive takes neighbours
  const s3 = new RimbalzoSim({ seed: 2, level: 8 }); const x = s3.bricks.find((q) => q.v === 9); const before = s3.left; s3.hitBrick(x, 1);
  ok(before - s3.left >= 3, `explosive chain (${before - s3.left})`);
  // every level clears with the autopilot (balls never lost) within 15 minutes of game time
  let slow = [];
  for (let l = 1; l <= LEVEL_COUNT; l++) {
    const g = new RimbalzoSim({ seed: l, level: l, noLose: true, maxLevels: 1 }); g.auto = true;
    let t = 0; while (!g.over && t < 900) { g.step(1 / 60); t += 1 / 60; g.events.length = 0; }
    if (!g.over) slow.push(`${l}(${g.left})`);
  }
  ok(!slow.length, `all 48 levels cleared by the autopilot (stuck: ${slow.join(' ')})`);
  // a mortal game ends
  const m = new RimbalzoSim({ seed: 9 }); let t = 0; // nobody at the paddle: three balls lost
  while (!m.over && t < 300) { m.step(1 / 60); t += 1 / 60; m.events.length = 0; }
  ok(m.over && m.lives === 0, `rimbalzo game ends when the balls are lost (t ${Math.round(t)})`);
  // multiball capsule
  const s4 = new RimbalzoSim({ seed: 3 }); s4.launch(s4.balls[0]); s4.catchCap('multi'); ok(s4.balls.length === 3, 'multiball makes three');
}

// ---------- Corri Baso
{
  // every row has a passable lane reachable from the previous row's (BFS over lanes)
  for (const seed of [1, 2, 3, 77, 1234]) {
    const g = rowGen(seed, 1.3); let reach = new Set([0]), okRows = true;
    for (let i = 0; i < 3000; i++) {
      const row = g.next().value, nx = new Set();
      for (const l of reach) for (const d of [-1, 0, 1]) { const t = l + d; if (t >= -1 && t <= 1 && passable(row.cells[t + 1])) nx.add(t); }
      if (!nx.size) { okRows = false; break; }
      reach = nx;
    }
    ok(okRows, `corri rows always passable (seed ${seed})`);
  }
  // crash on a block, jump over a barrier, slide under a bar
  const s = new CorriSim({ seed: 1 }); s.obst = [{ type: 'low', lane: 0, z0: s.dist + 3, z1: s.dist + 3.8 }]; s.genTo = () => {};
  s.act('up'); for (let i = 0; i < 60; i++) s.step(1 / 60);
  ok(!s.over && s.jumps === 1, 'jump clears a barrier');
  const s2 = new CorriSim({ seed: 1 }); s2.genTo = () => {}; s2.obst = [{ type: 'high', lane: 0, z0: s2.dist + 3, z1: s2.dist + 3.7 }]; s2.act('down'); for (let i = 0; i < 40; i++) s2.step(1 / 60);
  ok(!s2.over && s2.slides === 1, 'slide passes under a bar');
  const s3 = new CorriSim({ seed: 1 }); s3.genTo = () => {}; s3.obst = [{ type: 'block', lane: 0, z0: s3.dist + 3, z1: s3.dist + 6 }]; for (let i = 0; i < 40; i++) s3.step(1 / 60);
  ok(s3.over, 'block crashes the runner');
  const s4 = new CorriSim({ seed: 1 }); s4.genTo = () => {}; s4.obst = [{ type: 'block', lane: 0, z0: s4.dist + 3, z1: s4.dist + 6 }]; s4.power('scudo'); for (let i = 0; i < 40; i++) s4.step(1 / 60);
  ok(!s4.over && !s4.p.shield, 'shield saves one crash');
  // forgiving inputs: a jump pressed just before landing happens on touchdown, "down" in the air dives into a slide
  const air = (b) => { const q = new CorriSim({ seed: 1 }); q.genTo = () => {}; q.obst = []; q.act('up'); q.step(1 / 60); b(q); return q; };
  const s5 = air((q) => { while (q.p.y > 0.6 || q.p.vy > 0) q.step(1 / 60); q.act('up'); for (let i = 0; i < 12; i++) q.step(1 / 60); }); ok(s5.jumps === 2 && s5.p.air, `corri buffered jump (${s5.jumps})`);
  const s6 = air((q) => { q.act('up'); for (let i = 0; i < 60; i++) q.step(1 / 60); }); ok(s6.jumps === 1 && !s6.p.air, `corri an early press is not buffered (${s6.jumps})`);
  const s7 = air((q) => { for (let i = 0; i < 8; i++) q.step(1 / 60); q.act('down'); for (let i = 0; i < 10; i++) q.step(1 / 60); }); ok(s7.slides === 1 && s7.p.slide > 0 && !s7.p.air, `corri dive into a slide (${s7.slides})`);
  // the autopilot runs far, the speed rises, coins are collected
  const a = new CorriSim({ seed: 21 }); a.auto = true; const v0 = a.v;
  for (let i = 0; i < 60 * 240 && !a.over; i++) { a.step(1 / 60); a.events.length = 0; }
  ok(a.dist > 2500 && a.v > v0 + 8 && a.coins > 50, `corri autopilot ${Math.round(a.dist)} m, v ${a.v.toFixed(1)}, ${a.coins} coins${a.over ? ' (crashed)' : ''}`);
  const r = rng(5), ms = [newMission(r)]; ms.push(newMission(r, ms.map((m) => m.id))); ok(ms[0].id !== ms[1].id && missionText(ms[0]).length > 5, 'missions differ');
}

// ---------- Labirinto Goloso
{
  let bad = [];
  for (let seed = 1; seed <= 400; seed++) {
    const info = mazeInfo(genMaze(seed));
    if (info.unreachable.length || info.deadEnds.length || !info.sym || info.open < 150) bad.push(`${seed}:u${info.unreachable.length}/d${info.deadEnds.length}/s${info.sym}/o${info.open}`);
  }
  ok(!bad.length, `400 mazes connected, symmetric, braided (${bad.slice(0, 6).join(' ')})`);
  // power pellet: wasps scared, eating one scores 200 then 400
  const s = new LabirintoSim({ seed: 1 }); s.state = 'play';
  const e = s.enemies[0]; s.eat(1, 1); ok(e.state === 'scared' && s.hero.fire > 0, 'chili scares the wasps');
  e.x = s.hero.x; e.y = s.hero.y; s.collide(); ok(e.state === 'eyes' && s.score >= 250, 'toasting a wasp scores');
  const f = s.enemies[1]; f.state = 'scared'; f.x = s.hero.x; f.y = s.hero.y; const sc = s.score; s.collide(); ok(s.score - sc === 400, 'second wasp scores double');
  // a hunting wasp catches Gnam
  const d = new LabirintoSim({ seed: 2 }); d.state = 'play'; d.enemies[0].x = d.hero.x; d.enemies[0].y = d.hero.y; d.collide(); ok(d.state === 'dying' && d.lives === 2, 'wasp catches Gnam');
  // levels are completable: an invulnerable pilot eats every almond on 5 levels
  for (let lv = 1; lv <= 5; lv++) {
    const g = new LabirintoSim({ seed: 3, level: lv, god: true }); g.auto = true; let t = 0;
    while (g.state !== 'clear' && t < 400) { g.step(1 / 60); t += 1 / 60; g.events.length = 0; }
    ok(g.state === 'clear', `labirinto level ${lv} cleared by the pilot (${g.dotsLeft} left, ${Math.round(t)} s)`);
  }
  // wasps leave the nest and move around
  const w = new LabirintoSim({ seed: 4, god: true }); for (let i = 0; i < 60 * 20; i++) w.step(1 / 60);
  ok(w.enemies.filter((q) => q.state === 'hunt' || q.state === 'scared').length >= 3, 'wasps leave the nest');
  // a mortal game ends
  const m = new LabirintoSim({ seed: 8 }); m.auto = true; let t = 0;
  while (!m.over && t < 2400) { m.step(1 / 60); t += 1 / 60; m.events.length = 0; }
  ok(m.over && m.score > 500, `labirinto game ends (level ${m.level}, score ${m.score})`);
  ok(MW === 19 && MH === 21, 'maze size');
}

// ---------- Disco Baso
{
  const quiet = (s, sec) => { for (let i = 0; i < sec * 60 && !s.over; i++) { s.step(1 / 60); s.events.length = 0; } };
  const play = (o) => { const s = new DiscoSim(o); s.auto = true; let i = 0; while (!s.over && i < 60 * 400) { s.step(1 / 60); s.events.length = 0; i++; } return s; };
  // a puck shot into the open mouth is a goal for the other side; off the wall it is not
  const a = new DiscoSim({ seed: 1 }); a.state = 'play'; Object.assign(a.puck, { x: DL - 15, y: DW / 2, vx: 80, vy: 0 }); a.pad[1].y = 8; quiet(a, 1);
  ok(a.goals[0] === 1 && a.goals[1] === 0, `goal scored (${a.goals})`);
  const b = new DiscoSim({ seed: 1 }); b.state = 'play'; Object.assign(b.puck, { x: DL - 15, y: DW / 2 + DGAP + 6, vx: 80, vy: 0 }); b.pad[1].y = 8; quiet(b, 1);
  ok(b.goals[0] === 0 && b.puck.vx < 0, 'the wall beside the goal bounces the puck back');
  // a paddle sends the puck away fast, and keeps to its own half
  const c = new DiscoSim({ seed: 1, players: 2 }); c.state = 'play'; Object.assign(c.puck, { x: 40, y: 45, vx: -60, vy: 0 }); c.pad[0].x = 30; c.pad[0].y = 45; quiet(c, 0.3);
  ok(c.puck.vx > 15 && c.last === 0, `paddle returns the puck (${c.puck.vx.toFixed(0)})`);
  c.input[0].ax = 1; quiet(c, 3); ok(c.pad[0].x <= DL / 2 - 4, 'paddle cannot cross the centre line'); c.input[1].ax = -1; quiet(c, 3); ok(c.pad[1].x >= DL / 2 + 4, 'paddle 2 cannot cross the centre line');
  // a two-player match does not move paddle 2 by itself (no CPU), a one-player match does
  const d1 = new DiscoSim({ seed: 2, players: 2 }); quiet(d1, 4); ok(d1.pad[1].y === DW / 2 && d1.pad[1].x === DL - 14, '2 players: nobody drives the second paddle');
  const d2 = new DiscoSim({ seed: 2, players: 1, level: 2 }); quiet(d2, 6); ok(d2.pad[1].y !== DW / 2 || d2.pad[1].x !== DL - 14, '1 player: the CPU moves');
  // an orb touched by the last player to hit the puck gives its effect
  const e = new DiscoSim({ seed: 3 }); e.state = 'play'; e.last = 0; e.orb = { x: 75, y: 45, r: 3.4, type: 'largo', t: 0 }; Object.assign(e.puck, { x: 74, y: 45, vx: 5, vy: 0 }); quiet(e, 0.1);
  ok(!e.orb && e.pad[0].big > 0 && e.padR(0) > 6, 'orb makes the paddle bigger'); const f = new DiscoSim({ seed: 3 }); f.state = 'play'; f.last = 1; f.orb = { x: 75, y: 45, r: 3.4, type: 'gelo', t: 0 }; Object.assign(f.puck, { x: 74, y: 45, vx: 5, vy: 0 }); quiet(f, 0.1); ok(f.pad[0].slow > 0, 'orb slows the rival');
  const g = new DiscoSim({ seed: 3 }); g.barrier[1] = 5; g.state = 'play'; Object.assign(g.puck, { x: DL - 15, y: DW / 2, vx: 80, vy: 0 }); quiet(g, 1); ok(g.goals[0] === 0, 'a shielded goal cannot be scored on');
  // determinism, and every match ends; the CPU levels are ordered (the pilot is level 2)
  const m1 = play({ seed: 7, level: 1 }), m2 = play({ seed: 7, level: 1 });
  ok(m1.over && m1.goals.join() === m2.goals.join() && m1.time === m2.time && m1.score === m2.score, `disco deterministic (${m1.goals}, ${m1.time.toFixed(1)} s)`);
  const wins = [0, 0, 0]; let allEnd = true;
  for (let lv = 0; lv < 3; lv++) for (let seed = 1; seed <= 8; seed++) { const m = play({ seed, level: lv }); if (!m.over) allEnd = false; if (m.result?.win) wins[lv]++; }
  ok(allEnd, 'every disco match ends (overtime breaks stalemates)'); ok(wins[0] >= 7 && wins[0] > wins[2], `CPU levels get harder (pilot wins ${wins.join('/')} of 8)`);
  const w = play({ seed: 2, level: 0 }); ok(w.result.game === 'disco' && w.result.score > 0 && w.result.win && w.result.goals.length === 2, 'disco result');
  const t = new DiscoSim({ seed: 5, players: 2, timeLimit: 3 }); t.state = 'play'; t.goals = [1, 0]; quiet(t, 4); ok(t.over && t.result.winner === 0, 'time limit: the leader wins');
}

// ---------- Vola Baso
{
  const quiet = (s, sec) => { for (let i = 0; i < sec * 60 && !s.over; i++) { s.step(1 / 60); s.events.length = 0; } };
  const fly = (o, sec = 300) => { const s = new VolaSim(o); s.auto = true; quiet(s, sec); return s; };
  const a = new VolaSim({ seed: 1 }); quiet(a, 2); ok(a.state === 'ready' && a.dist === 0 && a.hero.y === VH / 2, 'the hero hovers until the first tap');
  a.flap(); a.step(1 / 60); ok(a.state === 'play' && a.hero.vy > 40, 'first tap starts the flight'); const y1 = a.hero.y; quiet(a, 0.5); ok(a.hero.y < y1 + 12 && a.hero.vy < 0, 'gravity pulls the hero down after a flap');
  const f = new VolaSim({ seed: 1 }); f.flap(); f.step(1 / 60); quiet(f, 4); ok(f.over && f.result.game === 'vola', 'a falling hero hits the floor');
  const sh = new VolaSim({ seed: 1 }); sh.flap(); sh.step(1 / 60); sh.hero.shield = 1; quiet(sh, 1.5); ok(!sh.over && sh.hero.inv > 0 && !sh.hero.shield, 'the shield saves the hero once');
  // gates are always reachable: the gap fits the screen and the centre moves a bounded amount
  const g = new VolaSim({ seed: 9 }); g.genTo(40000); let fair = true, prev = null;
  for (const q of g.gates) { if (q.y - q.gap / 2 - q.sway < 5 || q.y + q.gap / 2 + q.sway > VH - 5) fair = false; if (prev && (q.y - prev.y > 27 || prev.y - q.y > 25) && q.x < 3000) fair = false; if (prev && q.x - prev.x < 40) fair = false; prev = q; }
  ok(g.gates.length > 600 && fair, `gates stay fair (${g.gates.length} gates)`);
  ok(g.gates[2].gap > g.gates[500].gap && g.gates[500].gap >= 24, 'the gates narrow, but never below 24');
  // powers, stars, score
  const p = new VolaSim({ seed: 2 }); p.flap(); p.step(1 / 60); const v0 = p.speed; p.power('lento'); ok(p.speed < v0 * 0.75, 'slow-motion power slows the world'); p.power('doppio'); const sc = p.score; p.award(100); ok(p.score - sc === 200, 'double points');
  const s2 = new VolaSim({ seed: 2 }); s2.flap(); s2.step(1 / 60); s2.stars.push({ x: s2.dist + 0.5, y: s2.hero.y, got: false, r: 2.2 }); s2.step(1 / 60); ok(s2.coins === 1 && s2.score >= 25, 'stars score');
  const m = new VolaSim({ seed: 2 }); m.flap(); m.step(1 / 60); m.power('magnete'); m.stars.push({ x: m.dist + 14, y: m.hero.y + 8, got: false, r: 2.2 }); quiet(m, 0.5); ok(m.coins === 1, 'magnet pulls stars in');
  // determinism and a competent autopilot
  const r1 = fly({ seed: 4 }), r2 = fly({ seed: 4 }); ok(r1.over && r1.score === r2.score && r1.gatesPassed === r2.gatesPassed && r1.result.dist === r2.result.dist, `vola deterministic (${r1.gatesPassed} gates)`);
  let min = 1e9; for (const seed of [1, 2, 3, 5, 6, 7]) { const q = fly({ seed }); min = Math.min(min, q.gatesPassed); ok(q.result && q.result.score > 0, `vola run ${seed} scores`); }
  ok(min >= 18, `autopilot flies at least 18 gates on every seed (${min})`);
  const gd = fly({ seed: 6 }, 40); ok(gd.gatesPassed > 5, 'gate passing counts'); ok(POWERS.scudo.name && Object.keys(POWERS).length === 5, 'five power-ups');
}

// ---------- Torre Baso
{
  const run = (o, sec = 120) => { const s = new TorreSim(o); s.auto = true; for (let i = 0; i < 60 * sec && !s.over; i++) s.step(1 / 60); return s; };
  const a = new TorreSim({ seed: 1 }); ok(a.height === 0 && a.blocks[0].w === TBW && !a.over, 'the tower starts with the foundation');
  // a perfect drop keeps the width, an offset drop cuts what hangs over
  const p = new TorreSim({ seed: 1 }); p.slab.x = 0; p.tap(); p.step(1 / 240); ok(p.height === 1 && p.top.w === TBW && p.perfects === 1 && p.score > 0, 'a perfect drop keeps the full width');
  const c = new TorreSim({ seed: 1 }); c.slab.x = 4; c.slab.dir = 1; c.tap(); c.step(1 / 240); ok(c.height === 1 && Math.abs(c.top.w - 11) < 0.3, `an offset drop cuts the overhang (w=${c.top.w.toFixed(2)})`);
  ok(c.events.some((e) => e.k === 'cut' && e.w > 3), 'the cut piece is announced');
  const m = new TorreSim({ seed: 1 }); m.slab.x = TBW + 3; m.slab.dir = 1; m.tap(); m.step(1 / 240); ok(m.over && m.result.game === 'torre' && m.height === 0, 'a complete miss ends the game');
  // width regrows after a streak of perfects
  const w = new TorreSim({ seed: 3 }); w.slab.x = 3.4; w.slab.dir = 1; w.tap(); w.step(1 / 240); const narrow = w.top.w;
  for (let i = 0; i < 6; i++) { w.slab.x = w.top.x; w.tap(); w.step(1 / 240); } ok(w.top.w > narrow && w.streak === 6 && w.mult === 3, 'a perfect streak widens the tower and raises the multiplier');
  // the tower never leaves the playfield and the widths stay positive
  const g = run({ seed: 2 }); ok(g.blocks.every((b) => b.w > 0 && Math.abs(b.x) < TH), 'blocks stay in the field');
  // determinism and a competent autopilot
  const r1 = run({ seed: 4 }, 90), r2 = run({ seed: 4 }, 90); ok(r1.score === r2.score && r1.height === r2.height && r1.height > 100, `torre deterministic and the pilot climbs (${r1.height})`);
  for (const seed of [1, 2, 3, 5]) { const q = run({ seed }, 60); ok(q.height > 50 && q.score > 0, `torre run ${seed}`); }
  const sp = new TorreSim({ seed: 1 }); const v0 = sp.speed(); sp.n = 40; ok(sp.speed() > v0 * 1.5, 'the slab speeds up as the tower grows');
  const nr = new TorreSim({ seed: 1, widthMul: 0.7 }); ok(Math.abs(nr.top.w - TBW * 0.7) < 1e-9, 'twist: narrower start');
  const t1 = new TorreSim({ seed: 8, perfectMul: 0.5 }); t1.slab.x = 0.3; t1.tap(); t1.step(1 / 240); ok(t1.perfects === 0, 'twist: stricter perfect');
  const t2 = new TorreSim({ seed: 8 }); t2.slab.x = 0.3; t2.tap(); t2.step(1 / 240); ok(t2.perfects === 1, 'normal perfect tolerance');
  // a pilot that taps at random moments dies early and the loss is a clean game over
  const rr = rng(77), bad = new TorreSim({ seed: 5 }); for (let i = 0; i < 60 * 60 && !bad.over; i++) { if (rr() < 0.03) bad.tap(); bad.step(1 / 60); } ok(bad.over && bad.result.height < 40, `random tapping falls (${bad.height})`);
  let starSeen = false; for (const e of r1.events) if (e.k === 'star') starSeen = true; ok(r1.stars > 3 || starSeen, 'stars are collected');
}

console.log(`${n - fails}/${n} ok · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(fails ? 1 : 0);
