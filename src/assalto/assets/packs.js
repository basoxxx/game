// Assalto Baso — optional CC0 character / creature packs (public/assets/assalto/packs/), lazily loaded per mode.
// Nothing here is loaded by default: a mode's view plugin asks for the models it wants. View only (three.js);
// the sim keeps its own capsules / hit boxes, so a mode must still work with procedural figures if loading fails
// (spawnPackFigure resolves to null on tier 'low', ?assets=0 or a missing file).
//
//   ASSET_PACKS[id] = { dir, models: [...], rig, clips: 'own' | '<file>', height, note }
//   registerAssetPack(id, def)                      add a pack (e.g. new files dropped in packs/<dir>/)
//   loadPackModel(pack, name)                       -> Promise<{ root, clips: {name: AnimationClip}, height } | null>
//   spawnPackFigure(pack, name, { height, tier })   -> Promise<PackFigure | null>
//     PackFigure: { root (Object3D, feet at y = 0, facing +z), mixer, play(clip, { fade, loop, speed }),
//                   update(dt), tint(materialName, color), clips: [names], dispose() }
// Clip names per pack are listed in src/assalto/ARCHITECTURE.md ("Asset packs").
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadGLB, assetsOn } from './loader.js';

export const ASSET_PACKS = {
  zombie: { dir: 'packs/zombie', rig: 'toon43', clips: 'own', height: 1.75, models: ['Zombie_Basic', 'Zombie_Chubby', 'Zombie_Arm', 'Zombie_Ribcage', 'Characters_Lis', 'Characters_Matt', 'Characters_Sam', 'Characters_Shaun', 'Characters_GermanShepherd'], note: 'Zombie Apocalypse Kit: zombies, survivors (Toon Shooter rig), a dog' },
  monsters: { dir: 'packs/monsters', rig: 'toon43', clips: 'own', height: 2.0, models: ['Alien', 'Demon', 'Dino', 'Ninja', 'Orc', 'Yeti', 'Dragon'], note: 'Ultimate Monsters: big creatures (Toon Shooter rig) + a flying dragon' },
  animals: { dir: 'packs/animals', rig: 'quad', clips: 'own', height: 1.7, models: ['Horse', 'Horse_White', 'Wolf'], note: 'Ultimate Animated Animals: mounts and a wolf' },
  pirates: { dir: 'packs/pirates', rig: 'toon43', clips: 'own', height: 1.75, models: ['Characters_Anne', 'Characters_Captain_Barbarossa', 'Characters_Henry', 'Characters_Mako', 'Characters_Sharky', 'Characters_Skeleton', 'Characters_Skeleton_Headless', 'Characters_Shark', 'Characters_Tentacle', 'Enemy_Tentacle'], note: 'Pirate Kit: crew, skeletons, a shark, tentacles' },
  heroes: { dir: 'packs/heroes', rig: 'uac23', clips: 'packs/heroes/_clips.glb', height: 1.75, models: ['Viking_Male', 'Viking_Female', 'VikingHelmet', 'Knight_Male', 'Knight_Golden_Male', 'Knight_Golden_Female', 'Cowboy_Male', 'Cowboy_Female', 'Pirate_Male', 'Pirate_Female', 'Ninja_Male', 'Ninja_Female', 'Ninja_Sand', 'Ninja_Sand_Female', 'Kimono_Male', 'Kimono_Female', 'Soldier_Male', 'Soldier_Female', 'BlueSoldier_Male', 'BlueSoldier_Female', 'Zombie_Male', 'Zombie_Female', 'Worker_Male', 'Suit_Male'], note: 'Ultimate Animated Character Pack: vikings, knights, cowboys, pirates, ninjas, soldiers (shared clips)' },
  mech: { dir: 'packs/mech', rig: 'kaykit', clips: 'none', height: 2.6, models: ['CombatMech', 'Robot_One', 'Robot_Two', 'Ninja'], note: 'KayKit robots and a mech: rigged, no clips (pose bones procedurally)' },
};
export function registerAssetPack(id, def) { ASSET_PACKS[id] = { clips: 'own', height: 1.75, models: [], ...def }; }

const fileOf = (P, name) => `${P.dir}/${name}.glb`;

// re-point tracks whose node name differs only by GLTFLoader's de-duplication suffix ("Body" / "Body_1")
export function bindClips(clips, root) {
  const names = new Set(), bones = new Map();
  root.traverse((o) => { names.add(o.name); if (o.isBone) bones.set(o.name.replace(/_\d+$/, ''), o.name); });
  const out = {};
  for (const c of clips) {
    if (c.tracks.every((t) => names.has(t.name.slice(0, t.name.lastIndexOf('.'))))) { out[c.name] = c; continue; }
    const cc = c.clone();
    cc.tracks = cc.tracks.filter((t) => {
      const i = t.name.lastIndexOf('.'), n = t.name.slice(0, i), b = bones.get(n.replace(/_\d+$/, ''));
      if (b) { t.name = b + t.name.slice(i); return true; }
      return names.has(n);
    });
    out[c.name] = cc;
  }
  return out;
}

export async function loadPackModel(pack, name) {
  const P = ASSET_PACKS[pack];
  if (!P || !P.models.includes(name)) return null;
  const [g, cg] = await Promise.all([loadGLB(fileOf(P, name)), P.clips !== 'own' && P.clips !== 'none' ? loadGLB(P.clips) : null]);
  if (!g) return null;
  const clips = P.clips === 'own' ? g.animations : P.clips === 'none' ? [] : cg?.animations || [];
  return { root: g.scene, clips: bindClips(clips, g.scene), height: P.height };
}

export async function spawnPackFigure(pack, name, o = {}) {
  if (!assetsOn(o.tier || 'high')) return null;
  const M = await loadPackModel(pack, name);
  if (!M) return null;
  const inner = SkeletonUtils.clone(M.root), root = new THREE.Group();
  root.add(inner);
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner, true);
  const s = (o.height || M.height) / Math.max(1e-3, box.max.y - box.min.y);
  inner.scale.multiplyScalar(s); inner.position.y = -box.min.y * s;
  const mats = [];
  inner.traverse((x) => { if (x.isMesh) { x.material = x.material.clone(); x.frustumCulled = false; x.castShadow = o.tier === 'high'; mats.push(x.material); } });
  const mixer = new THREE.AnimationMixer(inner);
  let cur = null;
  return {
    root, mixer, clips: Object.keys(M.clips),
    play(clip, { fade = 0.18, loop = true, speed = 1 } = {}) {
      const c = M.clips[clip]; if (!c) return false;
      const a = mixer.clipAction(c);
      if (a === cur) { a.timeScale = speed; return true; }
      a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.timeScale = speed; a.play();
      if (cur) a.crossFadeFrom(cur, fade, false);
      cur = a; return true;
    },
    update(dt) { mixer.update(dt); },
    tint(matName, color) { for (const m of mats) if (m.name === matName) m.color.set(color); },
    dispose() { mixer.stopAllAction(); root.removeFromParent(); },
  };
}
