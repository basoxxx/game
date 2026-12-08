// Assalto Baso — CC0 dressing for terrain maps with biomes (the Isola battle royale map). View only; the sim
// keeps its heightfield and boxes, and every GLB here sits on a collider that already exists in the map data:
//   • terrain splatting: one patched MeshStandardMaterial on the existing ground mesh, six layers (dry sand,
//     wet sand, grass, cliff, forest floor, "paved" = the biome vertex colour with a fine grain) from per-vertex
//     weights computed once from map.biomeAt / heights / slopes, noise-broken borders, two-scale anti-tiling,
//     triplanar cliffs, normal maps on the high tier (Poly Haven 1k; 512 px on medium / phones);
//   • vegetation: map.props (pine/oak/palm/bush/rock, whose trunk/rock colliders are boxes in the map) drawn as
//     Stylized Nature MegaKit / Ultimate Nature palms instanced near the camera (a budget of the nearest ones),
//     the existing low-poly instanced props further away (propsLayer of isola-view.js), wind sway on leaves;
//   • props on existing colliders: containers, crates, fuel tanks become kit models fitted to their boxes; the
//     POI boxes of maps/isola-poi.js (military compound, harbour stacks, airfield, piazza lamps) get their models;
//   • the ocean: a camera-following grid with Gerstner swell (high), depth colour from the heightfield
//     (turquoise shallows to navy), marching shore foam lines and a sun glint.
import * as THREE from 'three';
import { Inst } from '../view.js';
import { loadTex, modelLib, bakeParts } from './loader.js';

const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ───────── terrain splatting
const LAYERS = ['coast_sand_01', 'aerial_beach_01', 'leafy_grass', 'cliff_side', 'forrest_ground_01'];
export function splatWeights(map) {
  const T = map.terrain, N = T.w, R = T.res, n = T.w * T.d, H = T.h, col = T.col;
  const w0 = new Float32Array(n * 3), w1 = new Float32Array(n * 3);
  const meadow = [0.24, 0.42, 0.11];   // linear #86ad5e
  for (let iz = 0; iz < T.d; iz++) for (let ix = 0; ix < N; ix++) {
    const i = iz * N + ix, x = ix * R, z = iz * R, h = H[i];
    const hx = (H[iz * N + Math.min(N - 1, ix + 1)] - H[iz * N + Math.max(0, ix - 1)]) / (2 * R), hz = (H[Math.min(T.d - 1, iz + 1) * N + ix] - H[Math.max(0, iz - 1) * N + ix]) / (2 * R);
    const slope = Math.hypot(hx, hz), b = map.biomeAt(x, z);
    let sand = 0, wet = 0, grass = 0, cliff = 0, forest = 0, paved = 0;
    if (b === 'sea' || b === 'beach') { wet = 1 - sstep(0.3, 1.1, h); sand = 1 - wet; if (b === 'beach') { const inl = map.inland ? map.inland(x, z) : 30; const g = sstep(14, 22, inl); grass = g; sand *= 1 - g; wet *= 1 - g; } }
    else if (b === 'forest' || b === 'jungle') { forest = 0.75; grass = 0.25; }
    else if (b === 'harbour' || b === 'fields') paved = 1;
    else if (b === 'town' || b === 'airfield') {
      const c = col ? [col[i * 3], col[i * 3 + 1], col[i * 3 + 2]] : meadow;
      const green = c[1] > c[0] * 1.25 && c[1] > c[2] * 1.6;
      if (green) grass = 1; else paved = 1;
    } else grass = 1;   // meadow, hills
    if (b !== 'sea' && b !== 'harbour' && b !== 'town' && b !== 'airfield') {
      const k = sstep(0.3, 0.58, slope);
      sand *= 1 - k; wet *= 1 - k; grass *= 1 - k; forest *= 1 - k; paved *= 1 - k; cliff = k;
    }
    w0[i * 3] = sand; w0[i * 3 + 1] = wet; w0[i * 3 + 2] = grass; w1[i * 3] = cliff; w1[i * 3 + 1] = forest; w1[i * 3 + 2] = paved;
  }
  return { w0, w1 };
}

async function splatMaterial(view, map, o) {
  const hi = view.tier === 'high' && !o.touch, sz = hi ? '1k' : '512';
  const diff = await Promise.all(LAYERS.map((id) => loadTex(`tex/${id}_diff_${sz}.webp`, { srgb: true, aniso: hi ? 8 : 4 })));
  if (diff.some((t) => !t)) return null;
  const nrm = hi ? await Promise.all(['coast_sand_01', 'leafy_grass', 'cliff_side'].map((id) => loadTex(`tex/${id}_nor_gl_${sz}.webp`))) : null;
  const useN = !!nrm && nrm.every(Boolean);
  const U = {
    tSand: { value: diff[0] }, tWet: { value: diff[1] }, tGrass: { value: diff[2] }, tCliff: { value: diff[3] }, tForest: { value: diff[4] },
    nSand: { value: useN ? nrm[0] : null }, nGrass: { value: useN ? nrm[1] : null }, nCliff: { value: useN ? nrm[2] : null },
    uMeadow: { value: new THREE.Vector3(0.24, 0.42, 0.11) }, uTime: o.time, uSea: { value: map.waterY ?? 0 },
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  mat.userData.splat = U;
  mat.customProgramCacheKey = () => 'assalto-splat' + (useN ? 'n' : '');
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    if (useN) sh.defines = { ...(sh.defines || {}), SPLAT_N: '' };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aW0; attribute vec3 aW1; varying vec3 vW0; varying vec3 vW1; varying vec3 vSP; varying vec3 vSN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vW0 = aW0; vW1 = aW1; vSP = (modelMatrix * vec4(transformed, 1.0)).xyz; vSN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW0; varying vec3 vW1; varying vec3 vSP; varying vec3 vSN;
      uniform sampler2D tSand, tWet, tGrass, tCliff, tForest; uniform vec3 uMeadow; uniform float uTime, uSea;
      #ifdef SPLAT_N
      uniform sampler2D nSand, nGrass, nCliff;
      #endif
      float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }
      vec3 two(sampler2D t, vec2 p, float s1, float s2, float far) { vec3 a = texture2D(t, p * s1).rgb; return mix(a, mix(a, texture2D(t, p * s2).rgb, 0.6), far); }
      float sLum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }`)
      .replace('#include <color_fragment>', `
      float sFar = smoothstep(18.0, 120.0, length(vSP - cameraPosition));
      float sn = sNoise(vSP.xz * 0.11) * 0.6 + sNoise(vSP.xz * 0.37) * 0.4;
      vec3 cSand = two(tSand, vSP.xz, 0.2, 0.043, sFar), cWet = two(tWet, vSP.xz, 0.09, 0.03, sFar) * 0.8;
      vec3 cGrass = two(tGrass, vSP.xz, 0.22, 0.047, sFar), cForest = two(tForest, vSP.xz, 0.25, 0.05, sFar);
      vec3 tw = pow(abs(vSN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
      vec3 cCliff = texture2D(tCliff, vSP.zy * 0.12).rgb * tw.x + texture2D(tCliff, vSP.xz * 0.12).rgb * tw.y + texture2D(tCliff, vSP.xy * 0.12).rgb * tw.z;
      // stylised: each layer leans towards the biome colour (vertex colours of the map) keeping the photo's
      // luminance detail; grass most (the scans are leafy / dry), cliffs least
      cGrass = mix(cGrass, vColor.rgb * clamp(sLum(cGrass) / 0.239, 0.35, 2.0) * 0.9, 0.84);
      cSand = mix(cSand, vColor.rgb * clamp(sLum(cSand) / 0.178, 0.4, 1.9), 0.55);
      cWet = mix(cWet, vColor.rgb * 0.8 * clamp(sLum(cWet) / 0.2, 0.4, 1.9), 0.4);
      cForest = mix(cForest, vColor.rgb * clamp(sLum(cForest) / 0.237, 0.35, 2.0), 0.45);
      vec3 cPaved = vColor.rgb * (0.5 + 0.55 * sLum(cSand)) * 0.92;
      // weights: noisy borders, height-aware blend (bright grains win at the edges)
      float wSand = vW0.x, wWet = vW0.y, wGrass = vW0.z, wCliff = vW1.x, wForest = vW1.y, wPaved = vW1.z;
      float fb = clamp(wForest + (sn - 0.5) * 0.9, 0.0, 1.0); float fg = wForest + wGrass; wForest = min(fg, fb * fg); wGrass = fg - wForest;
      float sb = clamp((wSand - 0.5) * 2.5 + (sn - 0.5) * 1.4 + 0.5, 0.0, 1.0); float sg = wSand + wGrass; if (wSand > 0.001 && wGrass > 0.001) { wSand = sg * sb; wGrass = sg - wSand; }
      vec4 wa = vec4(wSand * (0.6 + sLum(cSand)), wWet * (0.6 + sLum(cWet)), wGrass * (0.6 + sLum(cGrass)), wCliff * (0.6 + sLum(cCliff) * 1.2));
      vec2 wb = vec2(wForest * (0.6 + sLum(cForest)), wPaved);
      float mx = max(max(max(wa.x, wa.y), max(wa.z, wa.w)), max(wb.x, wb.y));
      wa = max(wa - mx * 0.55, 0.0); wb = max(wb - mx * 0.55, 0.0); wb.y = wPaved > 0.5 ? max(wb.y, 0.001) : wb.y;
      float ws = wa.x + wa.y + wa.z + wa.w + wb.x + wb.y + 1e-4;
      wa /= ws; wb /= ws;
      vec3 sAlb = cSand * wa.x + cWet * wa.y + cGrass * wa.z + cCliff * wa.w + cForest * wb.x + cPaved * wb.y;
      // stylised: a little more saturation, less photographic noise far away
      float sl = sLum(sAlb); sAlb = mix(vec3(sl), sAlb, 1.05);
      // wet band breathes with the waves
      float sWet = wa.y + wa.x * (1.0 - smoothstep(0.0, 0.5, vSP.y - uSea - 0.25 - 0.18 * sin(uTime * 0.8 + vSP.x * 0.05)));
      sAlb *= 1.0 - 0.25 * clamp(sWet - wa.y, 0.0, 1.0);
      diffuseColor.rgb *= sAlb;
      vec4 sWa = wa; vec2 sWb = wb;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.35, clamp(sWet, 0.0, 1.0)) * (1.0 - 0.1 * sWb.y);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef SPLAT_N
      { vec3 a = texture2D(nSand, vSP.xz * 0.2).xyz * 2.0 - 1.0, g = texture2D(nGrass, vSP.xz * 0.22).xyz * 2.0 - 1.0, c = texture2D(nCliff, vSP.xz * 0.12).xyz * 2.0 - 1.0;
        vec2 tn = (a.xy * (sWa.x + sWa.y) + g.xy * (sWa.z + sWb.x) + c.xy * sWa.w) * (1.0 - sFar * 0.7);
        vec3 wn = normalize(vSN + vec3(tn.x, 0.0, -tn.y) * 0.65);
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); }
      #endif`);
  };
  return mat;
}

// ───────── instanced GLB models
// an instanced copy of a baked model: one Inst per part, put() writes every part
class InstModel {
  constructor(parent, baked, max, o = {}) {
    this.parts = baked.parts.map((p) => new Inst(parent, p.geometry, p.material, max, { shadow: !!o.shadow, receive: !!o.receive }));
    this.tris = baked.tris;
  }
  begin() { for (const p of this.parts) p.begin(); }
  put(x, y, z, ry, sx, sy, sz, c = 1) { for (const p of this.parts) p.put(x, y, z, ry, sx, sy, sz, c, c, c); }
  end() { for (const p of this.parts) p.end(); }
  get count() { return this.parts[0]?.m.count || 0; }
}

// leaves: alpha cut-outs, both sides, wind sway (instanced), shared time uniform
function foliage(mat, time, amp) {
  if (mat.userData.foliage) return;
  mat.userData.foliage = true;
  const leaf = !!mat.map && /leaf|leaves|grass|bush|fern|flower|plant|clover/i.test(mat.name + (mat.map.name || ''));
  if (leaf || mat.transparent || mat.alphaTest > 0) { mat.alphaTest = Math.max(0.5, mat.alphaTest || 0); mat.transparent = false; mat.side = THREE.DoubleSide; }
  mat.roughness = Math.max(0.7, mat.roughness ?? 0.8); mat.metalness = 0;
  const U = { uWT: time, uWA: { value: amp } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWT, uWA;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      { vec3 ip = instanceMatrix[3].xyz; float ph = dot(ip.xz, vec2(0.37, 0.71)); float k = max(transformed.y, 0.0) * 0.12;
        float gust = sin(uWT * 0.8 + ph) * 0.6 + sin(uWT * 2.1 + ph * 2.3) * 0.25;
        transformed.x += gust * uWA * k * k; transformed.z += gust * uWA * 0.6 * k * k + sin(uWT * 5.0 + position.x * 3.0 + ph) * uWA * 0.08 * k; }
      #endif`);
  };
  mat.customProgramCacheKey = () => 'assalto-wind' + amp;
}

const VEG = {
  pine: { lib: 'nature/megakit.glb', names: ['Pine_1', 'Pine_2', 'Pine_3', 'Pine_4', 'Pine_5'], fit: { height: 8.6 }, wind: 0.35 },
  oak: { lib: 'nature/megakit.glb', names: ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5'], fit: { height: 8.2 }, wind: 0.35, xz: 0.8 },
  palm: { lib: 'nature/palms.glb', names: ['PalmTree_1', 'PalmTree_2', 'PalmTree_4'], fit: { height: 7.4 }, wind: 0.5 },
  bush: { lib: 'nature/megakit.glb', names: ['Bush_Common', 'Bush_Common_Flowers', 'Fern_1', 'Plant_1_Big'], fit: { width: 2.2 }, wind: 0.6 },
  rock: { lib: 'nature/megakit.glb', names: ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'], fit: { width: 2.7 }, wind: 0 },
};
const hash = (i) => ((Math.imul(i + 1, 2654435761) >>> 0) % 1000) / 1000;

async function vegetation(view, S, o, oldProps) {
  const props = S.map.props || [];
  if (!props.length) return null;
  const libs = {};
  for (const k in VEG) libs[VEG[k].lib] ||= modelLib(VEG[k].lib);
  for (const k in libs) libs[k] = await libs[k];
  const hi = view.tier === 'high', touch = o.touch;
  const near = hi ? (touch ? 48 : 62) : touch ? 34 : 44;
  const budget = { tree: hi ? (touch ? 70 : 140) : touch ? 45 : 70, small: hi ? (touch ? 90 : 160) : touch ? 60 : 90 };
  const group = new THREE.Group(); view.scene.add(group);
  // per kind: the variants as instanced models
  const V = {}, perVar = {};
  props.forEach((p, i) => { const d = VEG[p.k]; if (!d) return; const v = Math.floor(hash(i) * d.names.length); perVar[p.k + v] = (perVar[p.k + v] || 0) + 1; });
  for (const k in VEG) {
    const d = VEG[k], lib = libs[d.lib]; if (!lib) continue;
    V[k] = d.names.map((nm, v) => {
      const src = lib.get(nm); if (!src) return null;
      const b = bakeParts(src.clone(true), d.fit); if (!b) return null;
      for (const p of b.parts) { p.material = p.material.clone(); foliage(p.material, o.time, d.wind); }
      const max = Math.min(perVar[k + v] || 0, k === 'bush' || k === 'rock' ? budget.small : budget.tree);
      return max ? new InstModel(group, b, max, { shadow: hi && k !== 'bush', receive: k === 'rock' }) : null;
    });
  }
  if (!Object.keys(V).length) return null;
  // the old layer keeps the far ring: we drive its low-poly meshes ourselves
  const OL = oldProps?.layers || {};
  if (oldProps) oldProps.update = () => {};
  const cull = hi ? 640 : 500, bushCull = hi ? 130 : 80, tints = props.map((p, i) => 0.88 + hash(i * 7 + 3) * 0.22);
  const cand = [];
  let lx = 1e9, lz = 1e9, t = 0, nearN = 0, tris = 0;
  const refresh = (cx, cz) => {
    for (const k in V) for (const m of V[k]) m?.begin();
    for (const k in OL) { OL[k][0].begin(); OL[k][1]?.begin(); }
    cand.length = 0;
    for (let i = 0; i < props.length; i++) {
      const p = props[i], d = Math.hypot(p.x - cx, p.z - cz);
      if (d < near * (p.k === 'bush' || p.k === 'rock' ? 1.6 : 1)) cand.push(d, i);
    }
    // nearest first, within the budgets
    const idx = []; for (let k = 0; k < cand.length; k += 2) idx.push(k); idx.sort((a, b) => cand[a] - cand[b]);
    const nearSet = new Set(); let nt = 0, ns = 0; tris = 0;
    for (const k of idx) {
      const i = cand[k + 1], p = props[i], small = p.k === 'bush' || p.k === 'rock';
      if (small ? ns >= budget.small : nt >= budget.tree) continue;
      const vars = V[p.k]; if (!vars) continue;
      const m = vars[Math.floor(hash(i) * vars.length)]; if (!m || m.parts[0].n >= m.parts[0].max) continue;
      const s = p.s, c = tints[i];
      if (p.k === 'rock') m.put(p.x, p.y - 0.25 * s, p.z, p.r, s, s * 0.85, s, c);
      else { const w = VEG[p.k].xz || 1; m.put(p.x, p.y - 0.12, p.z, p.r, s * w, s, s * w, c); }
      nearSet.add(i); tris += m.tris; small ? ns++ : nt++;
    }
    nearN = nearSet.size;
    for (let i = 0; i < props.length; i++) {
      if (nearSet.has(i)) continue;
      const p = props[i], lay = OL[p.k]; if (!lay) continue;
      const d = Math.hypot(p.x - cx, p.z - cz);
      if (d > (p.k === 'bush' ? bushCull : cull)) continue;
      const m = lay[1] || lay[0], s = p.s, c = tints[i];
      if (p.k === 'rock') m.put(p.x, p.y, p.z, p.r, s * 1.6, s * 1.4, s * 1.5, c * 0.95, c * 0.92, c * 0.88, Math.sin(p.r * 3) * 0.2, Math.cos(p.r * 5) * 0.2);
      else m.put(p.x, p.y - 0.15, p.z, p.r, s, s, s, c * 0.92, c, c * 0.9);
    }
    for (const k in V) for (const m of V[k]) m?.end();
    for (const k in OL) { OL[k][0].end(); OL[k][1]?.end(); }
  };
  return {
    group,
    update(cs, dt) {
      t -= dt;
      if (t > 0 && Math.hypot(cs.x - lx, cs.z - lz) < 5) return;
      t = 0.25; lx = cs.x; lz = cs.z; refresh(cs.x, cs.z);
    },
    stats: () => ({ near: nearN, nearTris: Math.round(tris) }),
    dispose() { view.scene.remove(group); },
  };
}

// ───────── props fitted to existing colliders
// box material -> [library, model name, mode]: 'fit' scales to the box, 'long' aligns the long side
const BOXMODELS = {
  cont1: ['props/zk.glb', 'Container_Red', 'long'], cont2: ['props/zk.glb', 'Container_Green', 'long'], cont3: ['props/toon.glb', 'Container_Long', 'long'],
  cassa: ['props/toon.glb', 'Crate', 'fit'], cassa2: ['props/toon.glb', 'Crate', 'fit'], cisterna: ['props/toon.glb', 'GasTank', 'fit'],
};
async function boxProps(view, S) {
  const map = S.map, poi = map.poi || [];
  const want = new Map();   // key -> list of placements { x, y, z, ry, sx, sy, sz }
  const add = (lib, name, pl) => { const k = lib + '|' + name; if (!want.has(k)) want.set(k, []); want.get(k).push(pl); };
  const hideMats = new Set();
  for (const b of map.boxes) {
    const M = BOXMODELS[b.m]; if (!M) continue;
    const w = b.b[0] - b.a[0], h = b.b[1] - b.a[1], d = b.b[2] - b.a[2];
    const along = w >= d, L = Math.max(w, d), Wd = Math.min(w, d);
    add(M[0], M[1], { x: (b.a[0] + b.b[0]) / 2, y: b.a[1], z: (b.a[2] + b.b[2]) / 2, ry: M[2] === 'long' ? (along ? 0 : Math.PI / 2) : 0, fit: M[2] === 'long' ? [L, h, Wd] : [w, h, d] });
    hideMats.add(b.m);
  }
  for (const p of poi) { add(p.lib, p.name, p); if (p.hide) hideMats.add(p.hide); }
  const out = [];
  const group = new THREE.Group(); view.scene.add(group);
  const libs = {};
  for (const k of want.keys()) { const lib = k.split('|')[0]; libs[lib] ||= modelLib(lib); }
  for (const k in libs) libs[k] = await libs[k];
  const hi = view.tier === 'high';
  for (const [k, list] of want) {
    const [lib, name] = k.split('|'), src = libs[lib]?.get(name); if (!src) continue;
    const b = bakeParts(src.clone(true), { keepXZ: name === 'StreetLight' }); if (!b) continue;
    for (const p of b.parts) { p.material = p.material.clone(); p.material.roughness = Math.max(0.55, p.material.roughness ?? 0.7); }
    const m = new InstModel(group, b, list.length, { shadow: hi, receive: hi });
    m.begin();
    for (const pl of list) {
      if (pl.fit) m.put(pl.x, pl.y, pl.z, pl.ry, pl.fit[0] / b.size.x, pl.fit[1] / b.size.y, pl.fit[2] / b.size.z);
      else { const s = pl.s || 1; m.put(pl.x, pl.y, pl.z, pl.ry || 0, s, s, s); }
    }
    m.end(); out.push(m);
    for (const part of m.parts) part.m.frustumCulled = false;
  }
  // the merged box meshes those models replace (only materials whose boxes are all covered)
  for (const mesh of view.worldMeshes || []) if (hideMats.has(mesh.userData.m)) mesh.visible = false;
  return { group, n: out.reduce((a, m) => a + m.count, 0), dispose() { view.scene.remove(group); } };
}

// ───────── ocean
function heightTex(map) {
  const T = map.terrain, n = T.w * T.d, a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.max(0, Math.min(255, Math.round((T.h[i] + 10) / 16 * 255)));
  const t = new THREE.DataTexture(a, T.w, T.d, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  return t;
}
function ocean(view, S, o) {
  const map = S.map, T = map.terrain, hi = view.tier === 'high' && !o.touch;
  const seg = hi ? 160 : 90, size = 900;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  // a far skirt to the horizon
  const skirt = new THREE.RingGeometry(size * 0.7, 7000, 48, 1).rotateX(-Math.PI / 2);
  const U = { uT: o.time, tH: { value: heightTex(map) }, uInv: { value: new THREE.Vector2(1 / ((T.w - 1) * T.res), 1 / ((T.d - 1) * T.res)) }, uSea: { value: map.waterY ?? 0 }, uWave: { value: hi ? 1 : 0.35 } };
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.08, metalness: 0.02, transparent: true, depthWrite: false, envMapIntensity: 1.25 });
  mat.customProgramCacheKey = () => 'assalto-ocean';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      uniform float uT, uWave; varying vec3 vOP;
      vec3 gerst(vec2 p, vec2 d, float A, float L, float t, inout vec3 nn) { float k = 6.2831 / L, c = sqrt(9.8 / k), f = k * (dot(d, p) - c * t);
        nn.xz -= d * k * A * cos(f); return vec3(d.x * A * 0.6 * cos(f), A * sin(f), d.y * A * 0.6 * cos(f)); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz; vec3 nn = vec3(0.0, 1.0, 0.0);
        vec3 off = gerst(wp.xz, vec2(0.94, 0.34), 0.22 * uWave, 24.0, uT, nn) + gerst(wp.xz, vec2(0.6, 0.8), 0.11 * uWave, 9.5, uT, nn) + gerst(wp.xz, vec2(0.98, -0.2), 0.05 * uWave, 4.3, uT, nn);
        transformed += off; objectNormal = normalize(nn); vOP = wp + off; }`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(1.0, 0.0, 0.0);\n#endif');
    // the normal is recomputed from the waves after begin_vertex: move begin_vertex before the normal chunks
    sh.vertexShader = sh.vertexShader.replace('#include <defaultnormal_vertex>', '').replace('#include <normal_vertex>', '').replace('#include <project_vertex>', '#include <defaultnormal_vertex>\n#include <normal_vertex>\n#include <project_vertex>');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uT, uSea; uniform sampler2D tH; uniform vec2 uInv; varying vec3 vOP;
      float oH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float oN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(oH(i), oH(i + vec2(1, 0)), f.x), mix(oH(i + vec2(0, 1)), oH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `
      float th = texture2D(tH, vOP.xz * uInv).r * 16.0 - 10.0;
      float depth = max(0.0, uSea - th);
      float dk = 1.0 - exp(-depth * 0.33);
      vec3 shallow = vec3(0.10, 0.62, 0.60), deep = vec3(0.012, 0.12, 0.22);
      vec3 oc = mix(shallow, deep, dk);
      float nz = oN(vOP.xz * 0.9 + uT * 0.25) * 0.6 + oN(vOP.xz * 2.7 - uT * 0.4) * 0.4;
      float lines = 0.5 + 0.5 * sin(depth * 7.0 - uT * 1.7 + nz * 2.5);
      float oFoam = smoothstep(1.4, 0.15, depth) * smoothstep(0.55, 0.85, lines * 0.75 + nz * 0.45);
      oFoam = max(oFoam, smoothstep(0.35, 0.0, depth) * (0.55 + 0.45 * nz));
      diffuseColor.rgb = mix(oc, vec3(0.95, 0.97, 0.97), oFoam);
      diffuseColor.a = clamp(mix(0.42, 0.94, dk) + oFoam * 0.6, 0.0, 1.0) * smoothstep(-0.05, 0.12, depth + 0.1);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.7, oFoam);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec2 p = vOP.xz; float t = uT;
        vec2 g = vec2(cos(p.x * 0.9 + p.y * 0.3 + t * 1.6), cos(p.y * 1.1 - p.x * 0.4 + t * 1.3)) * 0.07
               + vec2(cos(p.x * 2.7 - p.y * 1.9 - t * 2.4), cos(p.y * 3.1 + p.x * 1.3 + t * 2.1)) * 0.035;
        vec3 wn = normalize(vec3(-g.x, 1.0, -g.y));
        normal = normalize(normal + (viewMatrix * vec4(wn - vec3(0.0, 1.0, 0.0), 0.0)).xyz); }`);
  };
  const sea = new THREE.Mesh(geo, mat), far = new THREE.Mesh(skirt, mat);
  sea.renderOrder = far.renderOrder = 2; sea.frustumCulled = far.frustumCulled = false;
  view.scene.add(sea, far);
  const step = size / seg;
  return {
    sea,
    update(cs) {
      const x = Math.round(cs.x / step) * step, z = Math.round(cs.z / step) * step;
      sea.position.set(x, map.waterY ?? 0, z); far.position.set(x, (map.waterY ?? 0) - 0.05, z);
    },
    dispose() { view.scene.remove(sea, far); geo.dispose(); skirt.dispose(); mat.dispose(); },
  };
}

// ───────── attach
export async function attachIsola(view, S, o = {}) {
  const map = S.map, time = { value: 0 }, t0 = performance.now(), tm = {};
  o = { ...o, time };
  const base = view.plugins.find((p) => p && p.props && p.sea);   // isola-view.js
  const out = { veg: null, sea: null, props: null, splat: false };
  const jobs = [];
  // terrain
  if (view.ground && map.terrain) jobs.push(splatMaterial(view, map, o).then((mat) => {
    if (!mat) return;
    tm.splatTex = Math.round(performance.now() - t0); const W = splatWeights(map), g = view.ground.geometry; tm.splatW = Math.round(performance.now() - t0);
    g.setAttribute('aW0', new THREE.Float32BufferAttribute(W.w0, 3)); g.setAttribute('aW1', new THREE.Float32BufferAttribute(W.w1, 3));
    const old = view.ground.material; view.ground.material = mat; old.dispose?.(); out.splat = true;
  }));
  // vegetation
  jobs.push(vegetation(view, S, o, base?.props).then((v) => { out.veg = v; tm.veg = Math.round(performance.now() - t0); }));
  // props on colliders
  jobs.push(boxProps(view, S).then((p) => { out.props = p; tm.props = Math.round(performance.now() - t0); }));
  // ocean (replaces the flat sea of isola-view.js)
  if (map.waterY != null || map.hooks?.sea) {
    const oc = ocean(view, S, o);
    if (base?.sea) base.sea.visible = false;
    out.sea = oc;
  }
  await Promise.all(jobs.map((j) => j.catch((e) => console.warn('[assalto assets] isola', e))));
  out.ms = Math.round(performance.now() - t0);
  return {
    ...out,
    update(v, dt) {
      time.value += dt;
      const cs = v.camState;
      out.veg?.update(cs, dt); out.sea?.update(cs);
      if (base?.sea) base.sea.visible = false;
    },
    stats: () => ({ tm, splat: out.splat, veg: out.veg?.stats(), props: out.props?.n || 0, poi: (map.poi || []).length }),
    dispose() { out.veg?.dispose(); out.sea?.dispose(); out.props?.dispose(); },
  };
}
