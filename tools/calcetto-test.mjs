// Calcetto Baso simulation tests (no browser): node tools/calcetto-test.mjs
// Determinism, snapshot / restore, the ball never leaves the pitch, AI vs AI matches score and end,
// golden goal, air hockey, penalties, cup bracket, store defaults.
import { Sim, RigoriSim, VARIANTS, TICK } from '../src/calcetto/sim.js';
import { TEAMS, makeLeague, playLeagueDay, finishLeague, leagueTable, leagueTie, makeCup, playCupRound, aiMatch, dailySpec, crestSvg } from '../src/calcetto/data.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.error('FAIL', msg); } else if (process.env.V) console.log('ok  ', msg); };
const run = (sim, sec, dt = 1 / 60) => { for (let t = 0; t < sec && sim.phase !== 'over'; t += dt) sim.step(dt); };

// --- determinism: same seed and inputs give the same match; different seeds differ
{
  const a = new Sim({ seed: 5, skill: [0.8, 0.6] }), b = new Sim({ seed: 5, skill: [0.8, 0.6] }), c = new Sim({ seed: 6, skill: [0.8, 0.6] });
  for (let i = 0; i < 60 * 70; i++) { a.step(1 / 60); b.step(1 / 60); c.step(1 / 60); }
  ok(a.hash() === b.hash(), `same seed, same hash (${a.hash()})`);
  ok(a.hash() !== c.hash(), 'different seed, different hash');
  ok(JSON.stringify(a.snapshot()) === JSON.stringify(b.snapshot()), 'snapshots identical');
}
// --- determinism does not depend on the step size fed in
{
  const a = new Sim({ seed: 9 }), b = new Sim({ seed: 9 });
  for (let i = 0; i < 60 * 30; i++) a.step(1 / 60);
  for (let i = 0; i < 30 * 30; i++) b.step(1 / 30);
  ok(a.hash() === b.hash(), 'frame rate does not change the result');
}
// --- inputs: recorded, replaying the log reproduces the match
{
  const mk = () => new Sim({ seed: 3, seats: [{ team: 0 }, { team: 1 }] });
  const a = mk(); const scripted = (t) => [{ x: Math.sin(t * 0.7), y: Math.cos(t * 0.5), a: (t * 10 | 0) % 7 === 0, b: (t * 3 | 0) % 4 === 0 }, { x: -Math.cos(t * 0.3), y: Math.sin(t * 0.9), a: (t * 10 | 0) % 11 === 0, b: false }];
  for (let i = 0; i < 60 * 40; i++) { const inp = scripted(i / 60); a.setInput(0, inp[0]); a.setInput(1, inp[1]); a.step(1 / 60); }
  ok(a.log.length > 20, `input records written (${a.log.length})`);
  const b = mk(); let li = 0;
  for (let i = 0; i < 60 * 40; i++) { while (li < a.log.length && a.log[li][0] <= b.tick + 0) { const [, s, x, y, aa, bb] = a.log[li++]; b.setInput(s, { x: x / 100, y: y / 100, a: !!aa, b: !!bb }); } b.step(1 / 60); }
  ok(a.hash() === b.hash(), 'replaying the input log reproduces the sim');
}
// --- snapshot / restore continue identically
{
  const a = new Sim({ seed: 11, seats: [{ team: 0 }] }), b = new Sim({ seed: 11, seats: [{ team: 0 }] });
  for (let i = 0; i < 60 * 25; i++) { a.setInput(0, { x: 0.7, y: Math.sin(i / 30), a: i % 50 < 20, b: i % 90 < 30 }); a.step(1 / 60); }
  const snap = a.snapshot();
  b.restore(snap);
  for (let i = 0; i < 60 * 20; i++) { const inp = { x: -0.4, y: Math.cos(i / 20), a: i % 40 < 12, b: false }; a.setInput(0, inp); b.setInput(0, inp); a.step(1 / 60); b.step(1 / 60); }
  ok(a.hash() === b.hash(), 'restore(snapshot) continues identically');
}
// --- the ball never leaves the pitch (any variant, wild inputs), nobody leaves either
for (const variant of ['calcio', 'dischetto']) {
  const sim = new Sim({ variant, seed: 21, per: 2, seats: [{ team: 0 }, { team: 1 }, { team: 0 }, { team: 1 }], skill: [0.9, 0.9] });
  const c = sim.cfg, hx = c.W / 2 + c.gd, hy = c.H / 2;
  let bad = 0, maxSpeed = 0, inGoal = 0;
  for (let i = 0; i < 60 * 150; i++) {
    for (let s = 0; s < 4; s++) sim.setInput(s, { x: Math.sin(i / (23 + s * 7)), y: Math.cos(i / (31 + s * 5)), a: ((i + s * 13) % 50) < 22, b: ((i + s * 5) % 70) < 25 });
    sim.step(1 / 60);
    const b = sim.ball; maxSpeed = Math.max(maxSpeed, Math.hypot(b.vx, b.vy));
    if (!(Math.abs(b.x) <= hx + 1e-6 && Math.abs(b.y) <= hy + 1e-6)) bad++;
    if (Math.abs(b.x) > c.W / 2 && Math.abs(b.y) > c.gh) bad++;
    if (Math.abs(b.x) > c.W / 2) inGoal++;
    for (const p of sim.players) if (!(Math.abs(p.x) <= c.W / 2 + 1e-6 && Math.abs(p.y) <= hy + 1e-6)) bad++;
    if (sim.phase === 'over') break;
  }
  ok(bad === 0, `${variant}: ball and players stay inside (${bad} violations)`);
  ok(maxSpeed <= c.maxBall + 1e-6, `${variant}: ball speed capped (${maxSpeed.toFixed(1)})`);
}
// --- ball bounces off walls and posts
{
  const sim = new Sim({ seed: 1 }); sim.phase = 'play'; sim.clock = 100; const b = sim.ball;
  b.x = 0; b.y = 15; b.vx = 0; b.vy = 20; for (let i = 0; i < 30; i++) sim.ballStep(TICK);
  ok(b.vy < 0 && b.y < 18, 'bounces off the side wall');
  b.x = 29; b.y = 10; b.vx = 20; b.vy = 0; for (let i = 0; i < 20; i++) sim.ballStep(TICK);
  ok(b.vx < 0 && Math.abs(b.x) < 30, 'bounces off the end wall outside the goal');
  b.x = 20; b.y = 0; b.vx = 25; b.vy = 0; sim.phase = 'play'; for (let i = 0; i < 40 && sim.phase === 'play'; i++) { sim.ballStep(TICK); sim.checkGoal(); }
  ok(sim.score[0] === 1 && sim.phase === 'goal', 'a shot into the goal scores for the attacker');
}
// --- one-button shots: hold power and the aim stick
{
  const sim = new Sim({ seed: 2, seats: [{ team: 0 }] }); run(sim, 3.6);
  ok(sim.phase === 'play', 'kick-off after the countdown');
  const p = sim.players[sim.seats[0].ctrl], b = sim.ball;
  // put the player behind the ball, charge, release
  for (const q of sim.players) if (q !== p) { q.x = -20; q.y = 14; q.stun = 99; }
  p.x = 10; p.y = 0; p.noCtl = 0; b.x = 11.8; b.y = 0; b.vx = b.vy = 0; b.owner = -1; sim.ctx = sim.context();
  for (let i = 0; i < 20; i++) { sim.setInput(0, { x: 1, y: 0, a: true, b: false }); sim.step(1 / 60); }
  const chargedAtRelease = p.charge;
  sim.setInput(0, { x: 1, y: 0, a: false, b: false }); sim.step(1 / 60); sim.step(1 / 60);
  const sp = Math.hypot(b.vx, b.vy);
  ok(sp > 18, `charged shot is fast (${sp.toFixed(1)} after charge ${chargedAtRelease.toFixed(2)})`);
  const evs = sim.drainEvents(); ok(evs.some((e) => e.k === 'kick'), 'kick event emitted');
  // a tap passes toward a team-mate in the stick direction
  const sim2 = new Sim({ seed: 2, seats: [{ team: 0 }] }); run(sim2, 3.6);
  const p2 = sim2.players[sim2.seats[0].ctrl], mate = sim2.fieldOf[0].find((q) => q !== p2), b2 = sim2.ball;
  p2.x = -5; p2.y = 0; b2.x = -3.3; b2.y = 0; b2.vx = b2.vy = 0; b2.owner = -1; mate.x = 12; mate.y = 3; mate.vx = mate.vy = 0;
  for (const q of sim2.players) if (q.team === 1) { q.x = 25; q.y = q.role === 'gk' ? 0 : 12; q.vx = q.vy = 0; }
  sim2.setInput(0, { x: 1, y: 0, a: true, b: false }); sim2.step(1 / 60); sim2.setInput(0, { x: 1, y: 0, a: false, b: false }); sim2.step(1 / 60); sim2.step(1 / 60);
  const ang = Math.atan2(b2.vy, b2.vx), want = Math.atan2(mate.y - b2.y, mate.x - b2.x);
  ok(Math.abs(ang - want) < 0.2, `a pass snaps to the team-mate (${ang.toFixed(2)} vs ${want.toFixed(2)})`);
}
// --- a quick tap in front of the goal is a shot; facing away it stays a pass
{
  const tap = (x) => {
    const sim = new Sim({ seed: 2, seats: [{ team: 0 }] }); run(sim, 3.6); sim.drainEvents();
    const p = sim.players[sim.seats[0].ctrl], b = sim.ball;
    for (const q of sim.players) if (q !== p) { q.x = -20; q.y = 14; q.stun = 99; }
    p.x = 20; p.y = 1; p.noCtl = 0; b.x = 20 + x * 1.8; b.y = 1; b.vx = b.vy = 0; b.owner = -1;
    sim.setInput(0, { x, y: 0, a: true, b: false }); sim.step(1 / 60); sim.setInput(0, { x, y: 0, a: false, b: false }); sim.step(1 / 60); sim.step(1 / 60);
    return sim.drainEvents().find((e) => e.k === 'kick');
  };
  const f = tap(1), w = tap(-1);
  ok(f && !f.pass && f.s > 18, `a tap in front of the goal shoots (${f?.s.toFixed(1)})`);
  ok(w && w.pass, 'a tap facing the other way is still a pass');
}
// --- the difficulty shows: a plain player (runs at the ball, then at the goal, taps) does clearly better on Facile
{
  const play = (skill) => {
    let diff = 0;
    for (let s = 1; s <= 8; s++) {
      const sim = new Sim({ seed: s, seats: [{ team: 0 }], skill: [0.7, skill] }); let t = 0;
      for (let i = 0; i < 60 * 330 && sim.phase !== 'over'; i++) {
        const p = sim.players[sim.seats[0].ctrl], b = sim.ball, own = b.owner === p.id, dx = (own ? 30 : b.x) - p.x, dy = (own ? 0 : b.y) - p.y, m = Math.hypot(dx, dy) || 1;
        t = own && m < 14 ? t + 1 : 0;
        sim.setInput(0, { x: dx / m, y: dy / m, a: t % 30 > 0 && t % 30 < 6, b: !own && m > 6 }); sim.step(1 / 60);
      }
      diff += sim.score[0] - sim.score[1];
    }
    return diff;
  };
  const e = play(0.42), h = play(0.95);
  ok(e > h + 8, `difficulty curve: goal difference ${e} on Facile, ${h} on Difficile (8 matches)`);
}
// --- auto switch: seat control follows the nearest player to the ball
{
  const sim = new Sim({ seed: 4, seats: [{ team: 0 }] }); run(sim, 3.6);
  const b = sim.ball, before = sim.seats[0].ctrl;
  const far = sim.fieldOf[0].find((q) => q.id !== before);
  b.x = far.x + 2; b.y = far.y; b.vx = b.vy = 0; b.owner = -1;
  for (const q of sim.fieldOf[0]) if (q !== far) { q.x = far.x - 14; q.y = far.y + (q.id % 2 ? 10 : -10); }
  for (let i = 0; i < 30; i++) sim.step(1 / 60);
  ok(sim.seats[0].ctrl === far.id, 'control switches to the player nearest the ball');
}
// --- AI vs AI: matches score, end after 3 minutes, a sensible spread of results
{
  let goals = 0, ended = 0, draws = 0, totalMs = 0, golden = 0; const N = 12, scores = [];
  let wins = [0, 0];
  for (let s = 1; s <= N; s++) {
    const sim = new Sim({ seed: s * 7, skill: [0.5 + (s % 4) * 0.12, 0.7] }); const t0 = performance.now();
    for (let i = 0; i < 60 * 400 && sim.phase !== 'over'; i++) sim.step(1 / 60);
    totalMs += performance.now() - t0;
    if (sim.phase === 'over') ended++;
    goals += sim.score[0] + sim.score[1]; if (sim.result?.golden) golden++; if (sim.result?.draw) draws++;
    if (sim.result && sim.result.winner >= 0) wins[sim.result.winner]++;
    scores.push(sim.score.join('-'));
  }
  console.log(`  AI matches: ${scores.join(' ')}  (avg goals ${(goals / N).toFixed(1)}, golden ${golden}, draws ${draws}, ${Math.round(totalMs / N)} ms/match)`);
  ok(ended === N, `every AI match ends (${ended}/${N})`);
  ok(goals / N >= 1.5 && goals / N <= 14, `AI matches produce goals (${(goals / N).toFixed(1)} per match)`);
}
// --- match length: 180 s plus stoppages
{
  const sim = new Sim({ seed: 31 }); let secs = 0;
  while (sim.phase !== 'over' && secs < 600) { sim.step(1 / 60); secs += 1 / 60; }
  ok(sim.phase === 'over' && sim.result, 'match finishes with a result');
  ok(secs >= 180, `at least 3 minutes played (${secs.toFixed(0)} s incl. restarts)`);
}
// --- golden goal: a tie at full time continues, the next goal ends the match
{
  const sim = new Sim({ seed: 8, duration: 5, skill: [0.7, 0.7] });
  sim.clock = 0.5; sim.score = [1, 1]; sim.phase = 'play'; sim.t = 0;
  for (let i = 0; i < 60 * 2 && !sim.golden; i++) sim.step(1 / 60);
  ok(sim.golden && sim.phase === 'play', 'tie at the whistle starts the golden goal');
  const b = sim.ball; for (const q of sim.players) if (q.team === 1) { q.x = 10; q.y = 14; q.stun = 99; } b.x = 25; b.y = 0; b.vx = 30; b.vy = 0; b.owner = -1;
  for (let i = 0; i < 60 * 8 && sim.phase !== 'over'; i++) { if (sim.phase === 'play' && i === 0) { b.x = 25; b.vx = 30; } sim.step(1 / 60); }
  ok(sim.phase === 'over' && sim.result.golden && sim.result.winner === 0 && sim.score[0] === 2, `golden goal wins it (${sim.score})`);
  // and a cap: with no goal the golden period gives up as a draw
  const s2 = new Sim({ seed: 8, duration: 2, skill: [0.7, 0.7] }); s2.cfg.goldenMax = 3; s2.clock = 0.2; s2.phase = 'play'; s2.t = 0;
  for (let i = 0; i < 60 * 12 && s2.phase !== 'over'; i++) { s2.ball.x = 0; s2.ball.y = 0; s2.ball.vx = s2.ball.vy = 0; s2.step(1 / 60); }
  ok(s2.phase === 'over' && s2.result.draw, 'golden goal gives up as a draw after the cap');
}
// --- dischetto (air hockey)
{
  let goals = 0, ended = 0;
  for (let s = 1; s <= 6; s++) {
    const sim = new Sim({ variant: 'dischetto', seed: s, per: s % 2 ? 1 : 2 });
    for (let i = 0; i < 60 * 400 && sim.phase !== 'over'; i++) sim.step(1 / 60);
    if (sim.phase === 'over') ended++; goals += sim.score[0] + sim.score[1];
    for (const p of sim.players) { if (Math.abs(p.x * (p.team ? -1 : 1)) < 0 && false) goals += 0; }
  }
  ok(ended === 6, `air hockey matches end (${ended}/6)`);
  ok(goals >= 12, `air hockey matches produce goals (${goals})`);
  const sim = new Sim({ variant: 'dischetto', seed: 3 }); let cross = 0;
  for (let i = 0; i < 60 * 40; i++) { sim.step(1 / 60); for (const p of sim.players) if (p.x * (p.team === 0 ? 1 : -1) > 0.1) cross++; }
  ok(cross === 0, 'strikers stay in their own half');
}
// --- penalties: scripted human kicker, CPU keeper, and an AI shoot-out that always ends
{
  let ended = 0, goalsK = 0, kicks = 0;
  for (let s = 1; s <= 20; s++) {
    const sim = new RigoriSim({ seed: s, skill: [0.7, 0.7], kicks: 5 });
    for (let i = 0; i < 60 * 240 && sim.phase !== 'over'; i++) sim.step(1 / 60);
    if (sim.phase === 'over' && sim.result?.penalties) ended++;
    goalsK += sim.rs.goals[0] + sim.rs.goals[1]; kicks += sim.rs.taken[0] + sim.rs.taken[1];
    const bad = sim.rs.taken[0] > 5 + sim.rs.sudden + 1; if (bad) ok(false, 'too many kicks');
  }
  console.log(`  shoot-outs: ${goalsK}/${kicks} scored (${Math.round(100 * goalsK / kicks)}%)`);
  ok(ended === 20, `AI shoot-outs end with a winner (${ended}/20)`);
  ok(goalsK / kicks > 0.3 && goalsK / kicks < 0.9, 'penalty conversion is sensible');
  // human kicker aims into the corner with full power: usually beats the keeper
  let sc = 0;
  for (let s = 1; s <= 12; s++) {
    const sim = new RigoriSim({ seed: s * 3, kicks: 1, first: 0, seats: [{ team: 0 }], skill: [0.7, 0.4] });
    for (let i = 0; i < 60 * 4 && sim.rs.st !== 'aim'; i++) sim.step(1 / 60);
    for (let i = 0; i < 60 * 3 && sim.rs.st === 'aim'; i++) { sim.setInput(0, { x: 0, y: i < 20 ? -1 : 0, a: i < 40, b: false }); sim.step(1 / 60); }
    for (let i = 0; i < 60 * 5 && sim.rs.st === 'shot'; i++) sim.step(1 / 60);
    if (sim.rs.out === 'goal') sc++;
  }
  ok(sc >= 3, `a corner shot beats the keeper at least sometimes (${sc}/12)`);
  const rs = new RigoriSim({ seed: 2 }); const s1 = rs.snapshot(); rs.step(2); const rs2 = new RigoriSim({ seed: 2 }); rs2.restore(s1); rs2.step(2); ok(rs.hash() === rs2.hash(), 'rigori snapshot / restore is exact');
}
// --- cup: bracket, rounds, determinism
{
  ok(TEAMS.length === 12, '12 teams');
  ok(new Set(TEAMS.map((t) => t.id)).size === 12 && TEAMS.every((t) => t.c1 && t.c2 && t.name && t.short.length === 3), 'teams have ids, names, codes and colours');
  ok(TEAMS.every((t) => crestSvg(t).startsWith('<svg')), 'every crest renders');
  const cup = makeCup('stelle', 77);
  ok(cup.rounds[0].length === 4 && cup.round === 0, 'quarter-finals have 4 ties');
  const mine = cup.rounds[0].find((m) => m.a === 'stelle' || m.b === 'stelle');
  ok(!!mine, 'the player is in the draw');
  const mkRes = (cup) => {
    let c = cup, steps = 0;
    while (c.round < 3 && steps++ < 5) { const m = c.rounds[c.round].find((x) => x.a === c.team || x.b === c.team); c = playCupRound(c, { winner: 0, score: [2, 1] }); }
    return c;
  };
  const final = mkRes(makeCup('stelle', 77)), final2 = mkRes(makeCup('stelle', 77));
  ok(final.round === 3 && final.winner === 'stelle', 'winning every round wins the cup');
  ok(JSON.stringify(final) === JSON.stringify(final2), 'the cup is deterministic');
  const r = aiMatch('pomodori', 'gelato', 5);
  ok(r.winner === 0 || r.winner === 1, 'AI vs AI cup match has a winner');
  const lose = playCupRound(makeCup('stelle', 77), { winner: 1, score: [0, 1] });
  ok(lose.out === true, 'losing eliminates the player');
}
// --- campionato: round-robin
{
  for (const size of [6, 12]) {
    const lg = makeLeague('prugna', 9, size), pairs = new Set();
    ok(lg.ids.length === size && lg.ids.includes('prugna') && new Set(lg.ids).size === size, `league ${size}: distinct clubs incl. yours`);
    ok(lg.days.length === size - 1 && lg.days.every((d) => d.length === size / 2), `league ${size}: ${size - 1} matchdays of ${size / 2} ties`);
    ok(lg.days.every((d) => new Set(d.flatMap((m) => [m.a, m.b])).size === size), `league ${size}: everyone plays once per matchday`);
    for (const d of lg.days) for (const m of d) pairs.add([m.a, m.b].sort().join());
    ok(pairs.size === size * (size - 1) / 2, `league ${size}: every pair meets exactly once`);
    ok(lg.days.every((d, i) => !!leagueTie({ ...lg, day: i })), `league ${size}: you play every matchday`);
  }
  let lg = makeLeague('stelle', 4, 6);
  while (!lg.done) lg = playLeagueDay(lg, { score: [3, 0] });
  const t = leagueTable(lg);
  ok(lg.champion === 'stelle' && t[0].id === 'stelle' && t[0].pts === 15 && t[0].p === 5, 'winning every match tops the table with 15 points');
  ok(t.reduce((a, r) => a + r.gf, 0) === t.reduce((a, r) => a + r.ga, 0) && t.every((r) => r.pts === r.w * 3 + r.d && r.p === r.w + r.d + r.l), 'table is consistent');
  const again = finishLeague(makeLeague('stelle', 4, 6)), again2 = finishLeague(makeLeague('stelle', 4, 6));
  ok(JSON.stringify(again) === JSON.stringify(again2) && again.done, 'a simulated season is deterministic');
  const c = makeCup('menta', 3); ok(c.rounds[0].some((m) => m.a === 'menta' || m.b === 'menta') && new Set(c.rounds[0].flatMap((m) => [m.a, m.b])).size === 8, 'cup: 8 distinct clubs incl. yours (12 teams)');
}
// --- daily challenge is stable per date
{
  const a = dailySpec(new Date(2026, 4, 3)), b = dailySpec(new Date(2026, 4, 3)), c = dailySpec(new Date(2026, 4, 4));
  ok(a.key === b.key && a.seed === b.seed && a.key !== c.key && a.seed !== c.seed, 'daily challenge is stable per date');
}
console.log(`${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
