// Raffica — the wave composer: a budget per wave spent on groups of Guasti drawn from the mission's pool.
// Pure and seeded: waveSpec(arena, n, seed, players, opts) always returns the same waves, so a campaign
// mission is "scripted" by its seed and survival / daily runs are the same for everybody.
import { Rng, hashStr, ELITE_MODS, ENEMY_IDS } from './meta.js';
import { ARENAS } from './levels.js';

export const COST = { rotella: 1, botto: 1.3, sputa: 2.2, saldatore: 2.6, scudato: 3, ariete: 3.4, cecchino: 3.6, nido: 6 };
const WEIGHT = { rotella: 5, botto: 2.2, sputa: 2.6, saldatore: 1, scudato: 1.6, ariete: 1.5, cecchino: 1.1, nido: 0.8 };
// group sizes (a burst from one gate)
const GROUP = { rotella: [4, 8], botto: [2, 5], sputa: [2, 3], saldatore: [1, 2], scudato: [2, 3], ariete: [1, 2], cecchino: [1, 2], nido: [1, 1] };

// opts: { pool, lvl, diff: { count }, twist, survival }
export function waveSpec(arena, n, seed, players = 1, o = {}) {
  const A = ARENAS[arena] || ARENAS.serra;
  const r = new Rng(hashStr(`${arena}:${n}:${seed}`));
  const lvl = o.lvl ?? Math.min(14, Math.floor(n / 2));
  const survival = !!o.survival;
  let pool = (o.pool || ENEMY_IDS).slice();
  // survival opens the roster gradually
  if (survival) pool = ENEMY_IDS.slice(0, Math.min(ENEMY_IDS.length, 2 + Math.floor(n / 2)));
  // the first two waves of a mission are a warm-up on the cheap types (mission 1: only the first, so wave 2 already has an Ariete)
  if (n < (o.warm ?? 2)) pool = pool.filter((t) => COST[t] <= 2.2);
  if (!pool.length) pool = ['rotella'];
  const coop = 1 + 0.6 * (players - 1);
  const twistK = o.twist === 'sciame' ? 2 : 1;
  let budget = (10 + n * 3 + lvl * 2 + (survival ? n * n * 0.12 : 0)) * coop * (o.diff?.count ?? 1) * twistK;
  const groups = [];
  let t = 0.4, nests = 0;
  const gates = A.gates.length;
  while (budget > 0.9 && groups.length < 40) {
    // weighted pick among affordable types
    let tot = 0; for (const k of pool) if (COST[k] <= budget + 0.5 && !(k === 'nido' && nests >= 2)) tot += WEIGHT[k];
    if (tot <= 0) break;
    let x = r.next() * tot, type = pool[0];
    for (const k of pool) { if (COST[k] > budget + 0.5 || (k === 'nido' && nests >= 2)) continue; x -= WEIGHT[k]; if (x <= 0) { type = k; break; } }
    if (type === 'nido') nests++;
    const [a, b] = GROUP[type];
    let count = Math.max(1, Math.min(Math.floor(budget / COST[type]), r.int(a, b) + Math.floor(lvl / 5)));
    budget -= count * COST[type];
    groups.push({ type, count, gate: r.int(0, gates - 1), delay: t, elite: false, mod: null });
    t += 1.7 + r.next() * 1.9 - Math.min(0.9, lvl * 0.06);
  }
  // every fifth wave (and every wave on the elite twist) one big elite
  const elite = (n % 5 === 4) || o.twist === 'elite';
  if (elite) {
    const cands = pool.filter((k) => k !== 'nido' && k !== 'botto');
    const type = cands.length ? r.pick(cands) : 'rotella';
    const mods = Object.keys(ELITE_MODS);
    groups.push({ type, count: 1, gate: r.int(0, gates - 1), delay: t + 0.5, elite: true, mod: r.pick(mods) });
  }
  return { n, groups, elite, dur: t };
}
