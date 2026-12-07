// Assalto Baso — helpers to build the melee maps from boxes (pure data, no three.js): walls with doorways,
// stairs, tiered roofs that can be walked on (eaves → middle → ridge, each step under the sim's step-up),
// houses, towers, lanterns, bamboo clumps, and the "deco" list the melee view draws on top (ridge beams,
// bamboo stalks, trees, lanterns, gates, banners). Map materials ride on the map (map.mats, read by view.js).
export const box = (x0, z0, x1, z1, h, m, y0 = 0, x = {}) => ({ a: [Math.min(x0, x1), y0, Math.min(z0, z1)], b: [Math.max(x0, x1), y0 + h, Math.max(z0, z1)], m, mask: 3, ...x });

// the materials of the melee maps: [colour, texture set or null, roughness, metalness, texture scale]
export const MMATS = {
  legno: ['#6e4c34', null, 0.8, 0, 1], legno2: ['#b58e5e', null, 0.75, 0, 1], carta: ['#efe7d4', null, 0.9, 0, 1],
  intonaco: ['#e6dfcf', 'concrete_wall_008', 0.95, 0, 0.35], pietra: ['#a29c90', 'concrete_floor_worn_001', 0.9, 0, 0.45],
  pietra2: ['#8a857c', 'concrete_wall_008', 0.9, 0, 0.5], tegole: ['#4b5260', null, 0.62, 0.15, 1], tegole2: ['#6a3b34', null, 0.62, 0.12, 1],
  tatami: ['#cdc38c', null, 0.95, 0, 1], bambu: ['#7d9a4c', null, 0.65, 0, 1], lacca: ['#b3372c', null, 0.45, 0.1, 1],
  terra: ['#a08868', 'gravel_floor', 1, 0, 0.5], siepe: ['#55703f', null, 0.95, 0, 1], paglia: ['#c9a85a', null, 0.95, 0, 1],
  lanterna: ['#f3d9a0', null, 0.6, 0, 1], roccia: ['#7f7a72', 'concrete_floor_worn_001', 0.95, 0, 0.6], ferro: ['#3c3d42', 'metal_plate', 0.5, 0.7, 0.6],
  none: ['#000000', null, 1, 0, 1],
};
export const GROUNDS = { erba: ['#9aad7c', 'aerial_grass_rock', 1, 0.1], ghiaia: ['#b6a88e', 'gravel_floor', 1, 0.25], terra: ['#9c8a6c', 'gravel_floor', 1, 0.2], muschio: ['#6f845a', 'aerial_grass_rock', 1, 0.12] };

export function wallX(L, z, x0, x1, h, m, gaps = [], y0 = 0, t = 0.5) {
  let cur = x0;
  for (const [ga, gb, lin] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (ga > cur) L.push(box(cur, z, ga, z + t, h, m, y0));
    if (lin != null && lin < h) L.push(box(ga, z, gb, z + t, h - lin, m, y0 + lin));
    cur = gb;
  }
  if (x1 > cur) L.push(box(cur, z, x1, z + t, h, m, y0));
}
export function wallZ(L, x, z0, z1, h, m, gaps = [], y0 = 0, t = 0.5) {
  let cur = z0;
  for (const [ga, gb, lin] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (ga > cur) L.push(box(x, cur, x + t, ga, h, m, y0));
    if (lin != null && lin < h) L.push(box(x, ga, x + t, gb, h - lin, m, y0 + lin));
    cur = gb;
  }
  if (z1 > cur) L.push(box(x, cur, x + t, z1, h, m, y0));
}
// solid stairs from h0 to h1 inside the rectangle, rising towards dir ('n' | 's' | 'e' | 'w')
export function stairs(L, x0, z0, x1, z1, dir, h0, h1, m) {
  const len = dir === 'n' || dir === 's' ? z1 - z0 : x1 - x0;
  const n = Math.max(2, Math.ceil((h1 - h0) / 0.32)), run = len / n, rise = (h1 - h0) / n;
  for (let i = 0; i < n; i++) {
    const top = h0 + rise * (i + 1);
    if (dir === 'n') L.push(box(x0, z1 - run * (i + 1), x1, z1 - run * i, top, m));
    else if (dir === 's') L.push(box(x0, z0 + run * i, x1, z0 + run * (i + 1), top, m));
    else if (dir === 'e') L.push(box(x0 + run * i, z0, x0 + run * (i + 1), z1, top, m));
    else L.push(box(x1 - run * (i + 1), z0, x1 - run * i, z1, top, m));
  }
}
// a tiered roof over the rectangle at height y: eaves (overhang o), a middle tier and the ridge, each 0.42 m
// higher (walkable with the step-up); ax = the ridge direction. Adds a ridge beam to the deco.
export function roof(L, D, x0, z0, x1, z1, y, m = 'tegole', o = 0.45, ax = x1 - x0 >= z1 - z0 ? 'x' : 'z', tiers = 3) {
  const w = x1 - x0, d = z1 - z0;
  for (let k = 0; k < tiers; k++) {
    const s = k / tiers, ix = ax === 'x' ? Math.min(w * 0.18, 0.6) * k : w * 0.5 * s * 0.9, iz = ax === 'z' ? Math.min(d * 0.18, 0.6) * k : d * 0.5 * s * 0.9;
    const a0 = k === 0 ? -o : 0;
    L.push(box(x0 + ix + a0, z0 + iz + a0, x1 - ix - a0, z1 - iz - a0, 0.42, m, y + k * 0.42));
  }
  const ry = y + tiers * 0.42, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  D.push(ax === 'x' ? { t: 'ridge', x0: x0 + 0.2, x1: x1 - 0.2, z0: cz - 0.18, z1: cz + 0.18, y: ry, m } : { t: 'ridge', x0: cx - 0.18, x1: cx + 0.18, z0: z0 + 0.2, z1: z1 - 0.2, y: ry, m });
  return ry;
}
// a closed house (solid walls, a few plank details) with a walkable roof; door: decorative door panel side
export function house(L, D, x0, z0, x1, z1, h = 3, o = {}) {
  const wm = o.wall || 'intonaco', fm = o.frame || 'legno';
  L.push(box(x0, z0, x1, z1, h, wm));
  // corner posts and a beam (thin boxes just outside the walls)
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) L.push(box(x - 0.12, z - 0.12, x + 0.12, z + 0.12, h, fm));
  L.push(box(x0 - 0.06, z0 - 0.06, x1 + 0.06, z1 + 0.06, 0.22, fm, h - 0.5));
  if (o.door) {
    const [side, at] = o.door, w = 1.6;
    if (side === 's') L.push(box(at - w / 2, z1, at + w / 2, z1 + 0.06, 2.1, 'legno2'));
    if (side === 'n') L.push(box(at - w / 2, z0 - 0.06, at + w / 2, z0, 2.1, 'legno2'));
    if (side === 'e') L.push(box(x1, at - w / 2, x1 + 0.06, at + w / 2, 2.1, 'legno2'));
    if (side === 'w') L.push(box(x0 - 0.06, at - w / 2, x0, at + w / 2, 2.1, 'legno2'));
  }
  return roof(L, D, x0, z0, x1, z1, h, o.roof || 'tegole', o.over ?? 0.45, o.ax, o.tiers ?? 3);
}
// an open shed (three walls and a roof) facing 'n' | 's' | 'e' | 'w'
export function shed(L, D, x0, z0, x1, z1, h, open, o = {}) {
  const m = o.wall || 'legno', t = 0.25;
  if (open !== 'n') L.push(box(x0, z0, x1, z0 + t, h, m));
  if (open !== 's') L.push(box(x0, z1 - t, x1, z1, h, m));
  if (open !== 'w') L.push(box(x0, z0, x0 + t, z1, h, m));
  if (open !== 'e') L.push(box(x1 - t, z0, x1, z1, h, m));
  L.push(box(x0 - 0.3, z0 - 0.3, x1 + 0.3, z1 + 0.3, 0.3, o.roof || 'paglia', h));
  D.push({ t: 'ridge', x0, x1, z0: (z0 + z1) / 2 - 0.15, z1: (z0 + z1) / 2 + 0.15, y: h + 0.3, m: o.roof || 'paglia' });
}
// a stone lantern (collision) with a light (night maps: map.lights) and a glow (deco)
export function lantern(L, D, lights, x, z, y0 = 0, col = '#ffc27a', I = 22, R = 12) {
  L.push(box(x - 0.25, z - 0.25, x + 0.25, z + 0.25, 1.05, 'pietra2', y0), box(x - 0.36, z - 0.36, x + 0.36, z + 0.36, 0.14, 'pietra2', y0 + 1.05));
  D.push({ t: 'lan', x, y: y0 + 1.25, z });
  if (lights) lights.push([x, y0 + 1.5, z, col, I, R]);
}
// a hanging paper lantern (deco + light)
export function paperLantern(D, lights, x, y, z, col = '#ffb46a', I = 18, R = 10) { D.push({ t: 'plan', x, y, z }); if (lights) lights.push([x, y, z, col, I, R]); }
// a clump of bamboo: one collision column and a few stalks for the view
export function bamboo(L, D, x, z, rnd, h = 9) {
  L.push(box(x - 0.35, z - 0.35, x + 0.35, z + 0.35, h, 'none', 0, { see: false }));
  const n = 3 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) D.push({ t: 'bam', x: x + (rnd() - 0.5) * 0.6, z: z + (rnd() - 0.5) * 0.6, h: h * (0.75 + rnd() * 0.35), r: 0.05 + rnd() * 0.03 });
}
export function tree(L, D, x, z, s = 1, c = '#f2b6c8') {
  L.push(box(x - 0.25 * s, z - 0.25 * s, x + 0.25 * s, z + 0.25 * s, 2.4 * s, 'legno'));
  D.push({ t: 'tree', x, z, s, c });
}
// a little seeded PRNG for map layouts (maps must be identical on every device)
export function mrng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function outer(L, W, D, h, m) { L.push(box(-1, -1, W + 1, 0, h, m), box(-1, D, W + 1, D + 1, h, m), box(-1, 0, 0, D, h, m), box(W, 0, W + 1, D, h, m)); }
