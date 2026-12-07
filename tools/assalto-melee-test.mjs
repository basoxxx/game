// Assalto Baso — node tests of the shared MELEE core (src/assalto/melee/): no browser.
//   node tools/assalto-melee-test.mjs
// The rules of a blow (resolve: parry window, guard lines, stances, dodge frames, counters, bashes), then in the sim:
// light / heavy hits through the swept blade, blocks and their stamina, perfect parries and the counter, wrong-line
// heavies, dodges, blows from behind, combos, feints, exhaustion, the wall clang, stances (block, beat, switch
// parry), throwables and smoke, takedowns, lock-on, double jump, snapshots round trip, determinism, bots-only
// team and duel matches that end, and a guest's blow registered by the host over an in-memory room.
import { AssaltoSim, DT, blankInput } from '../src/assalto/sim.js';
import { registerMode } from '../src/assalto/modes/index.js';
import { AsHost, AsGuest, packInput, unpackInput } from '../src/assalto/online.js';
import { resolve, arm, MCFG, MELEE_WEAPONS, meleeSnap, meleeApply, bladeAt, segSeg, X_HEAVY, X_DODGE, X_LOCK, KITS } from '../src/assalto/melee/core.js';
import { meleeDef, teamRules, duelRules } from '../src/assalto/melee/modes.js';

let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const inp = (o = {}) => Object.assign(blankInput(), o);
const run = (S, sec, inputs = []) => { for (let i = 0; i < Math.round(sec / DT); i++) S.step(DT, typeof inputs === 'function' ? inputs(i) : inputs); };
const drain = (S) => { const e = S.ev.slice(); S.ev.length = 0; return e; };

const LAB = {
  id: 'mlab', name: 'Lab', W: 40, D: 40, sky: ['#9cc', '#cde'], fog: ['#9cc', 30, 90], sun: [0.3, 1, 0.2], ground: 'concrete',
  boxes: [{ a: [20, 0, 0], b: [20.5, 3, 40], m: 'concrete' }, { a: [30, 0, 20], b: [34, 4, 24], m: 'concrete' }],
  spawns: [[[5, 5, 0], [8, 5, 0]], [[35, 35, Math.PI], [32, 35, Math.PI]]], ffa: [[5, 5], [35, 35]], sites: {},
  duel: [[10, 12, 0], [10, 8, Math.PI]],
};
registerMode(meleeDef({ id: 'mlab', name: 'Lab mischia', desc: '', rules: teamRules({ target: 99, kitFor: (S, p) => S.o.kit || 'ninja' }) }));
registerMode(meleeDef({ id: 'mduel', name: 'Lab duello', desc: '', rules: duelRules({ rounds: 3, kitFor: (S, p) => S.o.kit || 'samurai' }) }));
registerMode(meleeDef({ id: 'mteam5', name: 'Lab squadre', desc: '', rules: teamRules({ target: 5, kitFor: (S, p) => (p.i % 2 ? 'samurai' : 'ninja') }) }));

function lab(kit = 'ninja', kitB = kit) {
  const S = new AssaltoSim({ seed: 3, mode: 'mlab', mapData: LAB, kit, players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
  S.state = 'live'; S.liveAt = 0;
  const [a, b] = S.players;
  arm(S, a, kit); arm(S, b, kitB);
  // A at (10, 10) facing -z, B 1.4 m in front facing A
  put(a, 10, 10, 0); put(b, 10, 8.6, Math.PI);
  drain(S);
  return S;
}
function put(p, x, z, yaw, y = 0) { p.x = x; p.z = z; p.y = y; p.yaw = yaw; p.vx = p.vy = p.vz = 0; p.ground = true; p.inv = 0; p.alive = true; p.hp = p.maxHp; p.inp = null; for (let k = 0; k < p.hist.length; k += 4) { p.hist[k] = x; p.hist[k + 1] = y; p.hist[k + 2] = z; p.hist[k + 3] = p.h; } }
// both inputs per tick; A and B hold their yaw
const both = (S, fa, fb) => (i) => [inp({ yaw: S.players[0].yaw, ...(fa?.(i) || {}) }), inp({ yaw: S.players[1].yaw, ...(fb?.(i) || {}) })];
const evs = (S, t) => S.ev.filter((e) => e.k === 'mel' && e.t === t);

section('regole del colpo (resolve)');
{
  const D = (m = {}, o = {}) => ({ x: 0, z: 0, yaw: 0, m: { iT: 0, stag: 0, blk: 0, blkT: 9, guard: 1, stance: 1, stT: 9, act: 0, ex: 0, ...m }, ...o });
  const A = { ax: 0, az: -2 };   // in front of a defender facing -z
  ok(resolve({ kind: 'l', line: 0, ...A }, D()) === 'hit', 'no guard: hit');
  ok(resolve({ kind: 'l', line: 0, ...A }, D({ blk: 1, blkT: 0.5, guard: 2 })) === 'block', 'a held guard blocks a light on any line (not strict)');
  ok(resolve({ kind: 'l', line: 0, ...A }, D({ blk: 1, blkT: 0.5, guard: 2 }), { strict: true }) === 'hit', 'strict: a light on the wrong line goes through');
  ok(resolve({ kind: 'h', line: 0, ...A }, D({ blk: 1, blkT: 0.5, guard: 1 })) === 'hit', 'a heavy on an unguarded line goes through');
  ok(resolve({ kind: 'h', line: 1, ...A }, D({ blk: 1, blkT: 0.5, guard: 1 })) === 'block', 'a heavy on the guarded line is blocked');
  ok(resolve({ kind: 'h', line: 1, ...A }, D({ blk: 1, blkT: 0.12, guard: 1 })) === 'parry', `guard raised ${0.12}s before the impact: perfect parry (window ${MCFG.parry}s)`);
  ok(resolve({ kind: 'h', line: 1, ...A }, D({ blk: 1, blkT: MCFG.parry + 0.05, guard: 1 })) === 'block', 'just outside the window: a plain block');
  ok(resolve({ kind: 'h', line: 1, ...A }, D({ blk: 1, blkT: 0.5, guard: 1, ex: 1 })) === 'break', 'exhausted: the guard breaks');
  ok(resolve({ kind: 'k', line: 1, ...A }, D({ blk: 1, blkT: 0.1, guard: 1 })) === 'hit', 'the counter (kiai) cannot be blocked or parried');
  ok(resolve({ kind: 'h', line: 1, ...A }, D({ iT: 0.1 })) === 'miss', 'dodge frames: miss');
  ok(resolve({ kind: 'h', line: 1, ax: 0, az: 2 }, D({ blk: 1, blkT: 0.5, guard: 1 })) === 'hit', 'from behind the guard does not help');
  ok(resolve({ kind: 'b', line: 1, ...A }, D({ blk: 1, blkT: 0.5 })) === 'break', 'a shield bash breaks a guard without a shield');
  ok(resolve({ kind: 'b', line: 1, ...A }, D({ blk: 1, blkT: 0.5 }), { shield: true }) === 'block', 'a shield holds against a bash');
  // stances
  ok(resolve({ kind: 'h', line: 1, ...A }, D({ stance: 1 }), { stance: true }) === 'block', 'stance: the matching line is blocked without raising the guard');
  ok(resolve({ kind: 'l', line: 0, ...A }, D({ stance: 1 }), { stance: true }) === 'hit', 'stance: another line goes through');
  ok(resolve({ kind: 'l', line: 2, ...A }, D({ stance: 2, stT: 0.1 }), { stance: true }) === 'parry', 'stance: switching into the line at the last moment is a parry');
  ok(resolve({ kind: 'h', line: 1, ...A }, D({ stance: 1, act: 1 }), { stance: true }) === 'hit', 'stance: attacking means not guarding');
  // geometry
  const b = bladeAt({ x: 0, y: 0, z: 0, cr: 0, m: { kit: 'ninja', w: 0, line: 1, atk: 1, ay: 0 } }, 1);
  ok(b.tz < -0.5 && Math.abs(Math.hypot(b.tx - b.hx, b.ty - b.hy, b.tz - b.hz) - (MELEE_WEAPONS.katana.reach - 0.38)) < 1e-6, 'an overhead blow ends in front at the blade length');
  ok(Math.abs(segSeg(0, 0, 0, 1, 0, 0, 0.5, 1, -1, 0.5, 1, 1) - 1) < 1e-9 && segSeg(0, 0, 0, 1, 0, 0, 0.5, -1, 0, 0.5, 1, 0) < 1e-9, 'segment distance');
}

section('colpi, guardie, parate nel sim');
{
  // a light blow hits the fighter in front
  let S = lab(); let [a, b] = S.players;
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  ok(b.hp < b.maxHp && Math.abs(b.maxHp - b.hp - MELEE_WEAPONS.katana.light.dmg) < 0.5, `a light katana blow (hp ${b.maxHp} -> ${b.hp.toFixed(1)})`);
  ok(evs(S, 'sw').length === 1 && evs(S, 'hit').length === 1, 'one swing, one hit event');
  // too far: nothing
  S = lab(); [a, b] = S.players; put(b, 10, 6.5, Math.PI);
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  ok(b.hp === b.maxHp && evs(S, 'miss').length === 1, 'out of reach: a miss');
  // a held guard blocks; stamina pays
  S = lab(); [a, b] = S.players;
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 }), () => ({ ads: i0(S) > 0 })));
  ok(b.hp === b.maxHp && b.m.blocks === 1 && b.m.st < MCFG.stMax, `blocked (st ${b.m.st.toFixed(1)})`);
  ok(a.m.act !== 2, 'the blade bounces off the guard');
  // perfect parry: the guard comes up right before the impact -> the attacker staggers, the defender can counter
  S = lab(); [a, b] = S.players;
  const tw = MELEE_WEAPONS.katana.light.w;
  run(S, 0.5, both(S, (i) => ({ fire: i < 2 }), (i) => ({ ads: i * DT > tw - 0.08 && i * DT < 0.45 })));
  ok(b.m.parries === 1 && a.m.stag > 0 && b.m.ki > 0 && b.hp === b.maxHp, `perfect parry (stagger ${a.m.stag.toFixed(2)}, counter window ${b.m.ki.toFixed(2)})`);
  ok(S.ev.some((e) => e.k === 'mel' && e.t === 'par'), 'a parry event');
  const hpA = a.hp;
  run(S, 0.4, both(S, () => ({ ads: true }), (i) => ({ fire: i < 2 })));
  ok(a.hp < hpA && hpA - a.hp > MELEE_WEAPONS.katana.heavy.dmg, `the counter goes through the guard and hits hard (${(hpA - a.hp).toFixed(1)})`);
  // heavy on the unguarded side vs the guarded side
  S = lab(); [a, b] = S.players;
  run(S, 1.0, both(S, (i) => ({ x: i < 1 ? X_HEAVY : 0, mx: i < 1 ? 1 : 0 }), () => ({ ads: true, mx: 0 })));
  ok(b.maxHp - b.hp > 40, `a heavy on the left while the guard is up: hit (${(b.maxHp - b.hp).toFixed(1)})`);
  ok(b.m.stag > 0 || S.ev.some((e) => e.k === 'mel' && e.t === 'hit' && e.a === 2), 'a heavy staggers');
  S = lab(); [a, b] = S.players;
  run(S, 1.0, both(S, (i) => ({ x: i < 1 ? X_HEAVY : 0, mx: i < 1 ? 1 : 0 }), (i) => ({ ads: true, mx: -1 })));
  ok(b.hp === b.maxHp && b.m.blocks === 1, 'the same heavy on a guard to that side: blocked');
  // dodge through the blow
  S = lab(); [a, b] = S.players;
  run(S, 0.8, both(S, (i) => ({ x: i < 1 ? X_HEAVY : 0 }), (i) => ({ x: i === 24 ? X_DODGE : 0, mx: 1 })));
  ok(b.hp === b.maxHp && evs(S, 'dg').length === 1, `dodged (hp ${b.hp})`);
  // from behind: more damage
  S = lab(); [a, b] = S.players; b.yaw = 0;
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  ok(Math.abs(b.maxHp - b.hp - MELEE_WEAPONS.katana.light.dmg * MCFG.backMul) < 0.5, `from behind x${MCFG.backMul} (${(b.maxHp - b.hp).toFixed(1)})`);
  // a combo: three lights chained
  S = lab(); [a, b] = S.players; b.maxHp = b.hp = 500;
  run(S, 1.6, both(S, (i) => ({ fire: i % 12 < 2 })));
  ok(evs(S, 'hit').length >= 3 && a.m.combo >= 0, `a light combo lands ${evs(S, 'hit').length} blows`);
  // feint: guard during a heavy windup cancels it
  S = lab(); [a, b] = S.players;
  run(S, 0.8, both(S, (i) => ({ x: i < 1 ? X_HEAVY : 0, ads: i > 10 && i < 14 })));
  ok(b.hp === b.maxHp && evs(S, 'fnt').length === 1, 'a feint cancels the heavy');
  // exhaustion
  S = lab(); [a, b] = S.players; put(b, 30, 30, 0);
  run(S, 3, both(S, (i) => ({ x: i % 24 === 0 ? X_DODGE : 0, mx: 1 })));
  ok(evs(S, 'ex').length >= 1 && evs(S, 'dg').length >= 5, `dodges in a row exhaust the fighter (${evs(S, 'dg').length} dodges)`);
  const st0 = a.m.st; run(S, 2.5, both(S));
  ok(a.m.st > st0 + 30, `stamina comes back after a pause (${st0.toFixed(0)} -> ${a.m.st.toFixed(0)})`);
  // clang on a wall
  S = lab(); [a, b] = S.players; put(a, 19.5, 10, -Math.PI / 2); put(b, 2, 2, 0);
  run(S, 0.6, both(S, (i) => ({ fire: i < 2 })));
  ok(evs(S, 'clang').length === 1, `the blade clangs on a wall right in front (${S.ev.filter((e) => e.k === 'mel').map((e) => e.t)})`);
}
function i0() { return 1; }

section('posture (samurai)');
{
  let S = lab('samurai'); let [a, b] = S.players;
  a.m.stance = 1; b.m.stance = 1; b.m.stT = 9;
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  ok(b.hp === b.maxHp && b.m.blocks === 1, 'same stance: blocked by the stance itself');
  S = lab('samurai'); [a, b] = S.players;
  a.m.stance = 0; a.m.line = 0; b.m.stance = 1; b.m.stT = 9;
  run(S, 0.7, both(S, (i) => ({ fire: i < 2 })));
  ok(Math.abs(b.maxHp - b.hp - MELEE_WEAPONS.katana.light.dmg * MCFG.beatMul) < 0.5, `alto beats medio x${MCFG.beatMul} (${(b.maxHp - b.hp).toFixed(1)})`);
  S = lab('samurai'); [a, b] = S.players;
  a.m.stance = 1; b.m.stance = 2; b.m.stT = 9;
  const tw = MELEE_WEAPONS.katana.light.w;
  run(S, 0.5, both(S, (i) => ({ fire: i < 2 }), (i) => ({ next: Math.round(tw / DT) - 4 === i ? -1 : 0 })));
  ok(b.m.stance === 1 && b.m.parries === 1 && a.m.stag > 0, 'switching into the right stance at the last moment parries');
  // ninja (free lines) against samurai (stances): the cross mapping
  S = lab('ninja', 'samurai'); [a, b] = S.players; b.m.stance = 0; b.m.stT = 9;
  run(S, 1.0, both(S, (i) => ({ x: i < 1 ? X_HEAVY : 0 })));   // a heavy from above -> alto
  ok(b.hp === b.maxHp && b.m.blocks === 1, 'a ninja overhead meets a samurai in high stance: blocked');
}

section('lanci, fumo, prese, aggancio, salto doppio');
{
  let S = lab(); let [a, b] = S.players; put(b, 10, 2, Math.PI);
  run(S, 1.0, both(S, (i) => ({ slot: i === 0 ? 1 : -1, fire: i === 5, pitch: 0.02 })));
  ok(a.m.ammo.shuriken === KITS.ninja.ammo.shuriken - 1 && b.hp < b.maxHp, `a shuriken flies and hits at 8 m (hp ${b.hp.toFixed(0)}, ammo ${a.m.ammo.shuriken})`);
  S = lab(); [a, b] = S.players; put(b, 10, 2, Math.PI);
  run(S, 1.0, both(S, (i) => ({ nade: i === 2, pitch: 0.02 })));
  ok(b.hp < b.maxHp && S.mel.proj.length <= 1, 'the quick throw uses the first throwable with ammo');
  S = lab(); [a, b] = S.players; put(b, 30, 30, 0);
  run(S, 1.5, both(S, (i) => ({ slot: i === 0 ? 4 : -1, fire: i === 5, pitch: -0.3 })));
  ok(S.smokes.length === 1 && a.m.ammo.fumo === KITS.ninja.ammo.fumo - 1, 'a smoke bomb lands and smokes');
  // a guard deflects a shuriken
  S = lab(); [a, b] = S.players; put(b, 10, 2, Math.PI);
  run(S, 1.0, both(S, (i) => ({ slot: i === 0 ? 1 : -1, fire: i === 5, pitch: 0.02 }), () => ({ ads: true })));
  ok(b.hp === b.maxHp && evs(S, 'pblk').length === 1, 'a raised guard deflects a shuriken');
  // takedown from behind
  S = lab(); [a, b] = S.players; b.yaw = 0; put(a, 10, 10, 0); put(b, 10, 8.9, 0);
  run(S, 0.2, both(S, (i) => ({ use: i === 1 })));
  ok(!b.alive && S.feed.some((f) => f.w === 'presa' && f.p === 0), 'a takedown from behind knocks out');
  S = lab(); [a, b] = S.players; put(b, 10, 8.9, Math.PI);
  run(S, 0.2, both(S, (i) => ({ use: i === 1 })));
  ok(b.alive, 'no takedown from the front');
  // lock-on
  S = lab(); [a, b] = S.players; put(b, 11, 4, Math.PI);
  run(S, 0.1, both(S, (i) => ({ x: i === 0 ? X_LOCK : 0 })));
  ok(a.m.lk === b.i, 'lock-on picks the foe in front');
  // double jump: higher than a single jump
  S = lab(); [a, b] = S.players; put(b, 30, 30, 0);
  let top1 = 0; run(S, 1.2, (i) => { top1 = Math.max(top1, a.y); return [inp({ yaw: 0, jump: i === 0 }), inp()]; });
  put(a, 10, 10, 0); let top2 = 0;
  run(S, 1.4, (i) => { top2 = Math.max(top2, a.y); return [inp({ yaw: 0, jump: i === 0 || i === 20 }), inp()]; });
  ok(top2 > top1 + 0.4, `double jump (${top1.toFixed(2)} -> ${top2.toFixed(2)} m)`);
  S = lab('samurai'); [a, b] = S.players; put(b, 30, 30, 0);
  let top3 = 0; run(S, 1.4, (i) => { top3 = Math.max(top3, a.y); return [inp({ yaw: 0, jump: i === 0 || i === 20 }), inp()]; });
  ok(top3 < top1 + 0.05, 'samurai have no double jump');
}

section('rete: snapshot, determinismo, input');
{
  const S = lab(); const [a, b] = S.players;
  run(S, 0.25, both(S, (i) => ({ x: i < 1 ? X_HEAVY : 0 }), () => ({ ads: true })));
  a.m.ammo.kunai = 2;
  const snap = JSON.parse(JSON.stringify(meleeSnap(S)));
  const G = new AssaltoSim({ seed: 3, mode: 'mlab', mapData: LAB, players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] }); G.mirror = true;
  meleeApply(G, snap);
  const ga = G.players[0].m, gb = G.players[1].m;
  ok(ga.act === a.m.act && ga.atk === a.m.atk && gb.blk === b.m.blk && Math.abs(ga.st - a.m.st) < 0.01 && ga.ammo.kunai === 2, 'the melee state survives a snapshot');
  const r = packInput(inp({ x: X_HEAVY | X_LOCK, fire: true }));
  const u = unpackInput(JSON.parse(JSON.stringify(r)));
  ok(u.x === (X_HEAVY | X_LOCK) && u.fire, 'the melee bits travel in the input record');
  // determinism: two identical bot duels
  const mk = () => new AssaltoSim({ seed: 21, mode: 'mduel', mapData: LAB, kit: 'samurai', players: [{ bot: true, team: 0 }, { bot: true, team: 1 }] });
  const s1 = mk(), s2 = mk();
  for (let i = 0; i < 60 * 15; i++) { s1.step(DT, []); s2.step(DT, []); }
  const h = (s) => s.players.map((p) => `${p.x.toFixed(4)},${p.z.toFixed(4)},${p.hp.toFixed(3)},${p.m.st.toFixed(3)}`).join('|') + s.score.join();
  ok(h(s1) === h(s2), 'the melee sim is deterministic');
}

section('partite di soli bot');
{
  for (const diff of ['recluta', 'elite']) {
    const S = new AssaltoSim({ seed: 7, mode: 'mduel', mapData: LAB, kit: 'samurai', diff, players: [{ bot: true, team: 0 }, { bot: true, team: 1 }] });
    let t = 0; const st = { par: 0, blk: 0, hit: 0, sw: 0, fnt: 0 };
    while (S.state !== 'over' && t < 600) { S.step(DT, []); for (const e of S.ev) if (e.k === 'mel' && st[e.t] != null) st[e.t]++; S.ev.length = 0; t += DT; }
    ok(S.state === 'over' && Math.max(...S.score) === 2, `a bots-only duel (${diff}) ends best of 3 (${S.score.join('-')} in ${t.toFixed(0)}s)`);
    ok(st.sw > 4 && st.hit > 0 && (st.blk + st.par) > 0, `bots swing, hit and defend (${JSON.stringify(st)})`);
  }
  const S = new AssaltoSim({ seed: 9, mode: 'mteam5', mapData: LAB, players: Array.from({ length: 6 }, (_, i) => ({ bot: true, team: i % 2 })) });
  let t = 0, thr = 0, par = 0;
  while (S.state !== 'over' && t < 900) { S.step(DT, []); for (const e of S.ev) { if (e.k === 'mel' && e.t === 'thr') thr++; if (e.k === 'mel' && e.t === 'par') par++; } S.ev.length = 0; t += DT; }
  ok(S.state === 'over', `a 3v3 ninja / samurai bots match to 5 ends (${S.score.join('-')} in ${t.toFixed(0)}s, ${thr} throws, ${par} parries)`);
}

section('online: un colpo dell’ospite arriva all’host');
{
  const DELAY = 4, q = [];
  let now = 0;
  const mkRoom = (seat, isHost) => {
    const ls = {};
    return {
      isHost, mySeat: seat, rtt: { 1: DELAY * 2 * 1000 / 60 },
      on(ev, fn) { (ls[ev] ||= new Set()).add(fn); return () => ls[ev].delete(fn); },
      emit(ev, ...a) { for (const f of ls[ev] || []) f(...a); },
      send(k, d) { q.push({ at: now + DELAY, to: isHost ? 1 : 0, k, d: JSON.parse(JSON.stringify(d)), from: seat }); },
      sendFast(k, d) { this.send(k, d); },
      sendTo(s, k, d) { this.send(k, d); },
    };
  };
  const host = mkRoom(0, true), guest = mkRoom(1, false), rooms = [host, guest];
  const cfg = { seed: 5, mode: 'mlab', mapData: LAB, players: [{ name: 'H', team: 0 }, { name: 'G', team: 1 }] };
  const HS = new AssaltoSim(cfg), GS = new AssaltoSim(cfg);
  const H = new AsHost(host, HS, { order: [0, 1] }), G = new AsGuest(guest, GS, { me: 1 });
  const pump = () => { for (let k = q.length - 1; k >= 0; k--) if (q[k].at <= now) { const m = q.splice(k, 1)[0]; rooms[m.to].emit('msg', m.k, m.d, m.from); } };
  const tick = (hostIn, guestIn) => {
    now++; pump();
    G.push(guestIn, DT);
    HS.step(DT, [hostIn, H.input(1)]); for (const e of HS.ev) H.event(e); HS.ev.length = 0;
    H.update(DT); G.update(); GS.ev.length = 0;
  };
  for (let i = 0; i < 60 * 3.5; i++) tick(inp(), inp({ yaw: GS.players[1].yaw }));
  ok(G.ready && HS.state === 'live' && GS.players[1].m?.kit === 'ninja', 'the guest is armed from the snapshots');
  const a = HS.players[1], b = HS.players[0];
  // the host's fighter stands 1.4 m in front of the guest's
  const yaw = 0;
  for (let i = 0; i < 40; i++) { b.x = a.x; b.z = a.z - 1.4; b.y = a.y; b.vx = b.vz = 0; tick(inp({ yaw: Math.PI }), inp({ yaw })); }
  const hp0 = b.hp;
  for (let i = 0; i < 50; i++) { b.x = a.x; b.z = a.z - 1.4; tick(inp({ yaw: Math.PI }), inp({ yaw, x: i === 2 ? X_HEAVY : 0 })); }
  ok(b.hp < hp0, `the host registers the guest's heavy (hp ${hp0} -> ${b.hp.toFixed(0)})`);
  ok(GS.players[0].hp === HS.players[0].hp, 'the guest sees the same health');
  H.dispose(); G.dispose();
}

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
