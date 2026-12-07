// Assalto Baso — the Conquista view plugin (three.js): the vehicles (vehicles/view.js), the flags (pole, a cloth
// in the owner's colour that climbs with the capture, a ring on the ground showing the capture area), the dirt
// roads of the map (map.roads, a ribbon draped over the terrain) and the tree crowns (map.deco.trees; the trunks
// are boxes of the map). Map-agnostic: draws whatever the map data carries.
import * as THREE from 'three';
import { attach as attachVehicles } from '../vehicles/view.js';
import { TEAMS } from '../meta.js';
import './conquista.css';

const teamHex = (t) => (t === 0 || t === 1 ? TEAMS[t].color : '#e8e4da');

function roadMesh(S, roads, low) {
  const W = S.world, pos = [], idx = [], half = 2.6, step = low ? 3 : 2;
  for (const R of roads) {
    // resample the polyline every `step` metres
    const pts = [];
    for (let i = 0; i + 1 < R.length; i++) {
      const [ax, az] = R[i], [bx, bz] = R[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / step));
      for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    pts.push(R[R.length - 1]);
    const base = pos.length / 3;
    pts.forEach(([x, z], k) => {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      for (const s of [-1, 1]) { const px = x + nx * half * s, pz = z + nz * half * s; pos.push(px, Math.max(W.ground(px, pz), W.ground(x, z)) + 0.1, pz); }
      if (k > 0) { const j = base + k * 2; idx.push(j - 2, j - 1, j, j - 1, j + 1, j); }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: '#8e7a5a', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = !low;
  return mesh;
}

function trees(S, list, tier) {
  const group = new THREE.Group(), low = tier === 'low', C = new THREE.Color(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3();
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 });
  const kinds = [new THREE.IcosahedronGeometry(1.9, low ? 0 : 1), new THREE.ConeGeometry(1.6, 4.2, low ? 6 : 9)];
  for (let k = 0; k < 2; k++) {
    const L = list.filter((t) => (t[4] | 0) === k); if (!L.length) continue;
    const I = new THREE.InstancedMesh(kinds[k], mat, L.length);
    L.forEach(([x, y, z, s], i) => {
      V.set(x, y + (k ? 2.4 + 2.1 : 2.6 + 1.5) * s, z); Sc.set(s, s * (k ? 1 : 0.9), s); Q.setFromAxisAngle(V.clone().set(0, 1, 0), (x * 7 + z * 3) % 6.28);
      M.compose(V, Q, Sc); I.setMatrixAt(i, M);
      C.set(k ? '#3f6b3c' : '#5c8a43').offsetHSL(((x * 13 + z * 7) % 10) / 300, 0, ((x * 3 + z * 11) % 10) / 120 - 0.04); I.setColorAt(i, C);
    });
    I.castShadow = tier === 'high'; I.receiveShadow = false;
    group.add(I);
  }
  return group;
}

export function attach(view, S) {
  const scene = view.scene, low = view.tier === 'low', group = new THREE.Group();
  scene.add(group);
  const veh = attachVehicles(view, S);
  const map = S.map;
  if (map.roads?.length) group.add(roadMesh(S, map.roads, low));
  if (map.deco?.trees?.length) group.add(trees(S, map.deco.trees, view.tier));
  // flags
  const poleM = new THREE.MeshStandardMaterial({ color: '#d8d6cf', roughness: 0.4, metalness: 0.6 });
  const flags = (S.cq?.flags || []).map((f) => {
    const g = new THREE.Group(); g.position.set(f.x, f.y, f.z); group.add(g);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 7, 8), poleM); pole.position.y = 3.5; g.add(pole);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), poleM); knob.position.y = 7.05; g.add(knob);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.75, 0.35, 12), new THREE.MeshStandardMaterial({ color: '#8f8a80', roughness: 0.9 })); base.position.y = 0.1; g.add(base);
    const clothM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide });
    const cg = new THREE.PlaneGeometry(1.8, 1.1, low ? 1 : 8, 1); cg.translate(0.9, 0, 0);
    const cloth = new THREE.Mesh(cg, clothM); g.add(cloth);
    const x0 = Float32Array.from(cg.attributes.position.array);
    // the capture ring, draped over the ground
    const seg = 64, rp = [], ri = [];
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      for (const r of [f.r - 0.5, f.r]) { const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r; rp.push(x - f.x, S.world.ground(x, z) - f.y + 0.12, z - f.z); }
      if (k > 0) { const j = k * 2; ri.push(j - 2, j, j - 1, j - 1, j, j + 1); }
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setIndex(ri); rg.computeVertexNormals();
    const ringM = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 });
    g.add(new THREE.Mesh(rg, ringM));
    return { f, g, cloth, clothM, ringM, cg, x0, ph: f.x * 0.3 };
  });
  return {
    update(v, dt) {
      veh.update(v, dt);
      for (const F of flags) {
        const f = F.f, side = f.v > 0.001 ? 0 : f.v < -0.001 ? 1 : -1;
        F.clothM.color.set(teamHex(f.own >= 0 ? f.own : side >= 0 && Math.abs(f.v) > 0.02 ? side : -1));
        if (f.own < 0 && side >= 0) F.clothM.color.lerp(new THREE.Color('#ffffff'), 1 - Math.abs(f.v));
        F.ringM.color.set(teamHex(f.own));
        F.cloth.position.y = 1.2 + Math.abs(f.v) * 5.2 + (f.own < 0 && Math.abs(f.v) < 0.02 ? 2.6 : 0);
        F.cloth.rotation.y = Math.sin(v.t * 0.3 + F.ph) * 0.6;
        if (!low) { const P = F.cg.attributes.position; for (let i = 0; i < P.count; i++) { const x = F.x0[i * 3]; P.setZ(i, Math.sin(v.t * 6 + x * 2.6 + F.ph) * 0.12 * x); } P.needsUpdate = true; }
      }
    },
    onEvent(v, e) { veh.onEvent?.(v, e); },
    dispose(v) {
      veh.dispose?.(v);
      scene.remove(group);
      group.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    },
  };
}
