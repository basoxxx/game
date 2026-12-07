// Assalto Baso — navigation for large terrain maps (the base nav.js samples every 1 m column of the whole map,
// fine for 60 m arenas, far too slow for a 1 km island). Two layers in one graph with the same interface as Nav
// (n, x/y/z, adj[k] = [m, cost, flags, door]…, nearest, path, flow), so bots and crowds use it unchanged:
//   • a coarse grid (default 4 m) sampled from the heightfield: a node where the ground is dry or shallow and
//     not inside a box; links to the 8 neighbours when every metre of the segment is free in a 1 m "blocked"
//     raster (box footprints that stop a standing player at ground level) and the slope is walkable;
//   • fine 1 m columns inside the map's navFine rectangles (around buildings: doors, stairs, floors, roofs),
//     built like nav.js (one node per walkable surface, walk / drop / jump links);
//   • coarse ↔ fine links at ground level (the nearest few fine nodes around each coarse node).
// Costs grow with the slope and in shallow water. Cached per map with navFor (nav.js) through map.navBuild:
//   map.navBuild = (world, mask) => new TerrainNav(map, world, mask)
//   new TerrainNav(map, world, mask = 1, { coarse = 4, maxSlope = 0.6 })
import { Nav, L_JUMP, L_DROP } from './nav.js';

const STEP = 0.55, H_STAND = 1.8;   // as in sim.js (kept local: no import cycle)
const NR = 0.3;                     // node clearance half-width
const HC = 4;                       // spatial hash cell (m)

export class TerrainNav {
  constructor(map, world, mask = 1, o = {}) {
    const t0 = Date.now();
    this.map = map; this.mask = mask; this.terrain = true;
    const W = world, SP = this.sp = o.coarse || 4, maxSlope = o.maxSlope ?? 0.6;
    const water = map.waterY ?? -100, deep = water - 0.95;
    const RW = this.rw = Math.ceil(map.W), RD = this.rd = Math.ceil(map.D);
    const gAt = (x, z) => W.ground(x, z);
    // 1. the blocked raster (1 m): footprints, grown by the clearance, of the boxes that stop a standing player
    const blk = this.blk = new Uint8Array(RW * RD);
    const saved = W.on.slice();
    for (const id in W.doors) for (const i of W.doors[id]) W.on[i] = 0;   // gates count as open while building
    for (let i = 0; i < W.boxes.length; i++) {
      if (!(W.mask[i] & mask) || !W.on[i]) continue;
      const a = Math.max(0, Math.floor(W.x0[i] - NR)), b = Math.min(RW - 1, Math.floor(W.x1[i] + NR)), c = Math.max(0, Math.floor(W.z0[i] - NR)), d = Math.min(RD - 1, Math.floor(W.z1[i] + NR));
      for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) {
        const g = gAt(x + 0.5, z + 0.5);
        if (W.y0[i] < g + H_STAND - 0.1 && W.y1[i] > g + STEP) blk[z * RW + x] = 1;
      }
    }
    // fine rectangles
    const fine = this.fineM = new Uint8Array(RW * RD);
    for (const f of map.navFine || []) {
      for (let z = Math.max(0, Math.floor(f.z0)); z < Math.min(RD, Math.ceil(f.z1)); z++) for (let x = Math.max(0, Math.floor(f.x0)); x < Math.min(RW, Math.ceil(f.x1)); x++) fine[z * RW + x] = 1;
    }
    const xs = [], ys = [], zs = [], kind = [];   // kind: 0 coarse, 1 fine
    // 2. coarse nodes
    const cols = this.ccols = Math.floor(map.W / SP), rows = this.crows = Math.floor(map.D / SP);
    const cIdx = this.cIdx = new Int32Array(cols * rows).fill(-1);
    for (let gz = 0; gz < rows; gz++) for (let gx = 0; gx < cols; gx++) {
      const x = (gx + 0.5) * SP, z = (gz + 0.5) * SP, rx = Math.floor(x), rz = Math.floor(z);
      if (fine[rz * RW + rx] || blk[rz * RW + rx]) continue;
      const y = gAt(x, z);
      if (y < deep) continue;
      cIdx[gz * cols + gx] = xs.length; xs.push(x); ys.push(y); zs.push(z); kind.push(0);
    }
    this.nCoarse = xs.length;
    // 3. fine nodes: walkable surfaces per 1 m column (as nav.js)
    const fcol = new Map();     // column key -> [nodes]
    for (let rz = 0; rz < RD; rz++) for (let rx = 0; rx < RW; rx++) {
      if (!fine[rz * RW + rx]) continue;
      const x = rx + 0.5, z = rz + 0.5, cand = [gAt(x, z)];
      W.query(x - 0.01, z - 0.01, x + 0.01, z + 0.01, (i) => { if ((W.mask[i] & mask) && W.x0[i] <= x && W.x1[i] >= x && W.z0[i] <= z && W.z1[i] >= z) cand.push(W.y1[i]); return false; });
      cand.sort((p, q) => p - q);
      const here = [];
      let last = -1e9;
      for (const y of cand) {
        if (y - last < 0.15 || y < deep) continue;
        if (W.overlaps(x - NR, y + 0.02, z - NR, x + NR, y + H_STAND - 0.1, z + NR, mask) >= 0) continue;
        if (Math.abs(W.boxTop(x, z, y + 0.01, NR, mask) - y) > 0.05) continue;
        last = y; here.push(xs.length); xs.push(x); ys.push(y); zs.push(z); kind.push(1);
      }
      if (here.length) fcol.set(rz * RW + rx, here);
    }
    const n = this.n = xs.length;
    this.x = Float32Array.from(xs); this.y = Float32Array.from(ys); this.z = Float32Array.from(zs); this.kind = Uint8Array.from(kind);
    this.adj = Array.from({ length: n }, () => []);
    // spatial hash
    const hw = this.hw = Math.ceil(map.W / HC) + 1, hd = this.hd = Math.ceil(map.D / HC) + 1;
    const hash = this.hash = Array.from({ length: hw * hd }, () => []);
    for (let k = 0; k < n; k++) hash[this.hcell(this.x[k], this.z[k])].push(k);
    // walkable straight segment at ground level (raster + slope + water)
    const walk = (ax, az, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L));
      let prev = gAt(ax, az), wet = 0, climb = 0;
      for (let s = 1; s <= m; s++) {
        const t = s / m, x = ax + (bx - ax) * t, z = az + (bz - az) * t, rx = Math.floor(x), rz = Math.floor(z);
        if (rx < 0 || rz < 0 || rx >= RW || rz >= RD || blk[rz * RW + rx]) return -1;
        const g = gAt(x, z), dg = Math.abs(g - prev) / (L / m);
        if (dg > maxSlope || g < deep) return -1;
        if (g < water - 0.2) wet++;
        climb += Math.abs(g - prev); prev = g;
      }
      return L * (1 + 1.5 * climb / Math.max(1, L)) * (wet ? 1 + 1.5 * wet / m : 1);
    };
    const link = (a, b, cost, flags = 0) => this.adj[a].push(b, cost, flags, null);
    // 4a. coarse ↔ coarse
    for (let gz = 0; gz < rows; gz++) for (let gx = 0; gx < cols; gx++) {
      const a = cIdx[gz * cols + gx]; if (a < 0) continue;
      for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
        const hx = gx + dx, hz = gz + dz; if (hx < 0 || hz < 0 || hx >= cols || hz >= rows) continue;
        const b = cIdx[hz * cols + hx]; if (b < 0) continue;
        const c = walk(this.x[a], this.z[a], this.x[b], this.z[b]);
        if (c > 0) { link(a, b, c); link(b, a, c); }
      }
    }
    // 4b. fine ↔ fine (8 neighbours of the 1 m columns, nav.js rules)
    const clearAt = (x, y, z) => W.overlaps(x - NR, y + 0.05, z - NR, x + NR, y + H_STAND - 0.15, z + NR, mask) < 0;
    for (const [key, list] of fcol) {
      const rx = key % RW, rz = (key - rx) / RW;
      for (const a of list) {
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const other = fcol.get((rz + dz) * RW + rx + dx); if (!other || rx + dx < 0 || rx + dx >= RW) continue;
          for (const b of other) {
            const dy = this.y[b] - this.y[a], d = Math.hypot(dx, dz), top = Math.max(this.y[a], this.y[b]);
            const mx = (this.x[a] + this.x[b]) / 2, mz = (this.z[a] + this.z[b]) / 2;
            let flags = 0, cost = d;
            if (Math.abs(dy) <= STEP) {
              if (!clearAt(mx, top, mz)) continue;
              if (W.boxTop(mx, mz, top + 0.01, NR, mask) < Math.min(this.y[a], this.y[b]) - STEP) continue;
              if (dx && dz && (!clearAt(this.x[a] + dx, top, this.z[a]) || !clearAt(this.x[a], top, this.z[a] + dz))) continue;
            } else if (dy < -STEP && dy > -4.2) {
              if (dx && dz) continue;
              // a real edge only: no floor in the next column between the two heights (a slab over a room)
              if (other.some((o) => this.y[o] > this.y[b] + 0.2 && this.y[o] < this.y[a] + STEP)) continue;
              // over the edge at the upper height, then a free fall down the next column
              if (!clearAt(mx, this.y[a], mz) || W.overlaps(this.x[b] - NR, this.y[b] + 0.05, this.z[b] - NR, this.x[b] + NR, this.y[a] - 0.3, this.z[b] + NR, mask) >= 0) continue;
              flags = L_DROP; cost = d + 0.5;
            } else if (dy > STEP && dy <= 1.1) {
              if (dx && dz) continue;
              if (!clearAt(this.x[a], this.y[b], this.z[a]) || !clearAt(this.x[b], this.y[b], this.z[b]) || !clearAt(mx, this.y[a], mz) || !clearAt(mx, this.y[b], mz)) continue;
              flags = L_JUMP; cost = d + 2;
            } else continue;
            link(a, b, cost, flags);
          }
        }
      }
    }
    // 4c. coarse ↔ fine at ground level: the nearest few fine nodes round each coarse node
    for (let a = 0; a < this.nCoarse; a++) {
      const ax = this.x[a], az = this.z[a];
      const near = [];
      this.around(ax, az, SP * 1.2, (k) => { if (this.kind[k] === 1 && Math.abs(this.y[k] - gAt(this.x[k], this.z[k])) < 0.35) near.push([Math.hypot(this.x[k] - ax, this.z[k] - az), k]); });
      if (!near.length) continue;
      near.sort((p, q) => p[0] - q[0]);
      let got = 0;
      for (const [d, k] of near) {
        if (d > SP * 1.2 || got >= 6) break;
        const c = walk(ax, az, this.x[k], this.z[k]);
        if (c > 0 && Math.abs(this.y[k] - this.y[a]) < 1.5) { link(a, k, c); link(k, a, c); got++; }
      }
    }
    W.on.set(saved);
    this.g = new Float32Array(n); this.f = new Float32Array(n); this.from = new Int32Array(n); this.seen = new Uint32Array(n); this.closedS = new Uint32Array(n); this.stamp = 0;
    this.heap = new Int32Array(n * 8 + 16);
    // connected parts (links taken both ways): a query between two parts fails at once instead of searching
    const comp = this.comp = new Int32Array(n).fill(-1), und = Array.from({ length: n }, () => []);
    for (let k = 0; k < n; k++) { const A = this.adj[k]; for (let j = 0; j < A.length; j += 4) { und[k].push(A[j]); und[A[j]].push(k); } }
    const q = new Int32Array(n);
    for (let s = 0, c = 0; s < n; s++) {
      if (comp[s] >= 0) continue;
      let h = 0, t = 0; q[t++] = s; comp[s] = c;
      while (h < t) { const k = q[h++]; for (const m of und[k]) if (comp[m] < 0) { comp[m] = c; q[t++] = m; } }
      c++;
    }
    // one-way links (drops off roofs and ledges): what a hub of the biggest part reaches, and what reaches it.
    // fwd[a] && !fwd[b] or bwd[b] && !bwd[a] proves there is no way from a to b (path() answers at once)
    const size = new Int32Array(c0(comp)); for (let k = 0; k < n; k++) size[comp[k]]++;
    let big = 0; for (let k = 1; k < size.length; k++) if (size[k] > size[big]) big = k;
    const hub = comp.indexOf(big), rev = this.buildRev();
    const reach = (out, next) => { let h = 0, t = 0; q[t++] = hub; out[hub] = 1; while (h < t) { const k = q[h++], A = next(k); for (let j = 0; j < A.length; j += next === revOf ? 3 : 4) if (!out[A[j]]) { out[A[j]] = 1; q[t++] = A[j]; } } };
    const fwdOf = (k) => this.adj[k], revOf = (k) => rev[k];
    reach(this.fwd = new Uint8Array(n), fwdOf); reach(this.bwd = new Uint8Array(n), revOf);
    this.rev = rev;
    this.buildMs = Date.now() - t0;
  }
  hcell(x, z) { const cx = Math.max(0, Math.min(this.hw - 1, Math.floor(x / HC))), cz = Math.max(0, Math.min(this.hd - 1, Math.floor(z / HC))); return cz * this.hw + cx; }
  // every node in the hash cells round (x, z) within about r metres
  around(x, z, r, f) {
    const a = Math.max(0, Math.floor((x - r) / HC)), b = Math.min(this.hw - 1, Math.floor((x + r) / HC)), c = Math.max(0, Math.floor((z - r) / HC)), d = Math.min(this.hd - 1, Math.floor((z + r) / HC));
    for (let cz = c; cz <= d; cz++) for (let cx = a; cx <= b; cx++) { const L = this.hash[cz * this.hw + cx]; for (let k = 0; k < L.length; k++) f(L[k]); }
  }
  // the best node near a point (horizontal distance, a penalty for nodes above / below); rad in hash rings
  nearest(x, y, z, rad = 3) {
    let best = -1, bd = 1e9;
    const maxR = Math.max(2, Math.min(6, rad | 0));
    for (let r = 1; r <= maxR; r++) {
      this.around(x, z, r * HC, (k) => {
        if (!this.adj[k].length) return;
        const dyv = this.y[k] - y, d = Math.hypot(this.x[k] - x, this.z[k] - z) + (dyv > 0.6 ? dyv * 4 : Math.abs(dyv) * 1.5);
        if (d < bd) { bd = d; best = k; }
      });
      if (best >= 0) break;
    }
    return best;
  }
  colOf() { return null; }
  // A* with a slightly greedy heuristic (×1.25: long open-country paths expand far fewer nodes, a few % longer)
  path(a, b, closed = null, maxIter = 30000) {
    if (a < 0 || b < 0) return null;
    if (a === b) return [a];
    if (this.comp[a] !== this.comp[b] || (this.fwd[a] && !this.fwd[b]) || (this.bwd[b] && !this.bwd[a])) { this.fails = (this.fails || 0) + 1; return null; }
    const s = ++this.stamp, H = this.heap, g = this.g, f = this.f, from = this.from, X = this.x, Y = this.y, Z = this.z, HW = 1.25;
    let hn = 0;
    const hx = X[b], hy = Y[b], hz = Z[b];
    const h = (k) => HW * (Math.hypot(X[k] - hx, Z[k] - hz) + Math.abs(Y[k] - hy) * 0.5);
    const push = (k) => { let i = hn++; while (i > 0) { const pa = (i - 1) >> 1; if (f[H[pa]] <= f[k]) break; H[i] = H[pa]; i = pa; } H[i] = k; };
    const pop = () => { const top = H[0], last = H[--hn]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && f[H[c + 1]] < f[H[c]]) c++; if (f[H[c]] >= f[last]) break; H[i] = H[c]; i = c; } H[i] = last; return top; };
    g[a] = 0; f[a] = h(a); this.seen[a] = s; from[a] = -1; push(a);
    let it = 0;
    while (hn > 0 && it++ < maxIter) {
      const k = pop();
      if (this.closedS[k] === s) continue; this.closedS[k] = s;
      if (k === b) { const out = []; for (let c = b; c >= 0; c = from[c]) out.push(c); return out.reverse(); }
      const A = this.adj[k];
      for (let j = 0; j < A.length; j += 4) {
        const m = A[j]; if (A[j + 3] && closed && closed(A[j + 3])) continue;
        const ng = g[k] + A[j + 1];
        if (this.seen[m] !== s || ng < g[m]) { this.seen[m] = s; g[m] = ng; f[m] = ng + h(m); from[m] = k; if (hn < H.length - 1) push(m); }
      }
    }
    this.fails = (this.fails || 0) + 1;
    return null;
  }
  flow(sources, closed = null, out) { return Nav.prototype.flow.call(this, sources, closed, out); }
  buildRev() { return Nav.prototype.buildRev.call(this); }
  // the raster lookup (other packages: placement, vehicles)
  blocked(x, z) { const rx = Math.floor(x), rz = Math.floor(z); return rx < 0 || rz < 0 || rx >= this.rw || rz >= this.rd || !!this.blk[rz * this.rw + rx]; }
}
const c0 = (comp) => { let m = 0; for (let k = 0; k < comp.length; k++) if (comp[k] > m) m = comp[k]; return m + 1; };
export const terrainNav = (map, o) => (world, mask) => new TerrainNav(map, world, mask, o);
