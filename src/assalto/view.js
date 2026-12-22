// Assalto Baso — the three.js view. It only READS the sim (and the camera state the game gives it).
// Static map: one merged mesh per material (world-space PBR textures from public/assets/tex on Alta/Media,
// baked vertex ambient occlusion), HDR sky lighting (PMREM), sun with soft shadows that follow the player on
// Alta. Figures: instanced parts (torso, helmet, visor, arms, legs, gun) with per-instance team colours and
// a procedural walk cycle; tagged-out players "escono di scena" (squash into a beam of light). First-person
// weapon in an overlay scene with bob, sway, recoil, reload and switch animations and a muzzle flash.
// FX pools: tracers, sparks/dust particles, impact marks, grenades, smoke clouds, explosions, the Bomba device,
// site letters, range targets. Plugins (view.plugins) let modes add their own drawables (zombies...).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { triMat, applyHDRI, stabilizeShadow, releaseGL } from '../ui/gfx.js';
import { Pipeline } from './render/pipeline.js';
import { figureParts, weaponModel, GUN_LEN, bombModel, targetGeometry, rbox } from './models.js';
import { dressMap } from './dress.js';
import { AL_MATS, AL_GROUND, AL_HDRI } from './modes/alieni-style.js';
import { TEAMS, FFA_COLORS, WEAPONS } from './meta.js';

const TAU = Math.PI * 2;
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S3 = new THREE.Vector3(), E3 = new THREE.Euler(), C = new THREE.Color();
const reduceMotion = () => typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion');

// material palette: colour tint, texture set, roughness, metalness, texture scale (repeats per metre)
const MATS = {
  wall: ['#d8d2c4', 'concrete_wall_008', 0.95, 0, 0.3], brick: ['#c98d72', 'concrete_wall_008', 0.9, 0, 0.45], concrete: ['#cfcac0', 'concrete_floor_worn_001', 0.9, 0, 0.3],
  cont1: ['#c4483a', 'corrugated_iron_02', 0.6, 0.12, 0.4], cont2: ['#3f78b8', 'corrugated_iron_02', 0.6, 0.12, 0.4], cont3: ['#4f9a5a', 'corrugated_iron_02', 0.6, 0.12, 0.4],
  metal: ['#9aa1a8', 'metal_plate', 0.5, 0.4, 0.5], rail: ['#e0b23a', 'metal_plate', 0.45, 0.25, 0.6], crane: ['#e8a524', 'metal_plate', 0.5, 0.2, 0.4], stairs: ['#a7adb4', 'metal_plate', 0.55, 0.3, 0.6],
  crate: ['#b98a52', null, 0.8, 0, 1], crate2: ['#8f6a3e', null, 0.8, 0, 1], wood: ['#9c7046', null, 0.8, 0, 1],
  adobe: ['#e9c79a', 'concrete_wall_008', 0.95, 0, 0.35], adobe2: ['#dcae7a', 'concrete_wall_008', 0.95, 0, 0.35], adobe3: ['#f1d9b4', 'concrete_wall_008', 0.95, 0, 0.35],
  stone: ['#b8ad9c', 'concrete_floor_worn_001', 0.9, 0, 0.5], canvas: ['#d65f3e', null, 0.85, 0, 1], palm: ['#7a5a3a', null, 0.9, 0, 1],
  panel: ['#e4e6ea', 'concrete_wall_008', 0.85, 0, 0.3], panel2: ['#cfd6e0', 'concrete_wall_008', 0.85, 0, 0.3], slab: ['#c9c9c4', 'concrete_floor_worn_001', 0.9, 0, 0.3],
  glass: ['#9fc6dc', null, 0.08, 0.1, 1], desk: ['#d9cdb5', null, 0.6, 0, 1], part: ['#7c8796', null, 0.85, 0, 1], plant: ['#5a8a4a', null, 0.9, 0, 1],
  sandbag: ['#b9a57a', 'gravel_floor', 0.95, 0, 0.6], sill: ['#6e6258', 'concrete_wall_008', 0.9, 0, 0.5], plank: ['#a47a4a', null, 0.85, 0, 1],
  fence: ['#3b3348', 'concrete_wall_008', 0.9, 0, 0.3], stripe: ['#e8e0f0', 'concrete_wall_008', 0.85, 0, 0.3], gate: ['#7a2a3a', 'metal_plate', 0.5, 0.6, 0.6],
  booth: ['#d84a6a', null, 0.6, 0.1, 1], roofred: ['#f0c040', null, 0.6, 0.1, 1], carousel: ['#f2d28a', null, 0.5, 0.2, 1], pole: ['#e0c050', 'metal_plate', 0.3, 0.9, 1],
  cup: ['#5ac8d8', null, 0.4, 0.2, 1], car: ['#e8503a', null, 0.35, 0.3, 1],
};
const GROUND = { asphalt: ['#b4b0aa', 'asphalt_02', 0.95, 0.18], sand: ['#e8cfa0', 'gravel_floor', 1, 0.25], carpet: ['#9aa4b4', 'concrete_floor_worn_001', 0.95, 0.3], grass: ['#a9c48a', 'aerial_grass_rock', 1, 0.1], tiles: ['#8a8098', 'concrete_floor_worn_001', 0.8, 0.3] };
// mean linear albedo of the texture sets: on the day maps the palette colour is divided by it, so a wall has the
// colour of the palette and only the detail of the photo (untouched, the photos made most of the arena near black)
const TEX_AVG = { concrete_wall_008: [0.264, 0.238, 0.163], corrugated_iron_02: [0.099, 0.098, 0.082], metal_plate: [0.048, 0.033, 0.012], concrete_floor_worn_001: [0.092, 0.095, 0.088], gravel_floor: [0.362, 0.238, 0.129], asphalt_02: [0.104, 0.102, 0.091], aerial_grass_rock: [0.168, 0.122, 0.024] };
const DAY_MAPS = new Set(['porto', 'borgo', 'uffici', 'poligono']);
const texTint = (map, col, tex, k = 0.58) => { const c = new THREE.Color(col), a = TEX_AVG[tex]; if (a && DAY_MAPS.has(map.id)) { const g = (v) => Math.max(1, Math.min(14, k / v)); c.setRGB(c.r * g(a[0]), c.g * g(a[1]), c.b * g(a[2]), THREE.LinearSRGBColorSpace); } return c; };
const HDRI = { porto: 'day', borgo: 'afternoon', uffici: 'overcast', poligono: 'day', lunapark: 'night' };
Object.assign(MATS, AL_MATS); Object.assign(GROUND, AL_GROUND); Object.assign(HDRI, AL_HDRI);   // Alieni: its materials, ground and sky

function softTex(stops = [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']], n = 64) {
  const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
  const gr = g.createRadialGradient(n / 2, n / 2, 1, n / 2, n / 2, n / 2 - 1); for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, n, n); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function flashTex() {
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
  g.translate(n / 2, n / 2);
  const gr = g.createRadialGradient(0, 0, 1, 0, 0, n / 2); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,200,90,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = gr;
  for (let k = 0; k < 6; k++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-5, 0); g.lineTo(0, -n / 2); g.lineTo(5, 0); g.fill(); }
  g.beginPath(); g.arc(0, 0, n / 5, 0, TAU); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function letterTex(ch, col) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.strokeStyle = col; g.lineWidth = 14; g.beginPath(); g.arc(128, 128, 110, 0, TAU); g.stroke();
  g.fillStyle = col; g.font = 'bold 170px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 128, 138);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// a pool of instanced meshes written from scratch every frame
export class Inst {
  constructor(parent, geo, mat, max, o = {}) {
    this.m = new THREE.InstancedMesh(geo, mat, max); this.m.count = 0; this.m.frustumCulled = false;
    this.m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (o.color !== false) { this.m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3); this.m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    if (o.order != null) this.m.renderOrder = o.order;
    this.m.castShadow = !!o.shadow; this.m.receiveShadow = !!o.receive;
    parent.add(this.m); this.n = 0; this.max = max;
  }
  begin() { this.n = 0; }
  putM(m, r = 1, g = 1, b = 1) { if (this.n >= this.max) return; this.m.setMatrixAt(this.n, m); if (this.m.instanceColor) this.m.instanceColor.setXYZ(this.n, r, g, b); this.n++; }
  put(x, y, z, ry, sx, sy, sz, r = 1, g = 1, b = 1, rx = 0, rz = 0) {
    E3.set(rx, ry, rz, 'YXZ'); Q.setFromEuler(E3); V.set(x, y, z); S3.set(sx, sy, sz); M4.compose(V, Q, S3); this.putM(M4, r, g, b);
  }
  end() { this.m.count = this.n; this.m.instanceMatrix.needsUpdate = true; if (this.m.instanceColor) this.m.instanceColor.needsUpdate = true; }
}

class Particles {
  constructor(scene, n, tex) {
    this.n = n; this.i = 0; this.live = 0; this.k = 1;
    this.pos = new Float32Array(n * 3).fill(-999); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.life = new Float32Array(n); this.max = new Float32Array(n); this.alpha = new Float32Array(n); this.grav = new Float32Array(n); this.add = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    for (const [k, a, s] of [['position', this.pos, 3], ['color', this.col, 3], ['size', this.size, 1], ['alpha', this.alpha, 1]]) g.setAttribute(k, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    this.uScale = { value: 600 };
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale, tMap: { value: tex } },
      vertexShader: 'attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale; void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = alpha > 0.0 ? clamp(size * uScale / max(0.2, -mv.z), 1.0, 160.0) : 0.0; }',
      fragmentShader: 'uniform sampler2D tMap; varying vec3 vC; varying float vA; void main(){ float a = texture2D(tMap, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(vC * a, a * 0.6); }',
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.pts.frustumCulled = false; this.pts.renderOrder = 8; scene.add(this.pts);
  }
  emit(x, y, z, vx, vy, vz, c, size, life, grav = -9) {
    const i = this.i = (this.i + 1) % this.n, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b; this.size[i] = size; this.life[i] = this.max[i] = life; this.alpha[i] = 1; this.grav[i] = grav; this.live = 1;
  }
  burst(x, y, z, n, c, sp, size, life, grav = -9, nx = 0, ny = 1, nz = 0) {
    n = Math.max(1, Math.round(n * this.k));
    for (let k = 0; k < n; k++) { const a = Math.random() * TAU, s = sp * (0.3 + Math.random() * 0.7); this.emit(x, y, z, Math.cos(a) * s * 0.6 + nx * sp * 0.6, Math.random() * sp * 0.6 + ny * sp * 0.4, Math.sin(a) * s * 0.6 + nz * sp * 0.6, c, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6), grav); }
  }
  update(dt) {
    if (!this.live) return;
    let any = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt; const j = i * 3;
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      any = 1;
      const d = Math.exp(-2.2 * dt);
      this.vel[j] *= d; this.vel[j + 2] *= d; this.vel[j + 1] = this.vel[j + 1] * d + this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      this.alpha[i] = Math.min(1, (this.life[i] / this.max[i]) * 2);
    }
    const a = this.pts.geometry.attributes; a.position.needsUpdate = a.alpha.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = true;
    this.live = any;
  }
}

export class AssaltoView {
  // o: { tier, sr, motionBlur, fov, me, preserve, colors: [hex per player] }
  constructor(canvas, sim, o = {}) {
    this.sim = sim; this.o = o; this.tier = o.tier || 'high'; this.me = o.me ?? 0; this.plugins = [];
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.tier === 'low', powerPreference: 'high-performance', preserveDrawingBuffer: !!o.preserve, stencil: false });
    r.shadowMap.enabled = this.tier === 'high'; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const map = this.map = sim.map;
    const scene = this.scene = new THREE.Scene();
    const sky0 = new THREE.Color(map.sky[0]), fogC = new THREE.Color(map.fog[0]);
    scene.background = sky0; scene.fog = new THREE.Fog(fogC, map.fog[1], map.fog[2]);
    this.baseFov = o.fov || 74;
    this.cam = new THREE.PerspectiveCamera(this.baseFov, 1, 0.05, map.far || 400); this.cam.rotation.order = 'YXZ';
    this.pipe = new Pipeline(r, { tier: this.tier, sr: o.sr, motionBlur: o.motionBlur, exposure: map.night ? 1.05 : 0.95 });
    // lights
    const hemi = this.hemi = new THREE.HemisphereLight(map.sky[1], map.night ? '#2a2030' : '#6b5a48', this.tier === 'low' ? 1.7 : 1.1);   // the shaded faces must stay readable: enemies stand in front of them
    scene.add(hemi);
    const sd = new THREE.Vector3(...map.sun).normalize();
    const sun = this.sun = new THREE.DirectionalLight(map.night ? '#b8c0ff' : '#fff1dc', map.night ? 0.9 : this.tier === 'low' ? 2.2 : 2.6);
    sun.position.copy(sd).multiplyScalar(60); this.sunDir = sd;
    if (this.tier === 'high') { sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3; const sc = sun.shadow.camera; sc.near = 1; sc.far = 160; }
    scene.add(sun, sun.target);
    if (map.night) {
      // a night map: a brighter sky light and moon, then the map's lamps (coloured point lights with a glowing
      // bulb); the low tier keeps the strongest few
      hemi.intensity = this.tier === 'low' ? 1.05 : 1.05; sun.intensity = this.tier === 'low' ? 0.9 : 1.35;
      const lamps = map.lights || [], n = this.tier === 'low' ? Math.min(3, lamps.length) : lamps.length;
      const bulbs = new Inst(scene, new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), Math.max(1, lamps.length));
      bulbs.begin();
      lamps.forEach(([x, y, z, col, I = 40, D = 26], k) => {
        if (k < n) { const L = new THREE.PointLight(col, I, D, 1.5); L.position.set(x, y, z); scene.add(L); }
        C.set(col); bulbs.put(x, y + 0.25, z, 0, 1, 1, 1, C.r * 3, C.g * 3, C.b * 3);
      });
      bulbs.end();
    }
    if (this.tier !== 'low') applyHDRI(r, scene, map.hdri || HDRI[map.id] || 'day', { background: true, intensity: map.night ? 0.35 : 0.8 }).then((ok) => { if (ok && map.night) scene.backgroundIntensity = 0.5; });
    this.buildWorld();
    dressMap(this);
    // figures
    const P = figureParts();
    const fmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 });
    const vmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.3, emissive: '#ffffff', emissiveIntensity: 0.9 });
    const N = 24, sh = this.tier === 'high';
    this.fig = {
      torso: new Inst(scene, P.torso, fmat, N, { shadow: sh }), head: new Inst(scene, P.head, fmat, N, { shadow: sh }), visor: new Inst(scene, P.visor, vmat, N),
      arm: new Inst(scene, P.arm, fmat, N * 2, { shadow: sh }), leg: new Inst(scene, P.leg, fmat, N * 2, { shadow: sh }), gun: new Inst(scene, P.gun, fmat, N, { shadow: sh }),
    };
    vmat.emissive = new THREE.Color(1, 1, 1);
    // a soft blob under every figure where there are no shadow maps: it ties them to the ground and shows jumps
    if (!sh) { const bg = new THREE.PlaneGeometry(1.15, 1.15); bg.rotateX(-Math.PI / 2); this.blobI = new Inst(scene, bg, new THREE.MeshBasicMaterial({ color: '#000000', map: softTex([[0, 'rgba(255,255,255,0.6)'], [0.45, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), N, { color: false, order: 1 }); }
    this.colors = sim.players.map((p, i) => new THREE.Color(o.colors?.[i] || (sim.ffa ? FFA_COLORS[i % FFA_COLORS.length] : TEAMS[p.team & 1].color)));
    this.anim = sim.players.map(() => ({ ph: Math.random() * 6, walk: 0, dieT: -1, flash: 0, kick: 0 }));
    // fx
    const soft = softTex();
    this.parts = new Particles(scene, this.tier === 'low' ? 350 : 1200, soft);
    const tg = new THREE.BoxGeometry(1, 1, 1); tg.translate(0, 0, -0.5);
    this.tracers = new Inst(scene, tg, new THREE.MeshBasicMaterial({ color: '#ffe8a8', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 64, { order: 6 });
    this.tr = [];
    const dg = new THREE.PlaneGeometry(0.11, 0.11);
    this.marks = new Inst(scene, dg, new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.9, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 120, { color: false });
    this.markList = []; this.markI = 0;
    this.nadeI = new Inst(scene, new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: '#3a4a3a', roughness: 0.5, metalness: 0.4 }), 24);
    this.smokeI = new Inst(scene, new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#d8dadc', map: softTex([[0, 'rgba(255,255,255,0.95)'], [0.5, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']], 128), transparent: true, depthWrite: false, roughness: 1 }), 220, { order: 9 });
    this.puffs = [];
    this.flashI = new Inst(scene, new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: flashTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 32, { order: 10 });
    this.flashes = [];
    this.booms = [];
    this.boomI = new Inst(scene, new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: '#ffb050', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 8, { order: 7 });
    this.ringI = new Inst(scene, new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 32, { order: 7 });
    this.rings = [];
    this.beamI = new Inst(scene, new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 24, { order: 7 });
    if (this.tier === 'high') { this.boomLight = new THREE.PointLight('#ffb060', 0, 18, 1.5); scene.add(this.boomLight); this.mzLight = new THREE.PointLight('#ffcc80', 0, 7, 2); scene.add(this.mzLight); }
    // the device, sites, range targets
    this.bomb = bombModel(); this.bomb.visible = false; scene.add(this.bomb);
    for (const k in map.sites) {
      const s = map.sites[k], m = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: letterTex(k, 'rgba(255,214,90,0.9)'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, fog: true }));
      m.rotation.x = -Math.PI / 2; m.position.set((s.x0 + s.x1) / 2, s.y + 0.03, (s.z0 + s.z1) / 2); scene.add(m);
    }
    if (sim.range) this.tgtI = new Inst(scene, targetGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), sim.range.targets.length, { shadow: sh });
    // first-person weapon (overlay scene)
    this.vmScene = new THREE.Scene();
    this.vmCam = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight(map.sky[1], '#403830', this.tier === 'low' ? 1.6 : 0.8));
    const vsun = new THREE.DirectionalLight('#fff4e4', 1.8); vsun.position.set(0.5, 1, 0.6); this.vmScene.add(vsun);
    this.vmRoot = new THREE.Group(); this.vmScene.add(this.vmRoot);
    this.vmFlash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ map: flashTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.vmFlash.visible = false;
    this.vm = { id: '', model: null, bob: 0, sway: [0, 0], kick: 0, kickR: 0, lastYaw: 0, lastPitch: 0, switchT: 0, flashT: 0, ads: 0, knifeT: 0 };
    this.pipe.setScene(scene, this.cam); this.pipe.addOverlay(this.vmScene, this.vmCam);
    this.shake = 0; this.camState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this.t = 0;
  }
  // ───────── static world: one merged mesh per material, vertex AO, world-space textures
  buildWorld() {
    const map = this.map, W = this.sim.world, low = this.tier === 'low', groups = {};
    const ao = (y, y0, h) => { const k = Math.min(1, (y - y0) / Math.max(0.5, Math.min(1.4, h))); return 0.62 + 0.38 * Math.sqrt(k); };
    map.boxes.forEach((b, i) => {
      if (b.door || b.bar != null || b.m === 'none') return;
      const [x0, y0, z0] = b.a, [x1, y1, z1] = b.b;
      if (x1 < -0.5 || z1 < -0.5 || x0 > map.W + 0.5 || z0 > map.D + 0.5) { if (!(y1 > 1)) return; }
      const g = (groups[b.m] ||= { pos: [], nor: [], col: [] });
      const h = y1 - y0, tint = 0.93 + ((i * 2654435761) % 1000) / 1000 * 0.12;
      // faces: +x -x +y -y(skip if on ground) +z -z
      const F = [
        [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]],
        [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]],
        [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
      ];
      for (let f = 0; f < 6; f++) {
        if (f === 3 && y0 <= 0.01) continue;
        const [a, bb, c, d, n] = F[f];
        for (const v of [a, bb, c, a, c, d]) {
          g.pos.push(v[0], v[1], v[2]); g.nor.push(n[0], n[1], n[2]);
          const k = (f === 2 ? 1 : f === 3 ? 0.7 : ao(v[1], y0 > 0.2 ? y0 : 0, h)) * tint;
          g.col.push(k, k, k);
        }
      }
    });
    this.worldMeshes = [];
    for (const m in groups) {
      const G = groups[m], geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
      const D = map.mats?.[m] || MATS[m] || ['#bbbbbb', null, 0.8, 0, 1];   // a map may bring its own materials
      let mat;
      if (m === 'glass') mat = new THREE.MeshPhysicalMaterial({ color: D[0], roughness: 0.05, metalness: 0, transparent: true, opacity: 0.32, vertexColors: true, depthWrite: false });
      else if (D[1] && !low) mat = triMat(D[1], { color: texTint(map, D[0], D[1]), roughness: D[2], metalness: D[3], scale: D[4], vertexColors: true, key: 'as' + m });
      else mat = new THREE.MeshStandardMaterial({ color: D[0], roughness: D[2], metalness: D[3], vertexColors: true });
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = this.tier === 'high' && m !== 'glass'; mesh.receiveShadow = this.tier === 'high';
      mesh.userData.m = m; this.scene.add(mesh); this.worldMeshes.push(mesh);
    }
    // gates and planks are separate (they change)
    this.dyn = [];
    map.boxes.forEach((b, i) => {
      if (!b.door && b.bar == null) return;
      const D = map.mats?.[b.m] || MATS[b.m] || MATS.wood, w = b.b[0] - b.a[0], h = b.b[1] - b.a[1], d = b.b[2] - b.a[2];
      let mesh;
      if (b.bar != null) {
        // planks: a few boards across the opening
        mesh = new THREE.Group();
        const mt = new THREE.MeshStandardMaterial({ color: D[0], roughness: 0.85 });
        for (let k = 0; k < 5; k++) { const p = new THREE.Mesh(rbox(Math.max(w, 0.08) + (w > d ? 0.1 : 0), 0.18, Math.max(d, 0.08) + (d > w ? 0.1 : 0), 0.03), mt); p.position.set(0, -h / 2 + 0.35 + k * 0.38, 0); p.rotation.set(w > d ? 0 : (k % 2 ? 0.12 : -0.12), 0, w > d ? (k % 2 ? 0.12 : -0.12) : 0); mesh.add(p); }
      } else mesh = new THREE.Mesh(rbox(w, h, d, 0.04), low ? new THREE.MeshStandardMaterial({ color: D[0], roughness: D[2], metalness: D[3] }) : triMat(D[1] || 'metal_plate', { color: D[0], roughness: D[2], metalness: D[3], scale: 0.6, key: 'asgate' }));
      mesh.position.set((b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2, (b.a[2] + b.b[2]) / 2);
      mesh.castShadow = this.tier === 'high';
      this.scene.add(mesh); this.dyn.push({ i, mesh, bar: b.bar, door: b.door });
    });
    // ground
    const GD = map.groundMat || map.groundDef || GROUND[map.ground] || GROUND.asphalt, pad = 60;
    const T = map.terrain;   // large maps: a heightfield { w, d, res, h: Float32Array(w*d) } (see makeTerrain in maps.js)
    const gg = T ? new THREE.PlaneGeometry((T.w - 1) * T.res, (T.d - 1) * T.res, T.w - 1, T.d - 1) : new THREE.PlaneGeometry(map.W + pad * 2, map.D + pad * 2);
    gg.rotateX(-Math.PI / 2);
    if (T) { gg.translate((T.w - 1) * T.res / 2, 0, (T.d - 1) * T.res / 2); const P = gg.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, T.h[i]); gg.computeVertexNormals(); }
    else gg.translate(map.W / 2, 0, map.D / 2);
    const vc = !!T?.col;   // optional per-sample ground colours (linear rgb, w*d*3): biomes
    if (vc) gg.setAttribute('color', new THREE.Float32BufferAttribute(T.col, 3));
    const gm = low ? new THREE.MeshStandardMaterial({ color: GD[0], roughness: GD[2], vertexColors: vc }) : triMat(GD[1], { color: texTint(map, GD[0], GD[1], 0.45), roughness: GD[2], scale: GD[3], vertexColors: vc, key: 'asg' + map.ground + (vc ? map.id : '') });
    const ground = this.ground = new THREE.Mesh(gg, gm); ground.receiveShadow = this.tier === 'high'; this.scene.add(ground);
    if (map.water) {
      const wg = new THREE.PlaneGeometry(map.W + pad * 2, 50); wg.rotateX(-Math.PI / 2); wg.translate(map.W / 2, -0.6, map.D + 25.5);
      const water = new THREE.Mesh(wg, new THREE.MeshPhysicalMaterial({ color: '#2d5f78', roughness: 0.08, metalness: 0.1, clearcoat: 1 })); this.scene.add(water);
      // the quay edge
      const q = new THREE.Mesh(new THREE.BoxGeometry(map.W + pad * 2, 1.2, 0.6), new THREE.MeshStandardMaterial({ color: '#9a958c', roughness: 0.9 })); q.position.set(map.W / 2, -0.5, map.D + 1.2); this.scene.add(q);
    }
  }
  resize(w, h, pr) {
    this.w = w; this.h = h;
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.vmCam.aspect = w / h; this.vmCam.updateProjectionMatrix();
    this.pipe.resize(w, h, pr);
    this.parts.uScale.value = h * pr * 0.9;
    this.vmRoot.position.set(w / h < 1 ? 0.03 : 0, 0, 0);
  }
  // ───────── events from the sim
  onEvent(e, local) {
    const S = this.sim, P = this.parts;
    switch (e.k) {
      case 'shot': {
        const isMe = e.p === this.me && this.fp;
        let sx = e.x, sy = e.y - 0.12, sz = e.z;
        if (isMe) { const yw = this.camState.yaw; sx += Math.cos(yw) * 0.18 - Math.sin(yw) * 0.4; sz += -Math.sin(yw) * 0.18 - Math.cos(yw) * 0.4; sy -= 0.06; this.vm.kick = 1; this.vm.flashT = 0.05; this.vm.kickR = (Math.random() - 0.5); }
        else { const q = S.players[e.p]; if (q) { this.anim[e.p].kick = 1; this.flashes.push({ x: sx - Math.sin(q.yaw) * 0.7, y: sy + 0.05, z: sz - Math.cos(q.yaw) * 0.7, t: 0.05, s: 0.5 }); } }
        if (Math.random() < (WEAPONS[e.w]?.pellets > 1 ? 0.35 : 0.8)) this.tr.push({ x: sx, y: sy, z: sz, ex: e.ex, ey: e.ey, ez: e.ez, t: 0.06 });
        if (this.mzLight) { this.mzLight.position.set(sx, sy, sz); this.mzLight.intensity = 6; }
        break;
      }
      case 'impact': {
        C.set('#d9cbb0'); P.burst(e.x, e.y, e.z, 4, C, 2.2, 0.06, 0.4, -6, e.nx, e.ny, e.nz);
        C.set('#ffd080'); P.burst(e.x, e.y, e.z, 2, C, 4, 0.025, 0.15, -9, e.nx, e.ny, e.nz);
        this.addMark(e.x, e.y, e.z, e.nx, e.ny, e.nz);
        break;
      }
      case 'hit': {
        const col = e.v >= 0 ? this.colors[e.v] : C.set('#ffd080');
        P.burst(e.x, e.y, e.z, e.head ? 8 : 5, col, 3, 0.05, 0.3, -6);
        C.set('#ffffff'); P.burst(e.x, e.y, e.z, 2, C, 4, 0.03, 0.12, 0);
        if (e.v >= 0) this.anim[e.v].flash = 0.12;
        if (e.v === this.me) this.shake = Math.max(this.shake, Math.min(0.5, e.dmg / 60));
        break;
      }
      case 'kill': {
        const a = this.anim[e.v]; if (a) a.dieT = 0;
        const col = this.colors[e.v] || C.set('#ffffff');
        P.burst(e.x, e.y + 1, e.z, 26, col, 2.5, 0.09, 1.0, 3);
        this.rings.push({ x: e.x, y: e.y + 0.05, z: e.z, t: 0, T: 0.6, r: 1.6, c: col.clone() });
        break;
      }
      case 'spawn': {
        const col = this.colors[e.p]; this.rings.push({ x: e.x, y: e.y + 0.05, z: e.z, t: 0, T: 0.5, r: 1.2, c: col.clone() });
        if (this.anim[e.p]) this.anim[e.p].dieT = -1;
        P.burst(e.x, e.y + 0.9, e.z, 14, col, 2, 0.07, 0.6, 2);
        break;
      }
      case 'boom': case 'bombboom': {
        const big = e.k === 'bombboom' ? 2.4 : 1;
        this.booms.push({ x: e.x, y: e.y + 0.3, z: e.z, t: 0, T: 0.45 * big, r: (e.r || 6) * 0.6 * big });
        this.rings.push({ x: e.x, y: e.y + 0.08, z: e.z, t: 0, T: 0.5 * big, r: (e.r || 6) * big, c: new THREE.Color('#ffd8a0') });
        C.set('#ffb050'); P.burst(e.x, e.y + 0.3, e.z, 30 * big, C, 8 * big, 0.12, 0.6, -4);
        C.set('#6a645c'); P.burst(e.x, e.y + 0.5, e.z, 14 * big, C, 3 * big, 0.5, 1.6, 1);
        if (this.boomLight) { this.boomLight.position.set(e.x, e.y + 1.5, e.z); this.boomLight.intensity = 60 * big; }
        const d = Math.hypot(e.x - this.camState.x, e.z - this.camState.z);
        this.shake = Math.max(this.shake, Math.max(0, 1 - d / (18 * big)));
        break;
      }
      case 'smoke': for (let k = 0; k < 26; k++) this.puffs.push({ id: e.id, x: e.x, y: e.y, z: e.z, ox: (Math.random() - 0.5) * 2, oy: Math.random(), oz: (Math.random() - 0.5) * 2, s: 0.8 + Math.random() * 0.8, rot: Math.random() * TAU, t: 0 }); break;
      case 'knife': if (e.p === this.me) this.vm.knifeT = 0.3; break;
      case 'switch': if (e.p === this.me) this.vm.switchT = 0.35; break;
      case 'tgtdown': { C.set('#ffd060'); this.parts.burst(e.x, 1.4, e.z, 14, C, 3, 0.07, 0.5, -6); break; }
    }
    for (const pl of this.plugins) pl.onEvent?.(this, e);
    this.assetLayer?.onEvent?.(this, e);   // assets/index.js (CC0 models), kept out of the mode plugins
  }
  addMark(x, y, z, nx, ny, nz) {
    const k = this.markI = (this.markI + 1) % 120;
    this.markList[k] = { x: x + nx * 0.01, y: y + ny * 0.01, z: z + nz * 0.01, nx, ny, nz, r: Math.random() * TAU };
  }
  // ───────── per frame
  // cs: { x, y, z, yaw, pitch, fp (first person), fov, ads (0..1), weapon, team, skin, reloadT, reloadMax, moving speed }
  update(dt, cs) {
    const S = this.sim, me = this.me;
    this.t += dt;
    this.camState = cs; this.fp = cs.fp;
    // camera
    const sk = reduceMotion() ? 0.25 : 1;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const shx = (Math.random() - 0.5) * this.shake * 0.06 * sk, shy = (Math.random() - 0.5) * this.shake * 0.06 * sk;
    this.cam.position.set(cs.x, cs.y, cs.z);
    this.cam.rotation.set(cs.pitch + shy + (cs.kick || 0), cs.yaw + shx, 0, 'YXZ');
    const fov = cs.fov || this.baseFov;
    if (Math.abs(this.cam.fov - fov) > 0.01) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
    this.pipe.setMotion(cs.yaw - this.vm.lastYaw, cs.pitch - this.vm.lastPitch, fov);
    if (this.sun.castShadow) stabilizeShadow(this.sun, V.set(cs.x, cs.y, cs.z), this.sunDir, 28, 70);
    // figures
    const F = this.fig; for (const k in F) F[k].begin();
    this.blobI?.begin();
    this.figs?.begin(cs);   // assets/characters.js: animated GLB soldiers for the nearest players (else the instanced figure)
    S.players.forEach((p, i) => {
      const a = this.anim[i];
      if ((i === me && ((cs.fp && p.alive) || p.down)) || p.ride?.hidden) return;
      if (S.def.figures === false) return;   // the mode's view plugin draws the players (melee/view.js)
      if (i === me && !p.alive && !p.down) return;   // the exit camera starts inside the player's own body and beam
      if (S.rules.hidden?.(S, p)) return;   // a mode may hide players (inside a vehicle...)
      if (S.rules.noFigure?.(S, p, me)) return;   // a mode draws this player itself (Alieni: the alien team, cloaked players)
      if (!p.alive && !p.down) { if (a.dieT < 0 || a.dieT > 0.6) return; a.dieT += dt; }
      const sp = Math.hypot(p.vx, p.vz);
      a.walk += ((p.ground ? Math.min(1, sp / 4.5) : 0.3) - a.walk) * Math.min(1, dt * 10);
      a.ph += sp * dt * 2.1;
      a.kick = Math.max(0, a.kick - dt * 8); a.flash = Math.max(0, a.flash - dt);
      const col = this.colors[i];
      let cr = col.r, cg = col.g, cb = col.b, sy = 1, sxz = 1;
      if (!p.alive) { const k = a.dieT / 0.6; sy = 1 + k * 0.6; sxz = Math.max(0.02, 1 - k); cr = cg = cb = 1 + k * 3; }
      if (a.flash > 0) { cr = cg = cb = 1.6; }
      if (p.down) { sy = 0.55; }
      if (p.ground && p.alive) this.blobI?.put(p.x, p.y + 0.02, p.z, 0, 1, 1, 1);
      if (!this.figs?.draw(p, i, a, dt, sxz, sy)) this.figure(p, a, cr, cg, cb, sxz, sy);
    });
    for (const k in F) F[k].end();
    this.blobI?.end();
    this.figs?.end(dt);
    // beams of light for tagged-out players
    this.beamI.begin();
    if (S.def.figures !== false) S.players.forEach((p, i) => { const a = this.anim[i]; if (i !== me && !p.alive && a.dieT >= 0 && a.dieT < 0.6) { const k = a.dieT / 0.6, c = this.colors[i]; this.beamI.put(p.x, p.y, p.z, 0, 0.9 * (1 - k * 0.6), 6 * (0.3 + k), 0.9 * (1 - k * 0.6), c.r * (1 - k), c.g * (1 - k), c.b * (1 - k)); } });
    this.beamI.end();
    // tracers
    this.tracers.begin();
    for (let k = this.tr.length - 1; k >= 0; k--) {
      const T = this.tr[k]; T.t -= dt; if (T.t <= 0) { this.tr.splice(k, 1); continue; }
      const dx = T.ex - T.x, dy = T.ey - T.y, dz = T.ez - T.z, L = Math.hypot(dx, dy, dz);
      V.set(T.x, T.y, T.z); Q.setFromUnitVectors(S3.set(0, 0, -1), new THREE.Vector3(dx / L, dy / L, dz / L));
      const f = T.t / 0.06;
      M4.compose(V, Q, S3.set(0.018, 0.018, L)); this.tracers.putM(M4, f, f * 0.9, f * 0.6);
    }
    this.tracers.end();
    // impact marks
    this.marks.begin();
    for (const m of this.markList) { if (!m) continue; V.set(m.x, m.y, m.z); Q.setFromUnitVectors(S3.set(0, 0, 1), new THREE.Vector3(m.nx, m.ny, m.nz)); M4.compose(V, Q, S3.set(1, 1, 1)); this.marks.putM(M4); }
    this.marks.end();
    // grenades
    this.nadeI.begin();
    for (const n of S.nades) { const c = n.kind === 'smoke' ? [0.6, 0.65, 0.7] : [0.35, 0.5, 0.35]; this.nadeI.put(n.x, n.y, n.z, n.t * 8, 1, 1, 1, c[0], c[1], c[2], n.t * 5); }
    this.nadeI.end();
    // smoke puffs (billboards facing the camera)
    this.smokeI.begin();
    const alive = new Set(S.smokes.map((s) => s.id));
    for (let k = this.puffs.length - 1; k >= 0; k--) {
      const u = this.puffs[k], sm = S.smokes.find((s) => s.id === u.id);
      u.t += dt;
      if (!alive.has(u.id) && !u.fade) u.fade = 1;
      if (u.fade) { u.fade -= dt * 0.5; if (u.fade <= 0) { this.puffs.splice(k, 1); continue; } }
      const R = sm ? sm.r : 4, x = (sm ? sm.x : u.x) + u.ox * R * 0.7, y = (sm ? sm.y - 1.0 : u.y) + u.oy * R * 0.55 + 0.3, z = (sm ? sm.z : u.z) + u.oz * R * 0.7;
      const s = (1.2 + R * 0.75) * u.s * (u.fade ?? 1);
      Q.copy(this.cam.quaternion); E3.set(0, 0, u.rot + u.t * 0.05); Q.multiply(new THREE.Quaternion().setFromEuler(E3));
      M4.compose(V.set(x, y, z), Q, S3.set(s, s, s)); const g = 0.85 + u.s * 0.1; this.smokeI.putM(M4, g, g, g);
    }
    this.smokeI.end();
    // muzzle flashes of others
    this.flashI.begin();
    for (let k = this.flashes.length - 1; k >= 0; k--) { const f = this.flashes[k]; f.t -= dt; if (f.t <= 0) { this.flashes.splice(k, 1); continue; } Q.copy(this.cam.quaternion); M4.compose(V.set(f.x, f.y, f.z), Q, S3.set(f.s, f.s, f.s)); this.flashI.putM(M4); }
    this.flashI.end();
    // explosions and rings
    this.boomI.begin();
    for (let k = this.booms.length - 1; k >= 0; k--) { const b = this.booms[k]; b.t += dt; if (b.t > b.T) { this.booms.splice(k, 1); continue; } const f = b.t / b.T, r = b.r * (0.3 + f * 0.9), a = 1 - f; this.boomI.put(b.x, b.y, b.z, 0, r, r, r, a * 1.4, a * 0.9, a * 0.5); }
    this.boomI.end();
    this.ringI.begin();
    for (let k = this.rings.length - 1; k >= 0; k--) { const g = this.rings[k]; g.t += dt; if (g.t > g.T) { this.rings.splice(k, 1); continue; } const f = g.t / g.T, r = g.r * (0.2 + f), a = 1 - f; this.ringI.put(g.x, g.y, g.z, 0, r, 1, r, g.c.r * a, g.c.g * a, g.c.b * a); }
    this.ringI.end();
    if (this.boomLight) this.boomLight.intensity *= Math.exp(-dt * 9);
    if (this.mzLight) this.mzLight.intensity *= Math.exp(-dt * 40);
    this.parts.update(dt);
    // gates and planks
    for (const d of this.dyn) {
      if (d.door) d.mesh.visible = !!S.world.on[d.i];
      else if (d.bar != null && S.zb) { const n = S.zb.planks[d.bar] ?? 5; d.mesh.children.forEach((c, k) => { c.visible = k < n; }); }
    }
    // the Bomba device
    const B = S.bomb;
    if (B && B.state !== 'none' && B.state !== 'boom' && B.state !== 'defused' && !(B.state === 'carried' && (B.carrier === me && cs.fp))) {
      this.bomb.visible = B.state !== 'carried' || (B.carrier >= 0 && S.players[B.carrier]?.alive);
      if (B.state === 'carried') { const c = S.players[B.carrier]; if (c) { this.bomb.position.set(c.x + Math.sin(c.yaw) * 0.25, c.y + 1.05 - 0.3 * c.cr, c.z + Math.cos(c.yaw) * 0.25); this.bomb.rotation.set(1.2, c.yaw, 0); } }
      else { this.bomb.position.set(B.x, B.y, B.z); this.bomb.rotation.set(0, 0.6, 0); }
      const blink = B.state === 'planted' ? (Math.sin(this.t * (B.t < 10 ? 18 : 7)) > 0 ? 4 : 0.2) : 1;
      this.bomb.userData.led.material.emissiveIntensity = blink;
    } else if (B) this.bomb.visible = false;
    // range targets
    if (this.tgtI && S.range) {
      this.tgtI.begin();
      for (const T of S.range.targets) { if (T.up <= 0.01) continue; this.tgtI.put(T.x, 0, T.z, 0, 1, 1, 1, 1, 1, 1, -(1 - T.up) * Math.PI / 2); }
      this.tgtI.end();
    }
    for (const pl of this.plugins) pl.update?.(this, dt);
    this.assetLayer?.update?.(this, dt);   // assets/index.js (CC0 models), kept out of the mode plugins
    this.updateVM(dt, cs);
    this.vm.lastYaw = cs.yaw; this.vm.lastPitch = cs.pitch;
  }
  figure(p, a, cr, cg, cb, sxz, sy) {
    const F = this.fig, cy = Math.cos(p.yaw), syw = Math.sin(p.yaw);
    const hip = (0.92 - 0.3 * p.cr) * sy, base = p.y;
    const swing = Math.sin(a.ph) * 0.65 * a.walk, lean = 0.08 + 0.12 * a.walk;
    const W = (lx, ly, lz) => [p.x + (lx * cy + lz * syw) * sxz, base + ly, p.z + (-lx * syw + lz * cy) * sxz];
    const lg = 0.55;
    // legs (pivot at the hip), knees bend when crouched
    for (const s of [-1, 1]) { const [x, y, z] = W(0.12 * s, hip, 0); this.fig.leg.put(x, y, z, p.yaw, sxz, sy * (1 - 0.2 * p.cr), sxz, lg, lg, lg, s * swing - 0.5 * p.cr); }
    // torso
    { const [x, y, z] = W(0, hip + 0.33 * sy, 0); F.torso.put(x, y, z, p.yaw, sxz, sy, sxz, cr, cg, cb, -lean - 0.15 * p.cr); }
    // head + visor follow the pitch a little
    const hp = p.pitch * 0.5;
    { const [x, y, z] = W(0, hip + 0.82 * sy, -0.04); F.head.put(x, y, z, p.yaw, sxz, sy, sxz, cr * 0.95, cg * 0.95, cb * 0.95, hp); }
    { const c = this.colors[p.i]; const [x, y, z] = W(0, hip + 0.8 * sy, -0.05); F.visor.put(x, y, z, p.yaw, sxz, sy, sxz, Math.min(1, c.r * 0.6 + 0.5), Math.min(1, c.g * 0.6 + 0.5), Math.min(1, c.b * 0.6 + 0.5), hp); }
    // arms hold the gun forward along the pitch
    const aim = Math.PI / 2 - 0.15 + p.pitch + a.kick * 0.15;
    for (const s of [-1, 1]) { const [x, y, z] = W(0.3 * s, hip + 0.55 * sy, 0); F.arm.put(x, y, z, p.yaw + (s > 0 ? -0.1 : 0.55), sxz, sy, sxz, cr * 0.9, cg * 0.9, cb * 0.9, aim, 0); }
    // gun
    const wid = p.cur <= 2 ? p.guns[p.cur]?.id : p.cur === 3 ? 'lama' : 'nade', L = (GUN_LEN[wid] || 0.6) / 0.62;
    { const fw = 0.38 + L * 0.2; const [x, y, z] = W(0.1, hip + 0.48 * sy + Math.sin(-p.pitch) * -0.05, -fw); F.gun.put(x, y + p.pitch * 0.3, z, p.yaw, sxz, sy, L * sxz, 1, 1, 1, p.pitch + a.kick * 0.1); }
  }
  // ───────── first-person weapon
  updateVM(dt, cs) {
    const vm = this.vm;
    // the weapon reflects the same sky as the world (once the HDR environment has loaded)
    if (this.vmScene.environment !== this.scene.environment) { this.vmScene.environment = this.scene.environment; this.vmScene.environmentIntensity = 0.9; }
    const show = cs.fp && cs.weapon && !(cs.scope && cs.ads > 0.9);
    this.vmRoot.visible = !!show;
    if (!show) return;
    const key = `${cs.weapon}|${cs.skin}|${cs.team}`;
    if (vm.id !== key) {
      if (vm.model) this.vmRoot.remove(vm.model);
      vm.model = this.vmModel?.(cs.weapon, cs.skin, cs.teamColor || '#ff7a2f') || weaponModel(cs.weapon, cs.skin, cs.teamColor || '#ff7a2f'); this.vmRoot.add(vm.model);   // vmModel: assets/viewmodel.js
      vm.id = key; vm.switchT = Math.max(vm.switchT, 0.3);
      vm.model.userData.muzzle.add(this.vmFlash); this.vmFlash.position.set(0, 0, -0.05);
    }
    const m = vm.model;
    vm.bob += dt * (cs.speed || 0) * 1.6;
    const bobA = Math.min(1, (cs.speed || 0) / 5) * (1 - cs.ads * 0.85) * (cs.ground ? 1 : 0.3);
    const dyaw = cs.yaw - vm.lastYaw, dp = cs.pitch - vm.lastPitch;
    vm.sway[0] += (Math.max(-0.08, Math.min(0.08, -dyaw * 0.9)) - vm.sway[0]) * Math.min(1, dt * 10);
    vm.sway[1] += (Math.max(-0.06, Math.min(0.06, dp * 0.7)) - vm.sway[1]) * Math.min(1, dt * 10);
    vm.kick = Math.max(0, vm.kick - dt * 14);
    vm.switchT = Math.max(0, vm.switchT - dt); vm.flashT = Math.max(0, vm.flashT - dt); vm.knifeT = Math.max(0, vm.knifeT - dt);
    // hip vs ADS pose
    const ads = cs.ads;
    const hipX = 0.25, hipY = -0.235, hipZ = -0.56;   // low and to the side: the gun must not cover the arena
    const adsY = cs.weapon === 'airone' ? -0.1 : cs.weapon === 'grifone' ? -0.075 : cs.weapon === 'zanzara' ? -0.06 : -0.045;
    let x = hipX * (1 - ads), y = hipY * (1 - ads) + adsY * ads, z = hipZ * (1 - ads) + -0.26 * ads;
    x += Math.sin(vm.bob) * 0.012 * bobA + vm.sway[0] * (1 - ads * 0.7);
    y += -Math.abs(Math.cos(vm.bob)) * 0.012 * bobA + vm.sway[1] * (1 - ads * 0.7);
    z += vm.kick * 0.045;
    let rx = vm.kick * 0.09 * (1 - ads * 0.5), ry = 0, rz = 0;
    // reload dip, switch raise, sprint tilt, knife swing
    if (cs.reload > 0) { const f = Math.sin(Math.PI * Math.min(1, cs.reload)); y -= f * 0.12; rx -= f * 0.5; rz += f * 0.35; }
    if (vm.switchT > 0) { const f = vm.switchT / 0.35; y -= f * 0.25; rx -= f * 0.6; }
    if (cs.sprint) { rz += 0.35; ry += 0.45; y -= 0.04; x -= 0.03; }
    if (vm.knifeT > 0) { const f = Math.sin(Math.PI * (1 - vm.knifeT / 0.3)); x -= f * 0.15; ry += f * 0.9; rx += f * 0.2; }
    m.position.set(x, y, z); m.rotation.set(rx, ry + vm.kickR * vm.kick * 0.04, rz);
    this.vmFlash.visible = vm.flashT > 0; this.vmFlash.rotation.z = Math.random() * TAU; this.vmFlash.scale.setScalar(0.7 + Math.random() * 0.6);
    const fov = 52 - ads * 10; if (Math.abs(this.vmCam.fov - fov) > 0.01) { this.vmCam.fov = fov; this.vmCam.updateProjectionMatrix(); }
  }
  // screen position of a world point (for the HUD), null when behind
  project(x, y, z, out = {}) {
    V.set(x, y, z).project(this.cam);
    if (V.z > 1 || V.z < -1) return null;
    out.x = (V.x * 0.5 + 0.5) * this.w; out.y = (-V.y * 0.5 + 0.5) * this.h; return out;
  }
  render(ms = 16, dt = 1 / 60) { this.pipe.adapt(ms, dt); this.pipe.render(this.t); }
  setQuality(k) {
    if (k === 'scale') return this.pipe.setScale(this.pipe.scale - 0.1);
    if (k === 'shadows') { if (!this.sun.castShadow) return false; this.sun.castShadow = false; this.renderer.shadowMap.enabled = false; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); return true; }
    if (k === 'particles') { if (this.parts.k < 1) return false; this.parts.k = 0.5; return true; }
    return this.pipe.disable(k);
  }
  dispose() {
    for (const pl of this.plugins) pl.dispose?.(this);
    this.assetLayer?.dispose?.(this);   // assets/index.js (CC0 models), kept out of the mode plugins
    this.pipe.dispose();
    this.scene.traverse((o) => { o.geometry?.dispose?.(); });
    releaseGL(this.renderer, null);
  }
}
export { mergeGeometries };
