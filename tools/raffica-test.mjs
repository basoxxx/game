// Raffica simulation tests (no browser): node tools/raffica-test.mjs
// Determinism, snapshot round-trip, no NaN over a long run, pools under stress, weapon kill times,
// arenas (gates reach the centre), wave composer, cards and caps, bosses (3 phases then death), every
// campaign mission winnable by the autopilot (>= 60% over 5 seeds), daily spec, store merge, net packing,
// online co-op: snapshot size budget, input windows, a host / guest loop over a fake transport pair.
//   QUICK=1 node tools/raffica-test.mjs   (3 seeds per mission instead of 5)
import { RafficaSim, DT, MAXE, MAXPB, MAXEB } from '../src/raffica/sim.js';
import { autopilot, pickCard, startBoss, bossHurt } from '../src/raffica/ai.js';
import { waveSpec } from '../src/raffica/waves.js';
import { ARENAS } from '../src/raffica/levels.js';
import { MISSIONS, WEAPONS, WEAPON_IDS, CARDS, CARD_IDS, BOSSES, ARENA_IDS, ENEMY_IDS, PERKS, SHELLS, TRAILS, SHOTS, dailySpec, missionStars, runGettoni, totalStars, weaponOpen, gadgetOpen, missionOpen } from '../src/raffica/meta.js';
import { packInput, unpackInput, viewState, worldSnap, applyWorld } from '../src/raffica/net.js';
import { InputRing, InputAccept } from '../src/net/realtime.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.error('FAIL', msg); } else if (process.env.V) console.log('ok  ', msg); };
const t0 = Date.now();
const bots = (S, inp) => S.players.forEach((p, i) => autopilot(S, i, inp[i]));
function play(S, maxT = 900, each) {
  const inp = S.players.map(() => ({}));
  while (S.state !== 'won' && S.state !== 'lost' && S.t < maxT) { bots(S, inp); S.step(DT, inp); if (each) each(S); S.ev.length = 0; }
  return S;
}
const finite = (S) => {
  for (const p of S.players) for (const k of ['x', 'y', 'vx', 'vy', 'hp', 'aimX', 'aimY']) if (!Number.isFinite(p[k])) return `player.${k}`;
  for (const e of S.E) if (e.alive) for (const k of ['x', 'y', 'hp', 'face']) if (!Number.isFinite(e[k])) return `enemy.${k}`;
  for (let i = 0; i < S.pb.n; i++) if (!Number.isFinite(S.pb.x[i] + S.pb.y[i])) return 'pbullet';
  for (let i = 0; i < S.eb.n; i++) if (!Number.isFinite(S.eb.x[i] + S.eb.y[i])) return 'ebullet';
  if (S.boss && !Number.isFinite(S.boss.x + S.boss.y + S.boss.hp)) return 'boss';
  return Number.isFinite(S.score) ? null : 'score';
};

// --- metadata sanity
{
  ok(MISSIONS.length === 24, '24 campaign missions');
  ok(MISSIONS.filter((m) => m.boss).map((m) => m.id).join() === '6,12,18,24', 'bosses at missions 6, 12, 18, 24');
  ok(Object.keys(BOSSES).length === 3 && WEAPON_IDS.length === 7 && ENEMY_IDS.length === 8 && ARENA_IDS.length === 6, '3 bosses, 7 weapons, 8 enemies, 6 arenas');
  ok(CARD_IDS.length >= 20 && PERKS.length === 12 && SHELLS.length === 8 && TRAILS.length === 6 && SHOTS.length === 6, 'cards, 12 perks, 8 shells, 6 trails, 6 shots');
  ok(MISSIONS.every((m) => ARENAS[m.arena] && m.pool.every((t) => ENEMY_IDS.includes(t)) && m.par > 0 && m.hurt > 0), 'missions reference real arenas / enemies and have par values');
  ok(ARENA_IDS.every((a) => MISSIONS.filter((m) => m.arena === a).length >= 2), 'every arena hosts missions');
}

// --- determinism: same seed + same inputs = same state; different seed differs
{
  const run = (seed) => { const S = new RafficaSim({ seed, mission: 4, mode: 'campagna', players: [{ weapon: 'spargi' }, { weapon: 'arco' }] }); const inp = [{}, {}]; for (let i = 0; i < 60 * 45; i++) { bots(S, inp); S.step(DT, inp); S.ev.length = 0; } return S.hash(); };
  const a = run(11), b = run(11), c = run(12);
  ok(a === b, `determinism: same seed same hash (${a} vs ${b})`);
  ok(a !== c, 'different seed, different run');
}
// --- snapshot round-trip: a fresh sim restored from a snapshot continues identically
{
  const A = new RafficaSim({ seed: 5, arena: 'condotti', mode: 'sopravvivenza', players: [{ weapon: 'bulloni' }, { weapon: 'droni' }] });
  const inp = [{}, {}];
  for (let i = 0; i < 60 * 30; i++) { bots(A, inp); A.step(DT, inp); A.ev.length = 0; }
  const snap = JSON.parse(JSON.stringify(A.snapshot()));
  const B = new RafficaSim({ seed: 5, arena: 'condotti', mode: 'sopravvivenza', players: [{ weapon: 'bulloni' }, { weapon: 'droni' }] });
  B.applySnapshot(snap);
  A.applySnapshot(JSON.parse(JSON.stringify(A.snapshot()))); // quantise A the same way
  ok(A.hash() === B.hash(), 'snapshot round-trip reproduces the state');
  const ia = [{}, {}], ib = [{}, {}];
  for (let i = 0; i < 60 * 10; i++) { bots(A, ia); A.step(DT, ia); A.ev.length = 0; bots(B, ib); B.step(DT, ib); B.ev.length = 0; }
  ok(A.hash() === B.hash(), 'restored sim stays in lockstep for 10 s');
  ok(JSON.stringify(snap).length < 60000, `snapshot is compact (${JSON.stringify(snap).length} bytes)`);
}
// --- long survival run: no NaN, pools respected
{
  const S = new RafficaSim({ seed: 3, arena: 'hangar', mode: 'sopravvivenza', players: [{ weapon: 'laser' }, { weapon: 'sega' }, { weapon: 'chiodi' }, { weapon: 'spargi' }] });
  let bad = null, maxE = 0, maxPB = 0, maxEB = 0;
  play(S, 600, (s) => { if (!bad && s.tick % 30 === 0) bad = finite(s); maxE = Math.max(maxE, s.ne); maxPB = Math.max(maxPB, s.pb.n); maxEB = Math.max(maxEB, s.eb.n); for (const p of s.players) if (p.hp < 30) p.hp = p.maxHp; });
  ok(!bad, `10 minutes of 4-player survival stay finite (${bad || 'ok'})`);
  ok(maxE <= MAXE && maxPB <= MAXPB && maxEB <= MAXEB, `pools within limits (E ${maxE}/${MAXE}, PB ${maxPB}/${MAXPB}, EB ${maxEB}/${MAXEB})`);
  ok(S.cleared >= 10, `survival advances waves (${S.cleared})`);
}
// --- pool stress: 600 spawn requests never overflow
{
  const S = new RafficaSim({ seed: 9, arena: 'serra', mode: 'test', players: [{}] });
  let got = 0; for (let i = 0; i < 600; i++) if (S.spawnEnemy(ENEMY_IDS[i % 8], (i % 30) - 15, ((i * 7) % 20) - 10)) got++;
  ok(got === MAXE && S.ne === MAXE, `600 spawns cap at ${MAXE} (${got})`);
  const inp = [{ fire: true, ax: 1, ay: 0 }];
  let bad = null; for (let i = 0; i < 60 * 20; i++) { S.step(DT, inp); S.ev.length = 0; if (!bad) bad = finite(S); if (S.players[0].hp < 20) S.players[0].hp = 100; }
  ok(!bad && S.ne <= MAXE, `full pool simulates cleanly (${bad || 'ok'})`);
}
// --- weapon kill times: every weapon kills a lone Sputabulloni at 6 units within a sane band
{
  const res = [];
  for (const w of WEAPON_IDS) {
    const S = new RafficaSim({ seed: 2, arena: 'serra', mode: 'test', players: [{ weapon: w }] });
    S.state = 'play'; S.spawnQ = []; S.wave = 0;
    const p = S.players[0]; p.x = 0; p.y = 3.5;
    const e = S.spawnEnemy('sputa', 6, 3.5, false, null, 0); e.spd = 0;
    let t = 0; const inp = [{ fire: true, ax: 1, ay: 0 }];
    while (e.alive && t < 10) { S.spawnQ = []; p.x = 0; p.y = 3.5; p.vx = p.vy = 0; e.x = 6; e.y = 3.5; e.aT = 9; S.step(DT, inp); S.ev.length = 0; t += DT; }
    res.push(`${w} ${t.toFixed(2)}s`);
    ok(!e.alive && t > 0.05 && t < 4, `${WEAPONS[w].name} kills a Sputabulloni in ${t.toFixed(2)} s`);
  }
  if (process.env.V) console.log('     TTK', res.join(', '));
}
// --- automatic aim: a Guasto in the open comes before a closer one behind a wall; drones do not care
{
  const mk = (weapon) => { const S = new RafficaSim({ seed: 5, arena: 'magazzino', mode: 'test', players: [{ weapon }] }); S.state = 'play'; S.spawnQ = []; S.wave = 0; return S; };
  const S = mk('chiodi'), p = S.players[0];
  // a spot with a wall a few steps to one side and free ground on the other
  let c = null;
  for (let x = -14; x <= 14 && !c; x += 0.5) for (let y = -9; y <= 9 && !c; y += 0.5) for (const d of [1, -1]) if (!S.solidAt(x, y, 0.5) && !S.solidAt(x + 5 * d, y, 0.7) && !S.solidAt(x - 7 * d, y, 0.7) && !S.sees(x, y, x + 5 * d, y, 0.5) && S.sees(x, y, x - 7 * d, y)) { c = [x, y, d]; break; }
  ok(!!c, 'found a spot next to a wall');
  const set = (Z) => { const q = Z.players[0]; q.x = c[0]; q.y = c[1]; const near = Z.spawnEnemy('sputa', c[0] + 5 * c[2], c[1], false, null, 0), far = Z.spawnEnemy('sputa', c[0] - 7 * c[2], c[1], false, null, 0); for (const e of [near, far]) { e.spawnT = 0; e.spd = 0; e.aT = 99; } Z.step(DT, [{}]); return [near, far]; };
  const [hidden, open] = set(S);
  let t = S.autoTarget(p, 13); ok(t && Math.sign(t[0]) === -c[2], 'the aim goes to the Guasto in sight');
  S.killEnemy(open, -1); S.step(DT, [{}]);
  t = S.autoTarget(p, 13); ok(hidden.alive && t && Math.sign(t[0]) === c[2], 'with nobody in sight it still points at the hidden one');
  const D = mk('droni'); set(D); t = D.autoTarget(D.players[0], 13); ok(t && Math.sign(t[0]) === c[2], 'drones go for the closest one, walls or not');
}
// --- wave cleared: the bolts left on the floor come to the player before the next wave
{
  const S = new RafficaSim({ seed: 6, arena: 'serra', mode: 'sopravvivenza', players: [{}] }), p = S.players[0];
  S.state = 'play'; S.wave = 0; S.spawnQ = []; S.waveT = 1; S.between = 0;
  S.drop(0, p.x + 11, p.y + 3, 1); S.drop(0, p.x - 10, p.y, 1); S.drop(2, p.x + 8, p.y, 10);
  const xp = S.xp; S.step(DT, [{}]); ok(S.between > 0, 'the wave is over');
  for (let i = 0; i < 70; i++) S.step(DT, [{}]);
  ok(S.xp > xp && S.pu.n === 1 && S.pu.k[0] === 2, `bolts collected, the repair kit stays where it is (${S.pu.n} left)`);
}
// --- arenas: gates and starts are free, and every gate reaches the players' start on foot
{
  for (const id of ARENA_IDS) {
    const S = new RafficaSim({ seed: 1, arena: id, mode: 'test', players: [{}] }), A = S.A;
    const free = (x, y) => !S.solidAt(x, y, 0.45) && !S.pitAt(x, y, -0.3);
    ok(A.starts.every(([x, y]) => free(x, y)), `${id}: player starts are free`);
    const st = 0.5, W = A.W / 2 + 1, H = A.H / 2 + 1, cols = Math.ceil((W * 2) / st), rows = Math.ceil((H * 2) / st);
    const cell = (x, y) => Math.floor((y + H) / st) * cols + Math.floor((x + W) / st);
    let reached = 0;
    for (const [gx, gy] of A.gates) {
      const seen = new Uint8Array(cols * rows), q = [[gx, gy]]; seen[cell(gx, gy)] = 1; let hit = false;
      while (q.length && !hit) {
        const [x, y] = q.shift();
        if (Math.hypot(x - A.starts[0][0], y - A.starts[0][1]) < 1) { hit = true; break; }
        for (const [dx, dy] of [[st, 0], [-st, 0], [0, st], [0, -st]]) {
          const nx = x + dx, ny = y + dy; if (Math.abs(nx) > W || Math.abs(ny) > H) continue;
          const c = cell(nx, ny); if (seen[c]) continue; seen[c] = 1;
          if (free(nx, ny) || Math.hypot(nx - gx, ny - gy) < 1.2) q.push([nx, ny]);
        }
      }
      if (hit) reached++;
    }
    ok(reached === A.gates.length, `${id}: all ${A.gates.length} gates reach the players (${reached})`);
  }
}
// --- wave composer: deterministic, grows, co-op scales, elites every 5th wave
{
  const a = JSON.stringify(waveSpec('serra', 3, 77, 1, { lvl: 2 })), b = JSON.stringify(waveSpec('serra', 3, 77, 1, { lvl: 2 }));
  ok(a === b, 'waveSpec is deterministic');
  const cnt = (w) => w.groups.reduce((s, g) => s + g.count, 0);
  ok(cnt(waveSpec('serra', 9, 77, 1, { lvl: 6 })) > cnt(waveSpec('serra', 0, 77, 1, { lvl: 0 })), 'later waves are bigger');
  ok(cnt(waveSpec('serra', 4, 5, 4, { lvl: 2 })) > cnt(waveSpec('serra', 4, 5, 1, { lvl: 2 })) * 1.8, '4 players get more Guasti');
  ok(waveSpec('magazzino', 4, 5, 1, { lvl: 2 }).elite && !waveSpec('magazzino', 3, 5, 1, { lvl: 2 }).elite, 'the 5th wave has an elite');
  const pool = ['rotella', 'botto'];
  ok(waveSpec('reattore', 6, 1, 1, { pool, lvl: 3 }).groups.every((g) => pool.includes(g.type)), 'waves respect the mission pool');
}
// --- cards: offers are distinct, caps hold, pickCard returns an index
{
  const S = new RafficaSim({ seed: 4, arena: 'serra', mode: 'test', players: [{}] }), p = S.players[0];
  for (let i = 0; i < 400; i++) { const o = S.rollOffer(p); if (!o.length) break; if (new Set(o).size !== o.length) ok(false, 'offer cards are distinct'); S.applyCard(p, o[pickCard(o)]); }
  ok(CARD_IDS.every((k) => (p.cards[k] || 0) <= CARDS[k].max), 'no card exceeds its max stacks');
  ok(S.rollOffer(p).length === 0, 'a fully upgraded bot gets no more offers');
  ok(Number.isFinite(p.maxHp) && p.maxHp > 0 && p.s.rate > 0 && p.s.dmg > 0, 'stats stay sane when maxed');
}
// --- level-up flow: XP fills, the sim waits in "choose", a pick resumes play
{
  const S = new RafficaSim({ seed: 8, arena: 'serra', mode: 'sopravvivenza', players: [{}, {}] });
  const inp = [{}, {}];
  for (let i = 0; i < 60 * 3; i++) S.step(DT, inp);
  S.level++; S.pending = 1; S.step(DT, inp);
  ok(S.state === 'choose', `level-up enters choose (${S.state})`);
  const st = S.t; for (let i = 0; i < 30; i++) S.step(DT, inp);
  ok(S.t === st, 'the world is frozen while choosing');
  inp[0].pick = 0; S.step(DT, inp);
  ok(S.state === 'choose' && S.players[0].picked && !S.players[1].picked, 'co-op waits for every player');
  inp[1].pick = 2; S.step(DT, inp);
  ok(S.state !== 'choose', 'everyone picked: play resumes');
  ok(Object.values(S.players[1].cards).reduce((a, b) => a + b, 0) >= 1, 'the card was applied');
}
// --- bosses: three phases then death, with the arena clearing
for (const id of Object.keys(BOSSES)) {
  const S = new RafficaSim({ seed: 21, arena: 'nucleo', mode: 'test', players: [{ weapon: 'chiodi' }] });
  S.state = 'boss'; S.spawnQ = []; startBoss(S, id); const B = S.boss;
  const phases = new Set([0]); let t = 0; const inp = [{}];
  let bad = null;
  while (B.hp > 0 && t < 400) {
    S.players[0].hp = S.players[0].maxHp;
    autopilot(S, 0, inp[0]); S.step(DT, inp); S.ev.length = 0; t += DT;
    // speed things up: chip damage as if a full squad were firing
    if (S.tick % 6 === 0) bossHurt(S, B, 25, 0);
    phases.add(B.phase); if (!bad && S.tick % 60 === 0) bad = finite(S);
  }
  ok(B.hp <= 0, `${BOSSES[id].name} dies (hp ${Math.round(B.hp)}, ${t.toFixed(0)} s)`);
  ok(phases.size === 3, `${BOSSES[id].name} goes through 3 phases (${[...phases]})`);
  ok(!bad, `${BOSSES[id].name} fight stays finite`);
}
// --- campaign: every mission is winnable by the autopilot
{
  const seeds = process.env.QUICK ? 3 : 5, only = process.env.MISSIONS ? process.env.MISSIONS.split(',').map(Number) : null;
  const lines = [];
  for (const m of MISSIONS) {
    if (only && !only.includes(m.id)) continue;
    let wins = 0; const times = [];
    for (let s = 1; s <= seeds; s++) {
      const S = play(new RafficaSim({ seed: s * 101 + m.id, mission: m.id, mode: 'campagna', players: [{ weapon: 'chiodi', bot: true }] }));
      if (S.state === 'won') { wins++; times.push(S.t); ok(S.result && S.result.won && missionStars(m, S.result) >= 1, `mission ${m.id} result is a win with stars`); }
    }
    lines.push(`${m.id}:${wins}/${seeds}${times.length ? `@${Math.round(times.reduce((a, b) => a + b, 0) / times.length)}s` : ''}`);
    ok(wins / seeds >= 0.6, `mission ${m.id} (${m.name}) winnable by the autopilot: ${wins}/${seeds}`);
  }
  console.log('     campaign autopilot', lines.join(' '));
}
// --- co-op campaign mission with 2 bots
{
  const S = play(new RafficaSim({ seed: 77, mission: 2, mode: 'campagna', players: [{ bot: true }, { bot: true, weapon: 'spargi' }] }));
  ok(S.state === 'won', `2-player co-op mission 2 is won (${S.state})`);
}
// --- daily spec: stable per day, varies across days, never the boss ring
{
  const d = new Date(2026, 4, 17), a = dailySpec(d), b = dailySpec(new Date(2026, 4, 17, 22));
  ok(JSON.stringify(a) === JSON.stringify(b), 'dailySpec is stable during a day');
  const keys = new Set(); for (let i = 0; i < 20; i++) { const s = dailySpec(new Date(2026, 0, 1 + i)); keys.add(`${s.arena}${s.weapon}${s.twist.id}`); ok(s.arena !== 'nucleo' && WEAPONS[s.weapon], 'daily arena / weapon valid'); }
  ok(keys.size >= 10, `daily varies across days (${keys.size}/20 distinct)`);
  const S = play(new RafficaSim({ seed: a.seed, arena: a.arena, mode: 'giornaliera', twist: a.twist, waves: a.waves, lvl: a.lvl, players: [{ weapon: a.weapon, bot: true }] }), 900);
  ok(S.state === 'won' || S.state === 'lost', `a daily run ends (${S.state}, ${S.cleared}/${a.waves})`);
}
// --- meta helpers: stars, gettoni, unlocks
{
  const m = MISSIONS[0];
  ok(missionStars(m, { won: false }) === 0 && missionStars(m, { won: true, hurt: 0, time: 1 }) === 3 && missionStars(m, { won: true, hurt: 9999, time: 9999 }) === 1, 'mission stars');
  ok(runGettoni({ kills: 80, waves: 8, mode: 'campagna', stars: 3, won: true, first: true, diff: 'normale' }) > runGettoni({ kills: 80, waves: 8, mode: 'campagna', stars: 1, won: true, diff: 'normale' }), 'more stars, more gettoni');
  const p = { stars: {}, kills: 0, bosses: 0 };
  ok(weaponOpen(p, 'chiodi') && !weaponOpen(p, 'droni') && gadgetOpen(p, 'torretta') && !gadgetOpen(p, 'bolla'), 'starting unlocks');
  ok(missionOpen(p, 0) && !missionOpen(p, 1), 'only mission 1 open at start');
  for (const mm of MISSIONS) p.stars[mm.id] = 3;
  ok(totalStars(p) === 72 && WEAPON_IDS.every((w) => weaponOpen(p, w)), 'all stars open every weapon');
}
// --- store merge (fake localStorage)
{
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
  const { rfLoad, rfSave, RF_KEY } = await import('../src/raffica/store.js');
  const d = rfLoad(); ok(d.gettoni === 0 && d.owned.shell.includes('arancio') && d.coop.n === 2, 'store defaults');
  mem[RF_KEY] = JSON.stringify({ gettoni: 120, stars: { 1: 3 }, owned: { shell: ['oro'] }, coop: { n: 4 } });
  const p = rfLoad(); ok(p.gettoni === 120 && p.stars[1] === 3 && p.owned.shell.includes('oro') && p.owned.shell.includes('arancio') && p.coop.n === 4 && p.coop.mode, 'store merges old saves with defaults');
  mem[RF_KEY] = '{broken'; ok(rfLoad().gettoni === 0, 'corrupt store falls back to defaults');
  rfSave({ ...p, gettoni: 7 }); ok(rfLoad().gettoni === 7, 'store saves');
}
// --- net packing
{
  const rec = { mx: 0.71, my: -0.7, ax: -1, ay: 0.02, fire: true, dash: false, gadget: true, swap: false, auto: true, assist: false, pick: 2 };
  const back = unpackInput(packInput(rec));
  ok(Object.keys(rec).every((k) => (typeof rec[k] === 'number' ? Math.abs(rec[k] - back[k]) < 0.011 : rec[k] === back[k])), 'input record survives packing');
  const S = new RafficaSim({ seed: 1, arena: 'reattore', mode: 'sopravvivenza', players: [{}] }); play(S, 30);
  const v = viewState(S); ok(v.p.length === 1 && Array.isArray(v.E) && JSON.stringify(v).length < 20000, `view state is light (${JSON.stringify(v).length} bytes)`);
}

// --- online: snapshot size budget, input windows, a host / guest loop over a fake transport pair
{
  // a typical 4-player survival run stays far below one fast-channel message (CHUNK = 14000 chars)
  const S = new RafficaSim({ seed: 3, arena: 'condotti', mode: 'sopravvivenza', players: [{}, {}, {}, {}] });
  const inp = S.players.map(() => ({})); let mx = 0;
  for (let i = 0; i < 60 * 90; i++) { bots(S, inp); S.step(DT, inp); S.ev.length = 0; if (i % 4 === 0) mx = Math.max(mx, JSON.stringify(worldSnap(S, [0, 1, 2, 3])).length); }
  ok(mx > 100 && mx < 4000, `online snapshot of a 4-player run is small (max ${mx} chars)`);
  // stress: a full enemy pool, 300 enemy bullets, 200 pickups, a boss with decoys
  const T = new RafficaSim({ seed: 4, arena: 'nucleo', mode: 'sopravvivenza', players: [{}, {}, {}, {}] });
  for (let i = 0; i < MAXE; i++) T.spawnEnemy(ENEMY_IDS[i % ENEMY_IDS.length], -20 + (i % 40), -8 + Math.floor(i / 40) * 3, i % 9 === 0, i % 9 === 0 ? 'veloce' : null);
  for (let i = 0; i < 300; i++) T.addEB(-20 + (i % 40) * 1.1, -10 + (i % 17), i * 0.3, 7, 10, 0.3, i % 3);
  for (let i = 0; i < 200; i++) T.drop(i % 3, -20 + (i % 40), 5 + (i % 5), 5);
  startBoss(T, 'custode');
  const big = JSON.stringify(worldSnap(T, [0, 1, 2, 3])).length;
  ok(T.ne === MAXE && big < 14000, `stress snapshot fits one fast message (${big} chars, ${T.ne} enemies)`);
  const M = new RafficaSim({ seed: 4, arena: 'nucleo', mode: 'sopravvivenza', players: [{}, {}, {}, {}] }), w = JSON.parse(JSON.stringify(worldSnap(T)));
  applyWorld(M, w, w, 1);
  let worst = 0; for (const e of T.E) if (e.alive) worst = Math.max(worst, Math.hypot(M.E[e.i].x - e.x, M.E[e.i].y - e.y));
  ok(M.ne === T.ne && worst <= 0.051 && M.eb.n === 300 && M.pu.n === 200 && M.boss?.id === 'custode' && M.boss.decoys.length === 2, `mirror rebuilt from a snapshot (enemies ±${worst.toFixed(3)}, ${M.eb.n} bullets, ${M.pu.n} pickups, boss)`);
  // interpolation half way between two snapshots
  const a = JSON.parse(JSON.stringify(worldSnap(T))); for (const e of T.E) if (e.alive) e.x += 2; const b = worldSnap(T);
  applyWorld(M, a, b, 0.5); const e0 = T.E.find((e) => e.alive);
  ok(Math.abs(M.E[e0.i].x - (e0.x - 1)) < 0.06, 'enemies interpolated between snapshots');
  // the unacknowledged input window: repeated packets bring only new inputs, in order
  const ring = new InputRing(64), acc = new InputAccept(), got = [];
  for (let i = 0; i < 5; i++) { ring.push(packInput({ mx: i / 10, fire: i % 2 === 0, dash: i === 3 })); got.push(...acc.take(1, ring.packet(8))); got.push(...acc.take(1, ring.packet(8))); }
  ok(got.length === 5 && got.map((a2) => unpackInput(a2)).every((r, i) => Math.abs(r.mx - i / 10) < 0.011 && r.fire === (i % 2 === 0) && r.dash === (i === 3)), 'packed inputs in a window: no duplicates, order and buttons kept');
  ok(JSON.stringify(ring.packet(8)).length < 260, `input packet is light (${JSON.stringify(ring.packet(8)).length} chars for 5 inputs)`);
}
{
  const { Room } = await import('../src/net/room.js');
  const { NetHost, NetGuest, CHOOSE_MAX } = await import('../src/raffica/online.js');
  const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  // fake transport pair (same callbacks / methods as src/net/transport.js), async in-memory delivery
  const net = { log: [] }, hosts = new Map();
  net.createHost = (o) => {
    const H = { viewers: new Map(), closed: false }; hosts.set(o.code, H);
    const pub = () => [...H.viewers.values()].map(({ peer, ...v }) => v);
    H.deliver = (v, msg) => setTimeout(() => { if (!H.closed && H.viewers.get(v.id) === v) v.peer.deliver(JSON.parse(JSON.stringify(msg))); }, 0);
    H.handle = (msg, v) => {
      if (H.closed) return;
      if (msg.t === 'hello') { let cur = H.viewers.get(v.id); const isNew = !cur; if (isNew) { H.viewers.set(v.id, v); cur = v; } for (const k in msg) if (!['t', 'need', 'name'].includes(k)) cur[k] = msg[k]; if (isNew || msg.need) for (const x of o.getHello?.(cur) || []) H.deliver(cur, x); if (isNew) o.onViewers?.(pub()); return; }
      if (msg.t === 'bye') { H.drop(v.id); return; }
      o.onMessage?.(msg, v);
    };
    H.drop = (id) => { if (H.viewers.delete(id)) o.onViewers?.(pub()); };
    return { startRemote() {}, stopRemote() {}, send(id, m) { const v = H.viewers.get(id); if (v) H.deliver(v, m); }, sendFast(id, m) { this.send(id, m); }, kick(id) { H.drop(id); }, close() { H.closed = true; hosts.delete(o.code); }, get viewers() { return pub(); } };
  };
  net.createViewer = (code, o) => {
    const id = `v${net.log.length + 1}`; let status = 'searching', cut = false, closed = false;
    const v = { id }; const setStatus = (s) => { if (s !== status) { status = s; o.onStatus?.({ state: s, error: null }); } };
    v.peer = { deliver(m) { if (cut || closed) return; setStatus('live'); o.onMessage?.(m); } };
    const up = (m) => { if (cut || closed) return; const H = hosts.get(code); if (H) setTimeout(() => H.handle(JSON.parse(JSON.stringify(m)), v), 0); };
    const hello = () => up({ t: 'hello', need: 1, ...(o.hello?.() || {}) });
    setTimeout(hello, 0);
    const T = { id, sendRaw: up, sendFast: up, retry: hello, close() { up({ t: 'bye' }); closed = true; }, cut() { cut = true; setStatus('lost'); hosts.get(code)?.drop(id); }, restore() { cut = false; hello(); } };
    net.log.push(T); return T;
  };
  const host = Room.host({ game: 'rf', max: 4, transport: net, fast: true });
  const groom = Room.join(host.code, { game: 'rf', transport: net, cid: 'rf-guest', fast: true });
  await wait(20);
  host.start({}); await wait(10);
  ok(groom.mySeat === 1 && groom.started, 'guest seated in a started room');
  const cfg = { seed: 21, arena: 'serra', mode: 'sopravvivenza', players: [{ weapon: 'chiodi' }, { weapon: 'spargi' }] };
  const H = new RafficaSim(cfg), M = new RafficaSim(cfg);
  let vt = 1000;
  const NH = new NetHost(host, H, { order: [0, 1], now: () => vt });
  const NG = new NetGuest(groom, M, { me: 1, now: () => vt + 7777 }); // the guest page has its own clock
  const pend = [null, null], away = [], evs = []; let syncs = 0, endR = null;
  NH.onPick = (i, k) => { pend[i] = k; }; NH.onAway = (i, a2) => away.push([i, a2]);
  NG.onSync = () => syncs++; NG.onEnd = (r) => { endR = r; };
  const inH = [{}, {}], grec = { mx: 0, my: 0, ax: 0, ay: 0 };
  let steer = null, heal = true, autoPick = true;
  async function frames(n) {
    for (let f = 0; f < n; f++) {
      vt += 1000 / 60;
      autopilot(H, 0, inH[0]); NH.input(1, H, inH[1]);
      if (H.state === 'choose') inH[1].pick = pend[1] ?? (NH.away(1) ? pickCard(H.players[1].offer) : -1);
      H.step(DT, inH);
      if (H.players[1].picked) pend[1] = null;
      for (const e of H.ev) NH.event(e); H.ev.length = 0;
      if (heal) for (const p of H.players) { p.hp = p.maxHp; if (p.down) { p.down = 0; } }
      NH.update(DT);
      grec.mx = 0; grec.my = 0; steer?.(grec);
      NG.sendInput(grec, DT); NG.update(DT, grec);
      for (const e of NG.takeEvents()) { evs.push(e); if (autoPick && e.k === 'levelup') NG.pick(pickCard(e.offers[1])); }
      await wait(0);
    }
  }
  await frames(60 * 8);
  ok(NG.got > 90 && NG.pings >= 3, `guest receives snapshots (${NG.got}) and syncs its clock (${NG.pings} pings)`);
  ok(Math.abs(NG.clock.offset + 7777) < 40, `clock offset estimated (${Math.round(NG.clock.offset)} ms vs -7777)`);
  ok(evs.some((e) => e.k === 'wave') && evs.some((e) => e.k === 'spawn'), 'wave and spawn events reach the guest');
  ok(syncs >= 1, 'guest got the cards sync on joining');
  // enemies near the host's positions (the guest draws ~100 ms in the past)
  let close = 0, seen = 0;
  while (H.state !== 'play') await frames(5);
  for (let k = 0; k < 24; k++) H.spawnEnemy(ENEMY_IDS[k % 3], -10 + (k % 8) * 2.5, -6 + Math.floor(k / 8) * 3);
  for (let k = 0; k < 14; k++) {
    await frames(20);
    for (const e of M.E) { if (!e.alive || e.spawnT > 0) continue; const h = H.E[e.i]; if (!h.alive || (h.id & 1023) !== e.id) continue; seen++; if (Math.hypot(h.x - e.x, h.y - e.y) < 1.4) close++; }
  }
  ok(seen >= 12 && close / seen > 0.9, `guest sees enemies near the host's positions (${close}/${seen})`);
  ok(Math.abs(M.ne - H.ne) <= 4, `same crowd on both sides (${M.ne} / ${H.ne})`);
  // the guest moves: the host's copy of its robot follows, the prediction agrees
  while (H.state !== 'play') await frames(5);
  const p1 = H.players[1], x0 = p1.x, y0 = p1.y, dir = p1.x > 0 ? -1 : 1;
  steer = (r) => { r.mx = dir; };
  await frames(60);
  steer = null;
  const moved = (p1.x - x0) * dir;
  ok(moved > 3, `guest's movement reaches the host (${moved.toFixed(2)} units)`);
  ok(Math.abs(M.players[1].x - x0) * 1 > 2.5 && Math.sign(M.players[1].x - x0) === dir, 'the guest sees its own robot move (prediction)');
  await frames(40);
  const err = Math.hypot(M.players[1].x - p1.x, M.players[1].y - p1.y);
  ok(err < 0.5, `prediction and host agree after stopping (${err.toFixed(2)} units)`);
  void y0;
  // level-up: both pick (the host's own robot via its autopilot here, the guest from its cards)
  autoPick = false; while (H.state === 'choose') await frames(5);
  evs.length = 0;
  H.level++; H.pending = 1;
  let lv = null;
  for (let k = 0; k < 40 && !lv; k++) { await frames(3); lv = evs.find((e) => e.k === 'levelup'); }
  ok(lv && JSON.stringify(lv.offers[1]) === JSON.stringify(H.players[1].offer), 'level-up offers reach the guest');
  const card = H.players[1].offer[1];
  NG.pick(1);
  await frames(30);
  ok(H.state !== 'choose' && H.players[1].cards[card] >= 1, `guest's pick applied on the host (${card})`);
  ok(evs.some((e) => e.k === 'pick' && e.p === 1 && e.card === card), 'the pick event comes back to the guest');
  // a guest that does not pick: the host picks for it after CHOOSE_MAX s
  const lvBefore = Object.values(H.players[1].cards).reduce((a2, b2) => a2 + b2, 0);
  H.level++; H.pending = 1;
  await frames(60 * 2);
  ok(H.state === 'choose', 'waiting for the guest’s pick');
  await frames(Math.round(60 * (CHOOSE_MAX - 1)));
  ok(H.state !== 'choose' && Object.values(H.players[1].cards).reduce((a2, b2) => a2 + b2, 0) === lvBefore + 1, `after ${CHOOSE_MAX} s the host picks for the late player`);
  // disconnect: the autopilot takes the seat until the guest is back
  const vtr = net.log[net.log.length - 1];
  vtr.cut(); await frames(10);
  ok(NH.away(1) && away.some(([i, a2]) => i === 1 && a2), 'a dropped guest is marked away');
  await frames(30);
  ok(NH.away(1) && JSON.stringify(NH.input(1, H, {})) === JSON.stringify(autopilot(H, 1, {})), 'the autopilot plays the away seat');
  const syncBefore = syncs;
  vtr.restore(); await frames(20);
  ok(!NH.away(1) && away.some(([i, a2]) => i === 1 && !a2), 'the guest is back');
  ok(syncs > syncBefore, 'coming back resends the cards sync');
  // the end: results shared
  heal = false; H.finish(true); for (const e of H.ev) NH.event(e); H.ev.length = 0; NH.end({ won: true, score: Math.round(H.score), mode: 'sopravvivenza' });
  await frames(20);
  ok(endR && endR.won && endR.score === Math.round(H.score), 'results reach the guest');
  ok(evs.some((e) => e.k === 'won'), 'the won event reaches the guest');
  NH.dispose(); NG.dispose(); groom.close(); host.close(); await wait(200);
}

console.log(`${fails ? 'FAILED' : 'OK'} — ${n - fails}/${n} checks in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(fails ? 1 : 0);
