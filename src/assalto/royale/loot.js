// Assalto Baso — Ultimo in Piedi: floor loot. Pure JS, deterministic, no DOM.
// The map's loot spots (map.loot: {x, y, z, w}) get 1-3 items each from a PRNG of their own seeded by the match
// seed (the same island gives the same loot on the host and on every guest, whatever else used S.rng).
// Items: { id, k, x, y, z, ... } with k:
//   'g' gun { w: weapon id, r: rarity 0..3, mag }      'a' ammo { c: class, n }      'c' armour { v: 50 | 75 | 100 }
//   'm' medkit                                       'f' frag grenades { n }        's' smoke { n }
// Ammo is a pool per class (p.brA); the guns' reserve mirrors it (the mode syncs it around each tick).
// Guns go in the three weapon slots (E to take, swapping drops the held one); the rest is picked up by walking
// over it. Eliminated players drop everything. A 16 m bucket grid answers "what is near".
import { WEAPONS, rng, hashStr } from '../meta.js';
import { gun } from '../sim.js';

export const RARITY = [
  { name: 'Comune', c: '#c9ced6' }, { name: 'Rara', c: '#4aa3ff' }, { name: 'Epica', c: '#b36bff' }, { name: 'Leggendaria', c: '#ffc23a' },
];
export const AMMO = {
  leggere: { name: 'Munizioni leggere', short: 'Leggere', max: 180, pack: 30, c: '#f2d36b' },
  medie: { name: 'Munizioni medie', short: 'Medie', max: 150, pack: 30, c: '#8fd16a' },
  cartucce: { name: 'Cartucce', short: 'Cartucce', max: 40, pack: 8, c: '#ff8a5b' },
  precisione: { name: 'Colpi di precisione', short: 'Precisione', max: 30, pack: 6, c: '#6fd3ff' },
};
export const AMMO_IDS = Object.keys(AMMO);
export const AMMO_OF = { vespa: 'leggere', zanzara: 'leggere', grifone: 'medie', tuono: 'cartucce', airone: 'precisione' };
export const ARMOUR_NAME = { 25: 'Corazza leggera', 50: 'Corazza leggera', 75: 'Corazza media', 100: 'Corazza pesante' };
export const MED = { heal: 50, time: 3, max: 5 };
export const NADE_MAX = { frag: 4, smoke: 3 };
// The tables are data: other packs extend the battle royale at import time (same on every machine, so the loot
// stays deterministic): registerLootGun('katana', 1.2, null) adds a weapon to the floor guns (ammo class or null
// for melee); LOOT_SPAWNERS.push((R, spot, L) => ...) lets a pack place its own things at loot spots (vehicles,
// gadgets, creature nests): call L.add({ k: '<kind>', x, y, z, ... }) and handle the kind in its own pickup / view.
export const GUN_POOL = [['vespa', 3], ['zanzara', 3], ['tuono', 2.4], ['grifone', 2.6], ['airone', 1]];
export const KIND_POOL = [['g', 0.34], ['a', 0.27], ['c', 0.1], ['m', 0.14], ['f', 0.1], ['s', 0.05]];
export const LOOT_SPAWNERS = [];
export function registerLootGun(id, weight, ammo) { if (!GUN_POOL.some((g) => g[0] === id)) GUN_POOL.push([id, weight]); if (ammo) AMMO_OF[id] = ammo; }
const CELL = 16;
const pick = (R, list) => { let s = 0; for (const [, w] of list) s += w; let u = R() * s; for (const [k, w] of list) { u -= w; if (u <= 0) return k; } return list[list.length - 1][0]; };
const r2 = (v) => Math.round(v * 100) / 100;

export function rarityRoll(R, w = 1) {
  const u = R();
  return u < 0.03 * w ? 3 : u < 0.12 * w ? 2 : u < 0.38 * w ? 1 : 0;
}
export const magOf = (w, r) => WEAPONS[w].mag + (r >= 2 ? Math.round(WEAPONS[w].mag * 0.25) : 0);
export function itemName(it) {
  switch (it.k) {
    case 'g': return `${WEAPONS[it.w]?.name || it.w}${it.r ? ` · ${RARITY[it.r].name}` : ''}`;
    case 'a': return `${AMMO[it.c]?.short || ''} ×${it.n}`;
    case 'c': return ARMOUR_NAME[it.v] || 'Corazza';
    case 'm': return 'Kit medico';
    case 'f': return `Granata${it.n > 1 ? ` ×${it.n}` : ''}`;
    case 's': return 'Fumogeno';
  }
  return '';
}
export function itemColor(it) {
  switch (it.k) {
    case 'g': return RARITY[it.r || 0].c;
    case 'a': return AMMO[it.c]?.c || '#fff';
    case 'c': return it.v >= 100 ? RARITY[2].c : it.v >= 75 ? RARITY[1].c : RARITY[0].c;
    case 'm': return '#ff6b7d';
    case 'f': return '#ffd25a';
    case 's': return '#cfd8e3';
  }
  return '#fff';
}

// ───────── the loot table of a match
export class Loot {
  constructor(map, seed) {
    this.it = []; this.grid = new Map(); this.rev = 0; this.W = map.W; this.D = map.D;
    const R = rng(hashStr(`loot:${seed >>> 0}`));
    for (const s of map.loot || []) {
      const w = s.w || 1, n = 1 + (R() < 0.32 * w ? 1 : 0) + (R() < 0.1 * w ? 1 : 0);
      for (let j = 0; j < n; j++) {
        const a = R() * Math.PI * 2, d = j ? 0.35 + R() * 0.35 : R() * 0.25;
        const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
        const k = pick(R, KIND_POOL);
        if (k === 'g') {
          const w2 = pick(R, GUN_POOL), r = rarityRoll(R, w);
          this.add({ k, x, y: s.y, z, w: w2, r, mag: magOf(w2, r) });
          if (R() < 0.7) { const c = AMMO_OF[w2]; this.add({ k: 'a', x: x + 0.3, y: s.y, z: z - 0.25, c, n: AMMO[c].pack }); }
        } else if (k === 'a') { const c = pick(R, [['leggere', 3], ['medie', 2.5], ['cartucce', 1.5], ['precisione', 0.8]]); this.add({ k, x, y: s.y, z, c, n: AMMO[c].pack }); }
        else if (k === 'c') this.add({ k, x, y: s.y, z, v: [50, 50, 75, 75, 100][Math.min(4, Math.floor(R() * 4 * Math.min(1.25, w)))] });
        else if (k === 'f') this.add({ k, x, y: s.y, z, n: R() < 0.3 ? 2 : 1 });
        else this.add({ k, x, y: s.y, z, n: 1 });
      }
      for (const f of LOOT_SPAWNERS) f(R, s, this);
    }
    this.n0 = this.it.length;      // the generated items (ids 0..n0-1); drops come after
  }
  key(x, z) { const cx = Math.max(0, Math.min(255, Math.floor(x / CELL))), cz = Math.max(0, Math.min(255, Math.floor(z / CELL))); return cx * 256 + cz; }
  add(o) {
    const it = { id: this.it.length, ...o };
    it.x = r2(it.x); it.y = r2(it.y); it.z = r2(it.z);
    this.it.push(it); this.put(it); this.rev++;
    return it;
  }
  put(it) { const k = this.key(it.x, it.z); let b = this.grid.get(k); if (!b) this.grid.set(k, b = []); b.push(it.id); }
  remove(id) {
    const it = this.it[id]; if (!it) return null;
    this.it[id] = null; this.rev++;
    const b = this.grid.get(this.key(it.x, it.z)); if (b) { const j = b.indexOf(id); if (j >= 0) b.splice(j, 1); }
    return it;
  }
  // every live item within r of (x, z): fn(it, d2) (return true to stop)
  near(x, z, r, fn) {
    const c0 = Math.max(0, Math.floor((x - r) / CELL)), c1 = Math.min(255, Math.floor((x + r) / CELL));
    const d0 = Math.max(0, Math.floor((z - r) / CELL)), d1 = Math.min(255, Math.floor((z + r) / CELL)), r2_ = r * r;
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
      const b = this.grid.get(cx * 256 + cz); if (!b) continue;
      for (let j = 0; j < b.length; j++) { const it = this.it[b[j]]; const dx = it.x - x, dz = it.z - z, d2 = dx * dx + dz * dz; if (d2 <= r2_ && fn(it, d2)) return; }
    }
  }
  count() { let n = 0; for (const it of this.it) if (it) n++; return n; }
  // a short fingerprint (tests: two matches with the same seed have the same loot)
  sig() { let h = 2166136261; for (const it of this.it) { if (!it) continue; const s = `${it.k}${it.w || it.c || it.v || ''}${it.r || 0}${it.x}${it.z}`; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } } return h >>> 0; }
  // network: the generated items taken (a bitmask in base 36 chunks) and the live dropped items
  takenMask() {
    const out = []; let w = 0, n = 0;
    for (let i = 0; i < this.n0; i++) { if (!this.it[i]) w |= 1 << n; if (++n === 30) { out.push(w.toString(36)); w = 0; n = 0; } }
    if (n) out.push(w.toString(36));
    return out.join('.');
  }
  applyMask(s) {
    const parts = String(s || '').split('.');
    let changed = false;
    for (let c = 0; c < parts.length; c++) {
      const w = parseInt(parts[c], 36) || 0;
      for (let n = 0; n < 30; n++) { const i = c * 30 + n; if (i >= this.n0) break; if (w & (1 << n) && this.it[i]) { this.remove(i); changed = true; } }
    }
    return changed;
  }
  packDrop(it) { return [it.id, it.k, it.x, it.y, it.z, it.k === 'g' ? it.w : it.k === 'a' ? it.c : it.v ?? it.n ?? 0, it.k === 'g' ? it.r : it.n ?? 0, it.mag ?? 0]; }
  // the guest: dropped items near it as the host sent them (others it keeps until a later snapshot covers them)
  applyDrops(list, cx, cz, R) {
    const seen = new Set();
    for (const a of list || []) {
      if (!Array.isArray(a)) continue;
      const [id, k, x, y, z, u, v, mag] = a; seen.add(id);
      if (this.it[id]) continue;
      while (this.it.length < id) this.it.push(null);
      const it = { id, k, x, y, z };
      if (k === 'g') Object.assign(it, { w: u, r: v, mag }); else if (k === 'a') Object.assign(it, { c: u, n: v }); else if (k === 'c') it.v = u; else it.n = v || u || 1;
      this.it[id] = it; this.put(it); this.rev++;
    }
    // dropped items inside the covered circle that the host no longer lists were taken
    for (let i = this.n0; i < this.it.length; i++) { const it = this.it[i]; if (it && !seen.has(i) && Math.hypot(it.x - cx, it.z - cz) < R - 2) this.remove(i); }
  }
}

// ───────── a player and the loot
export const blankAmmo = () => ({ leggere: 0, medie: 0, cartucce: 0, precisione: 0 });
// the nearest gun within reach of E
export function gunNear(L, p, r = 2.1) {
  let best = null, bd = r * r;
  L.near(p.x, p.z, r, (it, d2) => { if (it.k === 'g' && d2 < bd && Math.abs(it.y - p.y) < 1.3) { bd = d2; best = it; } });
  return best;
}
// does the player want this item (auto pickup and the bots)
export function wants(p, it) {
  switch (it.k) {
    case 'a': return (p.brA[it.c] || 0) < AMMO[it.c].max;
    case 'c': return it.v > p.armour + 8;
    case 'm': return (p.brMed || 0) < MED.max;
    case 'f': return p.frags < NADE_MAX.frag;
    case 's': return p.smokes < NADE_MAX.smoke;
    case 'g': return true;
  }
  return false;
}
// take a gun into a free slot (or swap it with the held one, dropping that)
export function takeGun(S, L, p, it, slot = -1) {
  if (!L.remove(it.id)) return false;
  let s = p.guns.findIndex((g, k) => k <= 2 && !g);
  if (s < 0) {
    s = slot >= 0 ? slot : p.cur <= 2 ? p.cur : 0;
    const old = p.guns[s];
    if (old) dropGun(S, L, p, old);
  }
  const g = gun(it.w, { r: it.r || 0 }); g.mag = it.mag ?? magOf(it.w, it.r || 0); g.res = p.brA[AMMO_OF[it.w]] || 0; g._r0 = g.res;
  p.guns[s] = g;
  S.select(p, s);
  S.ev.push({ k: 'br', t: 'take', p: p.i, w: it.w, r: it.r || 0 });
  return true;
}
function dropGun(S, L, p, g) { L.add({ k: 'g', x: p.x + Math.sin(p.yaw) * 0.6, y: p.y + 0.02, z: p.z + Math.cos(p.yaw) * 0.6, w: g.id, r: g.r || 0, mag: g.mag }); }
// walk-over pickups (ammo, armour, medkits, grenades)
export function autoPick(S, L, p) {
  let got = null;
  L.near(p.x, p.z, 1.5, (it) => {
    if (it.k === 'g' || Math.abs(it.y - p.y) > 1.3 || !wants(p, it)) return false;
    L.remove(it.id);
    switch (it.k) {
      case 'a': p.brA[it.c] = Math.min(AMMO[it.c].max, (p.brA[it.c] || 0) + it.n); break;
      case 'c': if (p.armour >= 25) L.add({ k: 'c', x: p.x + 0.4, y: p.y + 0.02, z: p.z, v: Math.min(100, Math.round(p.armour / 25) * 25) }); p.armour = it.v; break;
      case 'm': p.brMed = (p.brMed || 0) + 1; break;
      case 'f': p.frags = Math.min(NADE_MAX.frag, p.frags + (it.n || 1)); break;
      case 's': p.smokes = Math.min(NADE_MAX.smoke, p.smokes + (it.n || 1)); break;
    }
    got = it;
    return true;
  });
  if (got) S.ev.push({ k: 'br', t: 'pick', p: p.i, it: got.k });
  return got;
}
// everything an eliminated player carried, in a ring on the floor
export function dropAll(S, L, p) {
  const list = [];
  for (let k = 0; k <= 2; k++) { const g = p.guns[k]; if (g) list.push({ k: 'g', w: g.id, r: g.r || 0, mag: g.mag }); }
  for (const c of Object.keys(AMMO)) { let n = p.brA?.[c] || 0; while (n > 0) { const m = Math.min(n, AMMO[c].pack * 2); list.push({ k: 'a', c, n: m }); n -= m; } }
  if (p.armour >= 25) list.push({ k: 'c', v: Math.min(100, Math.round(p.armour / 25) * 25) });
  for (let j = 0; j < (p.brMed || 0); j++) list.push({ k: 'm', n: 1 });
  if (p.frags) list.push({ k: 'f', n: p.frags });
  if (p.smokes) list.push({ k: 's', n: p.smokes });
  const W = S.world, y0 = p.y;
  list.forEach((o, j) => {
    const a = j * 2.39996, d = 0.5 + 0.22 * j;
    let x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
    // keep the item on the player's floor (not inside a wall)
    if (W.overlaps(x - 0.15, y0 + 0.05, z - 0.15, x + 0.15, y0 + 0.6, z + 0.15, 1) >= 0) { x = p.x; z = p.z; }
    const y = Math.max(W.boxTop(x, z, y0 + 0.5, 0.05, 1), y0 - 3);
    L.add({ ...o, x, y: y + 0.02, z });
  });
  p.guns = [null, null, null]; p.brA = blankAmmo(); p.brMed = 0; p.frags = 0; p.smokes = 0; p.armour = 0;
  return list.length;
}
