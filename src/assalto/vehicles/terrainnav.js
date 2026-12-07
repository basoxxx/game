// Assalto Baso — a coarse navigation grid for large outdoor (terrain) maps, where the box-based nav graph of
// nav.js would be far too big. One cell every `cell` metres (3-6 m) over the whole map, two layers:
//   walk:  blocked by boxes at body height, slopes steeper than ~40°, water
//   drive: the same, inflated by a vehicle's half width, and slopes steeper than ~28°
// It has the interface the bots' path follower (bots.js Bot.follow) and dmGoal use from a Nav:
//   N.n, N.x/N.y/N.z (cell centres, y = ground), N.nearest(x, y, z, r?) -> cell | -1, N.path(a, b, closed?, layer?) -> [cells] | null
// plus N.clearLine(ax, az, bx, bz, layer) (straight run over free cells, for path smoothing) and N.free(x, z, layer).
// A mode plugs it in with rules.nav = (S) => terrainNav(S.map, S.world) (cached per map).
const cache = new WeakMap();
export function terrainNav(map, world, o) {
  let N = cache.get(map);
  if (!N) { N = new TerrainNav(map, world, o); cache.set(map, N); }
  return N;
}

export class TerrainNav {
  constructor(map, world, o = {}) {
    const W = world, cell = this.cell = o.cell || Math.max(3, Math.ceil(Math.max(map.W, map.D) / 150));
    const cols = this.cols = Math.ceil(map.W / cell), rows = this.rows = Math.ceil(map.D / cell), n = this.n = cols * rows;
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
    this.walk = new Uint8Array(n); this.drive = new Uint8Array(n);
    const half = o.halfWidth ?? 1.3, water = W.water ?? -100;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, x = (c + 0.5) * cell, z = (r + 0.5) * cell;
      const g = W.ground(x, z);
      this.x[i] = x; this.z[i] = z; this.y[i] = g;
      const hs = [W.ground(x - cell / 2, z - cell / 2), W.ground(x + cell / 2, z - cell / 2), W.ground(x - cell / 2, z + cell / 2), W.ground(x + cell / 2, z + cell / 2), g];
      const rise = Math.max(...hs) - Math.min(...hs);
      const wet = g < water + 0.2, q = cell * 0.32;
      const solid = W.overlaps(x - q, g + 0.6, z - q, x + q, g + 1.7, z + q, 1) >= 0;
      this.walk[i] = wet || solid || rise > cell * 0.85 ? 1 : 0;
      const qd = cell * 0.5 + half;
      const big = W.overlaps(x - qd, g + 0.55, z - qd, x + qd, g + 2.2, z + qd, 1) >= 0;
      this.drive[i] = wet || big || rise > cell * 0.55 || c === 0 || r === 0 || c === cols - 1 || r === rows - 1 ? 1 : 0;
    }
    this.g = new Float32Array(n); this.f = new Float32Array(n); this.from = new Int32Array(n); this.stamp = new Uint32Array(n); this.closed = new Uint32Array(n); this.sN = 0;
    this.heap = new Int32Array(n * 4);
  }
  layer(l) { return l === 'drive' ? this.drive : this.walk; }
  cellOf(x, z) { const c = Math.max(0, Math.min(this.cols - 1, Math.floor(x / this.cell))), r = Math.max(0, Math.min(this.rows - 1, Math.floor(z / this.cell))); return r * this.cols + c; }
  free(x, z, layer = 'walk') { return !this.layer(layer)[this.cellOf(x, z)]; }
  // the closest free cell to (x, z) within r cells (4th argument kept compatible with Nav.nearest)
  nearest(x, y, z, r = 3, layer = 'walk') {
    const L = this.layer(layer), i0 = this.cellOf(x, z);
    if (!L[i0]) return i0;
    const c0 = i0 % this.cols, r0 = (i0 / this.cols) | 0, R = Math.max(2, Math.ceil(r) + 2);
    let best = -1, bd = 1e9;
    for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
      const c = c0 + dc, rr = r0 + dr; if (c < 0 || rr < 0 || c >= this.cols || rr >= this.rows) continue;
      const i = rr * this.cols + c; if (L[i]) continue;
      const d = Math.hypot(this.x[i] - x, this.z[i] - z); if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  // A* over 8 neighbours (no corner cutting); null when unreachable
  path(a, b, closed, layer = 'walk') {
    if (a < 0 || b < 0) return null;
    const L = this.layer(layer), cols = this.cols, rows = this.rows;
    if (a === b) return [a];
    const s = ++this.sN, G = this.g, F = this.f, FR = this.from, ST = this.stamp, CL = this.closed, H = this.heap;
    const bx = this.x[b], bz = this.z[b], k = this.cell;
    const h = (i) => { const dx = Math.abs(this.x[i] - bx) / k, dz = Math.abs(this.z[i] - bz) / k; return (Math.max(dx, dz) + 0.414 * Math.min(dx, dz)) * k; };
    let hn = 0;
    const push = (i) => { let j = hn++; H[j] = i; while (j > 0) { const pj = (j - 1) >> 1; if (F[H[pj]] <= F[i]) break; H[j] = H[pj]; j = pj; } H[j] = i; };
    const pop = () => { const top = H[0], last = H[--hn]; let j = 0; for (;;) { let c = 2 * j + 1; if (c >= hn) break; if (c + 1 < hn && F[H[c + 1]] < F[H[c]]) c++; if (F[H[c]] >= F[last]) break; H[j] = H[c]; j = c; } H[j] = last; return top; };
    ST[a] = s; G[a] = 0; F[a] = h(a); FR[a] = -1; push(a);
    let found = false, guard = 0;
    while (hn > 0 && guard++ < this.n * 2) {
      const i = pop(); if (CL[i] === s) continue; CL[i] = s;
      if (i === b) { found = true; break; }
      const c = i % cols, r = (i / cols) | 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = c + dc, nr = r + dr; if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const j = nr * cols + nc; if (L[j] || CL[j] === s) continue;
        if (dr && dc && (L[r * cols + nc] || L[nr * cols + c])) continue;
        const dy = this.y[j] - this.y[i];
        const cost = (dr && dc ? 1.414 : 1) * k + Math.max(0, dy) * 1.5;
        const ng = G[i] + cost;
        if (ST[j] === s && ng >= G[j]) continue;
        ST[j] = s; G[j] = ng; F[j] = ng + h(j); FR[j] = i; if (hn < H.length) push(j);
      }
    }
    if (!found) return null;
    const out = []; for (let i = b; i >= 0; i = FR[i]) out.push(i);
    return out.reverse();
  }
  // a straight run over free cells (samples every half cell)
  clearLine(ax, az, bx, bz, layer = 'walk') {
    const L = this.layer(layer), d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (this.cell * 0.5));
    for (let k = 1; k <= n; k++) { const t = k / n; if (L[this.cellOf(ax + (bx - ax) * t, az + (bz - az) * t)]) return false; }
    return true;
  }
}
