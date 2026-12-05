// Raffica — chunky low-poly models built from primitives. Every Guasto is ONE merged geometry with a
// vertex colour and a per-vertex "glow" (emissive amount), drawn with one InstancedMesh per type. Models
// face +x (the simulation's angle 0) and have radius ~1 (the instance scale is the enemy's radius).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tc = new THREE.Color();
// one coloured part: geometry, colour, glow 0..1, then position / rotation / scale
function P(geo, color, glow = 0, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(m);
  const n = g.attributes.position.count, col = new Float32Array(n * 3), gl = new Float32Array(n);
  tc.set(color);
  for (let i = 0; i < n; i++) { col[i * 3] = tc.r; col[i * 3 + 1] = tc.g; col[i * 3 + 2] = tc.b; gl[i] = glow; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('glow', new THREE.BufferAttribute(gl, 1));
  return g;
}
const merge = (parts) => { const g = mergeGeometries(parts); g.computeBoundingSphere(); return g; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
const sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
const cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s);
const ico = (r, d = 0) => new THREE.IcosahedronGeometry(r, d);
const oct = (r) => new THREE.OctahedronGeometry(r, 0);
const H = Math.PI / 2;

// Lambert + vertex colours + per-vertex glow (and the instance colour for hit flashes / elite tints)
export function glowMaterial(o = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...o });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * 1.6;');
  };
  m.customProgramCacheKey = () => 'raffica-glow';
  return m;
}

// ---------- the Guasti (radius 1, forward +x, feet on y = 0)
export function enemyGeometry(type, c) {
  const dark = '#22252e', mid = '#3a3f4c', hot = c;
  switch (type) {
    case 'rotella': { // a spiky gear rolling on its edge-less belly
      const parts = [P(cyl(0.85, 0.85, 0.5, 10), hot, 0.15, 0, 0.45, 0), P(cyl(0.45, 0.45, 0.56, 8), dark, 0, 0, 0.45, 0), P(sph(0.26), '#ffffff', 1, 0.45, 0.72, 0)];
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; parts.push(P(box(0.32, 0.42, 0.32), hot, 0.2, Math.cos(a) * 0.95, 0.45, Math.sin(a) * 0.95, 0, -a, 0)); }
      return merge(parts);
    }
    case 'sputa': return merge([
      P(sph(0.85, 9, 7), hot, 0.12, 0, 0.75, 0, 0, 0, 0, 1, 0.8, 1), P(cyl(0.9, 1, 0.3, 9), dark, 0, 0, 0.2, 0),
      P(cyl(0.32, 0.4, 0.9, 8), mid, 0, 0.8, 0.85, 0, 0, 0, -H), P(cyl(0.26, 0.26, 0.1, 8), '#ffffff', 1, 1.27, 0.85, 0, 0, 0, -H),
      P(sph(0.18), '#fff', 1, 0.42, 1.25, 0.3), P(sph(0.18), '#fff', 1, 0.42, 1.25, -0.3),
    ]);
    case 'ariete': return merge([
      P(box(1.7, 0.9, 1.3), hot, 0.08, -0.1, 0.6, 0), P(box(1.2, 0.5, 1.4), dark, 0, -0.2, 0.15, 0), P(box(0.5, 0.7, 1.45), mid, 0, 0.75, 0.6, 0),
      P(cone(0.28, 0.9, 6), '#ffd23f', 0.5, 1.15, 0.8, 0.45, 0, 0, -H), P(cone(0.28, 0.9, 6), '#ffd23f', 0.5, 1.15, 0.8, -0.45, 0, 0, -H),
      P(box(0.12, 0.18, 0.9), '#ffffff', 1, 1.02, 0.95, 0),
    ]);
    case 'botto': return merge([
      P(sph(0.8, 10, 8), hot, 0.25, 0, 0.8, 0), P(cyl(0.83, 0.83, 0.18, 10), dark, 0, 0, 0.8, 0), P(cyl(0.12, 0.16, 0.4, 6), mid, 0, 0, 1.65, 0), P(sph(0.16), '#ffe14d', 1, 0, 1.9, 0),
      P(sph(0.14), '#fff', 1, 0.62, 0.95, 0.25), P(sph(0.14), '#fff', 1, 0.62, 0.95, -0.25),
    ]);
    case 'scudato': return merge([
      P(box(1.1, 1.1, 1.1), mid, 0, -0.2, 0.7, 0), P(box(0.8, 0.4, 0.8), hot, 0.15, -0.2, 1.45, 0), P(box(0.2, 0.2, 0.6), '#ffffff', 1, 0.36, 1.45, 0),
      // the front shield: a bent plate with glowing rims
      P(box(0.18, 1.3, 0.9), hot, 0.45, 0.8, 0.8, 0), P(box(0.18, 1.3, 0.7), hot, 0.45, 0.62, 0.8, 0.75, 0, -0.55, 0), P(box(0.18, 1.3, 0.7), hot, 0.45, 0.62, 0.8, -0.75, 0, 0.55, 0),
      P(box(0.22, 0.1, 2.1), '#ffffff', 1, 0.78, 1.47, 0),
    ]);
    case 'nido': {
      const parts = [P(cyl(1, 1.15, 0.5, 6), dark, 0, 0, 0.25, 0), P(cyl(0.85, 1, 0.6, 6), hot, 0.1, 0, 0.8, 0), P(cyl(0.6, 0.85, 0.55, 6), hot, 0.1, 0, 1.35, 0), P(cone(0.6, 0.6, 6), hot, 0.1, 0, 1.9, 0), P(sph(0.38, 8, 6), '#eaffb0', 1, 0, 1.05, 0, 0, 0, 0, 1.6, 0.8, 1.6)];
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; parts.push(P(box(0.22, 0.22, 0.22), '#eaffb0', 0.9, Math.cos(a) * 0.86, 0.8, Math.sin(a) * 0.86)); }
      return merge(parts);
    }
    case 'saldatore': return merge([
      P(ico(0.7, 0), hot, 0.15, 0, 1.0, 0), P(cyl(0.9, 0.9, 0.1, 10), mid, 0, 0, 1.0, 0), P(cyl(0.08, 0.08, 0.7, 5), dark, 0, 0.6, 0.8, 0, 0, 0, -H - 0.5),
      P(cone(0.16, 0.35, 6), '#ffffff', 1, 0.95, 0.55, 0, 0, 0, -H - 0.5), P(sph(0.2), '#ffffff', 1, 0.5, 1.15, 0),
    ]);
    case 'cecchino': return merge([
      P(cyl(0.06, 0.08, 1.2, 5), dark, 0, -0.35, 0.55, 0.35, 0.4, 0, 0.3), P(cyl(0.06, 0.08, 1.2, 5), dark, 0, -0.35, 0.55, -0.35, -0.4, 0, 0.3), P(cyl(0.06, 0.08, 1.2, 5), dark, 0, 0.35, 0.55, 0, 0, 0, -0.35),
      P(box(0.9, 0.55, 0.6), hot, 0.12, 0, 1.25, 0), P(cyl(0.11, 0.14, 1.6, 6), mid, 0, 1.15, 1.3, 0, 0, 0, -H), P(sph(0.2), '#ffffff', 1, 1.95, 1.3, 0), P(sph(0.17), '#ffffff', 1, 0.2, 1.5, 0.25),
    ]);
  }
  return merge([P(sph(0.8), hot, 0.3, 0, 0.8, 0)]);
}

// ---------- the player's maintenance bot (separate meshes so each seat has its own colours)
export function playerModel(shell, glowCol) {
  const g = new THREE.Group();
  const m = (c, e = 0, ec) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, emissive: ec || c, emissiveIntensity: e });
  const body = new THREE.Group(); g.add(body);
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); body.add(o); return o; };
  const sc = m(shell[0], 0.12), dk = m(shell[1]), gl = m(glowCol || shell[2], 1.4, glowCol || shell[2]);
  add(box(0.95, 0.42, 0.85), dk, 0, 0.26, 0);            // chassis
  add(box(0.3, 0.32, 1.05), dk, -0.05, 0.2, 0);           // treads
  add(new THREE.CylinderGeometry(0.46, 0.52, 0.5, 8), sc, 0, 0.7, 0);          // shell
  add(new THREE.SphereGeometry(0.4, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), sc, 0, 0.94, 0); // dome
  add(box(0.18, 0.14, 0.5), gl, 0.38, 0.98, 0);           // visor
  const gun = new THREE.Group(); gun.position.set(0.2, 0.68, 0); body.add(gun);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.75, 7), m('#3a3f4c')); barrel.rotation.z = -H; barrel.position.x = 0.45; gun.add(barrel);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 7), gl); tip.rotation.z = -H; tip.position.x = 0.84; gun.add(tip);
  const ant = add(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 4), dk, -0.22, 1.25, 0.12);
  add(new THREE.SphereGeometry(0.07, 6, 4), gl, -0.22, 1.48, 0.12);
  g.userData = { body, gun, tip, gl, sc, ant };
  return g;
}

// ---------- bosses
export function bossModel(id, color) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const mat = glowMaterial();
  const parts = [];
  if (id === 'trebbia') {
    parts.push(P(cyl(2.1, 2.3, 1.1, 12), '#3a3f4c', 0, 0, 0.6, 0), P(cyl(1.7, 2.0, 0.9, 12), color, 0.1, 0, 1.5, 0), P(cyl(0.9, 1.2, 0.8, 10), '#22252e', 0, 0, 2.3, 0), P(sph(0.7, 10, 8), '#fff2a0', 0.6, 0, 2.75, 0));
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; parts.push(P(box(0.5, 0.5, 0.25), '#ffd23f', 0.12, Math.cos(a) * 2.2, 1.15, Math.sin(a) * 2.2, 0, -a, 0)); }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; parts.push(P(sph(0.16), '#ffffff', 1, Math.cos(a) * 1.75, 1.85, Math.sin(a) * 1.75)); }
  } else if (id === 'alveare') {
    parts.push(P(cyl(2.3, 2.5, 0.8, 6), '#22252e', 0, 0, 0.4, 0), P(cyl(2.0, 2.3, 1.2, 6), color, 0.08, 0, 1.4, 0), P(cyl(1.5, 2.0, 1.1, 6), color, 0.08, 0, 2.5, 0), P(cyl(0.9, 1.5, 0.9, 6), color, 0.08, 0, 3.5, 0), P(sph(0.9, 8, 6), '#eaffb0', 1, 0, 2.1, 0, 0, 0, 0, 1.5, 0.7, 1.5));
    for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + k * 0.5, r = 2.15 - k * 0.42; parts.push(P(cyl(0.22, 0.22, 0.2, 6), '#eaffb0', 0.9, Math.cos(a) * r, 1.3 + k * 1.05, Math.sin(a) * r, H, 0, a)); }
  } else {
    parts.push(P(oct(1.3), color, 0.25, 0, 2.4, 0, 0, 0, 0, 1, 1.5, 1), P(oct(0.6), '#ffffff', 1, 0, 2.4, 0), P(cyl(0.3, 0.6, 0.4, 6), '#22252e', 0, 0, 0.3, 0));
  }
  const core = new THREE.Mesh(merge(parts), mat); body.add(core);
  const ud = g.userData = { body, core, mat };
  if (id === 'custode') {
    const rm = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.07, 4, 32), rm); r1.position.y = 2.4; r1.rotation.x = H; body.add(r1);
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.06, 4, 32), rm); r2.position.y = 2.4; body.add(r2);
    const crown = new THREE.Mesh(merge([0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * Math.PI * 2; return P(cone(0.16, 0.5, 4), '#ffd23f', 1, Math.cos(a) * 0.45, 4.6, Math.sin(a) * 0.45); })), mat); body.add(crown);
    ud.rings = [r1, r2]; ud.crown = crown;
  }
  if (id === 'alveare') {
    const sm = new THREE.MeshBasicMaterial({ color: '#a6ff4d', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
    const sh = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2, 1), sm); sh.position.y = 2; body.add(sh); ud.shield = sh;
  }
  return g;
}

// ---------- props and pickups (single geometries, coloured per instance / material)
export const pickupGeometry = {
  nut: () => merge([P(cyl(0.22, 0.22, 0.12, 6), '#ffd23f', 0.8, 0, 0, 0, H, 0, 0)]),
  crate: () => merge([P(box(0.8, 0.6, 0.8), '#2a2f3a', 0, 0, 0, 0), P(box(0.84, 0.14, 0.84), '#ffffff', 1, 0, 0.12, 0), P(box(0.3, 0.3, 0.86), '#ffffff', 1, 0, 0, 0)]),
  med: () => merge([P(box(0.6, 0.4, 0.6), '#f4f6ff', 0.2, 0, 0, 0), P(box(0.42, 0.42, 0.14), '#ff3b5c', 1, 0, 0, 0), P(box(0.14, 0.42, 0.42), '#ff3b5c', 1, 0, 0, 0)]),
};
export function barrelGeometry() { return merge([P(cyl(0.45, 0.45, 1, 10), '#c8261e', 0.12, 0, 0.5, 0), P(cyl(0.47, 0.47, 0.12, 10), '#ffd23f', 0.8, 0, 0.3, 0), P(cyl(0.47, 0.47, 0.12, 10), '#ffd23f', 0.8, 0, 0.75, 0), P(cyl(0.2, 0.2, 0.08, 8), '#22252e', 0, 0.15, 1.02, 0)]); }
export function turretModel(color) {
  const g = new THREE.Group();
  const m = glowMaterial();
  g.add(new THREE.Mesh(merge([P(cyl(0.5, 0.6, 0.3, 8), '#3a3f4c', 0, 0, 0.15, 0), P(cyl(0.15, 0.15, 0.5, 6), '#22252e', 0, 0, 0.5, 0)]), m));
  const head = new THREE.Mesh(merge([P(box(0.55, 0.35, 0.45), color, 0.25, 0, 0.85, 0), P(cyl(0.08, 0.08, 0.6, 6), '#22252e', 0, 0.45, 0.85, 0, 0, 0, -H), P(sph(0.09), '#ffffff', 1, 0.75, 0.85, 0)]), m);
  g.add(head); g.userData.head = head;
  return g;
}
export function mineModel() { return new THREE.Mesh(merge([P(cyl(0.45, 0.5, 0.2, 10), '#3a3f4c', 0, 0, 0.1, 0), P(sph(0.22, 8, 6), '#ff4fd8', 1, 0, 0.25, 0)]), glowMaterial()); }
