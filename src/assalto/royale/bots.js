// Assalto Baso — Ultimo in Piedi: what the bots do. They pick a drop spot (the hot places more often, duo
// partners together), glide to it, loot until they are equipped (a gun, ammo for it, armour, a medkit or two),
// heal when hurt and nobody is shooting, move into the next circle in time, and otherwise roam inside the safe
// circle towards where the last fight was. The fighting itself is the base bot (bots.js): perception, aim,
// bursts, strafing. Deterministic: S.rng only.
import { WEAPONS } from '../meta.js';
import { uNear } from './flight.js';
import { AMMO, AMMO_OF, MED, wants } from './loot.js';

// the nearest open ground (nothing built over it) round (x, z)
function outdoors(S, x, z) {
  const W = S.world, open = (a, b) => W.boxTop(a, b, 400, 0.6, 1) - W.ground(a, b) < 0.4;
  if (open(x, z)) return [x, z];
  for (let r = 3; r <= 15; r += 3) for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (open(px, pz)) return [px, pz]; }
  return null;
}
// the drop: a target near a place (weighted by how busy it is) or a random loot spot, reachable from the line
export function chooseDrop(S, p) {
  const B = S.br, M = S.map, P = B.plane;
  const mate = !S.ffa ? S.players.find((q) => q !== p && q.team === p.team && q.i < p.i) : null;
  if (mate && mate.brT) { p.brT = [mate.brT[0] + (S.rng() - 0.5) * 10, mate.brT[1] + (S.rng() - 0.5) * 10]; p.brDropU = mate.brDropU; p.brMate = mate.i; return; }
  for (let k = 0; k < 20; k++) {
    let x, z;
    if (S.rng() < 0.62) {
      let s = 0; for (const q of M.places) s += q.hot || 1;
      let u = S.rng() * s, pl = M.places[0];
      for (const q of M.places) { u -= q.hot || 1; if (u <= 0) { pl = q; break; } }
      const a = S.rng() * Math.PI * 2, d = Math.sqrt(S.rng()) * pl.r * 0.8;
      x = pl.x + Math.cos(a) * d; z = pl.z + Math.sin(a) * d;
    } else { const l = M.loot[Math.floor(S.rng() * M.loot.length)]; x = l.x; z = l.z; }
    // land outdoors, near the spot (a roof can be a dead end)
    const o = outdoors(S, x, z); if (!o) continue;
    [x, z] = o;
    if (S.world.ground(x, z) < 0.5) continue;
    const u = uNear(P, x, z), lx = P.ax + (P.bx - P.ax) * u, lz = P.az + (P.bz - P.az) * u;
    if (Math.hypot(lx - x, lz - z) > 190) continue;
    p.brT = [x, z]; p.brDropU = Math.max(0.03, u - 0.01 - S.rng() * 0.02);
    return;
  }
  // nothing found: the middle of the line
  p.brT = [M.W / 2, M.D / 2]; p.brDropU = uNear(P, M.W / 2, M.D / 2);
}

const ammoFor = (p) => { let best = 0; for (const g of p.guns) if (g) best = Math.max(best, (p.brA[AMMO_OF[g.id]] || 0) + g.mag); return best; };
const gunScore = (w, r) => (w === 'vespa' ? 1 : w === 'airone' ? 2.2 : 3) + r * 0.6;
// is this item worth a walk for the bot
function worth(p, it) {
  if (it.k === 'g') {
    const n = p.guns.filter(Boolean).length;
    if (n < 2) return !p.guns.some((g) => g && g.id === it.w) ? 3 : 0.5;
    const worst = Math.min(...p.guns.map((g) => (g ? gunScore(g.id, g.r || 0) : 0)));
    return gunScore(it.w, it.r || 0) > worst + 0.9 && n >= 3 ? 1 : n < 3 && !p.guns.some((g) => g && g.id === it.w) ? 1.2 : 0;
  }
  if (!wants(p, it)) return 0;
  if (it.k === 'a') return p.guns.some((g) => g && AMMO_OF[g.id] === it.c) ? ((p.brA[it.c] || 0) < AMMO[it.c].max * 0.5 ? 2 : 0.6) : 0;
  if (it.k === 'c') return 2;
  if (it.k === 'm') return (p.brMed || 0) < 2 ? 1.6 : 0.4;
  return 0.7;
}
// the bot's next item: the best value per metre within reach (re-chosen now and then)
function lootTarget(S, p, brain) {
  const B = S.br, L = B.loot, mem = brain.br || (brain.br = { id: -1, t: 0, skip: new Set(), since: 0 });
  const cur = mem.id >= 0 ? L.it[mem.id] : null;
  if (cur && S.t - mem.since > 14) { mem.skip.add(cur.id); mem.id = -1; }
  else if (cur && S.t < mem.t) return cur;
  mem.t = S.t + 1.2 + S.rng() * 0.6;
  const equipped = p.guns.filter(Boolean).length >= 2 && ammoFor(p) > 60 && p.armour >= 50 && (p.brMed || 0) >= 1;
  const R = equipped ? 14 : 55;
  let best = null, bs = 0;
  L.near(p.x, p.z, R, (it, d2) => {
    if (mem.skip.has(it.id) || Math.abs(it.y - p.y) > 9) return false;
    const v = worth(p, it); if (v <= 0) return false;
    const s = v / (6 + Math.sqrt(d2));
    if (s > bs) { bs = s; best = it; }
    return false;
  });
  if (best && best.id !== mem.id) { mem.id = best.id; mem.since = S.t; }
  if (!best) mem.id = -1;
  return best;
}
// a point inside the circle (the next one when it is announced), on land, towards (x, z)
function safePoint(S, x, z, cx, cz, r) {
  const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz) || 1;
  const k = Math.min(d, r * 0.55);
  let tx = cx + dx / d * k, tz = cz + dz / d * k;
  if (S.world.ground(tx, tz) < 0.3) { tx = cx; tz = cz; }
  return [tx, tz];
}

export function botGoal(S, p, brain) {
  const B = S.br; if (!B || p.brPh < 3 || S.state !== 'live') return null;
  const Z = B.zone, W = S.world, k = B.k;
  const dc = Math.hypot(p.x - Z.x, p.z - Z.z), dn = Math.hypot(p.x - Z.nx, p.z - Z.nz);
  // 1. the zone: outside now, or the next circle and the walk would take longer than what is left
  const walk = 4.6;
  const left = Z.st === 'wait' ? (Z.t + 4) / k : Z.st === 'shrink' ? 0 : 1e9;
  const m = brain.br || (brain.br = { id: -1, t: 0, skip: new Set(), since: 0 });
  if (dc > Z.r - 3 || (Z.st !== 'idle' && dn > Z.nr - 2 && (dn - Z.nr) / walk + 15 > left)) {
    // one target per phase (a goal that moves every tick would make the bot plan a new path every tick)
    const key = `${Z.ph}:${Z.st === 'end' ? 1 : 0}`;
    if (m.zk !== key) { m.zk = key; m.zt = Z.st === 'end' ? [Z.x, Z.z] : safePoint(S, p.x, p.z, Z.nx, Z.nz, Z.nr); }
    const [tx, tz] = m.zt;
    return { x: tx, y: W.ground(tx, tz), z: tz, r: Math.max(3, Math.min(12, Z.nr * 0.3)) };
  }
  // 2. heal when hurt and calm
  if (p.hp < 62 && (p.brMed || 0) > 0 && S.t - p.lastHitT > 2.5 && S.t - brain.seenAt > 2) return { x: p.x, y: p.y, z: p.z, r: 50, use: true };
  // 3. loot
  const it = lootTarget(S, p, brain);
  if (it) {
    const d = Math.hypot(it.x - p.x, it.z - p.z);
    p.brWant = it.k === 'g' ? it.id : -1;
    return { x: it.x, y: it.y, z: it.z, r: it.k === 'g' ? 1.0 : 0.5, use: it.k === 'g' && d < 1.6 && Math.abs(it.y - p.y) < 1.2, walk: d < 3 };
  }
  // 4. stay near the duo partner
  const mate = !S.ffa ? S.players.find((q) => q !== p && q.team === p.team && q.alive && q.brPh === 3) : null;
  if (mate && Math.hypot(mate.x - p.x, mate.z - p.z) > 25) { const x = Math.round(mate.x / 8) * 8, z = Math.round(mate.z / 8) * 8; return { x, y: W.ground(x, z), z, r: 9 }; }
  // 5. hunt / roam inside the safe circle
  if (brain.last && S.t - brain.seenAt < 6 && Math.hypot(brain.last.x - Z.nx, brain.last.z - Z.nz) < Z.nr) { const L = brain.last; return { x: Math.round(L.x / 3) * 3, y: L.y, z: Math.round(L.z / 3) * 3, r: 3 }; }
  if (!m.roam || Math.hypot(m.roam[0] - p.x, m.roam[1] - p.z) < 4 || S.t > m.roamT || Math.hypot(m.roam[0] - Z.nx, m.roam[1] - Z.nz) > Z.nr) {
    // towards a random other player half of the time (keeps the match moving), else a random spot in the circle
    const en = S.players.filter((q) => q.alive && q.brPh === 3 && q.team !== p.team && Math.hypot(q.x - Z.nx, q.z - Z.nz) < Z.nr);
    let tx, tz;
    if (en.length && S.rng() < 0.5) { const q = en[Math.floor(S.rng() * en.length)]; tx = q.x + (S.rng() - 0.5) * 20; tz = q.z + (S.rng() - 0.5) * 20; }
    else { const a = S.rng() * Math.PI * 2, d = Math.sqrt(S.rng()) * Math.max(4, Math.min(Z.nr * 0.8, 120)); tx = Z.nx + Math.cos(a) * d; tz = Z.nz + Math.sin(a) * d; }
    if (W.ground(tx, tz) < 0.3) { tx = Z.nx; tz = Z.nz; }
    m.roam = [tx, tz]; m.roamT = S.t + 25;
  }
  return { x: m.roam[0], y: W.ground(m.roam[0], m.roam[1]), z: m.roam[1], r: 4 };
}
// the slot a bot gives up for a better gun (the worst one)
export function worstSlot(p) { let s = 0, bs = 1e9; for (let k = 0; k <= 2; k++) { const g = p.guns[k]; const v = g ? gunScore(g.id, g.r || 0) : -1; if (v < bs) { bs = v; s = k; } } return s; }
// the bots fight players who are on foot or under a parachute
export const botEnemies = (S, p) => S.players.filter((q) => q !== p && q.alive && q.brPh >= 2 && (S.ffa || q.team !== p.team));
// weapon housekeeping the base bot does not know: the third slot, the best gun with ammo
export function botArm(S, p) {
  if (p.brain?.tgt == null && p.cur <= 2 && p.guns[p.cur]) return;
  const ok = (k) => { const g = p.guns[k]; return g && (g.mag > 0 || g.res > 0); };
  const cur = p.guns[p.cur <= 2 ? p.cur : -1];
  if (cur && (cur.mag > 0 || cur.res > 0)) return;
  let best = -1, bs = -1;
  for (let k = 0; k <= 2; k++) if (ok(k)) { const g = p.guns[k], s = gunScore(g.id, g.r || 0) + (WEAPONS[g.id].melee ? -9 : 0); if (s > bs) { bs = s; best = k; } }
  if (best >= 0 && best !== p.cur && p.switchT <= 0) S.select(p, best);
}
export { MED };
