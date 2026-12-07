// Assalto Baso — the static world for collision and rays: the map's boxes in a uniform 2D grid (xz cells),
// an optional terrain heightfield (big outdoor maps) and water level. Pure JS, no three.js.
//   const W = new World(map)
//   W.ground(x, z)                          terrain height (0 on flat maps)
//   W.raycast(ox, oy, oz, dx, dy, dz, max, mask = 3, seeThrough = true) -> distance or Infinity (W.hit: box index, normal)
//   W.overlaps(x0, y0, z0, x1, y1, z1, mask, skip?) -> first box index or -1
//   W.boxTop(x, z, yMax, r, mask) -> the highest walkable surface under (x, z) at or below yMax (terrain included)
//   W.setDoor(id, open)                     opens/closes the boxes of a gate (zombie map)
//   W.setActive(i, on)                      enable/disable one box (barricade planks)
export const CELL = 4;

export class World {
  constructor(map) {
    this.map = map;
    const B = this.boxes = map.boxes;
    const n = B.length;
    this.x0 = new Float32Array(n); this.y0 = new Float32Array(n); this.z0 = new Float32Array(n);
    this.x1 = new Float32Array(n); this.y1 = new Float32Array(n); this.z1 = new Float32Array(n);
    this.mask = new Uint8Array(n); this.see = new Uint8Array(n); this.on = new Uint8Array(n).fill(1);
    this.stamp = new Uint32Array(n); this.sN = 1;
    B.forEach((b, i) => {
      this.x0[i] = b.a[0]; this.y0[i] = b.a[1]; this.z0[i] = b.a[2]; this.x1[i] = b.b[0]; this.y1[i] = b.b[1]; this.z1[i] = b.b[2];
      this.mask[i] = b.mask ?? 3; this.see[i] = b.see ? 1 : 0;
    });
    // grid covers the map plus a margin
    this.gx0 = -8; this.gz0 = -8;
    this.gw = Math.ceil((map.W + 16) / CELL); this.gd = Math.ceil((map.D + 16) / CELL);
    const cells = this.cells = Array.from({ length: this.gw * this.gd }, () => []);
    for (let i = 0; i < n; i++) {
      const a = this.cellX(this.x0[i]), b = this.cellX(this.x1[i]), c = this.cellZ(this.z0[i]), d = this.cellZ(this.z1[i]);
      for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) cells[z * this.gw + x].push(i);
    }
    this.cells = cells.map((c) => Int32Array.from(c));
    // terrain
    const T = map.terrain;
    this.hf = T ? T.h : null; this.hres = T?.res || 1; this.hw = T?.w || 0; this.hd = T?.d || 0;
    this.water = map.waterY ?? -100;
    this.doors = {};
    B.forEach((b, i) => { if (b.door) (this.doors[b.door] ||= []).push(i); });
    this.hit = { i: -1, nx: 0, ny: 0, nz: 0, terrain: false };
  }
  cellX(x) { return Math.max(0, Math.min(this.gw - 1, Math.floor((x - this.gx0) / CELL))); }
  cellZ(z) { return Math.max(0, Math.min(this.gd - 1, Math.floor((z - this.gz0) / CELL))); }
  setDoor(id, open) { for (const i of this.doors[id] || []) this.on[i] = open ? 0 : 1; }
  setActive(i, on) { this.on[i] = on ? 1 : 0; }
  ground(x, z) {
    const h = this.hf; if (!h) return 0;
    const r = this.hres, fx = Math.max(0, Math.min(this.hw - 1.001, x / r)), fz = Math.max(0, Math.min(this.hd - 1.001, z / r));
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, w = this.hw;
    const a = h[iz * w + ix], b = h[iz * w + ix + 1], c = h[(iz + 1) * w + ix], d = h[(iz + 1) * w + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  normal(x, z, out) {
    const e = this.hres * 0.5, hx = this.ground(x + e, z) - this.ground(x - e, z), hz = this.ground(x, z + e) - this.ground(x, z - e);
    const l = Math.hypot(hx, 2 * e, hz); out.x = -hx / l; out.y = 2 * e / l; out.z = -hz / l; return out;
  }
  // every active box touching the AABB with the mask, calls f(i); returns early when f returns true
  query(x0, z0, x1, z1, f) {
    const s = ++this.sN, a = this.cellX(x0), b = this.cellX(x1), c = this.cellZ(z0), d = this.cellZ(z1);
    for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) {
      const L = this.cells[z * this.gw + x];
      for (let k = 0; k < L.length; k++) { const i = L[k]; if (this.stamp[i] === s) continue; this.stamp[i] = s; if (this.on[i] && f(i)) return true; }
    }
    return false;
  }
  overlaps(x0, y0, z0, x1, y1, z1, mask = 1) {
    let found = -1;
    this.query(x0, z0, x1, z1, (i) => {
      if (!(this.mask[i] & mask)) return false;
      if (this.x0[i] < x1 && this.x1[i] > x0 && this.y0[i] < y1 && this.y1[i] > y0 && this.z0[i] < z1 && this.z1[i] > z0) { found = i; return true; }
      return false;
    });
    return found;
  }
  // highest box top (or the terrain) under the column at (x, z) with half-width r, not above yMax
  boxTop(x, z, yMax, r = 0.3, mask = 1) {
    let best = this.ground(x, z);
    this.query(x - r, z - r, x + r, z + r, (i) => {
      if (!(this.mask[i] & mask)) return false;
      if (this.x0[i] < x + r && this.x1[i] > x - r && this.z0[i] < z + r && this.z1[i] > z - r) { const t = this.y1[i]; if (t <= yMax + 1e-4 && t > best) best = t; }
      return false;
    });
    return best;
  }
  // segment against boxes (2D DDA over the grid) and the terrain. Returns the distance to the first hit.
  raycast(ox, oy, oz, dx, dy, dz, max, mask = 3, seeThrough = true) {
    const H = this.hit; H.i = -1; H.terrain = false;
    let best = max;
    const s = ++this.sN;
    const test = (i) => {
      if (this.stamp[i] === s) return; this.stamp[i] = s;
      if (!this.on[i] || !(this.mask[i] & mask) || (seeThrough && this.see[i])) return;
      // slab test
      let tmin = 0, tmax = best, nAxis = -1, nSign = 0;
      for (let ax = 0; ax < 3; ax++) {
        const o = ax === 0 ? ox : ax === 1 ? oy : oz, d = ax === 0 ? dx : ax === 1 ? dy : dz;
        const lo = ax === 0 ? this.x0[i] : ax === 1 ? this.y0[i] : this.z0[i], hi = ax === 0 ? this.x1[i] : ax === 1 ? this.y1[i] : this.z1[i];
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return; continue; }
        let t1 = (lo - o) / d, t2 = (hi - o) / d, sg = -1;
        if (t1 > t2) { const q = t1; t1 = t2; t2 = q; sg = 1; }
        if (t1 > tmin) { tmin = t1; nAxis = ax; nSign = sg; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return;
      }
      if (tmin < best) { best = tmin; H.i = i; H.nx = nAxis === 0 ? nSign : 0; H.ny = nAxis === 1 ? nSign : 0; H.nz = nAxis === 2 ? nSign : 0; if (nAxis < 0) { H.nx = -dx; H.ny = -dy; H.nz = -dz; } }
    };
    // walk the cells along the xz projection
    let cx = this.cellX(ox), cz = this.cellZ(oz);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const nextX = this.gx0 + (cx + (dx > 0 ? 1 : 0)) * CELL, nextZ = this.gz0 + (cz + (dz > 0 ? 1 : 0)) * CELL;
    let tX = Math.abs(dx) < 1e-9 ? Infinity : (nextX - ox) / dx, tZ = Math.abs(dz) < 1e-9 ? Infinity : (nextZ - oz) / dz;
    const dtX = Math.abs(dx) < 1e-9 ? Infinity : CELL / Math.abs(dx), dtZ = Math.abs(dz) < 1e-9 ? Infinity : CELL / Math.abs(dz);
    let tCell = 0;
    for (let guard = 0; guard < 512; guard++) {
      if (cx >= 0 && cz >= 0 && cx < this.gw && cz < this.gd) { const L = this.cells[cz * this.gw + cx]; for (let k = 0; k < L.length; k++) test(L[k]); }
      if (best <= tCell) break;
      if (tX < tZ) { tCell = tX; tX += dtX; cx += stepX; } else { tCell = tZ; tZ += dtZ; cz += stepZ; }
      if (tCell > best || cx < -1 || cz < -1 || cx > this.gw || cz > this.gd) break;
    }
    // terrain: march, then refine
    if (this.hf) {
      const st = Math.max(0.5, this.hres * 0.5);
      let prev = 0, under = false;
      for (let t = 0; t <= best; t += st) {
        const y = oy + dy * t, g = this.ground(ox + dx * t, oz + dz * t);
        if (y < g) { under = true; let a = prev, b = t; for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (oy + dy * m < this.ground(ox + dx * m, oz + dz * m)) b = m; else a = m; } if (b < best) { best = b; H.i = -1; H.terrain = true; const n = this.normal(ox + dx * b, oz + dz * b, { x: 0, y: 1, z: 0 }); H.nx = n.x; H.ny = n.y; H.nz = n.z; } break; }
        prev = t;
      }
      if (!under && oy + dy * best < this.ground(ox + dx * best, oz + dz * best)) { /* end point under ground: rare, ignore */ }
    }
    return best < max ? best : Infinity;
  }
  // line of sight between two points (boxes that see-through ignored)
  clear(ax, ay, az, bx, by, bz, mask = 3) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz);
    if (L < 1e-6) return true;
    return this.raycast(ax, ay, az, dx / L, dy / L, dz / L, L - 0.05, mask) === Infinity;
  }
}
