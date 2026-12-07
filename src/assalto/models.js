// Assalto Baso — procedural low-poly models with bevels (rounded boxes) and PBR materials: the squad
// figures (parts for instancing), the five guns + the knife + grenades for the first-person view and for the
// figures, the device of the Bomba mode, range targets. Stylised and non-gory: helmets with visors, no faces.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { skinOf } from './meta.js';

export const rbox = (w, h, d, r = 0.02, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
const tr = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
// paint a geometry with a vertex colour (so merged parts keep their tones under instance colours)
export function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const merge = (list) => { const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)), false); g.computeVertexNormals(); return g; };

// ───────── figure parts (pivot at the joint; units m). White = tinted by the team colour per instance.
export function figureParts() {
  const W = '#ffffff', D = '#2b2f38', G = '#4a505c';
  return {
    torso: merge([paint(rbox(0.5, 0.58, 0.3, 0.07, 3), W), paint(tr(rbox(0.36, 0.42, 0.16, 0.04), 0, 0.02, 0.2), G), paint(tr(rbox(0.52, 0.1, 0.32, 0.03), 0, -0.3, 0), D)]),      // vest + backpack + belt
    head: merge([paint(rbox(0.32, 0.3, 0.32, 0.12, 3), W), paint(tr(rbox(0.36, 0.08, 0.38, 0.04), 0, 0.12, 0), W)]),                              // helmet
    visor: paint(tr(rbox(0.26, 0.09, 0.06, 0.03), 0, -0.01, -0.16), '#ffffff'),
    arm: merge([paint(tr(rbox(0.14, 0.34, 0.14, 0.05), 0, -0.15, 0), W), paint(tr(rbox(0.12, 0.3, 0.12, 0.04), 0, -0.45, 0), G), paint(tr(rbox(0.12, 0.1, 0.12, 0.04), 0, -0.63, 0), D)]),
    leg: merge([paint(tr(rbox(0.17, 0.42, 0.18, 0.05), 0, -0.2, 0), G), paint(tr(rbox(0.15, 0.4, 0.16, 0.04), 0, -0.6, 0), D), paint(tr(rbox(0.16, 0.1, 0.26, 0.03), 0, -0.84, -0.04), '#1b1d22')]),
    gun: merge([paint(rbox(0.07, 0.12, 0.62, 0.02), '#2a2d33'), paint(tr(rbox(0.05, 0.16, 0.08, 0.02), 0, -0.1, 0.08), '#2a2d33')]),
  };
}

// ───────── zombie parts (same pivots as the figures): ragged shirt, bare head with a jaw and a tuft, bony
// arms, trousers and shoes. White parts take the per-instance colour (shirt / skin by type). No gore.
export function zombieParts() {
  const W = '#ffffff', P = '#d9d4c8', T = '#6f6a5e', S = '#3a3530';
  return {
    torso: merge([paint(rbox(0.46, 0.56, 0.27, 0.06, 3), W), paint(tr(rbox(0.48, 0.12, 0.29, 0.03), 0, -0.24, 0), T), paint(tr(rbox(0.16, 0.2, 0.05, 0.02), 0.1, -0.08, -0.13, 0, 0, 0.3), P), paint(tr(rbox(0.12, 0.14, 0.05, 0.02), -0.12, 0.12, -0.13, 0, 0, -0.4), P)]),
    head: merge([paint(rbox(0.27, 0.29, 0.27, 0.09, 3), W), paint(tr(rbox(0.22, 0.08, 0.2, 0.03), 0, -0.13, -0.03), P), paint(tr(rbox(0.2, 0.07, 0.22, 0.03), 0.02, 0.15, 0.02, 0, 0, 0.2), S)]),
    arm: merge([paint(tr(rbox(0.13, 0.3, 0.13, 0.05), 0, -0.14, 0), W), paint(tr(rbox(0.1, 0.3, 0.1, 0.04), 0, -0.44, 0), P), paint(tr(rbox(0.11, 0.11, 0.08, 0.03), 0, -0.63, 0), P)]),
    leg: merge([paint(tr(rbox(0.17, 0.44, 0.18, 0.05), 0, -0.2, 0), T), paint(tr(rbox(0.15, 0.4, 0.16, 0.04), 0, -0.6, 0), T), paint(tr(rbox(0.16, 0.1, 0.26, 0.03), 0, -0.84, -0.04), S)]),
  };
}

// ───────── first-person weapons. Returns a Group with userData.muzzle (Object3D) and the materials to skin.
const MAT = {};
function mats(skin) {
  const k = skin.id;
  if (MAT[k]) return MAT[k];
  return (MAT[k] = {
    body: new THREE.MeshStandardMaterial({ color: skin.body, roughness: 0.45, metalness: 0.55 }),
    trim: new THREE.MeshStandardMaterial({ color: skin.trim, roughness: 0.6, metalness: 0.3 }),
    dark: new THREE.MeshStandardMaterial({ color: '#1c1e23', roughness: 0.5, metalness: 0.7 }),
    glow: new THREE.MeshStandardMaterial({ color: skin.glow, emissive: skin.glow, emissiveIntensity: 1.6, roughness: 0.3 }),
    grip: new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.85, metalness: 0 }),
    lens: new THREE.MeshPhysicalMaterial({ color: '#1d3b5c', roughness: 0.05, metalness: 0.2, clearcoat: 1, emissive: '#0a1a30', emissiveIntensity: 0.6 }),
  });
}
const cyl = (r, l, seg = 10) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2);
function part(g, geo, m, x, y, z) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; }

// first-person models added by other packages: WEAPON_MODELS[id] = ({ g, M, part, rbox, cyl, glove, sleeve, muzzle, THREE }) => {...}
export const WEAPON_MODELS = {};
export function weaponModel(id, skinId = 'base', team = '#ff7a2f') {
  const s = skinOf(skinId), M = mats(s), g = new THREE.Group();
  const muzzle = new THREE.Object3D();
  const glove = new THREE.MeshStandardMaterial({ color: team, roughness: 0.75 });
  const sleeve = new THREE.MeshStandardMaterial({ color: '#2f343e', roughness: 0.9 });
  // hands: right on the grip, left on the fore-end (positions per gun)
  const hands = (gx, gy, gz, fx, fy, fz) => {
    part(g, rbox(0.075, 0.09, 0.11, 0.025), glove, gx, gy, gz);
    part(g, rbox(0.085, 0.085, 0.3, 0.03), sleeve, gx + 0.02, gy - 0.04, gz + 0.2).rotation.x = 0.25;
    part(g, rbox(0.08, 0.08, 0.11, 0.025), glove, fx, fy, fz);
    part(g, rbox(0.085, 0.085, 0.32, 0.03), sleeve, fx - 0.08, fy - 0.06, fz + 0.2).rotation.set(0.35, -0.5, 0);
  };
  if (WEAPON_MODELS[id]) WEAPON_MODELS[id]({ g, M, part, rbox, cyl, glove, sleeve, muzzle, THREE });
  else switch (id) {
    case 'vespa':
      part(g, rbox(0.045, 0.06, 0.22, 0.012), M.body, 0, 0.02, -0.05);
      part(g, rbox(0.04, 0.1, 0.06, 0.012), M.grip, 0, -0.045, 0.03).rotation.x = -0.2;
      part(g, rbox(0.03, 0.012, 0.18, 0.004), M.glow, 0, 0.056, -0.05);
      part(g, cyl(0.011, 0.03), M.dark, 0, 0.025, -0.175);
      muzzle.position.set(0, 0.025, -0.2);
      part(g, rbox(0.075, 0.09, 0.11, 0.025), glove, 0, -0.06, 0.04);
      part(g, rbox(0.085, 0.085, 0.3, 0.03), sleeve, 0.01, -0.09, 0.24).rotation.x = 0.25;
      part(g, rbox(0.075, 0.085, 0.1, 0.025), glove, -0.045, -0.06, 0.02);
      break;
    case 'zanzara':
      part(g, rbox(0.06, 0.09, 0.36, 0.015), M.body, 0, 0, -0.05);
      part(g, rbox(0.035, 0.16, 0.05, 0.01), M.dark, 0, -0.11, -0.08);                 // magazine
      part(g, rbox(0.045, 0.1, 0.06, 0.012), M.grip, 0, -0.08, 0.06).rotation.x = -0.25;
      part(g, rbox(0.04, 0.05, 0.16, 0.012), M.trim, 0, -0.005, 0.2);                  // stock
      part(g, cyl(0.016, 0.12), M.dark, 0, 0.01, -0.28);
      part(g, rbox(0.012, 0.012, 0.22, 0.004), M.glow, 0.031, 0.01, -0.05);
      part(g, rbox(0.03, 0.035, 0.06, 0.008), M.lens, 0, 0.065, -0.02);
      muzzle.position.set(0, 0.01, -0.35);
      hands(0, -0.1, 0.07, -0.02, -0.04, -0.17);
      break;
    case 'grifone':
      part(g, rbox(0.065, 0.1, 0.5, 0.018), M.body, 0, 0, -0.08);
      part(g, rbox(0.04, 0.17, 0.07, 0.012), M.dark, 0, -0.12, -0.12).rotation.x = 0.18;
      part(g, rbox(0.045, 0.11, 0.06, 0.012), M.grip, 0, -0.09, 0.07).rotation.x = -0.25;
      part(g, rbox(0.055, 0.09, 0.22, 0.02), M.trim, 0, -0.01, 0.26);
      part(g, rbox(0.07, 0.07, 0.22, 0.015), M.trim, 0, -0.005, -0.28);                 // handguard
      part(g, cyl(0.014, 0.2), M.dark, 0, 0.005, -0.47);
      part(g, rbox(0.04, 0.05, 0.1, 0.01), M.dark, 0, 0.075, -0.06);
      part(g, rbox(0.032, 0.034, 0.012, 0.005), M.lens, 0, 0.08, -0.115);
      part(g, rbox(0.012, 0.012, 0.3, 0.004), M.glow, 0.035, 0.02, -0.1);
      muzzle.position.set(0, 0.005, -0.58);
      hands(0, -0.1, 0.08, -0.02, -0.05, -0.28);
      break;
    case 'tuono':
      part(g, rbox(0.07, 0.09, 0.42, 0.02), M.body, 0, 0, 0);
      part(g, cyl(0.022, 0.5), M.dark, 0, 0.02, -0.38);
      part(g, cyl(0.02, 0.44), M.dark, 0, -0.03, -0.34);
      part(g, rbox(0.075, 0.07, 0.16, 0.025), M.trim, 0, -0.035, -0.3);                 // pump
      part(g, rbox(0.05, 0.12, 0.26, 0.025), M.grip, 0, -0.04, 0.3).rotation.x = 0.15;
      part(g, rbox(0.014, 0.014, 0.2, 0.005), M.glow, 0.038, 0.01, -0.02);
      muzzle.position.set(0, 0.02, -0.64);
      hands(0, -0.09, 0.12, -0.02, -0.07, -0.3);
      break;
    case 'airone':
      part(g, rbox(0.06, 0.1, 0.62, 0.02), M.body, 0, 0, -0.04);
      part(g, cyl(0.016, 0.42), M.dark, 0, 0.01, -0.55);
      part(g, rbox(0.05, 0.12, 0.3, 0.03), M.trim, 0, -0.02, 0.36);
      part(g, rbox(0.045, 0.11, 0.06, 0.012), M.grip, 0, -0.09, 0.1).rotation.x = -0.25;
      part(g, cyl(0.032, 0.3, 14), M.dark, 0, 0.1, -0.06);                              // scope
      part(g, cyl(0.036, 0.04, 14), M.trim, 0, 0.1, -0.22);
      part(g, new THREE.CircleGeometry(0.03, 14), M.lens, 0, 0.1, -0.241).rotation.y = Math.PI;
      part(g, rbox(0.012, 0.012, 0.36, 0.004), M.glow, 0.033, 0.02, -0.1);
      muzzle.position.set(0, 0.01, -0.77);
      hands(0, -0.1, 0.1, -0.02, -0.05, -0.3);
      break;
    case 'lama': {
      part(g, rbox(0.035, 0.035, 0.12, 0.01), M.grip, 0, 0, 0.02);
      const b = part(g, merge([rbox(0.008, 0.04, 0.2, 0.004)]), M.body, 0, 0.004, -0.13);
      b.material = new THREE.MeshStandardMaterial({ color: '#c9d2dc', metalness: 0.9, roughness: 0.25 });
      part(g, rbox(0.05, 0.012, 0.012, 0.004), M.glow, 0, 0, -0.035);
      part(g, rbox(0.075, 0.09, 0.11, 0.025), glove, 0, -0.03, 0.03);
      part(g, rbox(0.085, 0.085, 0.3, 0.03), sleeve, 0.01, -0.06, 0.22).rotation.x = 0.25;
      muzzle.position.set(0, 0, -0.25);
      break;
    }
    case 'plasma': {   // Alieni: alien energy rifle (pickup)
      const gl = new THREE.MeshStandardMaterial({ color: '#7dffd8', emissive: '#7dffd8', emissiveIntensity: 2.4, roughness: 0.3 });
      part(g, rbox(0.06, 0.1, 0.46, 0.03), M.body, 0, 0, -0.06);
      part(g, rbox(0.075, 0.11, 0.2, 0.04), M.trim, 0, 0, -0.34);
      part(g, new THREE.SphereGeometry(0.045, 12, 8), gl, 0, 0.02, -0.5);
      part(g, rbox(0.016, 0.016, 0.34, 0.006), gl, 0, 0.065, -0.12);
      part(g, rbox(0.045, 0.11, 0.06, 0.012), M.grip, 0, -0.09, 0.07).rotation.x = -0.25;
      part(g, rbox(0.05, 0.09, 0.2, 0.02), M.trim, 0, -0.01, 0.26);
      muzzle.position.set(0, 0.02, -0.56);
      hands(0, -0.1, 0.08, -0.02, -0.05, -0.26);
      break;
    }
    case 'raggio': {   // Alieni: the beam weapon (pickup)
      const gl = new THREE.MeshStandardMaterial({ color: '#ff7ad8', emissive: '#ff7ad8', emissiveIntensity: 2.4, roughness: 0.3 });
      part(g, rbox(0.055, 0.09, 0.5, 0.03), M.body, 0, 0, -0.1);
      part(g, cyl(0.014, 0.4), M.dark, 0, 0.01, -0.5);
      part(g, new THREE.TorusGeometry(0.03, 0.008, 6, 14), gl, 0, 0.01, -0.4);
      part(g, new THREE.TorusGeometry(0.03, 0.008, 6, 14), gl, 0, 0.01, -0.55);
      part(g, new THREE.SphereGeometry(0.02, 10, 8), gl, 0, 0.01, -0.72);
      part(g, rbox(0.045, 0.11, 0.06, 0.012), M.grip, 0, -0.09, 0.07).rotation.x = -0.25;
      part(g, rbox(0.05, 0.09, 0.2, 0.02), M.trim, 0, -0.01, 0.26);
      muzzle.position.set(0, 0.01, -0.74);
      hands(0, -0.1, 0.08, -0.02, -0.05, -0.28);
      break;
    }
    case 'nade': default: {
      part(g, new THREE.SphereGeometry(0.045, 12, 8), M.body, 0, 0, 0);
      part(g, rbox(0.03, 0.04, 0.03, 0.008), M.dark, 0, 0.05, 0);
      part(g, rbox(0.035, 0.012, 0.012, 0.004), M.glow, 0, 0.03, -0.04);
      part(g, rbox(0.075, 0.09, 0.11, 0.025), glove, 0, -0.05, 0.04);
      part(g, rbox(0.085, 0.085, 0.3, 0.03), sleeve, 0.01, -0.08, 0.24).rotation.x = 0.25;
      muzzle.position.set(0, 0, -0.05);
    }
  }
  g.add(muzzle); g.userData.muzzle = muzzle;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return g;
}
// third-person gun lengths for the figures
export const GUN_LEN = { vespa: 0.25, zanzara: 0.45, grifone: 0.7, tuono: 0.65, airone: 0.95, lama: 0.25, nade: 0.12, plasma: 0.62, raggio: 0.85 };

export function bombModel() {
  const g = new THREE.Group();
  part(g, rbox(0.42, 0.18, 0.28, 0.04), new THREE.MeshStandardMaterial({ color: '#3b3f46', roughness: 0.6, metalness: 0.4 }), 0, 0.09, 0);
  part(g, rbox(0.2, 0.03, 0.12, 0.01), new THREE.MeshStandardMaterial({ color: '#141619', roughness: 0.3, metalness: 0.2 }), 0.05, 0.19, 0);
  const led = part(g, new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshStandardMaterial({ color: '#ff3030', emissive: '#ff2020', emissiveIntensity: 3 }), -0.13, 0.2, 0.05);
  g.userData.led = led;
  return g;
}
export function targetGeometry() {
  // a cartoon silhouette board: body, head, a ring painted with vertex colours
  return merge([paint(tr(rbox(0.64, 0.9, 0.06, 0.08), 0, 1.0, 0), '#e8d7b0'), paint(tr(rbox(0.36, 0.34, 0.06, 0.12), 0, 1.62, 0), '#e8d7b0'), paint(tr(new THREE.CylinderGeometry(0.16, 0.16, 0.07, 16).rotateX(Math.PI / 2), 0, 1.05, -0.01), '#d6452f'), paint(tr(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 12).rotateX(Math.PI / 2), 0, 1.05, -0.015), '#fff4e0'), paint(tr(rbox(0.06, 0.6, 0.06, 0.02), 0, 0.3, 0.05), '#555b66')]);
}
