// Assalto Baso — node tests of the SAMURAI pack (src/assalto/samurai/): no browser.
//   node tools/assalto-samurai-test.mjs
// Maps (spawns clear, nav paths, the castle's gates), stance and counter rules in the honour duel (same stance
// blocks, the winning stance cuts, the last-moment switch parries and opens the kiai counter, one clean strike
// ends a round), duel scoring (best of 3, time-outs), the siege objectives (gates only yield to the attackers'
// blades, arrows scratch, phases, forward spawns, the keep's capture, contested, the defenders' time win),
// the Ronin waves (spawns, revival, the boss, the end), bots-only matches that end, determinism, the menu
// configs and an Assedio host + guest over an in-memory room.
import { AssaltoSim, DT, blankInput, R } from '../src/assalto/sim.js';
import { getMap } from '../src/assalto/maps.js';
import { AsHost, AsGuest } from '../src/assalto/online.js';
import { MELEE_WEAPONS, MCFG } from '../src/assalto/melee/core.js';
import { SIEGE, RONIN, HONOUR, waveSize, waveCap, inKeep } from '../src/assalto/samurai/modes.js';
import { BANDIT_POOL } from '../src/assalto/samurai/menu.js';
import { PACKS, PACK_MODES } from '../src/assalto/modes/menu.js';
import '../src/assalto/modes/index.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) { passes++; if (process.env.V) console.log('  ok', m); } else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const run = (S, sec, inputs = []) => { for (let i = 0; i < Math.round(sec / DT); i++) S.step(DT, typeof inputs === 'function' ? inputs(i) : inputs); };
const put = (p, x, z, yaw, y = null, S = null) => { p.x = x; p.z = z; p.y = y ?? (S ? S.world.ground(x, z) : 0); p.yaw = yaw; p.vx = p.vy = p.vz = 0; p.ground = true; p.inv = 0; p.alive = true; p.hp = p.maxHp; p.cr = 0; if (p.hist) for (let k = 0; k < p.hist.length; k += 4) { p.hist[k] = x; p.hist[k + 1] = p.y; p.hist[k + 2] = z; p.hist[k + 3] = p.h; } };
const evs = (S, t) => S.ev.filter((e) => e.k === 'mel' && e.t === t);
const inBox = (S, x, y, z) => S.world.overlaps(x - R + 0.02, y + 0.05, z - R + 0.02, x + R - 0.02, y + 1.75, z + R - 0.02, 1) >= 0;
const both = (S, fa, fb) => (i) => [inp({ yaw: S.players[0].yaw, ...(fa?.(i) || {}) }), inp({ yaw: S.players[1].yaw, ...(fb?.(i) || {}) })];
const until = (S, f, max, inputs = []) => { let t = 0; while (!f() && t < max) { S.step(DT, typeof inputs === 'function' ? inputs(t) : inputs); S.ev.length = 0; t += DT; } return t; };

section('mappe');
for (const id of ['tempio', 'bambu', 'castello']) {
  const M = getMap(id), S = new AssaltoSim({ seed: 1, mode: 'samurai-ninja', map: id, players: [{ name: 'A', team: 0, bot: true }, { name: 'B', team: 1 }] });
  const N = S.nav;
  const pts = [...M.spawns[0], ...M.spawns[1], ...M.ffa, ...(M.duel || []), ...(M.ronin ? [...M.ronin.start, ...M.ronin.gates] : []), ...(M.siege ? [...M.siege.atkFwd, ...M.siege.defKeep] : [])];
  let bad = 0, miss = 0;
  const a = N.nearest(M.spawns[0][0][0], M.spawns[0][0][3] ?? 0, M.spawns[0][0][1]);
  for (const s of pts) { const y = s[3] ?? S.world.ground(s[0], s[1]); if (inBox(S, s[0], y, s[1])) bad++; const b = N.nearest(s[0], s[3] ?? 0, s[1], 4); if (b < 0 || !N.path(a, b)) miss++; }
  ok(!bad, `${id}: every spawn point is free (${bad} blocked)`);
  ok(!miss, `${id}: every spawn point is on the nav graph from the first team's spawn (${miss} missing)`);
  ok(M.mats && M.deco?.length > 5 && M.groundMat && M.boxes.length > 40, `${id}: own materials, decorations and ground`);
}
{
  const M = getMap('castello'), S = new AssaltoSim({ seed: 1, mode: 'assedio', map: 'castello', players: [{ name: 'A', team: 0, bot: true }, { name: 'B', team: 1, bot: true }] });
  const N = S.nav, G = M.siege.gates, K = M.siege.keep;
  const a = N.nearest(M.siege.atk[0][0], 0, M.siege.atk[0][1]), k = N.nearest(K.x, K.y, K.z, 3);
  ok(k >= 0 && Math.abs(N.y[k] - K.y) < 0.3, 'castello: the keep hall is on the nav graph');
  ok(!N.path(a, k, S.doorClosed) && !!N.path(a, N.nearest(G[0].front[0], 0, G[0].front[1], 3), S.doorClosed), 'castello: closed gates block the way; the outer gate front is reachable');
  ok(!!N.path(a, N.nearest(G[1].front[0], 0, G[1].front[1], 3), (id) => id === 'porta2') && !!N.path(a, k, () => false), 'castello: through the outer gate to the inner one, then to the keep');
  const w = N.nearest(20, 4.5, 51, 3);
  ok(w >= 0 && N.y[w] > 4 && !!N.path(N.nearest(M.siege.def[0][0], 0, M.siege.def[0][1]), w, S.doorClosed), 'castello: the defenders reach the wall walk by the stairs');
}

section('guardie e contrattacco (duello d’onore)');
const lab = () => {
  const S = new AssaltoSim({ seed: 3, mode: 'duello', map: 'tempio', players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  run(S, 2.6, [inp(), inp()]);
  const [a, b] = S.players; put(a, 24, 27, 0, null, S); put(b, 24, 25.6, Math.PI, null, S); S.ev.length = 0;
  return S;
};
{
  let S = lab(); let [a, b] = S.players;
  ok(S.state === 'live' && S.round === 1 && a.m.kit === 'duellante' && b.maxHp === 100, 'the duel starts: round 1, katana only');
  ok(S.mel.cfg.dmgMul === HONOUR.dmgMul && MELEE_WEAPONS.katana.light.dmg * HONOUR.dmgMul >= 100, 'one clean light strike is enough');
  a.m.stance = 1; b.m.stance = 1; b.m.stT = 9;
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  ok(b.alive && b.hp === b.maxHp && b.m.blocks === 1, 'same stance: blocked by the stance itself');
  S = lab(); [a, b] = S.players;
  a.m.stance = 0; b.m.stance = 1; b.m.stT = 9;
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  const hit = S.ev.find((e) => e.k === 'mel' && e.t === 'hit');
  ok(!b.alive && hit?.beat === 1, 'alto beats medio: one strike, the round is over');
  ok(S.score[0] === 1 && S.state === 'post' && S.duel.why === 'ko', `the round goes to the striker (${S.score})`);
  S = lab(); [a, b] = S.players;
  a.m.stance = 1; b.m.stance = 2; b.m.stT = 9;
  const tw = MELEE_WEAPONS.katana.light.w;
  run(S, 0.45, both(S, (i) => ({ fire: i < 2 }), (i) => ({ next: Math.round(tw / DT) - 4 === i ? -1 : 0 })));
  ok(b.alive && b.m.stance === 1 && b.m.parries === 1 && a.m.stag > 0 && b.m.ki > 0, `switching into the right stance at the last moment parries (counter window ${b.m.ki.toFixed(2)})`);
  run(S, 0.5, both(S, () => ({ ads: true }), (i) => ({ fire: i < 2 })));
  ok(!a.alive && evs(S, 'kiai').length === 1 && S.score[1] === 1, 'the kiai counter goes through the guard and wins the round');
  S = lab(); [a, b] = S.players;
  a.m.stance = 2; b.m.stance = 1; b.m.stT = 9;   // basso against medio: medio wins, but the blow still lands on an open line
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  ok(!b.alive, 'any blow on an open line is a clean strike in the honour duel');
}

section('punteggio del duello');
{
  const S = new AssaltoSim({ seed: 4, mode: 'duello', map: 'tempio', players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  const [a, b] = S.players;
  until(S, () => S.state === 'live', 5, [inp(), inp()]);
  S.kill(b, a, 'katana');
  ok(S.score.join() === '1,0' && S.state === 'post', 'a fall: 1-0');
  until(S, () => S.state === 'live', 6, [inp(), inp()]);
  ok(S.round === 2 && a.alive && b.alive && b.hp === b.maxHp, 'both back on their marks for round 2');
  // time out: the one with more health takes it; even: nobody
  b.hp = 40; S.roundT = 0.05; run(S, 0.1, [inp(), inp()]);
  ok(S.score.join() === '2,0' && S.duel.why === 'tempo', `on time, the healthier fighter takes the round (${S.score})`);
  until(S, () => S.state === 'over', 6, [inp(), inp()]);
  const r = S.result;
  ok(S.state === 'over' && r.winnerTeam === 0 && r.rounds === 2 && r.duel, 'best of 3: two rounds win the duel');
  const T = new AssaltoSim({ seed: 5, mode: 'duello', map: 'tempio', players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  until(T, () => T.state === 'live', 5, [inp(), inp()]);
  T.roundT = 0.05; run(T, 0.1, [inp(), inp()]);
  ok(T.score.join() === '0,0' && T.state === 'post', 'an even time-out gives no point');
}

section('assedio: porte, fasi, mastio');
{
  const mk = (seed = 6) => new AssaltoSim({ seed, mode: 'assedio', map: 'castello', players: [{ name: 'A', team: 0 }, { name: 'D', team: 1 }, { name: 'A2', team: 0 }, { name: 'D2', team: 1 }] });
  let S = mk();
  const G = S.map.siege.gates, K = S.map.siege.keep;
  const door = (id) => S.world.doors[id].every((i) => S.world.on[i]);
  ok(door('porta1') && door('porta2') && S.sg.phase === 0 && S.doorClosed('porta1'), 'both gates shut at the start');
  ok(S.players.every((p) => p.alive && p.m) && S.players.filter((p) => p.team === 0).every((p) => p.z > 60), 'attackers in the field, defenders inside');
  until(S, () => S.state === 'live', 5, [inp(), inp(), inp(), inp()]);
  const [a, d] = S.players;
  // a defender's blow does nothing to the gate; an attacker's does; arrows scratch
  const g0 = G[0], fz = g0.z1 + 0.9;
  put(d, 32, fz, 0, 0, S); put(a, 40, 66, 0, 0, S);
  run(S, 0.8, (i) => [inp({ yaw: a.yaw }), inp({ yaw: 0, fire: i < 2 })]);
  ok(S.sg.hp[0] === g0.hp, 'a defender cannot damage its own gate');
  put(d, 40, 30, 0, 0, S); put(a, 32, fz, 0, 0, S); S.ev.length = 0;
  run(S, 0.8, (i) => [inp({ yaw: 0, fire: i < 2 })]);
  const dmg1 = g0.hp - S.sg.hp[0];
  ok(dmg1 > 15 && dmg1 < 30, `an attacker's blade bites the gate (${dmg1.toFixed(1)})`);
  const H = S.hittables[0], before = S.sg.hp[0];
  H.damage(0, 58, a, 'freccia');
  ok(Math.abs(before - S.sg.hp[0] - 58 * SIEGE.arrow) < 0.01, 'an arrow only scratches it');
  // break it
  const T0 = S.timeLimit; S.ev.length = 0;
  H.damage(0, 1e4, a, 'katana');
  ok(S.sg.hp[0] === 0 && !door('porta1') && S.sg.phase === 1 && S.timeLimit === T0 + SIEGE.bonus && S.ev.some((e) => e.k === 'mel' && e.t === 'gate'), 'the outer gate breaks: open, phase 1, more time');
  ok(!S.doorClosed('porta1') && S.doorClosed('porta2'), 'the bots now path through the outer gate');
  ok(H.ray(32, 1.5, 55, 0, 0, -1, 10, a) === null, 'a broken gate is no longer a target');
  // forward spawn for the attackers
  S.kill(a, d, 'katana'); run(S, SIEGE.respawn[0] + 0.3, [inp(), inp(), inp(), inp()]);
  ok(a.alive && a.z < 50, `after the outer gate the attackers come back inside the walls (z ${a.z.toFixed(1)})`);
  H.damage(1, 1e4, a, 'katana');
  ok(S.sg.phase === 2 && !door('porta2'), 'the inner gate breaks: the keep');
  // capture: alone in the hall it fills; a defender inside stops it
  for (const p of S.players) put(p, p.team ? 50 : 52, 40, 0, 0, S);
  put(a, K.x, K.z, 0, K.y, S);
  ok(inKeep(S, a), 'standing in the keep hall');
  run(S, 5, [inp(), inp(), inp(), inp()]);
  const c1 = S.sg.cap;
  ok(c1 > 0.15 && c1 < 0.4, `the keep is being taken (${(c1 * 100).toFixed(0)}%)`);
  put(d, K.x + 1, K.z, Math.PI, K.y, S); d.m.kit = 'samurai';
  run(S, 2, [inp(), inp({ yaw: d.yaw }), inp(), inp()]);
  ok(S.sg.who === 2 && Math.abs(S.sg.cap - c1) < 0.05 && S.state === 'live', 'contested: the capture stops');
  put(d, 50, 40, 0, 0, S);
  until(S, () => S.state === 'over', 40, [inp(), inp(), inp(), inp()]);
  ok(S.state === 'over' && S.result.winnerTeam === 0 && S.result.siege.cap === 1 && S.result.siege.gates.join() === '1,1', 'the keep falls: the attackers win');
  // time: the defenders win
  S = mk(7); until(S, () => S.state === 'live', 5, [inp(), inp(), inp(), inp()]);
  S.timeLimit = 1; run(S, 1.2, [inp(), inp(), inp(), inp()]);
  ok(S.state === 'over' && S.result.winnerTeam === 1 && S.result.siege.phase === 0, 'time runs out: the castle holds');
}

section('Ronin: ondate di banditi');
{
  const mk = (seed = 8, heroes = 1) => new AssaltoSim({ seed, mode: 'ronin', map: 'bambu', diff: 'recluta', players: [...Array.from({ length: heroes }, (_, i) => ({ name: 'H' + i, team: 0 })), ...Array.from({ length: BANDIT_POOL }, (_, k) => ({ bot: true, team: 1, name: 'B' + k }))] });
  let S = mk();
  const hero = S.players[0], bandits = S.players.filter((p) => p.team === 1);
  ok(hero.alive && hero.m.kit === 'samurai' && bandits.every((p) => !p.alive) && S.rn.wave === 0, 'the hero waits at the shrine, the bandits are in the bamboo');
  const god = () => { hero.hp = hero.maxHp; };
  until(S, () => S.rn.wave === 1, RONIN.first + 1, () => (god(), [inp()]));
  ok(S.rn.wave === 1 && S.rn.left === waveSize(1), `wave 1: ${waveSize(1)} bandits`);
  until(S, () => bandits.filter((p) => p.alive).length >= waveCap(1, 1), 20, () => (god(), [inp()]));
  run(S, 2, () => (god(), [inp()]));
  const out = bandits.filter((p) => p.alive);
  ok(out.length === waveCap(1, 1) && S.rn.queue === waveSize(1) - waveCap(1, 1) && out.every((p) => Math.hypot(p.x - hero.x, p.z - hero.z) > 6), `they come out of the gates, away from the hero, a few at a time (${out.length} in the field, ${S.rn.queue} waiting)`);
  // the bandits hunt
  const d0 = Math.min(...out.map((p) => Math.hypot(p.x - hero.x, p.z - hero.z)));
  run(S, 3, () => (god(), [inp()]));
  const d1 = Math.min(...bandits.filter((p) => p.alive).map((p) => Math.hypot(p.x - hero.x, p.z - hero.z)));
  ok(d1 < d0 - 2, `the bandits close in (${d0.toFixed(1)} → ${d1.toFixed(1)} m)`);
  // clear the wave: points, the pause, the next wave
  for (let k = 0; k < 40 && S.rn.brk <= 0; k++) { for (const p of bandits) if (p.alive) S.kill(p, hero, 'katana'); run(S, RONIN.spawnCd + 0.1, () => (god(), [inp()])); }
  ok(S.rn.brk > 0 && S.rn.kills === waveSize(1) && hero.pts === 100 * waveSize(1), `wave cleared: a pause and ${hero.pts} points`);
  // a fallen hero comes back for the next wave (two heroes: one falls)
  S = mk(9, 2); const [h1, h2] = S.players;
  until(S, () => S.rn.wave === 1, RONIN.first + 1, [inp(), inp()]);
  S.kill(h2, null, 'katana');
  ok(S.state === 'live' && !h2.alive, 'one hero down: the run goes on');
  S.rn.queue = 0; for (const p of S.players) if (p.team === 1 && p.alive) S.kill(p, h1, 'katana');
  S.rn.left = 0;
  until(S, () => S.rn.wave === 2, RONIN.gap + 1, () => { h1.hp = h1.maxHp; return [inp(), inp()]; });
  ok(h2.alive && h2.hp === h2.maxHp && S.rn.wave === 2, 'the fallen comes back with the next wave');
  // the boss of wave 5
  S.rn.wave = 4; S.rn.queue = 0; S.rn.left = 0;
  until(S, () => S.rn.wave === 5 && S.rn.n > 0, RONIN.gap + 3, () => { h1.hp = h1.maxHp; h2.hp = h2.maxHp; return [inp(), inp()]; });
  const boss = S.players.find((p) => p.boss);
  ok(boss && boss.maxHp >= 3 * 90, `wave 5 brings the gang leader (${boss?.maxHp} hp)`);
  // everyone down: the end
  for (const p of S.players) if (p.team === 0) S.kill(p, null, 'katana');
  run(S, 0.1, [inp(), inp()]);
  ok(S.state === 'over' && S.result.winnerTeam === 1 && S.result.ronin.cleared === 4, `all down: over at wave ${S.result.ronin.wave}`);
  // the last wave won
  S = mk(10); const hh = S.players[0];
  until(S, () => S.rn.wave === 1, RONIN.first + 1, [inp()]);
  S.rn.wave = RONIN.waves; S.rn.queue = 0; S.rn.left = 0; for (const p of S.players) if (p.team === 1 && p.alive) S.kill(p, hh, 'katana');
  run(S, 0.1, [inp()]);
  ok(S.state === 'over' && S.result.winnerTeam === 0 && S.result.ronin.won, 'ten waves: the forest is safe');
}

section('partite di soli bot');
{
  const end = (S, max) => { let t = 0; while (S.state !== 'over' && t < max) { S.step(DT, []); S.ev.length = 0; t += DT; } return t; };
  let S = new AssaltoSim({ seed: 21, mode: 'duello', map: 'tempio', players: [{ bot: true, team: 0 }, { bot: true, team: 1 }] });
  let t = end(S, 400);
  ok(S.state === 'over' && Math.max(...S.score) === 2, `a bots-only honour duel ends best of 3 (${S.score.join('-')} in ${t.toFixed(0)}s)`);
  S = new AssaltoSim({ seed: 22, mode: 'samurai-ninja', map: 'tempio', target: 6, players: Array.from({ length: 6 }, (_, i) => ({ bot: true, team: i % 2 })) });
  t = end(S, 600);
  ok(S.state === 'over', `Samurai contro ninja 3v3 bots to 6 ends (${S.score.join('-')} in ${t.toFixed(0)}s)`);
  ok(S.players.filter((p) => p.team === 0).every((p) => p.m.kit === 'samurai') && S.players.filter((p) => p.team === 1).every((p) => p.m.kit === 'ninja'), 'samurai on one side, ninja on the other');
  S = new AssaltoSim({ seed: 23, mode: 'samurai-ninja', map: 'bambu', target: 4, players: Array.from({ length: 4 }, (_, i) => ({ bot: true, team: i % 2 })) });
  t = end(S, 600);
  ok(S.state === 'over', `Samurai contro ninja in the bamboo ends (${S.score.join('-')} in ${t.toFixed(0)}s)`);
  S = new AssaltoSim({ seed: 24, mode: 'assedio', map: 'castello', diff: 'veterano', players: Array.from({ length: 8 }, (_, i) => ({ bot: true, team: i % 2 })) });
  t = end(S, SIEGE.time + 2 * SIEGE.bonus + 10);
  const r = S.result;
  ok(S.state === 'over', `a bots-only siege ends (${r.winnerTeam === 0 ? 'taken' : 'held'}: phase ${r.siege.phase}, keep ${Math.round(r.siege.cap * 100)}%, ${t.toFixed(0)}s)`);
  ok(r.siege.phase >= 1, `the attacking bots break at least the outer gate (phase ${r.siege.phase})`);
  S = new AssaltoSim({ seed: 25, mode: 'ronin', map: 'bambu', diff: 'recluta', players: [{ bot: true, team: 0 }, { bot: true, team: 0 }, ...Array.from({ length: BANDIT_POOL }, () => ({ bot: true, team: 1 }))] });
  t = end(S, 1500);
  ok(S.state === 'over', `a bots-only Ronin run ends (wave ${S.rn.wave}, ${S.rn.kills} bandits, ${t.toFixed(0)}s)`);
  ok(S.rn.kills >= waveSize(1), `the samurai bots clear the first wave (${S.rn.kills})`);
  const h = (s) => s.players.map((p) => `${p.x.toFixed(3)},${p.z.toFixed(3)},${p.hp.toFixed(2)}`).join('|') + s.sg.hp.map((v) => v.toFixed(2)).join();
  const m1 = new AssaltoSim({ seed: 26, mode: 'assedio', map: 'castello', players: Array.from({ length: 6 }, (_, i) => ({ bot: true, team: i % 2 })) });
  const m2 = new AssaltoSim({ seed: 26, mode: 'assedio', map: 'castello', players: Array.from({ length: 6 }, (_, i) => ({ bot: true, team: i % 2 })) });
  for (let i = 0; i < 60 * 25; i++) { m1.step(DT, []); m2.step(DT, []); }
  ok(h(m1) === h(m2), 'Assedio is deterministic');
}

section('menu e online');
{
  const pk = PACKS.find((k) => k.id === 'samurai');
  ok(pk && ['duello', 'assedio', 'ronin', 'samurai-ninja'].every((id) => PACK_MODES[id]?.pack === 'samurai'), 'the samurai pack registers its four modes');
  ok(PACKS.some((k) => k.id === 'ninja'), 'next to the ninja pack');
  const p = { diff: 'veterano', skin: 'base', online: { bots: true }, pk: { 'samurai.mode': 'ronin', 'samurai.allies': 2 } };
  const H = { wantsTouch: () => false };
  let r = pk.run(p, H);
  ok(r.mode === 'ronin' && r.map === 'bambu' && r.players.filter((q) => q.team === 1).length === BANDIT_POOL && r.players.filter((q) => q.team === 0).length === 3, 'Ronin config: you, 2 allies, the bandits');
  p.pk = { 'samurai.mode': 'assedio', 'samurai.side': 1, 'samurai.size': 6 };
  r = pk.run(p, H);
  ok(r.mode === 'assedio' && r.players.length === 6 && r.players[0].team === 1 && r.players.filter((q) => q.team === 1).length === 3, 'Assedio config: defending, 3 against 3');
  p.pk = { 'samurai.mode': 'samurai-ninja', 'samurai.map': 'bambu', 'samurai.team': 1 };
  r = pk.run(p, H);
  ok(r.map === 'bambu' && r.players[0].team === 1 && r.target === 20, 'Samurai contro ninja config: map and side');
  const c = pk.net('ronin', [0, 3], ['H', 'G'], p);
  ok(c.order.length === 2 + BANDIT_POOL && c.teams.slice(0, 2).join() === '0,0' && c.teams[2] === 1, 'online Ronin: the bandits fill bot seats');
  const d = pk.net('duello', [0, 2, 5], ['A', 'B', 'C'], p);
  ok(d.order.length === 2 && d.teams.join() === '0,1', 'online duel: two seats');
  const s = pk.net('assedio', [0, 1], ['A', 'B'], p);
  ok(s.order.length === 10 && s.teams[0] === 0 && s.teams[1] === 1, 'online siege: bots up to 5 against 5');
  ok(pk.results({ mode: 'assedio', winnerTeam: 0, won: true, siege: { gates: [1, 1], cap: 1 } }).title === 'Castello conquistato!', 'results text');
  const st = {}; const got = []; pk.record(st, { mode: 'ronin', ronin: { cleared: 4, won: false } }, (id) => got.push(id));
  ok(st.samurai.ronin === 4 && !got.length, 'the Ronin record');
  // an Assedio host + guest: the guest sees the gate break and the door opens on its side
  const DELAY = 3, q = []; let now = 0;
  const mkRoom = (seat, isHost) => { const ls = {}; return { isHost, mySeat: seat, rtt: { 1: 100 }, on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); }, emit(ev, ...a) { for (const f of ls[ev] || []) f(...a); }, send(k, dd) { q.push({ at: now + DELAY, to: isHost ? 1 : 0, k, d: JSON.parse(JSON.stringify(dd)), from: seat }); }, sendFast(k, dd) { this.send(k, dd); }, sendTo(s2, k, dd) { this.send(k, dd); } }; };
  const host = mkRoom(0, true), guest = mkRoom(1, false), rooms = [host, guest];
  const cfg = { seed: 8, mode: 'assedio', map: 'castello', players: [{ name: 'H', team: 0 }, { name: 'G', team: 0 }, ...Array.from({ length: 4 }, (_, k) => ({ bot: true, team: 1, name: 'D' + k }))] };
  const HS = new AssaltoSim(cfg), GS = new AssaltoSim(cfg);
  const Hh = new AsHost(host, HS, { order: [0, 1, -1, -1, -1, -1] }), Gg = new AsGuest(guest, GS, { me: 1 });
  const pump = () => { for (let k = q.length - 1; k >= 0; k--) if (q[k].at <= now) { const m = q.splice(k, 1)[0]; rooms[m.to].emit('msg', m.k, m.d, m.from); } };
  const tick = (hi, gi) => { now++; pump(); Gg.push(gi, DT); HS.step(DT, [hi, Hh.input(1)]); for (const e of HS.ev) Hh.event(e); HS.ev.length = 0; Hh.update(DT); Gg.update(); GS.ev.length = 0; };
  for (let i = 0; i < 60 * 4; i++) tick(inp(), inp({ yaw: GS.players[1].yaw }));
  ok(Gg.ready && GS.sg && GS.sg.hp[0] === HS.map.siege.gates[0].hp && GS.world.doors.porta1.every((i) => GS.world.on[i]), 'the guest gets the siege state, gates shut');
  // the guest strikes the gate (moved there by the host; the defenders sent away)
  const gp = HS.players[1], g0 = HS.map.siege.gates[0];
  for (const x of HS.players) if (x.team === 1) put(x, 50, 30, 0, 0, HS);
  for (let i = 0; i < 70; i++) { gp.x = 32; gp.z = g0.z1 + 0.9; gp.vx = gp.vz = 0; tick(inp(), inp({ yaw: 0, fire: i % 30 < 2 })); }
  for (let i = 0; i < 20; i++) tick(inp(), inp());
  ok(HS.sg.hp[0] < g0.hp && Math.abs(GS.sg.hp[0] - HS.sg.hp[0]) < 1, `the guest's blows dent the gate on both sides (${HS.sg.hp[0].toFixed(0)} / ${GS.sg.hp[0]})`);
  HS.hittables[0].damage(0, 1e4, HS.players[0], 'katana');
  for (let i = 0; i < 20; i++) tick(inp(), inp());
  ok(GS.sg.phase === 1 && GS.world.doors.porta1.every((i) => !GS.world.on[i]), 'the broken gate opens on the guest too');
  Hh.dispose(); Gg.dispose();
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
