// Assalto Baso — the Isola map's view plugin (three.js), loaded through map.view by game.js. attach(view, sim)
// returns { update, dispose } and draws:
//   • the props (pines, oaks, palms, bushes, rocks) as instanced meshes with two levels of detail: every
//     ~0.2 s (or after the camera moved a few metres) each prop goes to the detailed mesh when close, to the
//     low-poly one further away, and is culled past the fog (distances by graphics tier);
//   • the sea: a wide translucent plane at the water level over a dark deep floor, to the horizon;
//   • draw distance and fog by tier (low: short fog, far plane 340 m).
// propsLayer() is reusable by any terrain map with map.props.
import * as THREE from 'three';
import { Inst, mergeGeometries } from '../view.js';

const lin = (hex) => new THREE.Color(hex);
function tint(geo, hex) { const c = lin(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; }
const clean = (g) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'color'].includes(k)) o.deleteAttribute(k); return o; };
const merge = (list) => mergeGeometries(list.map(clean));

// the geometries of each kind: [detailed, low]
export function propGeometries() {
  const trunk = (h, r = 0.18, col = '#6e4f33') => tint(new THREE.CylinderGeometry(r * 0.8, r, h, 6).translate(0, h / 2, 0), col);
  const pineHi = merge([trunk(2.2), tint(new THREE.ConeGeometry(2.3, 3, 9).translate(0, 3.4, 0), '#2f6b3a'), tint(new THREE.ConeGeometry(1.8, 2.6, 9).translate(0, 4.9, 0), '#367a41'), tint(new THREE.ConeGeometry(1.2, 2.2, 9).translate(0, 6.2, 0), '#3d8748')]);
  const pineLo = merge([trunk(1.6, 0.2), tint(new THREE.ConeGeometry(2.2, 6, 5).translate(0, 4.6, 0), '#336f3d')]);
  const oakHi = merge([trunk(2.6, 0.26), tint(new THREE.IcosahedronGeometry(2.4, 1).scale(1.1, 0.85, 1.1).translate(0, 4.2, 0), '#4f8a3a'), tint(new THREE.IcosahedronGeometry(1.5, 1).translate(0.9, 5.2, 0.4), '#5a9844')]);
  const oakLo = merge([trunk(2.4, 0.3), tint(new THREE.IcosahedronGeometry(2.5, 0).scale(1.1, 0.85, 1.1).translate(0, 4.3, 0), '#538c3d')]);
  const fronds = (n, seg) => { const L = []; for (let k = 0; k < n; k++) { const f = new THREE.BoxGeometry(0.5, 0.06, 2.6, 1, 1, seg).translate(0, 0, 1.4); f.rotateX(0.35); f.rotateY((k / n) * Math.PI * 2); L.push(tint(f.translate(0, 6.1, 0), k % 2 ? '#4e9a3e' : '#5aa848')); } return L; };
  const palmHi = merge([tint(new THREE.CylinderGeometry(0.16, 0.24, 6.2, 7).translate(0, 3.1, 0), '#8a6a48'), ...fronds(7, 2)]);
  const palmLo = merge([tint(new THREE.CylinderGeometry(0.16, 0.24, 6.2, 4).translate(0, 3.1, 0), '#8a6a48'), tint(new THREE.ConeGeometry(2.4, 0.8, 6).translate(0, 6.1, 0), '#55a044')]);
  const bush = merge([tint(new THREE.IcosahedronGeometry(0.9, 0).scale(1.2, 0.75, 1.1).translate(0, 0.45, 0), '#4c8a3c')]);
  const rockHi = merge([tint(new THREE.DodecahedronGeometry(1, 1).scale(1.0, 0.75, 0.9).translate(0, 0.35, 0), '#8f8b84')]);
  const rockLo = merge([tint(new THREE.DodecahedronGeometry(1, 0).scale(1.0, 0.75, 0.9).translate(0, 0.35, 0), '#8f8b84')]);
  return { pine: [pineHi, pineLo], oak: [oakHi, oakLo], palm: [palmHi, palmLo], bush: [bush, null], rock: [rockHi, rockLo] };
}

// a LOD-ed instanced layer over a list of props { k, x, y, z, s, r }
export function propsLayer(view, props, o = {}) {
  const tier = view.tier, hi = tier === 'high', low = tier === 'low';
  const near = o.near ?? (hi ? 110 : low ? 55 : 80), cull = o.cull ?? (hi ? 640 : low ? 330 : 500), bushCull = low ? 60 : 130;
  const G = propGeometries(), group = new THREE.Group();
  view.scene.add(group);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true });
  const count = {}; for (const p of props) count[p.k] = (count[p.k] || 0) + 1;
  const L = {};
  for (const k in G) {
    if (!count[k]) continue;
    L[k] = [new Inst(group, G[k][0], mat, count[k], { shadow: hi, receive: false }), G[k][1] ? new Inst(group, G[k][1], mat, count[k]) : null];
  }
  // per-prop tint (fixed)
  const tints = props.map((p, i) => 0.86 + ((i * 2654435761) % 1000) / 1000 * 0.24);
  let lx = 1e9, lz = 1e9, t = 0;
  const refresh = (cx, cz) => {
    for (const k in L) { L[k][0].begin(); L[k][1]?.begin(); }
    for (let i = 0; i < props.length; i++) {
      const p = props[i], d = Math.hypot(p.x - cx, p.z - cz), lay = L[p.k];
      if (!lay || d > (p.k === 'bush' ? bushCull : cull)) continue;
      const m = d < near || !lay[1] ? lay[0] : lay[1], s = p.s, c = tints[i];
      if (p.k === 'rock') m.put(p.x, p.y, p.z, p.r, s * 1.6, s * 1.4, s * 1.5, c, c, c, Math.sin(p.r * 3) * 0.2, Math.cos(p.r * 5) * 0.2);
      else m.put(p.x, p.y - 0.15, p.z, p.r, s, s, s, c, c, c);
    }
    for (const k in L) { L[k][0].end(); L[k][1]?.end(); }
  };
  return {
    group, layers: L,
    update(cs, dt) {
      t -= dt;
      if (t > 0 && Math.hypot(cs.x - lx, cs.z - lz) < 6) return;
      t = 0.2; lx = cs.x; lz = cs.z; refresh(cs.x, cs.z);
    },
    stats() { const out = {}; for (const k in L) out[k] = [L[k][0].m.count, L[k][1]?.m.count || 0]; return out; },
    dispose() { group.traverse((x) => x.geometry?.dispose?.()); mat.dispose(); view.scene.remove(group); },
  };
}

export function attach(view, S) {
  const map = S.map, scene = view.scene, tier = view.tier;
  // draw distance and fog by tier
  const far = tier === 'low' ? 340 : tier === 'high' ? 700 : 520;
  view.cam.far = far; view.cam.updateProjectionMatrix();
  if (scene.fog) { scene.fog.near = far * (tier === 'low' ? 0.18 : 0.22); scene.fog.far = far * 0.95; }
  // the sea and the deep floor
  const y = map.waterY ?? 0, cx = map.W / 2, cz = map.D / 2;
  const seaMat = tier === 'low' ? new THREE.MeshStandardMaterial({ color: '#2f7896', roughness: 0.25, metalness: 0.05 })
    : new THREE.MeshPhysicalMaterial({ color: '#2e7a98', roughness: 0.12, metalness: 0.05, clearcoat: 0.8, transparent: true, opacity: 0.8, depthWrite: false });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), seaMat);
  sea.position.set(cx, y, cz); sea.renderOrder = 2; scene.add(sea);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#173c52' }));
  floor.position.set(cx, (map.hooks?.sea?.deep ?? -9) - 0.6, cz); scene.add(floor);
  const props = propsLayer(view, map.props || []);
  const cs0 = { x: S.players[view.me]?.x || cx, z: S.players[view.me]?.z || cz };
  props.update(cs0, 1);
  let tt = 0;
  return {
    props, sea,
    update(v, dt) {
      tt += dt;
      const cs = v.camState;
      props.update(cs, dt);
      // the sea follows the camera (its plane is huge but keep it centred for precision) and breathes a little
      sea.position.x = cs.x; sea.position.z = cs.z; sea.position.y = y + Math.sin(tt * 0.6) * 0.04;
      floor.position.x = cs.x; floor.position.z = cs.z;
    },
    dispose() { props.dispose(); sea.geometry.dispose(); floor.geometry.dispose(); },
  };
}
