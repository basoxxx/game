// Cometa simulation tests (no browser): node tools/cometa-test.mjs
// Metadata sanity, determinism (same seed → same run, other seed → other run), snapshot round-trip, no NaN over
// long survival / skirmish / split-screen runs, every campaign mission winnable by the autopilot (>= 60% of
// seeds), skirmish ends with a winner, survival waves grow, the daily spec is stable per day, stars, store merge.
//   QUICK=1 node tools/cometa-test.mjs   (3 seeds per mission instead of 5)
import { CometaSim, DT, MAXS } from '../src/cometa/sim.js';
import { autopilot } from '../src/cometa/ai.js';
import { MISSIONS, HULLS, HULL_IDS, FOES, CAPS, SUBS, SKIES, PAINTS, DIFFS, KINDS, dailySpec, missionStars, starRules, totalStars, hullOpen, missionOpen, survivalWave, Rng } from '../src/cometa/meta.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.error('FAIL', msg); } else if (process.env.V) console.log('ok  ', msg); };
const t0 = Date.now();
const SEEDS = process.env.QUICK ? 3 : 5;

function run(S, maxT = 900, each) {
  const inp = Array.from({ length: S.np }, () => ({}));
  while (S.state !== 'won' && S.state !== 'lost' && S.t < maxT) {
    for (let i = 0; i < S.np; i++) autopilot(S, i, inp[i]);
    S.step(DT, inp); if (each) each(S); S.ev.length = 0;
  }
  return S;
}
function finite(S) {
  for (const s of S.S) if (s.alive) for (const k of ['x', 'y', 'z', 'fx', 'fy', 'fz', 'ux', 'uy', 'uz', 'spd', 'hp', 'sh', 'heat', 'boostE']) if (!Number.isFinite(s[k])) return `ship${s.i}.${k}`;
  for (const c of S.C) if (c.on) for (const k of ['x', 'y', 'z', 'hp']) if (!Number.isFinite(c[k])) return `cap.${k}`;
  for (const m of S.M) if (m.on && !Number.isFinite(m.x + m.y + m.z)) return 'missile';
  const B = S.B; for (let i = 0; i < B.n; i++) if (!Number.isFinite(B.x[i] + B.y[i] + B.z[i])) return 'bolt';
  return Number.isFinite(S.score) ? null : 'score';
}

// ── metadata
ok(MISSIONS.length === 18, '18 missions');
ok(new Set(MISSIONS.map((m) => m.id)).size === 18, 'mission ids unique');
for (const m of MISSIONS) {
  ok(SKIES[m.sky], `mission ${m.id} sky`);
  ok(m.par > 0 && m.brief && m.tip && m.name, `mission ${m.id} text and par`);
  ok(Array.isArray(m.waves) && m.waves.length > 0, `mission ${m.id} waves`);
  for (const w of m.waves) for (const [k] of w.e) ok(FOES[k], `mission ${m.id} foe ${k}`);
  if (m.boss) ok(CAPS[m.boss], `mission ${m.id} boss cap`);
  ok(starRules(m).length === 3, `mission ${m.id} 3 star rules`);
}
ok(['escort', 'intercept', 'assault', 'boss'].every((t) => MISSIONS.some((m) => m.type === t)), 'escort, intercept, assault and boss missions present');
{ // mission 8 lost convoys to anyone a bit slow: ten bombers, the heaviest wave last
  const b = MISSIONS.find((m) => m.id === 8).waves.map((w) => w.e.find(([k]) => k === 'bombardiere')?.[1] || 0);
  ok(b.every((x, i) => !i || x - b[i - 1] <= 2) && b.reduce((a, x) => a + x, 0) === 10, `mission 8 bombers ramp up (${b})`);
}
ok(MISSIONS.filter((m) => m.type === 'boss').length >= 2, 'two capital-ship bosses');
for (const id of HULL_IDS) ok(HULLS[id].hp > 0 && HULLS[id].speed > 0 && HULLS[id].boost > HULLS[id].speed, `hull ${id} stats`);
for (const k of Object.keys(CAPS)) for (const sub of CAPS[k].subs || []) ok(SUBS[sub[0]], `cap ${k} sub ${sub[0]}`);
ok(KINDS.length === HULL_IDS.length + Object.keys(FOES).length, 'model kinds');
ok(PAINTS.length >= 4 && Object.keys(DIFFS).length === 3, 'paints and difficulties');

// ── RNG
{ const a = new Rng(42), b = new Rng(42); let same = true; for (let i = 0; i < 1000; i++) if (a.next() !== b.next()) same = false; ok(same, 'rng deterministic'); }

// ── determinism
const cfgs = [
  { mode: 'campagna', mission: 1, players: [{ hull: 'rondine' }] },
  { mode: 'campagna', mission: 6, players: [{ hull: 'falco' }] },
  { mode: 'schermaglia', skirmish: { kind: 'ffa', ships: 6 }, players: [{ hull: 'rondine' }] },
  { mode: 'sopravvivenza', players: [{ hull: 'testuggine' }, { hull: 'rondine' }] },
];
for (const c of cfgs) {
  const a = run(new CometaSim({ seed: 1234, ...c }), 40), b = run(new CometaSim({ seed: 1234, ...c }), 40), d = run(new CometaSim({ seed: 999, ...c }), 40);
  ok(a.hash() === b.hash() && a.score === b.score && a.t === b.t, `deterministic ${c.mode} ${c.mission || ''}`);
  ok(a.hash() !== d.hash(), `seed changes the run ${c.mode} ${c.mission || ''}`);
}

// ── snapshot round-trip: continue from a snapshot == continue the original
for (const c of [cfgs[1], cfgs[2], cfgs[3]]) {
  const A = new CometaSim({ seed: 77, ...c }); run(A, 25);
  const snap = JSON.parse(JSON.stringify(A.snapshot()));
  const B = new CometaSim({ seed: 77, ...c }); B.applySnapshot(snap);
  ok(A.hash() === B.hash(), `snapshot restores the hash ${c.mode}`);
  run(A, 45); run(B, 45);
  ok(A.hash() === B.hash() && A.score === B.score, `snapshot continuation identical ${c.mode}`);
}

// ── no NaN over long runs, pools within limits
for (const [name, c, T] of [['survival', { mode: 'sopravvivenza', players: [{ hull: 'rondine' }] }, 400], ['skirmish squads 8', { mode: 'schermaglia', skirmish: { kind: 'squadre', ships: 8 }, players: [{ hull: 'falco' }] }, 320], ['doppia corazzata 2P', { mode: 'campagna', mission: 18, players: [{ hull: 'rondine' }, { hull: 'testuggine' }] }, 300]]) {
  let bad = null, maxS = 0;
  const S = run(new CometaSim({ seed: 5, ...c }), T, (S) => { if (!bad && S.tick % 30 === 0) bad = finite(S); maxS = Math.max(maxS, S.S.filter((s) => s.alive).length); });
  ok(!bad, `no NaN: ${name}${bad ? ` (${bad})` : ''}`);
  ok(maxS <= MAXS, `ships within pool: ${name}`);
  ok(S.t > 10, `${name} ran`);
}

// ── every mission winnable by the autopilot
for (const m of MISSIONS) {
  let w = 0; const info = [];
  for (let sd = 1; sd <= SEEDS; sd++) {
    const S = run(new CometaSim({ seed: sd * 77 + m.id, mode: 'campagna', mission: m.id, diff: 'normale', players: [{ hull: 'rondine' }] }), 900);
    if (S.state === 'won') { w++; ok(missionStars(m, S.result) >= 1, `stars for a win m${m.id}`); }
    info.push(`${S.state}@${Math.round(S.t)}s`);
  }
  ok(w / SEEDS >= 0.6, `mission ${m.id} ${m.name} winnable by autopilot: ${w}/${SEEDS} (${info.join(' ')})`);
  if (process.env.V) console.log(`  m${m.id} ${w}/${SEEDS}`, info.join(' '));
}

// ── skirmish ends with a result, the score limit or the clock
for (const kind of ['ffa', 'squadre']) {
  const S = run(new CometaSim({ seed: 31, mode: 'schermaglia', skirmish: { kind, ships: 6 }, players: [{ hull: 'rondine' }] }), 700);
  ok(S.state === 'won' || S.state === 'lost', `skirmish ${kind} finishes`);
  ok(S.result && (kind === "ffa" ? S.result.rank >= 1 : S.result.teams[0] + S.result.teams[1] > 0), `skirmish ${kind} rank or team score`);
}

// ── survival: waves escalate, the run ends
{
  const a = survivalWave(1), b = survivalWave(12);
  const count = (w) => w.e.reduce((s, [, k]) => s + k, 0);
  ok(count(b) > count(a), 'survival waves grow');
  const S = run(new CometaSim({ seed: 8, mode: 'sopravvivenza', players: [{ hull: 'rondine' }] }), 1500);
  ok(S.state === 'lost' || S.t >= 1500, 'survival ends only when the pilots are gone');
  ok(S.wave >= 2, `survival autopilot clears waves (${S.wave})`);
}

// ── daily spec
{
  const d1 = dailySpec(new Date(2026, 4, 3)), d2 = dailySpec(new Date(2026, 4, 3, 22)), d3 = dailySpec(new Date(2026, 4, 4));
  ok(JSON.stringify(d1) === JSON.stringify(d2), 'daily stable within the day');
  ok(d1.key !== d3.key && d1.seed !== d3.seed, 'daily changes with the day');
  ok(SKIES[d1.sky] && HULLS[d1.hull] && d1.twist?.name, 'daily spec valid');
  const keys = new Set(); for (let i = 0; i < 30; i++) { const d = dailySpec(new Date(2026, 0, 1 + i)); keys.add(`${d.sky}|${d.hull}|${d.twist.id}`); }
  ok(keys.size > 8, 'daily varies over a month');
  const S = run(new CometaSim({ seed: d1.seed, mode: 'sopravvivenza', daily: d1, players: [{ hull: d1.hull }] }), 900);
  ok(S.state === 'won' || S.state === 'lost', 'daily run finishes');
}

// ── stars and unlocks
{
  const m = MISSIONS[0], e = MISSIONS.find((x) => x.type === 'escort');
  ok(missionStars(m, { won: false }) === 0, 'no stars on a loss');
  ok(missionStars(m, { won: true, deaths: 0, time: 1 }) === 3, '3 stars');
  ok(missionStars(m, { won: true, deaths: 1, time: m.par + 1 }) === 1, '1 star');
  ok(missionStars(e, { won: true, deaths: 0, cargo: 2, time: 1 }) === 2, 'escort needs 3 cargo for the third star');
  const p = { stars: {} };
  ok(missionOpen(p, 0) && !missionOpen(p, 1), 'mission 2 locked at first');
  p.stars[1] = 1; ok(missionOpen(p, 1), 'mission 2 opens after mission 1');
  ok(hullOpen(p, 'rondine') && !hullOpen(p, 'testuggine'), 'hull unlocks by stars');
  ok(totalStars({ stars: { 1: 3, 2: 2 } }) === 5, 'total stars');
}

// ── store merge (localStorage stub)
{
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
  const { cmLoad, cmSave, CM_KEY } = await import('../src/cometa/store.js');
  const d = cmLoad(); ok(d.games === 0 && d.hull === 'rondine' && d.best.waves === 0, 'store defaults');
  mem[CM_KEY] = JSON.stringify({ games: 3, best: { waves: 7 }, opt: {} });
  const p = cmLoad(); ok(p.games === 3 && p.best.waves === 7 && p.best.score === 0 && p.opt.invertY === false && p.duo.paints.length === 2, 'store merges old saves');
  p.kills = 9; cmSave(p); ok(cmLoad().kills === 9, 'store saves');
  mem[CM_KEY] = '{broken'; ok(cmLoad().games === 0, 'store survives corrupt data');
}

console.log(`${fails ? 'FAILED' : 'OK'} ${n - fails}/${n} checks in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
process.exit(fails ? 1 : 0);
