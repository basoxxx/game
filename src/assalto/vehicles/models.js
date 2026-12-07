// Assalto Baso — the procedural models of the vehicles (view side, three.js) and the first-person models of the
// vehicle gear (Martello launcher, Tagliola mine). vehicles/view.js seeds VEHICLE_MODELS with MODELS, so any mode that
// draws vehicles gets them (other packages call registerVehicleModel from view.js instead). Vehicle frame: x right, y up from the bottom of the hull, -z forward (the nose).
// A model returns { root, wheels: [FL, FR, RL, RR] (meshes whose axle is x, at y = wheel radius), turrets:
// { [seat]: { yaw, pitch } } (pitch's barrel along -z), body: [paintable materials, charred on a wreck], paint(hex) }.
import { WEAPON_MODELS, GUN_LEN } from '../models.js';

export const MODELS = {};

function kit(THREE, color, tier) {
  const seg = tier === 'low' ? 10 : 16;
  const body = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.18 });
  const body2 = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2a2c2e', roughness: 0.85, metalness: 0.2 });
  const metal = new THREE.MeshStandardMaterial({ color: '#7d8287', roughness: 0.4, metalness: 0.7 });
  const tyre = new THREE.MeshStandardMaterial({ color: '#1c1c1d', roughness: 0.95 });
  const hub = new THREE.MeshStandardMaterial({ color: '#9a9b8f', roughness: 0.5, metalness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: '#9cc6dc', roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.45 });
  const lamp = new THREE.MeshStandardMaterial({ color: '#fff4d0', emissive: '#ffe3a0', emissiveIntensity: 0.6 });
  const seat = new THREE.MeshStandardMaterial({ color: '#4a3b2c', roughness: 0.9 });
  const add = (parent, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); parent.add(o); return o; };
  const wheel = (root, r, w, x, y, z, studs) => {
    const g = new THREE.Group(); g.position.set(x, y, z); root.add(g);
    add(g, new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2), tyre, 0, 0, 0);
    add(g, new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, seg).rotateZ(Math.PI / 2), hub, 0, 0, 0);
    if (studs) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(g, new THREE.BoxGeometry(w + 0.03, 0.06, r * 0.18), dark, 0, Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, a); }
    return g;
  };
  return { body, body2, dark, metal, tyre, hub, glass, lamp, seat, add, wheel };
}

// ───────── Grillo (jeep): open body, fold-down windscreen frame, roll bar, four bucket seats, spare wheel at the back
MODELS.jeep = ({ THREE, cls, color, tier, rbox }) => {
  const K = kit(THREE, color, tier), root = new THREE.Group(), WH = cls.WHEELS, r = WH.r, hb = WH.base / 2, ht = WH.track / 2;
  const { add } = K;
  add(root, rbox(1.78, 0.5, 4.1, 0.1), K.body, 0, r + 0.42, 0.05);                        // tub
  add(root, rbox(1.7, 0.28, 1.25, 0.08), K.body, 0, r + 0.78, -1.35);                     // bonnet
  add(root, rbox(1.5, 0.08, 0.05, 0.02), K.dark, 0, r + 0.75, -2.03);                     // grille
  for (const s of [-1, 1]) {
    add(root, rbox(0.42, 0.1, 1.0, 0.04), K.body2, s * 0.98, r + 0.35, -hb + 0.05);       // front wings
    add(root, rbox(0.42, 0.1, 1.0, 0.04), K.body2, s * 0.98, r + 0.35, hb + 0.05);        // rear wings
    add(root, new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10).rotateX(Math.PI / 2), K.lamp, s * 0.62, r + 0.8, -2.0);
    add(root, rbox(0.05, 0.55, 0.05, 0.01), K.dark, s * 0.78, r + 1.12, -0.72);           // windscreen posts
    add(root, rbox(0.06, 0.95, 0.06, 0.02), K.metal, s * 0.78, r + 1.12, 0.55);           // roll bar
  }
  add(root, rbox(1.56, 0.05, 0.05, 0.01), K.dark, 0, r + 1.39, -0.72);
  add(root, rbox(1.5, 0.5, 0.02, 0.01), K.glass, 0, r + 1.12, -0.72);
  add(root, rbox(1.62, 0.06, 0.06, 0.02), K.metal, 0, r + 1.6, 0.55);
  for (const [x, z] of [[-0.42, -0.15], [0.42, -0.15], [-0.42, 1.05], [0.42, 1.05]]) {
    add(root, rbox(0.5, 0.14, 0.5, 0.05), K.seat, x, r + 0.72, z);
    add(root, rbox(0.5, 0.55, 0.12, 0.05), K.seat, x, r + 1.0, z + 0.27);
  }
  add(root, rbox(0.12, 0.2, 0.12, 0.03), K.dark, -0.42, r + 0.95, -0.62);                  // steering column
  add(root, new THREE.TorusGeometry(0.17, 0.025, 6, 14), K.dark, -0.42, r + 1.1, -0.55, -0.9);
  K.wheel(root, r * 0.9, 0.22, 0, r + 0.75, 2.17).rotation.y = Math.PI / 2;               // spare
  const wheels = [[-ht, -hb], [ht, -hb], [-ht, hb], [ht, hb]].map(([x, z]) => K.wheel(root, r, 0.3, x, r, z, true));
  return { root, wheels, body: [K.body, K.body2], paint: (hex) => { K.body.color.set(hex); K.body2.color.set(hex).multiplyScalar(0.8); } };
};

// ───────── Tasso (armoured car): sloped armoured hull, six wheels (the middle pair is only drawn), vision slits,
// a round turret with a Mitragliera on the roof
MODELS.blindo = ({ THREE, cls, color, tier, rbox }) => {
  const K = kit(THREE, color, tier), root = new THREE.Group(), WH = cls.WHEELS, r = WH.r, hb = WH.base / 2, ht = WH.track / 2;
  const { add } = K;
  add(root, rbox(2.3, 0.95, 5.2, 0.14), K.body, 0, r + 0.6, 0);                          // lower hull
  add(root, rbox(2.1, 0.55, 3.6, 0.18), K.body, 0, r + 1.32, 0.35);                      // upper hull
  add(root, rbox(2.2, 0.5, 1.2, 0.12), K.body2, 0, r + 1.05, -2.1, -0.55);               // glacis
  add(root, rbox(1.2, 0.08, 0.04, 0.02), K.dark, -0.2, r + 1.42, -1.47);                 // vision slits
  add(root, rbox(0.4, 0.08, 0.04, 0.02), K.dark, 0.6, r + 1.42, -1.47);
  for (const s of [-1, 1]) {
    add(root, rbox(0.12, 0.35, 4.6, 0.04), K.body2, s * 1.18, r + 0.35, 0);              // skirts
    add(root, new THREE.CylinderGeometry(0.08, 0.08, 0.05, 10).rotateX(Math.PI / 2), K.lamp, s * 0.82, r + 0.85, -2.62);
    add(root, rbox(0.3, 0.3, 0.5, 0.05), K.dark, s * 0.85, r + 1.2, 2.5);                // stowage boxes
  }
  add(root, rbox(0.9, 0.06, 0.6, 0.03), K.dark, 0, r + 1.62, 1.6);                       // rear hatch
  // turret: yaw group at the mount, pitch group carrying the gun
  const mt = cls.SEATS[1].mount, yaw = new THREE.Group(); yaw.position.set(mt[0], mt[1] - 0.35, mt[2]); root.add(yaw);
  add(yaw, new THREE.CylinderGeometry(0.62, 0.72, 0.42, tier === 'low' ? 12 : 20), K.body, 0, 0.12, 0);
  add(yaw, rbox(0.5, 0.12, 0.5, 0.04), K.dark, 0.1, 0.4, 0.3);                           // hatch
  const pitch = new THREE.Group(); pitch.position.set(0, 0.35, -0.45); yaw.add(pitch);
  add(pitch, rbox(0.34, 0.26, 0.5, 0.05), K.dark, 0, 0, 0);                               // receiver
  add(pitch, new THREE.CylinderGeometry(0.055, 0.06, 1.15, 10).rotateX(Math.PI / 2), K.metal, 0, 0.02, -0.75);
  add(pitch, new THREE.CylinderGeometry(0.085, 0.085, 0.18, 10).rotateX(Math.PI / 2), K.dark, 0, 0.02, -1.32);
  add(pitch, rbox(0.06, 0.32, 0.4, 0.02), K.body2, 0.24, 0.05, -0.05);                   // shield
  add(pitch, rbox(0.06, 0.32, 0.4, 0.02), K.body2, -0.24, 0.05, -0.05);
  const wheels = [[-ht, -hb], [ht, -hb], [-ht, hb], [ht, hb]].map(([x, z]) => K.wheel(root, r, 0.42, x, r, z, true));
  for (const s of [-1, 1]) K.wheel(root, r, 0.42, s * ht, r, 0, true);                    // middle pair (drawn only)
  return { root, wheels, turrets: { 1: { yaw, pitch } }, body: [K.body, K.body2], paint: (hex) => { K.body.color.set(hex).multiplyScalar(0.85); K.body2.color.set(hex).multiplyScalar(0.7); } };
};

// ───────── first-person gear
WEAPON_MODELS.razzo = ({ g, M, part, rbox, cyl, glove, sleeve, muzzle, THREE }) => {
  part(g, cyl(0.06, 0.95, 14), M.body, 0.02, 0.03, -0.12);                                // tube
  part(g, cyl(0.075, 0.12, 14), M.dark, 0.02, 0.03, -0.6);                                // muzzle ring
  part(g, cyl(0.07, 0.1, 14), M.dark, 0.02, 0.03, 0.34);                                  // back blast cone
  part(g, rbox(0.05, 0.09, 0.08, 0.01), M.dark, -0.05, 0.1, -0.2);                        // sight
  part(g, rbox(0.02, 0.02, 0.02, 0.004), M.glow, -0.05, 0.155, -0.2);
  part(g, rbox(0.045, 0.1, 0.06, 0.012), M.grip, 0.02, -0.07, 0.02).rotation.x = -0.2;
  part(g, rbox(0.045, 0.1, 0.06, 0.012), M.grip, 0.02, -0.07, -0.25);
  part(g, rbox(0.075, 0.09, 0.11, 0.025), glove, 0.02, -0.11, 0.04);
  part(g, rbox(0.085, 0.085, 0.3, 0.03), sleeve, 0.04, -0.15, 0.24).rotation.x = 0.25;
  part(g, rbox(0.08, 0.08, 0.11, 0.025), glove, 0.0, -0.11, -0.25);
  part(g, rbox(0.085, 0.085, 0.32, 0.03), sleeve, -0.08, -0.17, -0.05).rotation.set(0.35, -0.5, 0);
  muzzle.position.set(0.02, 0.03, -0.66);
  void THREE;
};
WEAPON_MODELS.tagliola = ({ g, M, part, rbox, glove, sleeve, muzzle, THREE }) => {
  part(g, new THREE.CylinderGeometry(0.12, 0.13, 0.05, 16), M.body, 0, 0, -0.05).rotation.x = 1.1;
  part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8), M.glow, 0, 0.03, -0.06).rotation.x = 1.1;
  part(g, rbox(0.075, 0.09, 0.11, 0.025), glove, 0, -0.07, 0.04);
  part(g, rbox(0.085, 0.085, 0.3, 0.03), sleeve, 0.01, -0.1, 0.24).rotation.x = 0.25;
  muzzle.position.set(0, 0, -0.1);
};
GUN_LEN.razzo = 0.95; GUN_LEN.tagliola = 0.15;
