// Festa Baso headless tests: every minigame starts, ends and ranks 2/3/4 players driven by the AI (also with
// idle "humans"), deterministic replays, plus a full board game and a tournament on the pure logic.
//   node tools/festa-test.mjs
import { MINIGAMES, cpuSkill } from '../src/festa/mini/index.js';
import { blankInput } from '../src/festa/util.js';
import { newBoard, boardRoll, boardMove, boardAfterMini, boardFinal, BOARD, BOARDS, boardSnapshot, boardRestore, boardShop, boardUseItem, cpuShopPick, cpuItemPick, canUse, ITEMS, spacesOf } from '../src/festa/party.js';
import { placesOf } from '../src/festa/util.js';
import { newTourney, tourneyAfter } from '../src/festa/party.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('  FAIL', msg); } };
const DT = 1 / 60;

function play(M, n, seed, cpu) {
  const sim = new M.Sim({ n, seed, skill: Array.from({ length: n }, (_, i) => cpuSkill(1, i)), cpu });
  const inp = Array.from({ length: n }, blankInput);
  let frames = 0;
  while (!sim.done && frames < 60 * 120) {
    for (let i = 0; i < n; i++) { const p = inp[i]; p.x = p.y = 0; p.a = p.ap = false; p.m = null; if (cpu[i]) sim.ai(i, p, DT); }
    sim.step(DT, inp); frames++;
  }
  return { sim, frames };
}

// one CPU turn on the board: maybe an item, the roll, the hops, maybe the shop
const usage = { items: 0, shop: 0, bought: 0 };
function cpuTurn(B) {
  const it = cpuItemPick(B); if (it && boardUseItem(B, it)) usage.items++;
  boardRoll(B);
  while (B.phase === 'move') boardMove(B);
  if (B.phase === 'shop') { usage.shop++; if (boardShop(B, cpuShopPick(B))) usage.bought++; }
}

ok(MINIGAMES.length === 18, `18 minigames (${MINIGAMES.length})`);
for (const M of MINIGAMES) {
  const t0 = Date.now(); const line = [];
  for (const n of [2, 3, 4]) {
    for (const mode of ['cpu', 'idle']) {
      const cpu = Array.from({ length: n }, (_, i) => mode === 'cpu' || i > 0);
      const { sim, frames } = play(M, n, 1234 + n, cpu);
      ok(sim.done, `${M.id} n=${n} ${mode}: not finished after ${frames} frames`);
      const r = sim.result();
      ok(r.places.length === n && r.places.every((p) => p >= 1 && p <= n), `${M.id} n=${n}: bad places ${r.places}`);
      ok(r.places.includes(1), `${M.id} n=${n}: nobody first`);
      for (let i = 0; i < n; i++) ok(typeof sim.hud(i) === 'string', `${M.id}: hud`);
      if (mode === 'cpu') line.push(`${n}p ${(frames / 60).toFixed(0)}s [${r.places.join(',')}]`);
      // the idle human should not win solo races against CPUs (sanity of the AI) — informative only
    }
  }
  // determinism
  const a = play(M, 3, 77, [true, true, true]).sim.result(), b = play(M, 3, 77, [true, true, true]).sim.result();
  ok(JSON.stringify(a) === JSON.stringify(b), `${M.id}: not deterministic`);
  console.log(`${M.id.padEnd(12)} ${line.join(' · ')}  (${Date.now() - t0} ms)`);
}

// ---- board game, all CPUs, short
for (const [n, map] of [[2, 'isola'], [4, 'isola'], [3, 'vulcano'], [4, 'vulcano']]) {
  const B = newBoard({ n, rounds: 6, map, seed: 99 + n, names: Array.from({ length: n }, (_, i) => `G${i + 1}`), minis: MINIGAMES.map((m) => m.id) });
  let guard = 0;
  while (B.phase !== 'end' && guard++ < 500) {
    if (B.phase === 'roll') cpuTurn(B);
    else if (B.phase === 'mini') {
      const M = MINIGAMES.find((m) => m.id === B.mini);
      const { sim } = play(M, n, B.seed + B.round, Array(n).fill(true));
      boardAfterMini(B, sim.result());
    } else if (B.phase === 'final') boardFinal(B);
    else break;
  }
  ok(B.phase === 'end', `board n=${n}: ended in phase ${B.phase}`);
  ok(B.podium?.length === n, `board n=${n}: podium`);
  ok(B.map === map, `board map ${map}`);
  console.log(`board ${map} ${n}p: ${B.podium.map((p) => `${p.name} ★${p.stars} ${p.coins}m`).join(' · ')} · premi ${B.awards.map((a) => a.title).join(', ')}`);
}
ok(BOARD.length >= 20, 'board spaces');
for (const b of Object.values(BOARDS)) {
  const s = b.spaces; let m = 1e9;
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) m = Math.min(m, Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z));
  ok(s.length >= 24 && m > 2.3, `board ${b.id}: ${s.length} spaces, closest ${m.toFixed(2)}`);
  ok(s.filter((q) => q.type === 'negozio').length >= 2, `board ${b.id}: shops`);
}
ok(usage.items > 0 && usage.shop > 0 && usage.bought > 0, `CPU items/shop used: ${JSON.stringify(usage)}`);
console.log(`oggetti: ${JSON.stringify(usage)}`);

// ---- items, one by one
{
  const mk = () => { const B = newBoard({ n: 3, rounds: 3, seed: 7, names: ['A', 'B', 'C'], minis: ['riflessi'] }); B.players.forEach((p) => { p.coins = 30; }); return B; };
  // the shop: buy, refuse when poor or full, turn passes
  let B = mk(); B.phase = 'shop'; B.turn = 0;
  ok(boardShop(B, 'dado2') && B.players[0].items[0] === 'dado2' && B.players[0].coins === 30 - ITEMS.dado2.cost && B.turn === 1 && B.phase === 'roll', 'shop buys and passes the turn');
  B.phase = 'shop'; B.players[1].coins = 2; ok(!boardShop(B, 'stella') && B.players[1].items.length === 0 && B.players[1].coins === 2, 'shop refuses without coins');
  B.phase = 'shop'; B.players[2].items = ['blocco', 'blocco', 'blocco']; ok(!boardShop(B, 'ladro') && B.players[2].items.length === 3, 'shop refuses a 4th item');
  // double die
  B = mk(); B.players[0].items = ['dado2', 'ladro'];
  ok(boardUseItem(B, 'dado2') && B.double, 'double die armed');
  ok(!boardUseItem(B, 'ladro'), 'one item per turn');
  const st = boardRoll(B); ok(B.dice2 > 0 && st === B.dice + B.dice2 && st >= 2, `double die rolls two: ${B.dice}+${B.dice2}`);
  // steal from the richest
  B = mk(); B.players[2].coins = 50; B.players[0].items = ['ladro'];
  const r = boardUseItem(B, 'ladro'); ok(r && r.victim === 2 && B.players[0].coins === 38 && B.players[2].coins === 42, 'thief steals 8 from the richest');
  // star teleport: one hop to the star, bought
  B = mk(); B.players[0].items = ['stella']; boardUseItem(B, 'stella');
  ok(B.players[0].pos === (B.star - 1 + spacesOf(B).length) % spacesOf(B).length, 'teleport in front of the star');
  boardRoll(B, 3); const h = boardMove(B); ok(h.star && B.players[0].stars === 1, 'teleport then buy the star');
  // barrier: the next rival passing stops there and pays
  B = mk(); B.players[0].items = ['blocco']; B.players[0].pos = 10; B.players[1].pos = 7;
  ok(boardUseItem(B, 'blocco') && B.blocks.length === 1 && !canUse(B, 'blocco'), 'barrier placed');
  boardRoll(B, 1); while (B.phase === 'move') boardMove(B);
  boardRoll(B, 8); let stop = null; while (B.phase === 'move') { const o = boardMove(B); if (o.block != null) stop = o; }
  ok(stop && B.players[1].pos === 10 && B.blocks.length === 0, `barrier stops the rival at 10 (pos ${B.players[1].pos})`);
  // save / resume keeps items, barriers and the map
  B = newBoard({ n: 2, rounds: 3, seed: 3, map: 'vulcano', minis: ['riflessi'] }); B.players[1].items = ['stella']; B.blocks.push({ pos: 4, owner: 1 });
  const R2 = boardRestore(JSON.parse(JSON.stringify(boardSnapshot(B))));
  ok(R2.map === 'vulcano' && R2.players[1].items[0] === 'stella' && R2.blocks.length === 1, 'restore keeps map, items, barriers');
  const old = boardSnapshot(B); delete old.map; delete old.blocks; old.players.forEach((p) => delete p.items);
  const R3 = boardRestore(old); ok(R3 && R3.map === 'isola' && Array.isArray(R3.players[0].items), 'restore of an older save');
  console.log('oggetti e negozio: ok');
}

// ---- tournament first to 3
{
  const T = newTourney({ n: 3, target: 3, seed: 5, minis: ['riflessi', 'memoria', 'golf', 'porte'] });
  let k = 0;
  while (!T.champion && k++ < 40) {
    const M = MINIGAMES.find((m) => m.id === T.next);
    const { sim } = play(M, 3, 500 + k, [true, true, true]);
    tourneyAfter(T, sim.result());
  }
  ok(T.champion != null, 'tournament has a champion');
  console.log(`torneo: campione G${T.champion + 1} in ${T.played.length} minigiochi, vittorie ${T.wins.join('-')}`);
}

// ---- board saved between turns and resumed (JSON round trip, also of the random stream) = same game
{
  const run = (cut) => {
    let B = newBoard({ n: 3, rounds: 5, seed: 4242, names: ['A', 'B', 'C'], minis: MINIGAMES.map((m) => m.id) });
    let guard = 0, quiet = 0;
    while (B.phase !== 'end' && guard++ < 500) {
      if ((B.phase === 'roll' || B.phase === 'mini') && ++quiet === cut) { B = boardRestore(JSON.parse(JSON.stringify(boardSnapshot(B)))); ok(B && typeof B.r === 'function', 'board restore'); }
      if (B.phase === 'roll') cpuTurn(B);
      else if (B.phase === 'mini') boardAfterMini(B, play(MINIGAMES.find((m) => m.id === B.mini), 3, B.seed + B.round, [true, true, true]).sim.result());
      else if (B.phase === 'final') boardFinal(B);
    }
    return JSON.stringify(B.podium);
  };
  const ref = run(-1);
  for (const cut of [1, 4, 9]) ok(run(cut) === ref, `board resumed at quiet point ${cut} differs from the uninterrupted game`);
  ok(boardRestore({ n: 2, players: [] }) === null && boardRestore(null) === null, 'board restore rejects junk');
  console.log('salvataggio del tabellone: ripresa identica');
}

// ---- tie-breaks: CPUs that solve the same number of jams / reach the same car level still get an order
{
  ok(JSON.stringify(placesOf([10, 4, 10], false, [1, 0, 2])) === '[2,3,1]', 'placesOf tie-break');
  ok(JSON.stringify(placesOf([10, 4, 10])) === '[1,3,1]', 'placesOf shared place');
  for (const id of ['ingorgo', 'officina', 'golf']) {
    let tied = 0;
    for (let seed = 1; seed <= 4; seed++) for (const n of [3, 4]) { const r = play(MINIGAMES.find((m) => m.id === id), n, seed * 131 + n, Array(n).fill(true)).sim.result(); if (new Set(r.places).size < n) tied++; }
    ok(tied <= 1, `${id}: ${tied}/8 CPU matches end with shared places`);
  }
  const ing = play(MINIGAMES.find((m) => m.id === 'ingorgo'), 2, 9, [true, true]).sim.result();
  ok(ing.scores.every((v) => Number.isInteger(v) && v < 30), `ingorgo shows jams freed, not internal points: ${ing.scores}`);
  const off = play(MINIGAMES.find((m) => m.id === 'officina'), 2, 9, [true, true]).sim.result();
  ok(off.scores.every((v) => v >= 1 && v <= 6), `officina shows the car level: ${off.scores}`);
  // 1v1 balloons: CPUs duel instead of orbiting until the bell, and a draw at the bell goes to sudden death
  for (let seed = 1; seed <= 4; seed++) { const { sim } = play(MINIGAMES.find((m) => m.id === 'palloncini'), 2, seed * 7919 + 2, [true, true]); ok(new Set(sim.result().places).size === 2, `palloncini 1v1 seed ${seed}: draw`); }
  const P = MINIGAMES.find((m) => m.id === 'palloncini').Sim, ps = new P({ n: 2, seed: 3, cpu: [false, false] }), idle = [{ x: 0, y: 0, a: false, ap: false }, { x: 0, y: 0, a: false, ap: false }];
  for (let f = 0; f < 60 * 61; f++) ps.step(DT, idle);
  ok(!ps.done && ps.extra, 'palloncini: a draw at 60 s goes to the sudden death');
  for (let f = 0; f < 60 * 16; f++) ps.step(DT, idle);
  ok(ps.done, 'palloncini: the sudden death ends');
  // the golf CPU finds the bank shots around the wall (the straight line bounces back from 9 m to ~6.7 m)
  const g = play(MINIGAMES.find((m) => m.id === 'golf'), 4, 21, [true, true, true, true]).sim.result();
  ok(Math.min(...g.scores.map((v) => (v == null ? 999 : v))) < 200, `golf CPUs all far from the cup: ${g.scores}`);
  console.log('spareggi: ok');
}

console.log(fails ? `\n${fails} FAIL` : '\nOK');
process.exit(fails ? 1 : 0);
