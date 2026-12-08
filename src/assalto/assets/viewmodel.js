// Assalto Baso — first-person guns from Quaternius Ultimate Guns (CC0). The procedural model from models.js
// keeps its gloves, sleeves and muzzle point; only its gun body is swapped for the GLB gun, fitted to the same
// bounding box (so ADS offsets, the muzzle flash and the reload / switch animations of view.js still line up).
// Weapons without a GLB counterpart (knife, grenade, alien guns, gear of other packs) stay procedural.
import * as THREE from 'three';
import { weaponModel } from '../models.js';
import { modelLib } from './loader.js';

export const VM_MAP = { vespa: 'Pistol_1', zanzara: 'SubmachineGun_1', grifone: 'AssaultRifle_1', tuono: 'Shotgun_1', airone: 'SniperRifle_1' };

export async function loadViewmodels() {
  const lib = await modelLib('weapons/ug.glb');
  if (!lib) return null;
  const B = new THREE.Box3(), B2 = new THREE.Box3(), V = new THREE.Vector3(), V2 = new THREE.Vector3();
  return (id, skin, team) => {
    const src = lib.get(VM_MAP[id]);
    if (!src) return null;
    const g = weaponModel(id, skin, team), tc = new THREE.Color(team), sleeve = new THREE.Color('#2f343e');
    const keep = (m) => m && (m.color?.equals(tc) || m.color?.equals(sleeve));
    B.makeEmpty();
    for (const o of [...g.children]) {
      if (!o.isMesh || keep(o.material)) continue;
      o.updateMatrix(); o.geometry.computeBoundingBox(); B.union(B2.copy(o.geometry.boundingBox).applyMatrix4(o.matrix)); g.remove(o);
    }
    if (B.isEmpty()) return g;
    const gun = new THREE.Group(); gun.add(src.clone(true));   // keep the model root's own transform
    gun.rotation.set(0, Math.PI / 2, 0);   // the kit's barrels point along +x; ours along -z
    const wrap = new THREE.Group(); wrap.add(gun); wrap.updateMatrixWorld(true);
    B2.setFromObject(wrap);
    // a little shorter than the procedural gun (the kit's guns are chunkier), muzzle at the same point, the
    // receiver at the height of the hands
    const k = (B.max.z - B.min.z) / Math.max(1e-3, B2.max.z - B2.min.z) * 0.78;
    wrap.scale.setScalar(k); wrap.updateMatrixWorld(true); B2.setFromObject(wrap);
    B.getCenter(V); B2.getCenter(V2);
    wrap.position.set(V.x - V2.x, B.max.y - B2.max.y + 0.01, B.min.z - B2.min.z - 0.02);
    wrap.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.material = o.material.clone(); o.material.envMapIntensity = 1.1; } });
    g.add(wrap);
    return g;
  };
}
