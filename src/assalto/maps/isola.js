// Assalto Baso — "Isola": the first large terrain map (1024 × 1024 m, heightfield every 4 m), an original island
// in a shallow-then-deep sea. Biomes: beaches all round, the fields of Campi Lunghi with farms (west), the town of
// Borgo Cardo on a flat terrace with a street grid, houses of one or two floors with stairs and a piazza (south
// middle), the rolling hills of Colle del Vento with rocks, a bunker and a radio mast (north-east), the pine wood of
// Bosco Fitto with cabins (north-west). Hooks for later packages (vehicles, other modes), already flattened and
// described in map.hooks: the old airfield (a flat runway strip with a hangar and a tower), the harbour (a quay
// and a pier into the sea, dock points for boats), the sea (water level, deep water past the shelf) and the
// south-east "Macchia Scura" reserved for a jungle / volcano area.
// Pure data (no three.js): import this module once to register it (registerMap('isola', …)). The view draws the
// props (trees, rocks, bushes) instanced with LOD through map.view (isola-view.js); bots use the terrain nav
// (nav-terrain.js) through map.navBuild. Everything is deterministic (fixed seed): the sim, the tests, a host and
// its guests build the same island.
//   map.loot    [{ x, y, z, w }]      floor loot spots (w = weight: 1 normal, 2 better, in town / bunker / hangar)
//   map.places  [{ id, name, x, z, r, hot }]   named places (drops, labels on the big map)
//   map.props   [{ k: 'pine'|'oak'|'palm'|'bush'|'rock', x, y, z, s, r }]   decoration (collision boxes are separate)
//   map.hooks   { sea, airfield, harbour, jungle }
//   map.biomeAt(x, z) -> 'sea'|'beach'|'meadow'|'fields'|'town'|'forest'|'hills'|'airfield'|'harbour'|'jungle'
import { makeTerrain, registerMap } from '../maps.js';
import { terrainNav } from '../nav-terrain.js';
import { poiLayout, POI_MATS } from './isola-poi.js';

export const ISOLA = { W: 1024, D: 1024, RES: 4, N: 257, CX: 512, CZ: 512, WATER: 0 };
const { W, D, RES, N, CX, CZ } = ISOLA;

// ───────── deterministic noise
function h2(ix, iz, s) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vn(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz, s), b = h2(ix + 1, iz, s), c = h2(ix, iz + 1, s), d = h2(ix + 1, iz + 1, s);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
export function fbm(x, z, s = 1, oct = 4) {
  let v = 0, a = 0.5, f = 1, n = 0;
  for (let k = 0; k < oct; k++) { v += a * (vn(x * f, z * f, s + k * 31) * 2 - 1); n += a; a *= 0.5; f *= 2.03; }
  return v / n;
}
function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const mix = (a, b, t) => a + (b - a) * t;
const bump = (x, z, R) => sm(1 - Math.hypot(x - R.x, z - R.z) / R.r);
const rectDist = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

// ───────── regions (centres and radii in metres)
export const REGIONS = {
  town: { x: 540, z: 600, r: 108, y: 6.0, name: 'Borgo Cardo' },
  fields: { x: 262, z: 540, r: 140, y: 4.2, name: 'Campi Lunghi' },
  forest: { x: 312, z: 288, r: 150, name: 'Bosco Fitto' },
  hills: { x: 716, z: 302, r: 178, name: 'Colle del Vento' },
  jungle: { x: 790, z: 728, r: 118, name: 'Macchia Scura' },
  airfield: { x0: 212, z0: 676, x1: 424, z1: 752, y: 4.4, name: 'Pista Vecchia' },
  harbour: { x: 560, r: 46, y: 1.6, name: 'Molo Sud' },
};
const RUNWAY = { x0: 222, z0: 690, x1: 416, z1: 706 };

// ───────── the shape of the island (before the building pads)
function coastR(x, z) { return 405 + 52 * fbm(x / 210, z / 210, 7, 3); }
export function inland(x, z) { return coastR(x, z) - Math.hypot(x - CX, z - CZ); }
let HARB_Z = 920;   // set below: where the coast meets x = harbour.x
function rawHeight(x, z) {
  const dIn = inland(x, z);
  if (dIn < 0) return dIn > -45 ? -Math.pow(-dIn / 45, 0.7) : Math.max(-9, -1 - (-dIn - 45) * 0.25);
  const k = sm((dIn - 20) / 140);
  let h = dIn < 20 ? 1.4 * dIn / 20 : 1.4 + k * (5 + 3.5 * fbm(x / 120, z / 120, 3, 4));
  const Rg = REGIONS;
  h += 38 * Math.pow(bump(x, z, Rg.hills), 1.15) * (0.78 + 0.32 * fbm(x / 45, z / 45, 5, 3)) * k;
  h += 4.5 * bump(x, z, Rg.forest) * fbm(x / 40, z / 40, 9, 3) * k;
  h += 15 * Math.pow(bump(x, z, Rg.jungle), 1.4) * k;
  // flat places: the fields (gentle), the town terrace, the airfield, the harbour quay
  h = mix(h, Rg.fields.y + 0.9 * fbm(x / 160, z / 160, 11, 2), sm(bump(x, z, Rg.fields) * 1.6) * k);
  h = mix(h, Rg.town.y, sm((1 - Math.hypot(x - Rg.town.x, z - Rg.town.z) / Rg.town.r) * 2.2));
  h = mix(h, Rg.airfield.y, sm(1 - rectDist(x, z, Rg.airfield) / 28));
  const hb = { x: Rg.harbour.x, z: HARB_Z - 22, r: Rg.harbour.r };
  if (dIn > 0) h = mix(h, Rg.harbour.y, sm((1 - Math.hypot(x - hb.x, z - hb.z) / hb.r) * 1.8));
  return h;
}
// the coast south of the town along x = harbour.x
for (let z = 840; z < 1000; z += 0.5) if (inland(REGIONS.harbour.x, z) < 0) { HARB_Z = z; break; }

// ───────── box helpers (local copies, with y bases and window sills)
const box = (x0, z0, x1, z1, h, m, y0 = 0, o = {}) => ({ a: [Math.min(x0, x1), y0, Math.min(z0, z1)], b: [Math.max(x0, x1), y0 + h, Math.max(z0, z1)], m, mask: 3, ...o });
// a wall along x at z (axis 'x') or along z at x (axis 'z'), from a0 to a1, with gaps [ga, gb, top, bottom]
function wall(L, axis, c, a0, a1, y0, h, m, gaps = [], t = 0.3) {
  const mk = (p, q, hh, yy) => L.push(axis === 'x' ? box(p, c, q, c + t, hh, m, yy) : box(c, p, c + t, q, hh, m, yy));
  let cur = a0;
  for (const [ga, gb, top = h, bot = 0] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (ga > cur) mk(cur, ga, h, y0);
    if (bot > 0) mk(ga, gb, bot, y0);
    if (top < h) mk(ga, gb, h - top, y0 + top);
    cur = gb;
  }
  if (a1 > cur) mk(cur, a1, h, y0);
}
// solid steps from y0 to y1 inside the rectangle rising towards dir
function steps(L, x0, z0, x1, z1, dir, y0, y1, m) {
  const len = dir === 'n' || dir === 's' ? z1 - z0 : x1 - x0, n = Math.max(2, Math.ceil((y1 - y0) / 0.5)), run = len / n, rise = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const h = rise * (i + 1);
    if (dir === 'n') L.push(box(x0, z1 - run * (i + 1), x1, z1 - run * i, h, m, y0));
    else if (dir === 's') L.push(box(x0, z0 + run * i, x1, z0 + run * (i + 1), h, m, y0));
    else if (dir === 'e') L.push(box(x0 + run * i, z0, x0 + run * (i + 1), z1, h, m, y0));
    else L.push(box(x1 - run * (i + 1), z0, x1 - run * i, z1, h, m, y0));
  }
}

// ───────── the plan: building footprints (pads) first, so the terrain can be levelled under them
function plan() {
  const r = prng(0x150a7), B = [];
  const add = (o) => { B.push(o); return o; };
  const T = REGIONS.town;
  // town: a street grid with blocks of 26 m, the piazza in the middle block
  const lines = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((k) => k * 34);
  for (let bi = 0; bi < 5; bi++) for (let bj = 0; bj < 5; bj++) {
    const cx = T.x + (bi - 2) * 34, cz = T.z + (bj - 2) * 34;
    if (bi === 2 && bj === 2) continue;                        // the piazza
    if (Math.hypot(cx - T.x, cz - T.z) > 90) continue;
    const bx0 = cx - 13, bz0 = cz - 13, bx1 = cx + 13, bz1 = cz + 13;
    const style = r();
    if (style < 0.55) {
      // two houses side by side
      const d1 = 9.5 + Math.floor(r() * 3), d2 = 9.5 + Math.floor(r() * 3), w1 = 10 + Math.floor(r() * 2), w2 = 10 + Math.floor(r() * 2);
      const zA = r() < 0.5 ? bz0 + 1 : bz1 - 1 - d1, zB = r() < 0.5 ? bz0 + 1 : bz1 - 1 - d2;
      add({ k: 'house', x0: bx0 + 1, z0: zA, x1: bx0 + 1 + w1, z1: zA + d1, y: T.y, floors: r() < 0.5 ? 2 : 1, town: 1 });
      add({ k: 'house', x0: bx1 - 1 - w2, z0: zB, x1: bx1 - 1, z1: zB + d2, y: T.y, floors: r() < 0.5 ? 2 : 1, town: 1 });
    } else if (style < 0.85) {
      // a bigger two-floor house and a shed
      const w = 13 + Math.floor(r() * 3), d = 12 + Math.floor(r() * 2);
      add({ k: 'house', x0: bx0 + 1, z0: bz0 + 1, x1: bx0 + 1 + w, z1: bz0 + 1 + d, y: T.y, floors: 2, town: 1 });
      add({ k: 'shed', x0: bx1 - 7, z0: bz1 - 7, x1: bx1 - 1, z1: bz1 - 1, y: T.y, floors: 1, town: 1 });
    } else {
      // a courtyard: an L of low walls and one house
      add({ k: 'house', x0: cx - 6, z0: cz - 5, x1: cx + 6, z1: cz + 5, y: T.y, floors: 2, town: 1 });
    }
  }
  void lines;
  add({ k: 'tower', x0: T.x + 6.5, z0: T.z - 13, x1: T.x + 12.5, z1: T.z - 4.5, y: T.y, floors: 3, town: 1 });
  // farms in the fields
  for (const [x, z] of [[214, 488], [318, 574], [196, 590], [300, 470]]) {
    add({ k: 'house', x0: x, z0: z, x1: x + 10, z1: z + 10, y: rawHeight(x + 5, z + 5), floors: 2 });
    add({ k: 'barn', x0: x + 16, z0: z - 4, x1: x + 30, z1: z + 14, y: rawHeight(x + 23, z + 5) });
  }
  // airfield: a hangar and the control tower
  const A = REGIONS.airfield;
  add({ k: 'hangar', x0: 252, z0: 716, x1: 282, z1: 740, y: A.y });
  add({ k: 'house', x0: 352, z0: 720, x1: 360, z1: 729, y: A.y, floors: 3 });
  // harbour: a warehouse behind the quay
  const hz = HARB_Z;
  add({ k: 'warehouse', x0: 522, z0: hz - 40, x1: 546, z1: hz - 26, y: REGIONS.harbour.y });
  // forest cabins
  for (const [x, z] of [[272, 246], [348, 322], [252, 334], [338, 222], [306, 292]]) add({ k: 'cabin', x0: x, z0: z, x1: x + 7, z1: z + 8, y: rawHeight(x + 3.5, z + 4), floors: 1 });
  // hills: a bunker near the top and a shepherd's hut
  const Hl = REGIONS.hills;
  add({ k: 'bunker', x0: Hl.x - 6, z0: Hl.z + 8, x1: Hl.x + 6, z1: Hl.z + 16, y: rawHeight(Hl.x, Hl.z + 12) });
  add({ k: 'cabin', x0: Hl.x + 70, z0: Hl.z - 40, x1: Hl.x + 77, z1: Hl.z - 32, y: rawHeight(Hl.x + 73, Hl.z - 36), floors: 1 });
  add({ k: 'cabin', x0: Hl.x - 90, z0: Hl.z + 60, x1: Hl.x - 83, z1: Hl.z + 68, y: rawHeight(Hl.x - 86, Hl.z + 64), floors: 2 });
  // beach huts round the coast (on the first dry ground in from the sea)
  for (const ang of [0.35, 1.9, 2.7, 3.6, 4.4, 5.6]) {
    let x = CX, z = CZ;
    for (let d = 300; d < 470; d += 1) { const px = CX + Math.cos(ang) * d, pz = CZ + Math.sin(ang) * d; if (inland(px, pz) < 34) break; x = px; z = pz; }
    add({ k: 'hut', x0: x - 2.5, z0: z - 2.5, x1: x + 2.5, z1: z + 2.5, y: Math.max(1.2, rawHeight(x, z)), floors: 1 });
  }
  // walls (0.3 m) centred on whole metres: the 1 m nav columns then fit both sides of every wall and door
  for (const b of B) { b.x0 = Math.round(b.x0) - 0.15; b.z0 = Math.round(b.z0) - 0.15; b.x1 = Math.round(b.x1) + 0.15; b.z1 = Math.round(b.z1) + 0.15; }
  return B;
}
const PLAN = plan();

// the final height: the raw island levelled under the pads (a 6 m blend round each footprint)
export function heightAt(x, z) {
  let h = rawHeight(x, z);
  for (const b of PLAN) {
    if (x < b.x0 - 7 || x > b.x1 + 7 || z < b.z0 - 7 || z > b.z1 + 7) continue;
    h = mix(h, b.y, sm(1 - rectDist(x, z, b) / 6));
  }
  return h;
}

// ───────── biomes (the paint, the loot weights, the props)
export function biomeAt(x, z) {
  const dIn = inland(x, z), Rg = REGIONS;
  if (dIn < 0) return 'sea';
  const hb = { x: Rg.harbour.x, z: HARB_Z - 22, r: Rg.harbour.r + 6 };
  if (Math.hypot(x - hb.x, z - hb.z) < hb.r) return 'harbour';
  if (dIn < 22) return 'beach';
  if (rectDist(x, z, Rg.airfield) < 4) return 'airfield';
  if (Math.hypot(x - Rg.town.x, z - Rg.town.z) < Rg.town.r * 0.86) return 'town';
  const f = bump(x, z, Rg.forest), hl = bump(x, z, Rg.hills), fi = bump(x, z, Rg.fields), j = bump(x, z, Rg.jungle);
  const m = Math.max(f, hl, fi, j);
  if (m < 0.12) return 'meadow';
  return m === f ? 'forest' : m === hl ? 'hills' : m === fi ? 'fields' : 'jungle';
}
const hexLin = (hex) => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((c) => Math.pow(c, 2.2)); };
const PAL = {
  sand: hexLin('#e6d6a6'), wet: hexLin('#c9b78a'), meadow: hexLin('#86ad5e'), forest: hexLin('#55803d'), jungle: hexLin('#3f7a42'), rock: hexLin('#948e84'),
  gold: hexLin('#d9c46e'), green: hexLin('#9bbb5c'), brown: hexLin('#a8895a'), cobble: hexLin('#c2b6a4'), street: hexLin('#8f8b86'), runway: hexLin('#5f6166'),
  apron: hexLin('#9a9893'), quay: hexLin('#aaa69f'), hillgrass: hexLin('#93b067'), dry: hexLin('#b9b277'),
};
function colourAt(x, z, h, slope) {
  const b = biomeAt(x, z), Rg = REGIONS, n = fbm(x / 23, z / 23, 21, 2) * 0.5 + 0.5;
  let c;
  switch (b) {
    case 'sea': c = PAL.wet; break;
    case 'beach': c = inland(x, z) < 5 ? PAL.wet : PAL.sand; break;
    case 'harbour': c = PAL.quay; break;
    case 'airfield': c = x >= RUNWAY.x0 && x <= RUNWAY.x1 && z >= RUNWAY.z0 && z <= RUNWAY.z1 ? PAL.runway : z > RUNWAY.z1 + 8 && z < Rg.airfield.z1 - 2 && x < 300 ? PAL.apron : PAL.green; break;
    case 'town': {
      const lx = (((x - Rg.town.x + 17) % 34) + 34) % 34, lz = (((z - Rg.town.z + 17) % 34) + 34) % 34;
      const street = lx < 4 || lx > 30 || lz < 4 || lz > 30, piazza = Math.abs(x - Rg.town.x) < 17 && Math.abs(z - Rg.town.z) < 17;
      c = piazza ? PAL.cobble : street ? PAL.street : PAL.meadow; break;
    }
    case 'fields': { const plot = h2(Math.floor(x / 34), Math.floor(z / 22), 5); c = plot < 0.4 ? PAL.gold : plot < 0.75 ? PAL.green : PAL.brown; break; }
    case 'forest': c = PAL.forest; break;
    case 'jungle': c = PAL.jungle; break;
    case 'hills': c = h > 26 ? PAL.dry : PAL.hillgrass; break;
    default: c = PAL.meadow;
  }
  if (slope > 0.45 && b !== 'sea' && b !== 'beach') c = c.map((v, i) => mix(v, PAL.rock[i], sm((slope - 0.45) * 3)));
  const k = 0.9 + n * 0.2;
  return [c[0] * k, c[1] * k, c[2] * k];
}

// ───────── build
function build() {
  const t0 = Date.now();
  const T = makeTerrain(N, N, RES, heightAt);
  const ground = (x, z) => {
    const fx = Math.max(0, Math.min(N - 1.001, x / RES)), fz = Math.max(0, Math.min(N - 1.001, z / RES)), ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, H = T.h;
    return (H[iz * N + ix] * (1 - tx) + H[iz * N + ix + 1] * tx) * (1 - tz) + (H[(iz + 1) * N + ix] * (1 - tx) + H[(iz + 1) * N + ix + 1] * tx) * tz;
  };
  // vertex colours (linear) for the ground mesh and the radar
  const col = new Float32Array(N * N * 3);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const i = iz * N + ix, H = T.h;
    const hx = (H[iz * N + Math.min(N - 1, ix + 1)] - H[iz * N + Math.max(0, ix - 1)]) / (2 * RES), hz = (H[Math.min(N - 1, iz + 1) * N + ix] - H[Math.max(0, iz - 1) * N + ix]) / (2 * RES);
    const c = colourAt(ix * RES, iz * RES, H[i], Math.hypot(hx, hz));
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  T.col = col;
  const L = [], loot = [], navFine = [], props = [], rects = [];
  const r = prng(0xc0ffee);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const lootIn = (x0, z0, x1, z1, y, n, w = 1) => { for (let k = 0; k < n; k++) loot.push({ x: mix(x0, x1, 0.15 + r() * 0.7), y, z: mix(z0, z1, 0.15 + r() * 0.7), w }); };
  // ── buildings
  for (const b of PLAN) {
    const { x0, z0, x1, z1 } = b, w = x1 - x0, d = z1 - z0, t = 0.3;
    rects.push(b);
    navFine.push({ x0: x0 - 3, z0: z0 - 3, x1: x1 + 3, z1: z1 + 3 });
    const fy = b.y + 0.12;
    L.push(box(x0, z0, x1, z1, 1.6, 'pavimento', b.y - 1.48));            // foundation (its top is the floor)
    if (b.k === 'house' || b.k === 'tower') {
      const m = b.k === 'tower' ? 'mattone' : pick(['intonaco1', 'intonaco2', 'intonaco3', 'intonaco4']);
      const H = 3, floors = b.floors;
      const doorN = x0 + w * (0.45 + r() * 0.2), doorE = z0 + d * (0.3 + r() * 0.2);
      for (let f = 0; f < floors; f++) {
        const y = fy + f * H, hh = f === floors - 1 ? H - 0.25 : H;
        const win = (a0, a1, skip = -99) => { const out = []; const n = Math.max(1, Math.floor((a1 - a0) / 4.5)); for (let k = 0; k < n; k++) { const c = a0 + (a1 - a0) * (k + 0.5) / n; if (Math.abs(c - skip) > 1.8) out.push([c - 0.6, c + 0.6, 2.2, 1.0]); } return out; };
        // north wall: the front door on the ground floor
        wall(L, 'x', z0, x0, x1, y, hh, m, f === 0 ? [[doorN - 0.8, doorN + 0.8, 2.3], ...win(x0 + 1, x1 - 1, doorN)] : win(x0 + 1, x1 - 1));
        // south wall: a back door, away from the stairs (they run along the west wall)
        const doorS = x0 + w * 0.7;
        wall(L, 'x', z1 - t, x0, x1, y, hh, m, f === 0 ? [[doorS - 0.8, doorS + 0.8, 2.3], ...win(x0 + 2.5, x1 - 1, doorS)] : win(x0 + 2.5, x1 - 1));
        wall(L, 'z', x0, z0 + t, z1 - t, y, hh, m, f === 0 ? [] : win(z0 + 1, z1 - 6.6));
        wall(L, 'z', x1 - t, z0 + t, z1 - t, y, hh, m, f === 0 ? [[doorE - 0.8, doorE + 0.8, 2.3]] : win(z0 + 1, z1 - 1));
        if (f > 0) {
          // the slab with a stairwell over the stairs (rising north along the west wall; along the east wall
          // for the next floor up, so that the flights do not stack). Six 0.5 m steps of 1 m: one nav column each.
          const east = f % 2 === 0, sxa = east ? x1 - t - 1.6 : x0 + t, sxb = east ? x1 - t : x0 + t + 1.6, sz0 = z1 - t - 6;
          L.push(east ? box(x0 + t, z0 + t, sxa, z1 - t, 0.25, 'pavimento', y - 0.25) : box(sxb, z0 + t, x1 - t, z1 - t, 0.25, 'pavimento', y - 0.25));
          L.push(box(sxa, z0 + t, sxb, sz0, 0.25, 'pavimento', y - 0.25));
          steps(L, sxa, sz0, sxb, z1 - t, 'n', y - H, y, 'legno');
          L.push(east ? box(sxa - 0.08, sz0 + 0.3, sxa, z1 - t, 1.0, 'legno', y) : box(sxb, sz0 + 0.3, sxb + 0.08, z1 - t, 1.0, 'legno', y));   // a rail round the stairwell
        }
        lootIn(x0 + 2.1, z0 + 1, x1 - 0.8, z1 - (f > 0 ? 6.6 : 1), y, f === 0 ? 2 + (r() < 0.5 ? 1 : 0) : 2, b.k === 'tower' || b.town ? 1.5 : 1);
      }
      const top = fy + floors * H - 0.25;
      L.push(box(x0, z0, x1, z1, 0.3, b.k === 'tower' ? 'mattone' : 'tetto', top));
      L.push(box(x0, z0, x1, z0 + 0.25, 0.6, m, top + 0.3), box(x0, z1 - 0.25, x1, z1, 0.6, m, top + 0.3));    // parapet
      if (b.k === 'tower') { L.push(box(x0 + 1.5, z0 + 1.5, x1 - 1.5, z1 - 1.5, 4, 'mattone', top + 0.3), box(x0 + 1.2, z0 + 1.2, x1 - 1.2, z1 - 1.2, 0.4, 'tetto', top + 4.3)); }
    } else if (b.k === 'shed' || b.k === 'cabin' || b.k === 'hut') {
      const m = b.k === 'hut' ? 'legno2' : b.k === 'cabin' ? 'legno' : 'intonaco2', H = b.k === 'hut' ? 2.6 : 3;
      const dz = z0 + d / 2, dx = x0 + w / 2;
      wall(L, 'x', z0, x0, x1, fy, H, m, [[dx - 0.8, dx + 0.8, 2.2]]);
      wall(L, 'x', z1 - t, x0, x1, fy, H, m, w > 6 ? [[dx - 0.6, dx + 0.6, 2.2, 1.0]] : []);
      wall(L, 'z', x0, z0 + t, z1 - t, fy, H, m, [[dz - 0.6, dz + 0.6, 2.2, 1.0]]);
      wall(L, 'z', x1 - t, z0 + t, z1 - t, fy, H, m, [[dz - 0.8, dz + 0.8, 2.2]]);
      L.push(box(x0 - 0.3, z0 - 0.3, x1 + 0.3, z1 + 0.3, 0.25, b.k === 'shed' ? 'tetto' : 'legno2', fy + H));
      if (b.k === 'cabin' && b.floors === 2) { /* a lookout on the roof: not reachable, just a silhouette */ L.push(box(x0 + 2, z0 + 2, x1 - 2, z1 - 2, 1.2, 'legno', fy + H + 0.25)); }
      lootIn(x0 + 1, z0 + 1, x1 - 1, z1 - 1, fy, b.k === 'hut' ? 2 : 3, b.k === 'cabin' ? 1.2 : 1);
    } else if (b.k === 'barn' || b.k === 'hangar' || b.k === 'warehouse') {
      const big = b.k === 'hangar', m = big ? 'lamiera' : b.k === 'barn' ? 'fienile' : 'lamiera2', H = big ? 9 : 6;
      // big doors on the long sides (hangar: the whole north side towards the runway)
      if (big) wall(L, 'x', z0, x0, x1, fy, H, m, [[x0 + 3, x1 - 3, 7]]);
      else wall(L, 'x', z0, x0, x1, fy, H, m, [[x0 + w / 2 - 2, x0 + w / 2 + 2, 4]]);
      wall(L, 'x', z1 - t, x0, x1, fy, H, m, [[x0 + w / 2 - 1, x0 + w / 2 + 1, 2.4]]);
      wall(L, 'z', x0, z0 + t, z1 - t, fy, H, m, [[z0 + d / 2 - 0.8, z0 + d / 2 + 0.8, 2.3]]);
      wall(L, 'z', x1 - t, z0 + t, z1 - t, fy, H, m, b.k === 'warehouse' ? [[z0 + d / 2 - 2, z0 + d / 2 + 2, 4]] : []);
      L.push(box(x0 - 0.3, z0 - 0.3, x1 + 0.3, z1 + 0.3, 0.3, big ? 'lamiera' : 'tetto', fy + H));
      // cover inside: hay, crates, a loft in the barn
      if (b.k === 'barn') {
        for (let k = 0; k < 4; k++) { const hx = x0 + 2 + r() * (w - 5), hz = z0 + 3 + r() * (d - 6); L.push(box(hx, hz, hx + 1.6, hz + 1.2, 1.2, 'fieno', fy)); }
        L.push(box(x0 + t, z1 - 5, x1 - t, z1 - t, 0.25, 'legno', fy + 3)); steps(L, x1 - 1.6, z1 - 12, x1 - t, z1 - 5, 's', fy, fy + 3.25, 'legno');
        lootIn(x0 + 2, z1 - 4.5, x1 - 2, z1 - 0.8, fy + 3.25, 1, 1.2);
      } else {
        for (let k = 0; k < (big ? 5 : 6); k++) { const cx = x0 + 2 + r() * (w - 5), cz = z0 + 3 + r() * (d - 6); L.push(box(cx, cz, cx + 1.3, cz + 1.3, 1.3, k % 2 ? 'cassa' : 'cassa2', fy)); }
      }
      lootIn(x0 + 2, z0 + 2, x1 - 2, z1 - 2, fy, big ? 5 : 3, big ? 1.6 : 1.2);
    } else if (b.k === 'bunker') {
      const m = 'cemento', H = 2.8;
      wall(L, 'x', z0, x0, x1, fy, H, m, [[x0 + 2, x0 + 3.6, 2.3], [x0 + 6, x0 + 9, 1.9, 1.2]]);
      wall(L, 'x', z1 - 0.3, x0, x1, fy, H, m, [[x1 - 4.2, x1 - 2.6, 2.3]]);
      wall(L, 'z', x0, z0 + 0.3, z1 - 0.3, fy, H, m, [[z0 + 3, z0 + 5, 1.9, 1.2]]);
      wall(L, 'z', x1 - 0.3, z0 + 0.3, z1 - 0.3, fy, H, m, []);
      L.push(box(x0 - 0.4, z0 - 0.4, x1 + 0.4, z1 + 0.4, 0.6, m, fy + H));
      lootIn(x0 + 1, z0 + 1, x1 - 1, z1 - 1, fy, 3, 2);
    }
  }
  // the piazza: a fountain and benches; the town's lamp posts
  const Tn = REGIONS.town, ty = Tn.y;
  L.push(box(Tn.x - 2.5, Tn.z - 2.5, Tn.x + 2.5, Tn.z + 2.5, 0.8, 'pietra', ty), box(Tn.x - 0.4, Tn.z - 0.4, Tn.x + 0.4, Tn.z + 0.4, 2.2, 'pietra', ty));
  for (const [dx, dz] of [[-9, 0], [9, 0], [0, 9]]) L.push(box(Tn.x + dx - (dz ? 1.5 : 0.35), Tn.z + dz - (dz ? 0.35 : 1.5), Tn.x + dx + (dz ? 1.5 : 0.35), Tn.z + dz + (dz ? 0.35 : 1.5), 0.5, 'legno', ty));
  loot.push({ x: Tn.x + 4, y: ty, z: Tn.z + 4, w: 2 }, { x: Tn.x - 5, y: ty, z: Tn.z - 3, w: 1.5 });
  // hay bales in the fields
  for (let k = 0; k < 36; k++) {
    const a = r() * Math.PI * 2, d = 30 + r() * 110, x = REGIONS.fields.x + Math.cos(a) * d, z = REGIONS.fields.z + Math.sin(a) * d;
    if (biomeAt(x, z) !== 'fields' || rects.some((b) => rectDist(x, z, b) < 6)) continue;
    const y = ground(x, z), al = r() < 0.5;
    L.push(box(x, z, x + (al ? 2.4 : 1.2), z + (al ? 1.2 : 2.4), 1.2, 'fieno', y - 0.1));
    if (r() < 0.3) loot.push({ x: x + 0.6, y: y, z: z - 1.2, w: 0.8 });
  }
  // the airfield: fuel tanks and crates on the apron, the windsock pole
  const A = REGIONS.airfield;
  for (const [x, z] of [[300, 728], [306, 728], [232, 722]]) L.push(box(x, z, x + 3, z + 3, 2.6, 'cisterna', A.y));
  for (let k = 0; k < 5; k++) { const x = 290 + r() * 50, z = 724 + r() * 20; L.push(box(x, z, x + 1.4, z + 1.4, 1.4, 'cassa', A.y)); }
  L.push(box(410, 714, 410.3, 714.3, 6, 'metallo', A.y));
  lootIn(286, 722, 346, 746, A.y, 3, 1.3);
  // the harbour: the quay edge, the pier on piles, containers
  const hz = HARB_Z, hy = REGIONS.harbour.y, hxc = REGIONS.harbour.x;
  L.push(box(hxc - 8, hz - 3, hxc + 8, hz + 58, 0.5, 'molo', hy - 0.5));
  for (let z = hz + 4; z < hz + 58; z += 8) for (const x of [hxc - 7.5, hxc + 7]) L.push(box(x, z, x + 0.5, z + 0.5, hy + 8.5, 'legno2', -9));
  L.push(box(hxc - 8, hz + 57.5, hxc + 8, hz + 58, 0.9, 'legno2', hy), box(hxc - 8, hz - 3, hxc - 7.7, hz + 58, 0.9, 'legno2', hy));
  for (const [x, z, al, m] of [[hxc + 12, hz - 30, 'x', 'cont1'], [hxc + 12, hz - 22, 'x', 'cont3'], [hxc + 22, hz - 34, 'z', 'cont2'], [hxc - 40, hz - 16, 'x', 'cont1']]) {
    L.push(al === 'x' ? box(x, z, x + 6, z + 2.4, 2.6, m, hy) : box(x, z, x + 2.4, z + 6, 2.6, m, hy));
  }
  L.push(box(hxc + 12, hz - 30, hxc + 18, hz - 27.6, 2.6, 'cont2', hy + 2.6));
  lootIn(hxc - 6, hz, hxc + 6, hz + 50, hy, 3, 1.2);
  lootIn(hxc + 10, hz - 36, hxc + 26, hz - 18, hy, 2, 1.2);
  // the hills: the radio mast, rocks
  const Hl = REGIONS.hills, my = ground(Hl.x + 14, Hl.z - 4);
  L.push(box(Hl.x + 13, Hl.z - 5, Hl.x + 15, Hl.z - 3, 0.6, 'cemento', my - 0.3), box(Hl.x + 13.7, Hl.z - 4.3, Hl.x + 14.3, Hl.z - 3.7, 26, 'antenna', my + 0.3));
  // points of interest (isola-poi.js): collider boxes here, CC0 models in the asset layer
  const POI = poiLayout({ ground, regions: REGIONS, harbourZ: hz });
  L.push(...POI.boxes);
  const poiR = POI.boxes.map((b) => ({ x0: b.a[0], z0: b.a[2], x1: b.b[0], z1: b.b[2] }));
  // ── decoration: trees, rocks and bushes (jittered grid; collision boxes for trunks and rocks)
  const clearOf = (x, z, m) => !rects.some((b) => rectDist(x, z, b) < m) && !poiR.some((b) => rectDist(x, z, b) < m) && rectDist(x, z, RUNWAY) > 12 && rectDist(x, z, REGIONS.airfield) > 2;
  for (let gz = 0; gz < D; gz += 9) for (let gx = 0; gx < W; gx += 9) {
    const x = gx + r() * 9, z = gz + r() * 9, b = biomeAt(x, z), u = r(), y = ground(x, z);
    const dens = { forest: 0.8, jungle: 0.55, hills: 0.1, meadow: 0.07, beach: 0.025, fields: 0.012, town: 0, airfield: 0, harbour: 0, sea: 0 }[b] || 0;
    if (b === 'sea' || b === 'harbour' || b === 'airfield') continue;
    const sl = Math.abs(ground(x + 1, z) - ground(x - 1, z)) + Math.abs(ground(x, z + 1) - ground(x, z - 1));
    if (u < dens && sl < 1.4 && clearOf(x, z, 4) && (b !== 'town' && Math.hypot(x - REGIONS.town.x, z - REGIONS.town.z) > REGIONS.town.r * 0.9)) {
      const k = b === 'beach' || (b === 'jungle' && r() < 0.5) ? 'palm' : b === 'forest' || b === 'hills' ? (r() < 0.78 ? 'pine' : 'oak') : 'oak';
      const s = 0.8 + r() * 0.5;
      props.push({ k, x, y, z, s, r: r() * 6.28 });
      const tw = k === 'oak' ? 0.32 : 0.24;
      L.push(box(x - tw, z - tw, x + tw, z + tw, (k === 'palm' ? 6 : 5) * s, 'none', y - 0.3));
      if (r() < 0.08) loot.push({ x: x + 1.2, y: ground(x + 1.2, z + 0.8), z: z + 0.8, w: 0.7 });
    } else if (u > 0.97 - (b === 'hills' ? 0.08 : 0.01) && sl < 3 && clearOf(x, z, 3) && b !== 'town') {
      const s = 0.8 + r() * (b === 'hills' ? 1.8 : 0.9);
      props.push({ k: 'rock', x, y, z, s, r: r() * 6.28 });
      L.push(box(x - 0.75 * s, z - 0.75 * s, x + 0.75 * s, z + 0.75 * s, 1.15 * s, 'none', y - 0.4));
      if (r() < 0.25) loot.push({ x: x + 1.4 * s, y: ground(x + 1.4 * s, z), z, w: 0.8 });
    } else if (u > 0.9 && b !== 'town' && b !== 'beach' && clearOf(x, z, 2)) props.push({ k: 'bush', x, y, z, s: 0.7 + r() * 0.7, r: r() * 6.28 });
  }
  // the edge of the world: invisible walls at the map border (players only)
  const e = 2;
  L.push(box(-e, -e, W + e, 0, 60, 'none', -10, { mask: 1, see: true }), box(-e, D, W + e, D + e, 60, 'none', -10, { mask: 1, see: true }), box(-e, 0, 0, D, 60, 'none', -10, { mask: 1, see: true }), box(W, 0, W + e, D, 60, 'none', -10, { mask: 1, see: true }));
  for (const l of loot) l.y = Math.max(l.y, ground(l.x, l.z));
  // named places (drop targets for bots, labels on the big map)
  const places = [
    { id: 'town', name: Tn.name, x: Tn.x, z: Tn.z, r: 80, hot: 3 },
    { id: 'fields', name: REGIONS.fields.name, x: REGIONS.fields.x, z: REGIONS.fields.z, r: 90, hot: 1.5 },
    { id: 'forest', name: REGIONS.forest.name, x: REGIONS.forest.x, z: REGIONS.forest.z, r: 80, hot: 1.2 },
    { id: 'hills', name: REGIONS.hills.name, x: REGIONS.hills.x, z: REGIONS.hills.z + 10, r: 60, hot: 1.3 },
    { id: 'airfield', name: A.name, x: 300, z: 720, r: 70, hot: 1.8 },
    { id: 'harbour', name: REGIONS.harbour.name, x: hxc, z: hz - 15, r: 45, hot: 1.4 },
    { id: 'jungle', name: REGIONS.jungle.name, x: REGIONS.jungle.x, z: REGIONS.jungle.z, r: 70, hot: 0.6 },
  ];
  const groundSpot = (x, z) => [x, z, 0];
  const map = {
    id: 'isola', name: 'Isola', W, D, boxes: L, terrain: T, waterY: ISOLA.WATER, far: 700,
    sky: ['#8fc6ee', '#e6f1f6'], fog: ['#cfe1ec', 140, 620], sun: [0.45, 1, 0.3], ground: 'grass', groundDef: ['#ffffff', 'gravel_floor', 1, 0.14],
    mats: {
      intonaco1: ['#eadfc8', 'concrete_wall_008', 0.95, 0, 0.35], intonaco2: ['#e2b98f', 'concrete_wall_008', 0.95, 0, 0.35], intonaco3: ['#cfd9c4', 'concrete_wall_008', 0.95, 0, 0.35], intonaco4: ['#f0cfc0', 'concrete_wall_008', 0.95, 0, 0.35],
      mattone: ['#b9765a', 'concrete_wall_008', 0.9, 0, 0.45], tetto: ['#b65a3e', null, 0.85, 0, 1], pavimento: ['#c9c2b4', 'concrete_floor_worn_001', 0.9, 0, 0.3], legno: ['#9a6e44', null, 0.8, 0, 1], legno2: ['#7d5a3a', null, 0.85, 0, 1],
      fienile: ['#a8432f', 'corrugated_iron_02', 0.8, 0.2, 0.4], lamiera: ['#9aa5ad', 'corrugated_iron_02', 0.55, 0.6, 0.4], lamiera2: ['#7f8f8a', 'corrugated_iron_02', 0.6, 0.5, 0.4], fieno: ['#e2c46a', null, 1, 0, 1],
      cassa: ['#b98a52', null, 0.8, 0, 1], cassa2: ['#8f6a3e', null, 0.8, 0, 1], cemento: ['#b9b6ae', 'concrete_floor_worn_001', 0.9, 0, 0.3], pietra: ['#c8bfae', 'concrete_floor_worn_001', 0.9, 0, 0.5],
      ...POI_MATS,
      molo: ['#a39f97', 'concrete_floor_worn_001', 0.9, 0, 0.3], cisterna: ['#d8d4c8', 'metal_plate', 0.5, 0.5, 0.5], metallo: ['#b0b6bb', 'metal_plate', 0.5, 0.7, 0.6], antenna: ['#d8443a', 'metal_plate', 0.5, 0.6, 0.6],
    },
    spawns: [
      [[300, 360], [306, 360], [312, 360], [318, 360], [300, 366], [306, 366], [312, 366], [318, 366]].map(([x, z]) => [x, z, -2.2]),
      [[640, 420], [646, 420], [652, 420], [658, 420], [640, 426], [646, 426], [652, 426], [658, 426]].map(([x, z]) => [x, z, 0.9]),
    ],
    ffa: places.map((p) => groundSpot(p.x + 6, p.z + 6)),
    sites: {}, loot, places, props, navFine, rects, poi: POI.items,
    hooks: {
      sea: { y: ISOLA.WATER, shelf: 45, deep: -9, note: 'wading depth (−1 m) for 45 m off the coast, then deep water: boats float at y' },
      airfield: { ...A, runway: { ...RUNWAY, y: A.y, dir: [1, 0] }, apron: { x0: 230, z0: 712, x1: 350, z1: 748 }, park: [{ x: 300, z: 712, yaw: -Math.PI / 2 }, { x: 330, z: 712, yaw: -Math.PI / 2 }] },
      harbour: { ...REGIONS.harbour, coastZ: hz, quay: { x0: hxc - 40, z0: hz - 45, x1: hxc + 40, z1: hz }, pier: { x0: hxc - 8, z0: hz - 3, x1: hxc + 8, z1: hz + 58, y: hy }, docks: [{ x: hxc + 14, z: hz + 30, yaw: 0 }, { x: hxc - 14, z: hz + 30, yaw: 0 }, { x: hxc + 14, z: hz + 50, yaw: 0 }] },
      jungle: { ...REGIONS.jungle, note: 'reserved: jungle / volcano area (a gentle mound with palms for now)' },
    },
    biomeAt, heightAt, inland, regions: REGIONS,
    navBuild: null,
    view: () => import('./isola-view.js'),
    buildMs: 0,
  };
  map.navBuild = terrainNav(map);
  map.buildMs = Date.now() - t0;
  // the radar / big map paint: the ground colours at the heightfield resolution, scaled
  map.paint = (g, k) => {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const cg = c.getContext('2d'), img = cg.createImageData(N, N), sea = [70, 132, 168];
    for (let i = 0; i < N * N; i++) {
      const deep = T.h[i] < -0.2, f = (v) => Math.round(255 * Math.pow(Math.min(1, v), 1 / 2.2));
      const shade = deep ? Math.max(0, Math.min(1, 1 + T.h[i] / 9)) : 0;
      img.data[i * 4] = deep ? Math.round(sea[0] * (0.7 + 0.5 * shade)) : f(col[i * 3]);
      img.data[i * 4 + 1] = deep ? Math.round(sea[1] * (0.7 + 0.5 * shade)) : f(col[i * 3 + 1]);
      img.data[i * 4 + 2] = deep ? Math.round(sea[2] * (0.75 + 0.4 * shade)) : f(col[i * 3 + 2]);
      img.data[i * 4 + 3] = 255;
    }
    cg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true; g.drawImage(c, 0, 0, N, N, 0, 0, W * k, D * k);
  };
  return map;
}

registerMap('isola', build);
export { build as buildIsola, PLAN as ISOLA_PLAN };
