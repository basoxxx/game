// Assalto Baso — navigation graph built from the map's boxes (no hand-made waypoints): one node per 1 m
// column and walkable surface (floor, box tops, stair steps) with head room, linked to the 8 neighbour
// columns when the step is small (walk), when the neighbour is lower (drop, one way) or a little higher
// (jump). Links that cross a gate carry its id (closed gates are skipped); links through a barricaded
// window carry the window id. A* for bots, multi-source Dijkstra (flow field) for crowds of zombies.
//   const N = navFor(map, world, mask = 1)     cached per map and mask
//   N.nearest(x, y, z) -> node | -1           N.path(a, b, closed?) -> [nodes] | null
//   N.flow(sources, closed?, out?) -> Float32Array of distances   N.x/N.y/N.z, N.adj[n] = [m, cost, flags, door]
import { R, STEP, H_STAND } from './sim.js';

const SP = 1;           // column spacing (m)
const NR = 0.3;         // node clearance half-width
const cache = new Map();
export const L_JUMP = 1, L_DROP = 2;

export class Nav {
  constructor(map, world, mask = 1) {
    this.map = map; this.mask = mask;
    const W = world, cols = this.cols = Math.ceil(map.W / SP), rows = this.rows = Math.ceil(map.D / SP);
    // gates and planks are considered open while building; links crossing them are tagged
    const saved = W.on.slice();
    for (const id in W.doors) for (const i of W.doors[id]) W.on[i] = 0;
    const xs = [], ys = [], zs = [];
    this.col = new Array(cols * rows);
    for (let gz = 0; gz < rows; gz++) for (let gx = 0; gx < cols; gx++) {
      const x = (gx + 0.5) * SP, z = (gz + 0.5) * SP, cand = [W.ground(x, z)];
      W.query(x - 0.01, z - 0.01, x + 0.01, z + 0.01, (i) => { if ((W.mask[i] & mask) && W.x0[i] <= x && W.x1[i] >= x && W.z0[i] <= z && W.z1[i] >= z) cand.push(W.y1[i]); return false; });
      cand.sort((a, b) => a - b);
      const here = [];
      let last = -1e9;
      for (const y of cand) {
        if (y - last < 0.15) continue;
        if (y > 30) continue;
        if (W.overlaps(x - NR, y + 0.02, z - NR, x + NR, y + H_STAND - 0.1, z + NR, mask) >= 0) continue;
        if (Math.abs(W.boxTop(x, z, y + 0.01, NR, mask) - y) > 0.05) continue;
        last = y; here.push(xs.length); xs.push(x); ys.push(y); zs.push(z);
      }
      this.col[gz * cols + gx] = here;
    }
    const n = this.n = xs.length;
    this.x = Float32Array.from(xs); this.y = Float32Array.from(ys); this.z = Float32Array.from(zs);
    this.adj = Array.from({ length: n }, () => []);
    const doorBoxes = [];
    for (const id in W.doors) for (const i of W.doors[id]) doorBoxes.push([i, id]);
    const crosses = (ax, az, bx, bz, y) => {
      for (const [i, id] of doorBoxes) {
        const x0 = Math.min(ax, bx) - 0.2, x1 = Math.max(ax, bx) + 0.2, z0 = Math.min(az, bz) - 0.2, z1 = Math.max(az, bz) + 0.2;
        if (W.x0[i] < x1 && W.x1[i] > x0 && W.z0[i] < z1 && W.z1[i] > z0 && W.y0[i] < y + 1.5 && W.y1[i] > y) return id;
      }
      return null;
    };
    const clearAt = (x, y, z) => W.overlaps(x - NR, y + 0.05, z - NR, x + NR, y + H_STAND - 0.15, z + NR, mask) < 0;
    for (let gz = 0; gz < rows; gz++) for (let gx = 0; gx < cols; gx++) {
      for (const a of this.col[gz * cols + gx]) {
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const hx = gx + dx, hz = gz + dz; if (hx < 0 || hz < 0 || hx >= cols || hz >= rows) continue;
          for (const b of this.col[hz * cols + hx]) {
            const dy = this.y[b] - this.y[a], d = Math.hypot(dx, dz) * SP;
            const top = Math.max(this.y[a], this.y[b]);
            const mx = (this.x[a] + this.x[b]) / 2, mz = (this.z[a] + this.z[b]) / 2;
            let flags = 0, cost = d;
            if (Math.abs(dy) <= STEP) {
              if (!clearAt(mx, top, mz)) continue;
              if (W.boxTop(mx, mz, top + 0.01, NR, mask) < Math.min(this.y[a], this.y[b]) - STEP) continue;
              // diagonal: both side columns must be passable at this height
              if (dx && dz && (!clearAt(this.x[a] + dx * SP, top, this.z[a]) || !clearAt(this.x[a], top, this.z[a] + dz * SP))) continue;
            } else if (dy < -STEP && dy > -4.2) {
              if (dx && dz) continue;
              if (!clearAt(this.x[b], this.y[a], this.z[b])) continue;
              flags = L_DROP; cost = d + 0.5;
            } else if (dy > STEP && dy <= 1.1) {
              if (dx && dz) continue;
              if (!clearAt(this.x[a], this.y[b], this.z[a]) || !clearAt(this.x[b], this.y[b], this.z[b])) continue;
              flags = L_JUMP; cost = d + 2;
            } else continue;
            const door = crosses(this.x[a], this.z[a], this.x[b], this.z[b], top);
            this.adj[a].push(b, cost, flags, door);
          }
        }
      }
    }
    W.on.set(saved);
    this.g = new Float32Array(n); this.f = new Float32Array(n); this.from = new Int32Array(n); this.seen = new Uint32Array(n); this.closedS = new Uint32Array(n); this.stamp = 0;
    this.heap = new Int32Array(n * 8 + 16);
  }
  colOf(x, z) { const gx = Math.floor(x / SP), gz = Math.floor(z / SP); return gx < 0 || gz < 0 || gx >= this.cols || gz >= this.rows ? null : this.col[gz * this.cols + gx]; }
  // the nodes a player can walk to from the spawns (gates count as open): desk tops and wall tops are nodes too, and
  // a goal snapped onto one has no path
  reach() {
    if (this.main) return this.main;
    const R = new Uint8Array(this.n), q = [];
    for (const s of [...(this.map?.spawns || []).flat(), ...(this.map?.ffa || [])]) { const k = this.nearest(s[0], s[3] ?? 0, s[1]); if (k >= 0 && !R[k]) { R[k] = 1; q.push(k); } }
    while (q.length) { const A = this.adj[q.pop()]; for (let j = 0; j < A.length; j += 4) if (!R[A[j]]) { R[A[j]] = 1; q.push(A[j]); } }
    if (!R.includes(1)) R.fill(1);
    return (this.main = R);
  }
  nearest(x, y, z, rad = 3, walk = false) {
    const M = walk ? this.reach() : null;
    let best = -1, bd = 1e9;
    const gx = Math.floor(x / SP), gz = Math.floor(z / SP);
    for (let r = 0; r <= rad; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const c = this.colOf((gx + dx + 0.5) * SP, (gz + dz + 0.5) * SP); if (!c) continue;
        for (const k of c) { if (M && !M[k]) continue; const dyv = this.y[k] - y; const d = Math.hypot(this.x[k] - x, this.z[k] - z) + (dyv > 0.6 ? dyv * 4 : Math.abs(dyv) * 1.5); if (d < bd) { bd = d; best = k; } }
      }
      if (best >= 0 && r >= 1) break;
    }
    return best;
  }
  // closed: (doorId) -> true when that gate is shut
  path(a, b, closed = null, maxIter = 20000) {
    if (a < 0 || b < 0) return null;
    if (a === b) return [a];
    const s = ++this.stamp, H = this.heap, g = this.g, f = this.f, from = this.from;
    let hn = 0;
    const hx = this.x[b], hy = this.y[b], hz = this.z[b];
    const h = (k) => Math.hypot(this.x[k] - hx, this.z[k] - hz) + Math.abs(this.y[k] - hy) * 0.5;
    const push = (k) => { let i = hn++; H[i] = k; while (i > 0) { const pa = (i - 1) >> 1; if (f[H[pa]] <= f[k]) break; H[i] = H[pa]; i = pa; } H[i] = k; };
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
    return null;
  }
  // distances from every source over the graph (reverse links are fine: the graph is near-symmetric;
  // drops are one-way so a crowd may take a slightly longer way round)
  flow(sources, closed = null, out = new Float32Array(this.n)) {
    out.fill(1e9);
    const q = new Int32Array(this.n * 4 + 16); let qh = 0, qt = 0;
    const rev = this.rev || (this.rev = this.buildRev());
    for (const s of sources) if (s >= 0) { out[s] = 0; q[qt++] = s; }
    // SPFA (fine for these sizes)
    const inq = new Uint8Array(this.n);
    while (qh < qt) {
      const k = q[qh++ % q.length]; inq[k] = 0;
      const A = rev[k];
      for (let j = 0; j < A.length; j += 3) {
        const m = A[j]; if (A[j + 2] && closed && closed(A[j + 2])) continue;
        const nd = out[k] + A[j + 1];
        if (nd < out[m]) { out[m] = nd; if (!inq[m]) { inq[m] = 1; q[qt++ % q.length] = m; } }
      }
      if (qt - qh > q.length - 4) break;
    }
    return out;
  }
  buildRev() {
    const rev = Array.from({ length: this.n }, () => []);
    for (let k = 0; k < this.n; k++) { const A = this.adj[k]; for (let j = 0; j < A.length; j += 4) rev[A[j]].push(k, A[j + 1], A[j + 3]); }
    return rev;
  }
}
export function navFor(map, world, mask = 1) {
  const key = map.id + ':' + mask;
  // large terrain maps bring their own builder (nav-terrain.js: a coarse grid plus fine cells round buildings)
  if (!cache.has(key)) cache.set(key, map.navBuild ? map.navBuild(world, mask) : new Nav(map, world, mask));
  return cache.get(key);
}
export { R };
