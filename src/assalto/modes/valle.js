// Assalto Baso — "Valle": a medium outdoor map (256 x 256 m) for Conquista. Rolling hills on a heightfield
// (makeTerrain), hills along the edges as a natural border, dirt roads joining the two bases, five flag
// positions and the village in the middle. Pure data: the sim, the terrain nav, the tests and the view share it.
// Registered with registerMap('valle', ...). Mode data lives in `conquista` (see modes/conquista.js for the
// format, any map can carry one), the view plugin draws `roads` and `deco.trees` (modes/conquista-view.js).
//   Volpi base in the west, Corvi base in the east, the map is point-symmetric around the village:
//   A Mulino (NW hill) <-> C Cava (SE quarry), E Torre (NE hill) <-> D Fattoria (SW farm), B Borgo (centre).
import { makeTerrain, registerMap } from '../maps.js';

export const VALLE_W = 256;
const RES = 2, NS = VALLE_W / RES + 1;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
// a tiny deterministic PRNG (the map must be the same on every device)
function prng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const VALLE_FLAGS = [
  { id: 'A', name: 'Mulino', x: 70, z: 62, r: 10 },
  { id: 'B', name: 'Borgo', x: 128, z: 128, r: 12 },
  { id: 'C', name: 'Cava', x: 186, z: 194, r: 10 },
  { id: 'D', name: 'Fattoria', x: 66, z: 192, r: 10 },
  { id: 'E', name: 'Torre', x: 190, z: 64, r: 10 },
];
const BASES = [{ team: 0, x: 26, z: 128, yaw: -Math.PI / 2 }, { team: 1, x: 230, z: 128, yaw: Math.PI / 2 }];
export const VALLE_ROADS = [
  [[14, 128], [60, 124], [96, 132], [128, 128], [160, 124], [196, 132], [242, 128]],
  [[128, 16], [124, 60], [132, 96], [128, 128], [124, 160], [132, 200], [128, 240]],
  [[60, 124], [66, 96], [70, 62], [100, 56], [124, 60], [156, 62], [190, 64], [192, 100], [196, 132]],
  [[60, 124], [62, 160], [66, 192], [100, 200], [132, 200], [158, 196], [186, 194], [190, 164], [196, 132]],
];

function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (L || 1), 0, 1);
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
export function roadDist(x, z) {
  let d = 1e9;
  for (const R of VALLE_ROADS) for (let i = 0; i + 1 < R.length; i++) d = Math.min(d, segDist(x, z, R[i], R[i + 1]));
  return d;
}
const hills = (x, z) => 7 + 4.5 * Math.sin(x / 38 + 0.7) * Math.cos(z / 33 - 0.4) + 2.2 * Math.sin(x / 21 + z / 27) + 1.4 * Math.cos(z / 16 - x / 31);
const ZONES = [
  ...BASES.map((b) => ({ x: b.x, z: b.z, r: 24 })),
  { x: 128, z: 128, r: 36 },
  ...VALLE_FLAGS.filter((f) => f.id !== 'B').map((f) => ({ x: f.x, z: f.z, r: f.r + 7 })),
].map((Z) => ({ ...Z, h: hills(Z.x, Z.z) }));
export function valleHeight(x, z) {
  let h = hills(x, z);
  // roads: the bumps smoothed away (a 12 m average), so the cross slope stays gentle
  const rd = roadDist(x, z);
  if (rd < 12) {
    const s = (hills(x - 6, z) + hills(x + 6, z) + hills(x, z - 6) + hills(x, z + 6) + h) / 5;
    h += (s - h) * smooth(12, 4, rd);
  }
  // plateaus: bases, the village, the flags
  for (const Z of ZONES) { const d = Math.hypot(x - Z.x, z - Z.z); if (d < Z.r + 14) h += (Z.h - h) * smooth(Z.r + 14, Z.r, d); }
  // the border: hills all round
  const e = Math.min(x, z, VALLE_W - x, VALLE_W - z);
  h += 16 * smooth(24, 0, e);
  return h;
}

function build() {
  const terrain = makeTerrain(NS, NS, RES, valleHeight);
  const gnd = (x, z) => valleHeight(x, z);
  const boxes = [];
  // a box standing on the terrain: its bottom sinks to the lowest ground under its footprint
  const put = (x0, z0, x1, z1, h, m, o = {}) => {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), az = Math.min(z0, z1), bz = Math.max(z0, z1);
    const hs = [gnd(ax, az), gnd(bx, az), gnd(ax, bz), gnd(bx, bz), gnd((ax + bx) / 2, (az + bz) / 2)];
    const lo = Math.min(...hs) - 0.25, hi = Math.max(...hs);
    const y0 = (o.y0 ?? 0) + (o.y0 != null ? hi : lo), top = o.y0 != null ? y0 + h : hi + h;
    boxes.push({ a: [ax, y0, az], b: [bx, top, bz], m, mask: 3, ...(o.see ? { see: true } : {}) });
  };
  const near = (x, z, r) => roadDist(x, z) < r;
  // ───────── the village around the piazza (B): houses with flat roofs, a fountain, low walls
  const houses = [];
  const R = prng(11);
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2 + R() * 0.15, rr = 19 + (k % 3) * 7 + R() * 2;
    const x = 128 + Math.cos(a) * rr, z = 128 + Math.sin(a) * rr, w = 6 + R() * 3, d = 5 + R() * 3, h = 4 + R() * 2.4;
    if (near(x, z, Math.max(w, d) / 2 + 4.5)) continue;
    if (houses.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 + 2.5 && Math.abs(q.z - z) < (q.d + d) / 2 + 2.5)) continue;
    houses.push({ x, z, w, d, h });
  }
  const walls = ['adobe', 'adobe2', 'adobe3', 'brick', 'wall'];
  houses.forEach((q, i) => {
    put(q.x - q.w / 2, q.z - q.d / 2, q.x + q.w / 2, q.z + q.d / 2, q.h, walls[i % walls.length]);
    const B = boxes[boxes.length - 1];
    boxes.push({ a: [B.a[0] - 0.3, B.b[1], B.a[2] - 0.3], b: [B.b[0] + 0.3, B.b[1] + 0.35, B.b[2] + 0.3], m: 'sill', mask: 3 });
  });
  put(134.5, 134.5, 137.5, 137.5, 0.8, 'wall');                 // fountain (the flag stands in the middle of the piazza)
  put(135.6, 135.6, 136.4, 136.4, 1.8, 'wall');
  for (const [x, z, w, d] of [[114, 116, 4, 0.5], [140, 140, 4, 0.5], [116, 141, 0.5, 4], [140, 114, 0.5, 4]]) put(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 1.1, 'adobe3');
  // ───────── A Mulino: the old mill tower and stone walls
  put(76, 52, 81, 57, 10, 'adobe2'); put(75.5, 51.5, 81.5, 57.5, 0.4, 'wood', { y0: 10 });
  for (const [x, z, w, d] of [[62, 56, 5, 0.6], [64, 70, 0.6, 5], [76, 70, 4, 0.6]]) put(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 1.2, 'adobe3');
  // ───────── E Torre: a stone watchtower and sandbags
  put(196, 70, 200, 74, 8, 'brick'); put(195.5, 69.5, 200.5, 74.5, 0.4, 'wood', { y0: 8 });
  for (const [x, z, w, d] of [[182, 58, 4, 0.8], [184, 72, 0.8, 4], [196, 56, 4, 0.8]]) put(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 1.1, 'sandbag');
  // ───────── D Fattoria: the barn, hay crates, fences
  put(52, 196, 61, 206, 6, 'wood'); boxes.push({ a: [51.6, boxes[boxes.length - 1].b[1], 195.6], b: [61.4, boxes[boxes.length - 1].b[1] + 0.4, 206.4], m: 'roofred', mask: 3 });
  for (const [x, z] of [[72, 184], [74, 186], [60, 186]]) put(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 1.6, 'crate');
  for (const [x, z, w, d] of [[78, 196, 0.3, 8], [70, 204, 8, 0.3]]) put(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 1.0, 'plank', { see: true });
  // ───────── C Cava: quarry blocks
  const Rq = prng(23);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + 0.3, rr = 12 + Rq() * 6, x = 186 + Math.cos(a) * rr, z = 194 + Math.sin(a) * rr;
    if (near(x, z, 5)) continue;
    const s = 1.6 + Rq() * 2.4; put(x - s / 2, z - s / 2, x + s / 2, z + s / 2, s * (0.6 + Rq() * 0.5), k % 2 ? 'adobe3' : 'sill');
  }
  put(176, 186, 179, 189, 1.3, 'crate2');
  // ───────── the bases: a low wall behind, sandbags, crates (the vehicle pads stay clear)
  for (const B of BASES) {
    const s = B.team === 0 ? -1 : 1, bx = B.x + s * 12;
    put(bx - 0.4, B.z - 14, bx + 0.4, B.z - 4, 2.2, 'wall'); put(bx - 0.4, B.z + 4, bx + 0.4, B.z + 14, 2.2, 'wall');
    for (const [dx, dz] of [[2, -10], [2, 10]]) put(B.x + s * dx - 1.5, B.z + dz - 0.5, B.x + s * dx + 1.5, B.z + dz + 0.5, 1.1, 'sandbag');
    put(B.x + s * 6 - 1, B.z - 17, B.x + s * 6 + 1, B.z - 15, 1.4, 'crate');
  }
  // ───────── trees: trunks collide (thin boxes), the view draws the crowns (deco.trees)
  const trees = [];
  const Rt = prng(5);
  for (let k = 0; trees.length < 150 && k < 2000; k++) {
    const x = 14 + Rt() * (VALLE_W - 28), z = 14 + Rt() * (VALLE_W - 28);
    if (near(x, z, 6)) continue;
    if (ZONES.some((Z) => Math.hypot(x - Z.x, z - Z.z) < Z.r + 4)) continue;
    if (boxes.some((b) => x > b.a[0] - 3 && x < b.b[0] + 3 && z > b.a[2] - 3 && z < b.b[2] + 3)) continue;
    if (trees.some((t) => Math.hypot(t[0] - x, t[2] - z) < 4.5)) continue;
    const y = gnd(x, z), s = 0.8 + Rt() * 0.6;
    trees.push([x, y, z, s, Rt() < 0.35 ? 1 : 0]);
    boxes.push({ a: [x - 0.22, y - 0.3, z - 0.22], b: [x + 0.22, y + 2.6 * s, z + 0.22], m: 'palm', mask: 3 });
  }
  // ───────── Conquista: flags, bases (spawn points, vehicle pads, gear pickups), neutral gear at the flags
  const ring = (B, n, r0) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [B.x + Math.cos(a) * r0, B.z + Math.sin(a) * r0, B.yaw]; });
  const s0 = (B) => (B.team === 0 ? 1 : -1);
  const conquista = {
    flags: VALLE_FLAGS.map((f) => ({ ...f })),
    bases: BASES.map((B) => ({
      team: B.team, x: B.x, z: B.z, r: 18, yaw: B.yaw,
      spawns: [...ring({ ...B, x: B.x - s0(B) * 4 }, 8, 4.5)],
      pads: [
        { kind: 'jeep', x: B.x + s0(B) * 6, z: B.z - 8, yaw: B.yaw, delay: 20 },
        { kind: 'jeep', x: B.x + s0(B) * 6, z: B.z + 8, yaw: B.yaw, delay: 20 },
        { kind: 'blindo', x: B.x + s0(B) * 9, z: B.z, yaw: B.yaw, delay: 35 },
      ],
      pickups: [{ kind: 'razzo', x: B.x - s0(B) * 2, z: B.z - 14, every: 25 }, { kind: 'tagliola', x: B.x - s0(B) * 2, z: B.z + 14, every: 30 }],
    })),
    pickups: [{ kind: 'razzo', x: 133, z: 121, every: 40 }],
    // where the flag pads go (spawn ring around each owned flag)
    spawnR: 6,
  };
  const spawns = conquista.bases.map((b) => b.spawns.map(([x, z, yaw]) => [x, z, yaw]));
  return {
    id: 'valle', W: VALLE_W, D: VALLE_W, terrain, boxes, spawns, ffa: [...spawns[0], ...spawns[1]], sites: {},
    sky: ['#8cc2ea', '#eef3f2'], fog: ['#cfdfe6', 90, 330], sun: [0.45, 1, 0.3], ground: 'grass',
    roads: VALLE_ROADS, deco: { trees }, conquista,
  };
}
registerMap('valle', build);
