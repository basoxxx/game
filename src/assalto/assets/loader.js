// Assalto Baso — lazy loader for the CC0 model/texture set in public/assets/assalto/ (see CREDITS.md there).
// Only the view side imports this (three.js); the sim never depends on a GLB. Everything degrades gracefully:
// if a file fails to load, the tier is 'low', we run outside a browser, or the player disabled it
// (?assets=0 or localStorage baso_assalto_assets = '0'), callers get null and keep the procedural models.
//   assetsOn(tier)            -> boolean
//   loadGLB(path)             -> Promise<gltf | null>   (cached; meshopt-compressed GLBs, webp textures)
//   modelLib(path)            -> Promise<Map<name, Object3D> | null>   one entry per scene of a merged file
//   loadTex(path, o)          -> Promise<Texture | null>
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const ASSET_BASE = './assets/assalto/';
let loader = null;
const cache = new Map(), texCache = new Map(), libCache = new Map();
export const assetStats = { loaded: [], failed: [], bytes: 0 };

export function assetsOn(tier) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (tier === 'low') return false;
  try {
    const q = new URLSearchParams(location.search).get('assets');
    if (q === '0' || q === 'off') return false;
    if (localStorage.getItem('baso_assalto_assets') === '0') return false;
  } catch {}
  return true;
}

function gltfLoader() {
  if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
  return loader;
}

export function loadGLB(path) {
  if (cache.has(path)) return cache.get(path);
  const pr = gltfLoader().loadAsync(ASSET_BASE + path).then((g) => { assetStats.loaded.push(path); return g; }).catch((e) => {
    assetStats.failed.push(path); console.warn('[assalto assets] fallback, cannot load', path, e?.message || e); return null;
  });
  cache.set(path, pr);
  return pr;
}

// a merged file (one scene per source model): name -> root object. The root node carries the model name in
// most files; files whose roots are all "RootNode" ship a sidecar <file>.json with the names in scene order.
export function modelLib(path) {
  if (libCache.has(path)) return libCache.get(path);
  const pr = loadGLB(path).then(async (g) => {
    if (!g) return null;
    let names = null;
    if (g.scenes.some((s) => s.children[0]?.name === 'RootNode')) {
      try { names = await (await fetch(ASSET_BASE + path.replace(/\.glb$/, '.json'))).json(); } catch {}
    }
    const out = new Map();
    g.scenes.forEach((s, i) => {
      const root = s.children.length === 1 ? s.children[0] : s;
      const nm = names?.[i] || (root !== s && root.name && root.name !== 'RootNode' ? root.name : s.name);
      if (nm) out.set(nm, root);
    });
    return out;
  });
  libCache.set(path, pr);
  return pr;
}

export function loadTex(path, o = {}) {
  const key = path + (o.srgb ? '|s' : '');
  if (texCache.has(key)) return texCache.get(key);
  const pr = new THREE.TextureLoader().loadAsync(ASSET_BASE + path).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = o.aniso || 4;
    if (o.srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }).catch(() => { assetStats.failed.push(path); return null; });
  texCache.set(key, pr);
  return pr;
}

// bake a model (any hierarchy of meshes) into a list of { geometry, material } in the model's own frame,
// normalised by fit(): { height } or { width } in metres, base on y = 0, centred in x/z. Used for instancing.
export function bakeParts(root, fit = {}) {
  root.updateMatrixWorld(true);
  const inv = root.parent ? new THREE.Matrix4().copy(root.parent.matrixWorld).invert() : new THREE.Matrix4();   // keep the root's own transform (axis fixes)
  const byMat = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    const g = floatGeo(o.geometry); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.length > 1 && g.groups.length) {
      // split multi-material meshes by group
      for (const gr of g.groups) {
        const sub = g.index ? subIndexed(g, gr.start, gr.count) : null;
        if (sub) push(byMat, mats[gr.materialIndex], sub);
      }
    } else push(byMat, mats[0], g);
  });
  const parts = [];
  const box = new THREE.Box3();
  for (const [m, list] of byMat) for (const g of list) { g.computeBoundingBox(); box.union(g.boundingBox); parts.push({ geometry: g, material: m }); }
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  let s = 1;
  if (fit.height) s = fit.height / Math.max(1e-4, size.y);
  else if (fit.width) s = fit.width / Math.max(1e-4, Math.max(size.x, size.z));
  else if (fit.scale) s = fit.scale;
  const cx = fit.keepXZ ? 0 : (box.min.x + box.max.x) / 2, cz = fit.keepXZ ? 0 : (box.min.z + box.max.z) / 2;
  const M = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-cx, -box.min.y, -cz));
  for (const p of parts) { p.geometry.applyMatrix4(M); p.geometry.computeBoundingSphere(); }
  return { parts, size: size.multiplyScalar(s), tris: parts.reduce((n, p) => n + (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3, 0) };
}
// meshopt / quantized GLBs store positions and normals as normalised ints: transforming them in place would clamp
// them to [-1, 1], so bake on a float copy
export function floatGeo(src) {
  const g = src.clone();
  for (const k of Object.keys(g.attributes)) {
    const a = g.attributes[k];
    if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) continue;
    const n = a.count, s = a.itemSize, f = new Float32Array(n * s);
    for (let i = 0; i < n; i++) for (let c = 0; c < s; c++) f[i * s + c] = a.getComponent ? a.getComponent(i, c) : [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)][c];
    g.setAttribute(k, new THREE.BufferAttribute(f, s));
  }
  return g;
}
function push(map, m, g) { if (!map.has(m)) map.set(m, []); map.get(m).push(g); }
function subIndexed(g, start, count) {
  const s = g.clone(); s.setIndex(new THREE.BufferAttribute(g.index.array.slice(start, start + count), 1)); s.clearGroups(); return s;
}
