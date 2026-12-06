// Orda — extra modes: seeded level generator (+ headless solvability check), "Sfida del giorno",
// "Infinita" (endless roguelite waves with perks) and missions/achievements. Pure data + logic, no
// three.js and no DOM: the menu, the launcher and the node tests import it directly.
//
// Levels come from the seeded generator in gen.js (core level shape, sized on the core Sim).
import { generateLevel, hashStr, rng, coreReady, GOOD } from './gen.js';
import { clamp, dayKey, addDays, GEN_VERSION, DAILY_LOADOUT, dailyInfo, ACHIEVEMENTS } from './modes-lite.js';
export * from './modes-lite.js';
export { generateLevel, hashStr, rng, coreReady, GOOD } from './gen.js';
const _dailyCache = new Map();
const CACHE_KEY = 'sala_orda_daily_cache';
// is today's level ready without generating it? (the menu shows a placeholder while it is built)
export function dailyReady(d = new Date()) {
  const key = dayKey(d);
  if (_dailyCache.has(key)) return true;
  try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); return c?.key === key && c.v === GEN_VERSION && !!c.level; } catch { return false; }
}
export function dailySpec(d = new Date()) {
  const info = dailyInfo(d);
  if (_dailyCache.has(info.key)) return _dailyCache.get(info.key);
  let level = null;
  try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (c?.key === info.key && c.v === GEN_VERSION && c.level) level = c.level; } catch {}
  if (!level) {
    level = generateLevel(info.seed, info.difficulty, { lo: DAILY_LOADOUT });
    level.id = `daily-${info.key}`; level.daily = info.num;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ key: info.key, v: GEN_VERSION, level })); } catch {}
  }
  const spec = { ...info, level };
  _dailyCache.set(info.key, spec);
  return spec;
}
const fmtIt = (n) => Math.round(n).toLocaleString('it-IT');
export function shareText(spec, r) {
  const st = r.won ? '⭐'.repeat(r.stars || 1) + '☆'.repeat(3 - (r.stars || 1)) : '💀';
  const lines = [`Orda #${spec.num} ${st} ${fmtIt(r.figures || 0)} omini`];
  const pct = clamp(r.won ? 1 : 1 - (r.baseHpPct ?? 1), 0, 1), row = [];
  for (let i = 0; i < 10; i++) row.push(i < Math.round(pct * 10) ? '🟥' : '⬜');
  lines.push(`${row.join('')} ${r.won ? `${Math.round(r.time || 0)}s` : `${Math.round(pct * 100)}%`}`);
  const extra = [];
  if (r.maxCrowd) extra.push(`💥 folla max ${fmtIt(r.maxCrowd)}`);
  if (r.streak > 1) extra.push(`🔥 ${r.streak} giorni`);
  if (extra.length) lines.push(extra.join(' · '));
  return lines.join('\n');
}

// ---------------------------------------------------------------- Infinita
// up: extra upgrade levels on top of the player's own (levels past an upgrade's cap still count, up to
// UP_OVER more: see splitUps) · lvl: changes baked into the wave's level JSON
export const PERKS = [
  { id: 'cadenza', name: 'Cannone rapido', desc: 'Il cannone spara più in fretta (+2 livelli Cadenza).', icon: 'speed', max: 3, up: { rate: 2 } },
  { id: 'raffica', name: 'Raffica', desc: 'Più omini per colpo (+2 livelli Raffica).', icon: 'users', max: 3, up: { shot: 2 } },
  { id: 'tempra', name: 'Tempra', desc: 'I tuoi omini reggono di più negli scontri.', icon: 'shield', max: 3, up: { hp: 2 } },
  { id: 'scarpe', name: 'Scarpe veloci', desc: 'I tuoi omini corrono più veloci.', icon: 'flag', max: 3, up: { speed: 2 } },
  { id: 'porte', name: 'Porte d’oro', desc: 'Porte buone più generose: +1 alle somme, +0,5 ai moltiplicatori.', icon: 'star', max: 3, lvl: (L) => { for (const g of L.gates) { if (g.type === 'mul') g.value = Math.round((g.value + 0.5) * 10) / 10; else if (g.type === 'add') g.value += 1; } } },
  { id: 'smussate', name: 'Porte smussate', desc: 'Le porte che tolgono omini ne tolgono la metà.', icon: 'scales', max: 1, lvl: (L) => { for (const g of L.gates) { if (g.type === 'sub') g.value = Math.max(1, Math.round(g.value / 2)); if (g.toggle?.type === 'sub') g.toggle.value = Math.max(1, Math.round(g.toggle.value / 2)); } } },
  { id: 'campione', name: 'Campione pronto', desc: 'Il campione si carica il 25% prima.', icon: 'medal', max: 3, lvl: (L) => { L.charge = Math.max(8, Math.round((L.charge || 40) * 0.75)); } },
  { id: 'bastione', name: 'Barricata', desc: 'Il cannone recupera 15 punti di resistenza e ne guadagna 10 massimi.', icon: 'wrench', max: 99, now: (run) => { run.lineMax += 10; run.line = Math.min(run.lineMax, run.line + 15); } },
  { id: 'fango', name: 'Fango', desc: 'Meno omini rossi dalla base (−15%).', icon: 'rain', max: 2, lvl: (L) => { L.base.spawners.forEach((s) => { s.rate = Math.round(s.rate * 85) / 100; }); if (L.base.waves) L.base.waves.count = Math.round(L.base.waves.count * 0.85); } },
  { id: 'demolitore', name: 'Demolitore', desc: 'Torri e mura nemiche più fragili (−30%).', icon: 'burst', max: 2, lvl: (L) => { L.base.towers.forEach((t) => { t.hp = Math.max(5, Math.round(t.hp * 0.7)); }); } },
  { id: 'bottino', name: 'Bottino', desc: '+25% monete alla fine della corsa.', icon: 'coin', max: 4 },
];
export const perkById = (id) => PERKS.find((p) => p.id === id);
const UP_MAX = { rate: 10, shot: 6, hp: 8, speed: 8, charge: 8, armor: 6 }; // mirrors the core's UPGRADES max
const UP_OVER = 6; // mirrors meta.js UP_OVER: perk levels past the cap the core still counts
// three different perks, never one at its cap or one that can't do anything with the player's upgrades
export function rollPerks(runSeed, wave, owned = [], playerUp = {}) {
  const r = rng(hashStr(`perk:${runSeed}:${wave}`));
  const cnt = (id) => owned.filter((x) => x === id).length;
  const ups = perkUps(owned, playerUp);
  const pool = PERKS.filter((p) => cnt(p.id) < p.max && (!p.up || Object.keys(p.up).some((k) => (ups[k] || 0) < UP_MAX[k] + UP_OVER)));
  const out = [];
  while (out.length < 3 && pool.length) out.push(pool.splice((r() * pool.length) | 0, 1)[0].id);
  return out;
}
// the player's upgrade levels + every perk's bonus levels
export function perkUps(perks = [], playerUp = {}) {
  const up = { ...playerUp };
  for (const id of perks) for (const [k, v] of Object.entries(perkById(id)?.up || {})) up[k] = (up[k] || 0) + v;
  return up;
}
// the core's loadout for those levels: { up } within each cap, { upBonus } the levels past it
export function splitUps(total = {}) {
  const up = {}, upBonus = {};
  for (const [k, v] of Object.entries(total)) { const m = UP_MAX[k] ?? Infinity; up[k] = Math.min(m, v || 0); if ((v || 0) > m) upBonus[k] = Math.min(UP_OVER, v - m); }
  return { up, upBonus };
}
export const coinMul = (perks = []) => 1 + 0.25 * perks.filter((x) => x === 'bottino').length;
export const ENDLESS_LINE = 40;
// Mutators: from wave 4 a wave may carry one (two from wave 9) twist, rolled from the run seed so a
// replay of the same run sees the same waves. Each changes plain level JSON (or flags the renderer, `fog`).
export const MUTATORS = [
  { id: 'doppie', name: 'Porte doppie', desc: 'Le file di porte con una trappola si ripetono poco più avanti o indietro.',
    lvl: (L) => {
      const rows = new Map(); for (const g of L.gates) (rows.get(g.y) || rows.set(g.y, []).get(g.y)).push(g);
      let n = 0;
      for (const [y, row] of [...rows]) {
        if (n >= 2 || !row.some((g) => g.type === 'sub' || g.type === 'div') || L.gates.length + row.length > 32) continue;
        // the whole row again, on a line with no obstacle and no other gates near it
        for (const ny of [y + 3.4, y - 3.4]) {
          if (ny < 8 || ny > L.len - 10 || L.gates.some((g) => Math.abs(g.y - ny) < 2.8) || L.obstacles.some((o) => Math.abs(o.y - ny) < (o.type === 'jump' ? 1.4 : 3))) continue;
          for (const g of row) L.gates.push({ ...g, y: ny, ...(g.move ? { move: { ...g.move } } : {}), ...(g.toggle ? { toggle: { ...g.toggle } } : {}) });
          n++; break;
        }
      }
    } },
  { id: 'rossiveloci', name: 'Rossi veloci', desc: 'Gli omini rossi corrono più in fretta, ma arrivano un po’ più radi.',
    lvl: (L) => { L.redSpeed = Math.round((L.redSpeed || 6) * 1.3 * 10) / 10; L.base.spawners.forEach((s) => { s.rate = Math.round(s.rate * 85) / 100; }); } },
  { id: 'nebbia', name: 'Nebbia', desc: 'Una nebbia fitta nasconde la fine della corsia.', lvl: (L) => { L.fog = true; } },
  { id: 'corazzati', name: 'Rossi corazzati', desc: 'Gli omini rossi reggono di più (+50%), ma ne escono meno.',
    lvl: (L) => { L.redHp = Math.round((L.redHp || 1) * 1.5 * 10) / 10; L.base.spawners.forEach((s) => { s.rate = Math.round(s.rate * 80) / 100; }); } },
  { id: 'torrifuriose', name: 'Torri furiose', desc: 'Le torri sparano più spesso ma sono più fragili.',
    lvl: (L) => { L.base.towers.forEach((t) => { t.rate = Math.round(t.rate * 140) / 100; t.hp = Math.max(5, Math.round(t.hp * 0.7)); }); } },
];
export const mutatorById = (id) => MUTATORS.find((m) => m.id === id);
// ids of the mutators on a given wave (deterministic)
export function waveMutators(seed, wave) {
  if (wave < 4) return [];
  const r = rng(hashStr(`mut:${seed}:${wave}`)), pool = MUTATORS.slice(), out = [];
  if (r() < 0.55) out.push(pool.splice((r() * pool.length) | 0, 1)[0].id);
  if (wave >= 9 && r() < 0.5) out.push(pool.splice((r() * pool.length) | 0, 1)[0].id);
  return out;
}
export function newRun(seed = (Math.random() * 1e9) | 0, playerUp = {}) { return { seed, lo: endlessLoadout(playerUp), wave: 1, perks: [], line: ENDLESS_LINE, lineMax: ENDLESS_LINE, figures: 0, maxCrowd: 0, kills: 0, startedAt: Date.now(), cleared: 0 }; }
export const waveDifficulty = (w) => 0.12 + (w - 1) * 0.08;
// level for the run's current wave: fresh seed (gates reshuffle), stronger base, perks baked in
const _waves = new Map();
// the raw generated wave (memoised: the screen builds the next one while the perk cards are shown)
// Waves are tuned for half of the player's own upgrade levels: upgrades still help, but a maxed
// cannon doesn't turn the run into a stroll. The run fixes that loadout when it starts.
export const endlessLoadout = (up = {}) => ({ up: Object.fromEntries(Object.entries(up).map(([k, v]) => [k, Math.floor((v || 0) / 2)])) });
export function prepareWave(seed, wave, lo = {}) {
  const k = `${seed}:${wave}:${JSON.stringify(lo.up || {})}`;
  if (!_waves.has(k)) { if (_waves.size > 6) _waves.clear(); _waves.set(k, JSON.stringify(generateLevel(hashStr(`orda-endless:${seed}:${wave}`), waveDifficulty(wave), { endless: true, lo }))); }
  return JSON.parse(_waves.get(k));
}
export function endlessWave(run) {
  const d = waveDifficulty(run.wave);
  const L = prepareWave(run.seed, run.wave, run.lo || {});
  // past the generator's ceiling the base keeps growing
  const grow = 1 + Math.max(0, d - 1) * 0.8 + (run.wave - 1) * 0.04;
  L.base.hp = Math.round((L.base.hp * grow) / 10) * 10;
  L.id = `endless-${run.seed}-${run.wave}`; L.name = `Ondata ${run.wave}`; L.wave = run.wave;
  L.endless = true; L.time = 900; // no real clock: the base's spawns ramp up over time instead
  L.base.ramp = 0.25 + Math.min(0.4, (run.wave - 1) * 0.02);
  // the line is kept in level units: the Sim multiplies both by the armour upgrade (see endlessLine)
  L.cannon = { hp: Math.max(1, Math.round(run.line)), max: run.lineMax };
  if (run.wave % 5 === 0) { L.base.boss = true; L.base.name = `Cittadella ${run.wave / 5}`; }
  for (const id of run.perks) perkById(id)?.lvl?.(L);
  L.mutators = waveMutators(run.seed, run.wave);
  for (const id of L.mutators) mutatorById(id)?.lvl(L);
  L.perks = run.perks.slice();
  return L;
}
// the cannon's resistance after a wave, back in level units (the Sim's hp includes the armour bonus)
export function endlessLine(run, cannonHp, cannonMax) {
  if (!(cannonMax > 0)) return run.line;
  if (!(cannonHp > 0)) return 0;
  return Math.max(1, Math.min(run.lineMax, Math.round((run.lineMax * cannonHp) / cannonMax)));
}
export const runScore = (run) => run.cleared * 1000 + run.figures;

export function recordEndless(s, run) {
  const score = runScore(run);
  s.bestWave = Math.max(s.bestWave, run.cleared);
  s.bestPerks = Math.max(s.bestPerks, run.perks.length);
  const at = Date.now();
  s.endless.push({ score, waves: run.cleared, figures: run.figures, maxCrowd: run.maxCrowd, perks: run.perks.length, date: dayKey(), at });
  s.endless.sort((a, b) => b.score - a.score);
  s.endless = s.endless.slice(0, 10);
  const rank = s.endless.findIndex((e) => e.at === at) + 1;
  const coins = Math.round((run.cleared * 15 + Math.sqrt(run.figures) * 0.5) * coinMul(run.perks));
  return { score, rank, coins };
}
