// Assalto Baso — view-only dressing of the box maps (Porto, Borgo, Uffici, Poligono, Luna Park): the sim's boxes
// stay the colliders, this adds what makes them read as places. Three parts, all static and cheap:
//   • trims: container frames and door bars, crate planks, wall copings and pillars, house windows, doors and
//     awnings, palm fronds, office window bands. They stand at most 6 cm proud of the collider, so cover and lines of
//     fire are what they look like (awnings and fronds are above head height);
//   • a skyline outside the walls (never reachable, never in the way);
//   • on tiers without shadow maps, the sun's shadow of the boxes on the floor, painted once into a texture.
// One merged vertex-coloured mesh plus one quad: two draw calls. No sim access, no randomness that matters.
import * as THREE from 'three';

const rnd = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const C = new THREE.Color();

class Mesher {
  constructor() { this.p = []; this.n = []; this.c = []; }
  quad(a, b, c, d, n, col, k = 1) {
    C.set(col);
    for (const v of [a, b, c, a, c, d]) { this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); this.c.push(C.r * k, C.g * k, C.b * k); }
  }
  box(x0, y0, z0, x1, y1, z1, col, bottom = true) {
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col);
  }
  // a panel on a vertical face of a box: u runs along the face, d = how far it stands out
  onFace(b, f, u0, u1, y0, y1, d, col) {
    const [x0, , z0] = b.a, [x1, , z1] = b.b;
    if (f === 'n') this.box(x0 + u0, y0, z0 - d, x0 + u1, y1, z0, col);
    else if (f === 's') this.box(x0 + u0, y0, z1, x0 + u1, y1, z1 + d, col);
    else if (f === 'w') this.box(x0 - d, y0, z0 + u0, x0, y1, z0 + u1, col);
    else this.box(x1, y0, z0 + u0, x1 + d, y1, z0 + u1, col);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return new THREE.Mesh(g, mat);
  }
}
const FACES = ['n', 's', 'w', 'e'];
const faceLen = (b, f) => (f === 'n' || f === 's' ? b.b[0] - b.a[0] : b.b[2] - b.a[2]);
// is the stretch [u0, u1] x [y0, y1] of a face free (nothing touching it, inside the arena)?
function faceFree(map, b, f, u0, u1, y0, y1, gap = 0.3) {
  const [x0, , z0] = b.a, [x1, , z1] = b.b;
  const r = f === 'n' ? [x0 + u0, z0 - gap, x0 + u1, z0 - 0.02] : f === 's' ? [x0 + u0, z1 + 0.02, x0 + u1, z1 + gap] : f === 'w' ? [x0 - gap, z0 + u0, x0 - 0.02, z0 + u1] : [x1 + 0.02, z0 + u0, x1 + gap, z0 + u1];
  if (r[0] < 0 || r[1] < 0 || r[2] > map.W || r[3] > map.D) return false;
  for (const o of map.boxes) { if (o === b || o.m === 'none') continue; if (o.b[0] > r[0] && o.a[0] < r[2] && o.b[2] > r[1] && o.a[2] < r[3] && o.b[1] > y0 && o.a[1] < y1) return false; }
  return true;
}

const CONT = { cont1: '#8f2f25', cont2: '#285587', cont3: '#336b3d' };
function trims(M, map) {
  const R = rnd(map.id.length * 977 + map.W), W = map.W, D = map.D;
  for (const b of map.boxes) {
    const [x0, y0, z0] = b.a, [x1, y1, z1] = b.b, w = x1 - x0, d = z1 - z0, h = y1 - y0, m = b.m;
    if (b.door || b.bar != null) continue;
    const outer = x1 <= 0.01 || z1 <= 0.01 || x0 >= W - 0.01 || z0 >= D - 0.01;
    if (outer) { perimeter(M, map, b); continue; }
    if (CONT[m]) {
      const c = CONT[m], e = 0.04, t = 0.14;
      for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) M.box(cx - (cx === x0 ? e : t), y0, cz - (cz === z0 ? e : t), cx + (cx === x0 ? t : e), y1 + 0.02, cz + (cz === z0 ? t : e), c);
      for (const y of [y0, y1 - 0.14]) { M.box(x0, y, z0 - e, x1, y + 0.16, z0, c); M.box(x0, y, z1, x1, y + 0.16, z1 + e, c); M.box(x0 - e, y, z0, x0, y + 0.16, z1, c); M.box(x1, y, z0, x1 + e, y + 0.16, z1, c); }
      // the door end: two leaves with locking bars; a pale shipping plate on the long sides
      const end = w > d ? 'e' : 's', L = faceLen(b, end);
      M.onFace(b, end, L / 2 - 0.02, L / 2 + 0.02, y0 + 0.16, y1 - 0.14, 0.045, '#1d2126');
      for (const u of [0.28, 0.72]) { M.onFace(b, end, L * u - 0.03, L * u + 0.03, y0 + 0.14, y1 - 0.12, 0.055, '#c9ced4'); M.onFace(b, end, L * u - 0.12, L * u + 0.12, y0 + 1.0, y0 + 1.07, 0.06, '#c9ced4'); }
      for (const f of w > d ? ['n', 's'] : ['w', 'e']) { M.onFace(b, f, 0.45, 1.75, y1 - 0.75, y1 - 0.4, 0.045, '#e6e2d6'); M.onFace(b, f, 0.45, 1.15, y1 - 0.95, y1 - 0.82, 0.045, '#e6e2d6'); }
    } else if (m === 'crate' || m === 'crate2') {
      const c = m === 'crate' ? '#8a6232' : '#64472a', e = 0.03, t = Math.min(0.13, w * 0.12);
      for (const f of FACES) {
        const L = faceLen(b, f);
        M.onFace(b, f, 0, t, y0, y1, e, c); M.onFace(b, f, L - t, L, y0, y1, e, c); M.onFace(b, f, t, L - t, y0, y0 + t, e, c); M.onFace(b, f, t, L - t, y1 - t, y1, e, c);
        if (h > 0.7) M.onFace(b, f, t, L - t, y0 + h / 2 - t / 2, y0 + h / 2 + t / 2, e * 0.7, c);
      }
      const T = 0.012; M.box(x0, y1, z0, x1, y1 + T, z0 + t, c); M.box(x0, y1, z1 - t, x1, y1 + T, z1, c); M.box(x0, y1, z0, x0 + t, y1 + T, z1, c); M.box(x1 - t, y1, z0, x1, y1 + T, z1, c);
    } else if (m === 'brick') {
      M.box(x0 - 0.05, y1, z0 - 0.05, x1 + 0.05, y1 + 0.14, z1 + 0.05, '#d9d2c4');
      if (y0 < 0.1) { if (w > d) { M.box(x0, y0, z0 - 0.04, x1, y0 + 0.5, z0, '#6d5a50'); M.box(x0, y0, z1, x1, y0 + 0.5, z1 + 0.04, '#6d5a50'); } else { M.box(x0 - 0.04, y0, z0, x0, y0 + 0.5, z1, '#6d5a50'); M.box(x1, y0, z0, x1 + 0.04, y0 + 0.5, z1, '#6d5a50'); } }
    } else if (/^adobe/.test(m) && h > 2.2 && y0 < 0.1 && w > 1.5 && d > 1.5) house(M, map, b, R);
    else if (m === 'palm') fronds(M, (x0 + x1) / 2, y1, (z0 + z1) / 2, R);
    else if (m === 'plant') for (let k = 0; k < 16; k++) { const x = x0 + 0.2 + R() * (w - 0.4), z = z0 + 0.2 + R() * (d - 0.4), hh = 0.25 + R() * 0.4; leaf(M, x, y1, z, R() * 6.28, 0.35, hh, 0.16, k % 2 ? '#4d8a3e' : '#6fae52'); }
    else if (m === 'desk' && h < 0.9 && y1 - y0 > 0.7) {
      // a monitor and papers on the desks (thin, no cover: bullets pass over the desk anyway)
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, al = w > d;
      M.box(cx - (al ? 0.24 : 0.02), y1 + 0.08, cz - (al ? 0.02 : 0.24), cx + (al ? 0.24 : 0.02), y1 + 0.36, cz + (al ? 0.02 : 0.24), '#20262e'); M.box(cx - 0.05, y1, cz - 0.05, cx + 0.05, y1 + 0.09, cz + 0.05, '#3a424c');
      M.box(x0 + 0.12, y1, z0 + 0.12, x0 + 0.38, y1 + 0.02, z0 + 0.36, '#f4f2ea');
    } else if (m === 'part') M.box(x0 - 0.02, y1, z0 - 0.02, x1 + 0.02, y1 + 0.05, z1 + 0.02, '#b9c2cc');
    else if (m === 'glass') M.box(x0, y1, z0, x1, y1 + 0.05, z1, '#e8edf0');
    else if (m === 'concrete' && h < 1.4) M.box(x0 - 0.03, y1 - 0.1, z0 - 0.03, x1 + 0.03, y1 + 0.005, z1 + 0.03, '#e6c13c');
  }
  if (map.id === 'porto') M.box(39.8, 7.4, 37.66, 39.86, 10.2, 37.72, '#2b2f35'), M.box(39.55, 7.0, 37.4, 40.1, 7.4, 37.95, '#e0b23a');   // the crane's hook, above head height
}
function perimeter(M, map, b) {
  const [x0, , z0] = b.a, [x1, y1, z1] = b.b, W = map.W, D = map.D, f = x1 <= 0.01 ? 'e' : x0 >= W - 0.01 ? 'w' : z1 <= 0.01 ? 's' : 'n';
  const office = b.m === 'panel', adobe = /^adobe/.test(b.m);
  const base = office ? '#8d98a6' : adobe ? '#b5824e' : '#77706a', cap = office ? '#cfd6de' : adobe ? '#f0d6ac' : '#b9b2a5', pil = office ? '#c3cad3' : adobe ? '#d2a068' : '#a59d90';
  const L = faceLen(b, f), o = f === 's' || f === 'n' ? -x0 : -z0, end = f === 's' || f === 'n' ? W : D;   // u = 0 at the arena's corner
  M.box(x0 - 0.05, y1, z0 - 0.05, x1 + 0.05, y1 + 0.18, z1 + 0.05, cap);
  M.onFace(b, f, Math.max(0, o), Math.min(L, o + end), 0, adobe ? 0.35 : 0.7, 0.035, base);
  if (map.id === 'poligono') return;
  const n = Math.round(end / 5), st = end / n;
  for (let k = 0; k <= n; k++) { const u = o + k * st; M.onFace(b, f, Math.max(o, u - 0.18), Math.min(o + end, u + 0.18), 0, y1, 0.05, pil); }
  for (let k = 0; k < n; k++) {
    const u = o + (k + 0.5) * st;
    if (office) { for (const [ya, yb] of [[1.2, 2.6], [4.4, 6.0]]) { M.onFace(b, f, u - st * 0.38, u + st * 0.38, ya, yb, 0.03, '#5f7f9c'); M.onFace(b, f, u - 0.03, u + 0.03, ya, yb, 0.045, '#e8edf2'); M.onFace(b, f, u - st * 0.4, u + st * 0.4, ya - 0.08, ya, 0.055, '#e8edf2'); } }
    else if (adobe) { if (k % 2) M.onFace(b, f, u - 0.5, u + 0.5, 3.4, 3.9, 0.03, '#a8743f'); }
    else if (k % 3 === 1) M.onFace(b, f, u - 1.2, u + 1.2, 2.4, 3.3, 0.03, k % 2 ? '#c95a38' : '#4d7fae');   // faded signs
  }
}
function house(M, map, b, R) {
  const [x0, , z0] = b.a, [x1, y1, z1] = b.b, h = y1;
  M.box(x0 - 0.05, y1 - 0.22, z0 - 0.05, x1 + 0.05, y1 - 0.06, z1 + 0.05, '#b98750');
  let door = false;
  for (const f of FACES) {
    const L = faceLen(b, f), n = Math.floor(L / 2.4); if (n < 1) continue;
    for (let k = 0; k < n; k++) {
      const u = L * (k + 0.5) / n;
      if (!door && faceFree(map, b, f, u - 0.7, u + 0.7, 0, 2.3, 1.2)) {
        door = true;
        M.onFace(b, f, u - 0.62, u + 0.62, 0, 2.22, 0.035, '#f3dfbd'); M.onFace(b, f, u - 0.5, u + 0.5, 0, 2.1, 0.05, '#2f6f78'); M.onFace(b, f, u + 0.32, u + 0.38, 1.0, 1.12, 0.06, '#e8c86a');
        if (h > 2.7 && faceFree(map, b, f, u - 0.9, u + 0.9, 2.2, 2.7, 0.9)) for (let q = 0; q < 6; q++) M.onFace(b, f, u - 0.9 + q * 0.3, u - 0.6 + q * 0.3, 2.4, 2.46, 0.8, q % 2 ? '#f3ead8' : '#c4493a');
        continue;
      }
      const y = h > 3.8 ? 2.0 : 1.3;
      if (y + 1.1 > h - 0.3 || !faceFree(map, b, f, u - 0.5, u + 0.5, y, y + 1)) continue;
      M.onFace(b, f, u - 0.48, u + 0.48, y - 0.08, y + 1.02, 0.03, '#f3dfbd'); M.onFace(b, f, u - 0.36, u + 0.36, y, y + 0.94, 0.04, R() < 0.25 ? '#e9b860' : '#3b3a40');
      M.onFace(b, f, u - 0.025, u + 0.025, y, y + 0.94, 0.05, '#7c5836'); M.onFace(b, f, u - 0.36, u + 0.36, y + 0.45, y + 0.5, 0.05, '#7c5836');
    }
  }
}
function leaf(M, x, y, z, a, len, h, w, col, droop = 0) {
  const c = Math.cos(a), s = Math.sin(a), px = -s * w, pz = c * w, mx = x + c * len * 0.5, mz = z + s * len * 0.5, ex = x + c * len, ez = z + s * len, my = y + h, ey = y + h - droop;
  for (const n of [[0, 1, 0], [0, -1, 0]]) {
    const q = [[x, y, z], [mx + px, my, mz + pz], [ex, ey, ez], [mx - px, my, mz - pz]]; if (n[1] > 0) q.reverse();
    M.quad(q[0], q[1], q[2], q[3], n, col, n[1] > 0 ? 1 : 0.7);
  }
}
function fronds(M, x, y, z, R) { const a0 = R() * 6; for (let k = 0; k < 11; k++) leaf(M, x, y - 0.05, z, a0 + k * 0.571, 1.9 + R() * 0.7, 0.35 + R() * 0.35, 0.3, k % 2 ? '#5d8f45' : '#79a953', 0.9 + R() * 0.5); }

// what stands beyond the walls
function skyline(M, map) {
  const R = rnd(4242 + map.W), W = map.W, D = map.D, id = map.id;
  const P = { porto: ['#8b98a3', '#a3a79f', '#94867a', '#7d8d9b'], borgo: ['#e0b987', '#d4a570', '#ecd0a4', '#c99763'], uffici: ['#8fa2b5', '#a9b6c2', '#7c90a4', '#b8c0c8'], poligono: ['#6f8f62', '#7d9b6b', '#658559'] }[id];
  if (!P) return;
  const building = (x, z, w, d, h) => {
    const col = P[Math.floor(R() * P.length)]; M.box(x, 0, z, x + w, h, z + d, col, false);
    if (id === 'poligono') return;
    const win = id === 'borgo' ? '#5b4a3c' : R() < 0.5 ? '#4c6072' : '#5e7486', st = id === 'uffici' ? 1.7 : 2.4, b = { a: [x, 0, z], b: [x + w, h, z + d] };
    const f = z > D ? 'n' : z + d < 0 ? 's' : x > W ? 'w' : 'e', L = faceLen(b, f);
    for (let y = 6.6; y + 1.3 < h; y += 2.7) for (let u = 0.9; u + 1.1 < L; u += st) if (R() < 0.85) M.onFace(b, f, u, u + 1, y, y + 1.2, 0.03, win);
    if (R() < 0.6) M.box(x + w * 0.3, h, z + d * 0.3, x + w * 0.5, h + 1.4, z + d * 0.55, '#7a7f86', false);
  };
  const H = id === 'uffici' ? [12, 30] : id === 'borgo' ? [6.5, 12] : id === 'porto' ? [8, 15] : [7, 11];
  const row = (a0, a1, put) => { for (let a = a0; a < a1;) { const w = 6 + R() * 8; if (R() < 0.85) put(a, w, H[0] + R() * (H[1] - H[0])); a += w + R() * 4; } };
  row(-14, W + 14, (a, w, h) => building(a, -16 - R() * 8, w, 7, h));
  row(-6, D + (id === 'porto' ? 0 : 6), (a, w, h) => building(-16 - R() * 8, a, 7, w, h)); row(-6, D + (id === 'porto' ? 0 : 6), (a, w, h) => building(W + 9 + R() * 8, a, 7, w, h));
  if (id !== 'porto') row(-14, W + 14, (a, w, h) => building(a, D + 9 + R() * 8, w, 7, h));
  else {
    // the sea side: a cargo ship and two gantry cranes
    const z = D + 22; M.box(4, -0.6, z, 50, 6.5, z + 9, '#4a2f35', false); M.box(4, 6.5, z, 50, 7.3, z + 9, '#d8d2c4', false); M.box(6, 7.3, z + 1, 14, 17, z + 8, '#e8e5dc', false); for (let k = 0; k < 3; k++) M.box(6.6, 9 + k * 2.4, z + 0.97, 13.4, 10 + k * 2.4, z + 1, '#3c4a58');
    for (let x = 17; x < 46; x += 6.3) for (let y = 0, n = 1 + Math.floor(R() * 3); y < n; y++) M.box(x, 7.3 + y * 2.6, z + 1, x + 6, 9.85 + y * 2.6, z + 8, ['#b5483a', '#3f6f9f', '#4d8a58', '#c89a3c'][Math.floor(R() * 4)], false);
  }
  if (id === 'porto') for (const x of [-9, W + 4]) {
    const c = '#c9862c', z = 8; for (const [dx, dz] of [[0, 0], [4, 0], [0, 7], [4, 7]]) M.box(x + dx, 0, z + dz, x + dx + 0.8, 20, z + dz + 0.8, c, false);
    M.box(x, 20, z - 14, x + 4.8, 21.2, z + 16, c); M.box(x + 1.4, 21.2, z + 2, x + 3.4, 26, z + 5, c, false);
  }
  if (id === 'borgo') { M.box(W * 0.42, 0, -26, W * 0.42 + 5, 19, -21, '#ecd0a4', false); M.box(W * 0.42 - 0.4, 19, -26.4, W * 0.42 + 5.4, 19.8, -20.6, '#b98750'); M.box(W * 0.42 + 1.6, 14.5, -21, W * 0.42 + 3.4, 17.6, -20.95, '#5b4a3c'); }   // the bell tower
}

// the shadow every box throws on the ground along the sun, plus a contact shade at its foot
function bakedShade(map, dir) {
  const k = 10, pad = 2, c = document.createElement('canvas'); c.width = Math.ceil((map.W + pad * 2) * k); c.height = Math.ceil((map.D + pad * 2) * k);
  const mk = () => { const q = document.createElement('canvas'); q.width = c.width; q.height = c.height; return q; };
  const g = c.getContext('2d'), sh = mk(), s = sh.getContext('2d'), ct = mk(), a = ct.getContext('2d');
  const sx = -dir.x / dir.y, sz = -dir.z / dir.y, X = (x) => (x + pad) * k, Z = (z) => (z + pad) * k;
  s.fillStyle = a.fillStyle = '#000';
  const hull = (pts) => { pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]); const half = (L) => { const h = []; for (const p of L) { while (h.length > 1) { const [u, v] = [h[h.length - 2], h[h.length - 1]]; if ((v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]) <= 0) h.pop(); else break; } h.push(p); } h.pop(); return h; }; return [...half(pts), ...half([...pts].reverse())]; };
  for (const b of map.boxes) {
    if (b.door || b.bar != null || b.m === 'none' || b.m === 'glass') continue;
    const pts = [];
    for (const y of [b.a[1], b.b[1]]) for (const x of [b.a[0], b.b[0]]) for (const z of [b.a[2], b.b[2]]) pts.push([X(x + sx * y), Z(z + sz * y)]);
    s.beginPath(); hull(pts).forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]))); s.fill();
    if (b.a[1] < 0.3) a.fillRect(X(b.a[0]) - 3, Z(b.a[2]) - 3, (b.b[0] - b.a[0]) * k + 6, (b.b[2] - b.a[2]) * k + 6);
  }
  const night = !!map.night;
  g.globalAlpha = night ? 0.25 : 0.5; g.filter = 'blur(2px)'; g.drawImage(sh, 0, 0);
  g.globalAlpha = 0.5; g.filter = 'blur(6px)'; g.drawImage(ct, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(map.W + pad * 2, map.D + pad * 2); geo.rotateX(-Math.PI / 2); geo.translate(map.W / 2, 0.012, map.D / 2);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, toneMapped: false, fog: false }));
}

export function dressMap(view) {
  const map = view.map; if (map.terrain || map.deco) return;
  const high = view.tier === 'high';
  if (['porto', 'borgo', 'uffici', 'poligono'].includes(map.id)) {
    const M = new Mesher(); trims(M, map);
    const near = M.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })); near.castShadow = near.receiveShadow = high; view.scene.add(near);
    const F = new Mesher(); skyline(F, map); if (F.p.length) view.scene.add(F.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  }
  if (!high) view.scene.add(bakedShade(map, view.sunDir));
}
