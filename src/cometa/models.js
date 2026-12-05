// Cometa — procedural low-poly models (original designs) built from primitives. Every fighter is ONE merged
// geometry with vertex colours, a per-vertex "glow" (emissive amount) and a per-vertex "paint" weight: paint
// vertices take the instance colour (team / livery), the rest keep their own colour. Fighters face +z with +y up
// and +x to the LEFT (so the basis left, up, forward is right-handed); size ~ the hit radius.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tc = new THREE.Color();
const PAINT = 'paint';
// one part: geometry, colour (or PAINT), glow 0..1, position, rotation, scale
function P(geo, color, glow = 0, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  const n = g.attributes.position.count, col = new Float32Array(n * 3), gl = new Float32Array(n), pt = new Float32Array(n);
  const paint = color === PAINT; tc.set(paint ? '#ffffff' : color);
  for (let i = 0; i < n; i++) { col[i * 3] = tc.r; col[i * 3 + 1] = tc.g; col[i * 3 + 2] = tc.b; gl[i] = glow; pt[i] = paint ? 1 : 0; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('glow', new THREE.BufferAttribute(gl, 1)); g.setAttribute('paint', new THREE.BufferAttribute(pt, 1));
  return g;
}
const merge = (parts) => { const g = mergeGeometries(parts); g.computeVertexNormals(); g.computeBoundingSphere(); return g; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
const cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s);
const sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
const oct = (r) => new THREE.OctahedronGeometry(r, 0);
const H = Math.PI / 2;
// a flat swept wing: a prism from a 2D outline (x = span to the left, z = forward), mirrored for the right side
function wing(pts, th = 0.18) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false }); g.translate(0, 0, -th / 2); g.rotateX(H); // outline (x, z) on the horizontal plane
  return g;
}
function mirrorX(g) { const m = g.clone(); m.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)); const idx = m.index; if (!idx) { const p = m.attributes.position.array; for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; } } return m; }
function pair(geoFn, color, glow, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) { return [P(geoFn(), color, glow, x, y, z, rx, ry, rz, sx, sy, sz), P(geoFn(), color, glow, -x, y, z, rx, -ry, -rz, sx, sy, sz)]; }
function wings(pts, color, glow = 0, y = 0, th = 0.18) { const g = wing(pts, th); const a = P(g, color, glow, 0, y, 0), b = P(mirrorX(g.index ? g.toNonIndexed() : g), color, glow, 0, y, 0); return [a, b]; }

// ---------- fighters
export function shipGeometry(kind) {
  const dark = '#1d222c', mid = '#4a5262', light = '#c9d2df', glass = '#7fe8ff', hot = '#ffb347';
  switch (kind) {
    case 'rondine': return merge([ // swallow: long nose, forward canards, swept wings with a notch, twin tails
      P(oct(1), PAINT, 0, 0, 0, 0.6, 0, 0, 0, 0.62, 0.42, 3.1), P(box(1.1, 0.7, 2.4), mid, 0, 0, 0, -1.2),
      P(oct(1), glass, 0.55, 0, 0.36, 1.1, 0, 0, 0, 0.34, 0.28, 1.0),
      ...wings([[0.4, 0.8], [3.4, -1.4], [3.6, -2.2], [2.2, -1.8], [0.5, -2.0]], PAINT, 0, -0.08),
      ...wings([[3.1, -1.25], [3.5, -1.5], [3.55, -2.2], [3.1, -2.0]], '#36c8ff', 0.7, -0.02, 0.22),
      ...pair(() => box(0.12, 1.1, 0.9), PAINT, 0, 0.55, 0.6, -2.0, 0, 0, -0.35),
      ...pair(() => cyl(0.22, 0.3, 1.3, 6), dark, 0, 0.42, -0.1, -2.5, H),
      ...pair(() => cyl(0.2, 0.2, 0.1, 6), hot, 1, 0.42, -0.1, -3.16, H),
      ...pair(() => box(0.12, 0.12, 1.4), mid, 0, 3.0, -0.08, -0.4),
      ...pair(() => box(0.9, 0.06, 0.45), PAINT, 0, 0.7, 0, 1.9, 0, -0.4, 0),
    ]);
    case 'falco': return merge([ // falcon: a needle with a long thin wing set far back and one big engine
      P(cyl(0.05, 0.55, 5.4, 6), PAINT, 0, 0, 0, 0.6, H), P(cyl(0.55, 0.65, 1.8, 6), mid, 0, 0, 0, -2.6, H),
      P(oct(1), glass, 0.55, 0, 0.32, 0.9, 0, 0, 0, 0.26, 0.24, 0.9), P(cyl(0.48, 0.48, 0.1, 6), hot, 1, 0, 0, -3.52, H),
      ...wings([[0.4, -0.6], [3.9, -2.2], [3.9, -2.7], [0.5, -2.8]], PAINT, 0, 0, 0.14),
      ...wings([[3.6, -2.05], [3.95, -2.2], [3.95, -2.7], [3.6, -2.7]], '#ffd23f', 0.7, 0.01, 0.18),
      ...pair(() => box(0.08, 0.9, 0.7), PAINT, 0, 0.3, 0.55, -2.8, 0, 0, -0.5),
      ...wings([[0.2, 2.0], [1.0, 1.4], [1.0, 1.2], [0.2, 1.3]], mid, 0, 0, 0.1),
    ]);
    case 'testuggine': return merge([ // tortoise: wide armoured body, two side pods, three engines
      P(box(2.2, 1.0, 4.2), PAINT, 0, 0, 0, 0.2), P(box(1.6, 0.5, 1.6), mid, 0, 0, 0.55, 0.6),
      P(oct(1), glass, 0.55, 0, 0.62, 1.4, 0, 0, 0, 0.5, 0.3, 0.9),
      ...pair(() => box(1.0, 0.9, 3.8), PAINT, 0, 1.8, -0.15, -0.2),
      ...pair(() => box(0.8, 0.2, 1.4), mid, 0, 2.7, -0.2, -0.6),
      ...pair(() => cyl(0.36, 0.42, 1.0, 6), dark, 0, 1.8, -0.15, -2.3, H), ...pair(() => cyl(0.32, 0.32, 0.1, 6), hot, 1, 1.8, -0.15, -2.82, H),
      P(cyl(0.42, 0.5, 1.0, 6), dark, 0, 0, 0, -2.2, H), P(cyl(0.38, 0.38, 0.1, 6), hot, 1, 0, 0, -2.72, H),
      ...pair(() => box(0.16, 0.16, 1.6), mid, 0, 1.3, 0.35, 1.8), ...pair(() => box(0.5, 0.06, 0.6), '#3dffb0', 0.7, 2.4, 0.36, -0.6),
    ]);
    case 'caccia': return merge([ // pirate fighter: a boxy cockpit pod between two angled slab wings
      P(box(1.2, 1.0, 3.2), PAINT, 0, 0, 0, 0.3), P(box(0.9, 0.7, 1.0), mid, 0, 0, 0.1, 2.2),
      P(box(0.7, 0.3, 0.6), '#ffcf8a', 0.7, 0, 0.45, 1.3),
      ...pair(() => box(0.22, 2.6, 2.6), PAINT, 0, 1.7, 0, -0.3, 0, 0, 0.42),
      ...pair(() => box(0.24, 0.6, 1.5), dark, 0, 2.35, 1.0, 0.2, 0, 0, 0.42),
      ...pair(() => box(0.1, 0.1, 1.5), mid, 0, 0.8, -0.45, 1.6),
      P(box(0.9, 0.6, 0.5), dark, 0, 0, 0, -1.45), P(box(0.7, 0.4, 0.12), '#ff7a3d', 1, 0, 0, -1.72),
    ]);
    case 'intercettore': return merge([ // interceptor: a small dart with four fins in an X
      P(cone(0.6, 3.6, 6), PAINT, 0, 0, 0, 0.6, H), P(cyl(0.6, 0.5, 0.8, 6), dark, 0, 0, 0, -1.5, H),
      P(cyl(0.45, 0.45, 0.1, 6), '#ffd27a', 1, 0, 0, -1.92, H), P(oct(1), '#ffe08a', 0.6, 0, 0.28, 0.5, 0, 0, 0, 0.2, 0.2, 0.6),
      ...[0, 1, 2, 3].map((k) => P(box(0.08, 1.6, 1.5), k % 2 ? PAINT : mid, 0, Math.cos((k + 0.5) * H) * 0.9, Math.sin((k + 0.5) * H) * 0.9, -0.9, 0, 0, (k + 0.5) * H)),
    ]);
    case 'bombardiere': return merge([ // bomber: fat hull, two torpedo pods, high tail
      P(sph(1.6, 8, 6), PAINT, 0, 0, 0, 0.2, 0, 0, 0, 1, 0.8, 2.2), P(box(1.4, 0.6, 1.2), '#ffcf8a', 0.6, 0, 0.8, 1.9),
      ...pair(() => cyl(0.55, 0.55, 4.0, 6), dark, 0, 2.1, -0.4, 0.2, H), ...pair(() => cone(0.55, 1.0, 6), '#c45cff', 0.6, 2.1, -0.4, 2.7, H),
      ...pair(() => box(1.6, 0.2, 1.6), PAINT, 0, 1.2, -0.2, 0.2),
      P(box(0.2, 1.6, 1.4), PAINT, 0, 0, 1.2, -2.6, -0.3), P(box(1.2, 0.8, 0.5), dark, 0, 0, 0, -3.1), P(box(1.0, 0.6, 0.1), '#ff7a3d', 1, 0, 0, -3.37),
    ]);
    case 'asso': return merge([ // ace: forward-swept black wings with neon edges
      P(oct(1), PAINT, 0, 0, 0, 0.4, 0, 0, 0, 0.6, 0.45, 3.0), P(oct(1), '#ff9ad0', 0.8, 0, 0.32, 1.0, 0, 0, 0, 0.28, 0.24, 0.9),
      ...wings([[0.3, -1.6], [3.4, 0.6], [3.8, 0.4], [3.2, -0.4], [0.5, -2.4]], '#1a1420', 0, -0.06),
      ...wings([[3.3, 0.5], [3.8, 0.4], [3.6, 0.1], [3.15, 0.2]], '#ff2e7e', 1, -0.02, 0.22),
      ...pair(() => cyl(0.25, 0.3, 1.4, 6), dark, 0, 0.6, 0, -2.2, H), ...pair(() => cyl(0.22, 0.22, 0.1, 6), '#ff5ab0', 1, 0.6, 0, -2.92, H),
      ...pair(() => box(0.1, 1.0, 0.8), PAINT, 0, 0.5, 0.55, -1.8, 0, 0, -0.5),
    ]);
  }
  return merge([P(oct(2), PAINT)]);
}
// where the engines are (local, +x left): for the flames
export const ENGINES = {
  rondine: [[0.42, -0.1, -3.2], [-0.42, -0.1, -3.2]], falco: [[0, 0, -3.6]], testuggine: [[1.8, -0.15, -2.9], [-1.8, -0.15, -2.9], [0, 0, -2.8]],
  caccia: [[0, 0, -1.8]], intercettore: [[0, 0, -2]], bombardiere: [[0, 0, -3.4]], asso: [[0.6, 0, -3], [-0.6, 0, -3]],
};

// Lambert + vertex colours + glow + paint (instance colour on paint vertices) + per-instance flash
export function shipMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow; attribute float paint; attribute float iFlash; varying float vGlow; varying float vFlash;')
      .replace('#include <color_vertex>', `#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
  vColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
  vColor = color.xyz;
#endif
#ifdef USE_INSTANCING_COLOR
  vColor = mix( vColor, instanceColor.xyz, paint );
#endif
vGlow = glow; vFlash = iFlash;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vFlash;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * 1.8 + vec3(1.0, 0.95, 0.9) * vFlash;');
  };
  m.customProgramCacheKey = () => 'cometa-ship';
  return m;
}
// the same for capital ships (no instancing, no flash)
export function hullMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * 1.8;');
  };
  m.customProgramCacheKey = () => 'cometa-hull';
  return m;
}

// ---------- capital ships and structures (local +z forward, +x LEFT; sub positions use -lx)
const RUST = '#5a3a34', RED = '#a8352e', PLATE = '#3b404c', LIGHT = '#d9dee8';
export function capGeometry(kind) {
  switch (kind) {
    case 'fregata': return merge([
      P(box(26, 20, 110), RED, 0, 0, 0, -10), P(box(22, 14, 40), RUST, 0, 0, 2, 52, 0.12), P(cone(11, 26, 6), RED, 0, 0, 0, 84, H, 0, 0, 1, 1, 0.8),
      P(box(16, 10, 50), PLATE, 0, 0, 14, -8), P(box(10, 8, 16), PLATE, 0, 0, 22, -32), P(box(8, 3, 10), '#ffcf8a', 0.8, 0, 25, -28),
      P(box(36, 4, 30), RUST, 0, 0, -6, -40), P(box(40, 2.5, 16), PLATE, 0, 0, -9, 10),
      ...pair(() => cyl(7, 8, 18, 8), PLATE, 0, 11, 0, -72, H), ...pair(() => box(3, 18, 50), RED, 0, 14.5, 0, -10),
      ...[-40, -20, 0, 20].flatMap((z) => pair(() => box(0.6, 1.4, 6), '#ffd27a', 0.9, 13.4, 4, z)),
    ]);
    case 'leviatano': return merge([
      P(box(36, 26, 170), '#3a2a2e', 0, 0, 0, -15), P(box(30, 18, 60), RED, 0, 0, 2, 78, 0.1), P(cone(15, 34, 6), RED, 0, 0, 0, 122, H, 0, 0, 1, 1, 0.8),
      P(box(24, 14, 90), PLATE, 0, 0, 20, -10), P(box(14, 12, 22), PLATE, 0, 0, 32, -44), P(box(12, 4, 14), '#ffcf8a', 0.8, 0, 36, -40),
      P(box(56, 5, 50), RUST, 0, 0, -8, -60), P(box(60, 3, 22), PLATE, 0, 0, -12, 20),
      ...pair(() => box(8, 22, 90), RED, 0, 21, 0, -20), ...pair(() => box(6, 6, 30), '#2a1d22', 0, 28, -6, 0),
      ...[-70, -45, -20, 5, 30].flatMap((z) => pair(() => box(0.6, 1.6, 8), '#ffd27a', 0.9, 25.2, 4, z)),
      ...pair(() => cyl(8, 9, 22, 8), PLATE, 0, 14, 0, -108, H), P(cyl(7, 8, 20, 8), PLATE, 0, 0, 12, -108, H),
    ]);
    case 'cargo': return merge([
      P(box(14, 12, 18), '#c7a14a', 0, 0, 0, 18), P(box(14, 12, 18), '#7a8a9a', 0, 0, 0, -2), P(box(14, 12, 18), '#c7a14a', 0, 0, 0, -22),
      P(box(4, 4, 62), PLATE, 0, 0, -7, -2), P(box(10, 8, 8), LIGHT, 0, 0, 2, 31), P(box(7, 2, 3), '#7fe8ff', 0.8, 0, 4, 35),
      ...pair(() => cyl(3, 3.6, 8, 8), PLATE, 0, 4.5, 0, -33, H), ...pair(() => cyl(2.8, 2.8, 0.4, 8), '#7fe8ff', 1, 4.5, 0, -37.2, H),
      ...pair(() => box(0.4, 1, 14), '#36c8ff', 0.9, 7.2, 3, 0),
    ]);
    case 'stazione': {
      const ring = new THREE.TorusGeometry(46, 5, 6, 18); ring.rotateX(H);
      return merge([
        P(ring, '#aab3c2'), P(cyl(14, 14, 90, 10), LIGHT, 0, 0, 0, 0), P(sph(20, 10, 8), '#8f9bb0', 0, 0, 0, 0),
        ...[0, 1, 2, 3].map((k) => P(box(3, 3, 46), PLATE, 0, Math.cos(k * H) * 23, 0, Math.sin(k * H) * 23, 0, k * H + H, 0)),
        P(box(70, 1.2, 14), '#2b4a7a', 0.15, 0, 34, 0), P(box(70, 1.2, 14), '#2b4a7a', 0.15, 0, -34, 0),
        ...[0, 1, 2, 3, 4, 5].map((k) => P(box(2, 1.2, 2), '#7fe8ff', 1, Math.cos(k * 1.047) * 46, 5.6, Math.sin(k * 1.047) * 46)),
        P(cyl(3, 3, 6, 8), '#ffd23f', 1, 0, 47, 0), P(cyl(3, 3, 6, 8), '#ffd23f', 1, 0, -47, 0),
      ]);
    }
    case 'piattaforma': return merge([
      P(cyl(18, 22, 10, 6), RUST, 0, 0, 0, 0), P(cyl(10, 12, 10, 6), RED, 0, 0, 8, 0), P(cyl(6, 6, 3, 6), '#ff7a3d', 0.9, 0, 14, 0),
      P(box(52, 3, 6), PLATE, 0, 0, -2, 0), P(box(6, 3, 44), PLATE, 0, 0, -2, 4),
      ...pair(() => box(6, 6, 6), '#2a1d22', 0, 26, -2, 0), P(cyl(4, 1, 12, 6), PLATE, 0, 0, -12, 0),
      ...[0, 1, 2, 3, 4, 5].map((k) => P(box(1.2, 1.2, 1.2), '#ff5a3a', 1, Math.cos(k * 1.047) * 20, 3, Math.sin(k * 1.047) * 20)),
    ]);
  }
  return merge([P(box(20, 20, 60), PLATE)]);
}
export function subGeometry(kind) {
  switch (kind) {
    case 'torretta': return merge([P(cyl(3.2, 4, 2.4, 8), PLATE, 0, 0, 0, 0), P(box(4.2, 2.4, 4.2), '#6a4a44', 0, 0, 2.2, 0), ...pair(() => box(0.6, 0.6, 5.5), '#1d222c', 0, 1, 2.4, 3), P(box(1.6, 0.8, 0.6), '#ff7a3d', 1, 0, 3, 2.1)]);
    case 'scudo': return merge([P(cyl(4, 5, 3, 8), PLATE, 0, 0, 0, 0), P(sph(4.6, 10, 6), '#7fe8ff', 0.9, 0, 3, 0, 0, 0, 0, 1, 0.8, 1), ...[0, 1, 2].map((k) => P(box(0.8, 7, 0.8), '#cfe6ff', 0.3, Math.cos(k * 2.09) * 4.6, 3, Math.sin(k * 2.09) * 4.6))]);
    case 'motore': return merge([P(cyl(5.5, 6.5, 6, 10), '#2a2e38', 0, 0, 0, -2, H), P(cyl(4.6, 4.6, 0.6, 10), '#ff9a3d', 1, 0, 0, -5.2, H)]);
    case 'hangar': return merge([P(box(13, 9, 14), PLATE, 0, 0, 0, 0), P(box(10, 6, 0.6), '#140d10', 0, 0, -0.6, 7.1), ...[-4, 0, 4].map((x) => P(box(1, 0.6, 0.6), '#ffd23f', 1, x, 3.6, 7.2))]);
  }
  return merge([P(box(4, 4, 4), PLATE)]);
}
// broken stump left when a subsystem dies
export function wreckGeometry() { return merge([P(cyl(2.5, 4, 1.6, 6), '#1b1b20', 0), P(box(1.2, 1.2, 1.2), '#ff5a1a', 0.8, 0, 0.8, 0)]); }

// ---------- asteroids: lumpy icosahedra, three variants (deterministic noise)
export function rockGeometry(v) {
  let g = new THREE.IcosahedronGeometry(1, 1); if (g.index) g = g.toNonIndexed();
  const p = g.attributes.position, seen = new Map();
  const hash = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + v * 19.17) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let f = seen.get(k); if (f == null) { f = 0.72 + hash(x, y, z) * 0.5; seen.set(k, f); }
    p.setXYZ(i, x * f * (v === 1 ? 1.25 : 1), y * f * (v === 2 ? 0.75 : 1), z * f);
  }
  g.deleteAttribute('uv'); g.computeVertexNormals();
  // a little colour variation per face (darker craters)
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) { const c = 0.72 + hash(i, v, 3) * 0.32; for (let k = 0; k < 3; k++) col.set([c, c * 0.98, c * 0.95], (i + k) * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
export function missileGeometry() {
  return merge([P(cyl(0.22, 0.22, 2.2, 6), '#e8ecf2', 0, 0, 0, 0, H), P(cone(0.22, 0.6, 6), '#ff4f5e', 0.6, 0, 0, 1.4, H), ...[0, 1, 2, 3].map((k) => P(box(0.05, 0.6, 0.5), '#8a93a3', 0, Math.cos(k * H) * 0.25, Math.sin(k * H) * 0.25, -0.9, 0, 0, k * H)), P(cyl(0.18, 0.18, 0.1, 6), '#ffd27a', 1, 0, 0, -1.15, H)]);
}
export { PAINT };
