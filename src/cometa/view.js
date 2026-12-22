// Cometa — the three.js view. It only READS the simulation. One renderer and one scene, one chase camera per
// human seat (split screen with viewport + scissor for two players, as in src/kart/view.js), a sky that follows
// each camera (baked nebula on a sphere, seeded stars, a planet and the sun), one InstancedMesh per fighter
// type (paint by instance colour), instanced rocks, bolts, missiles, engine flames, shield bubbles, flashes and
// debris, a ring-buffer particle system, speed lines per camera and UnrealBloom on the high tier (single view).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { KINDS, FOES, CAPS, SKIES, TEAM_COLORS, FFA_COLORS, PAINTS, Rng } from './meta.js';
import { MAXS, MAXB, MAXM, ROLL_T } from './sim.js';
import { shipGeometry, shipMaterial, hullMaterial, capGeometry, subGeometry, wreckGeometry, rockGeometry, missileGeometry, ENGINES } from './models.js';

const TAU = Math.PI * 2;
const M4 = new THREE.Matrix4(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), C = new THREE.Color(), C2 = new THREE.Color();
const ZF = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
const reduceMotion = () => typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion');
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// ───────── particles: one additive Points cloud, ring buffer
class Particles {
  constructor(scene, n) {
    this.n = n; this.i = 0; this.k = 1;
    this.pos = new Float32Array(n * 3).fill(1e6); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.s0 = new Float32Array(n); this.grow = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.alpha = new Float32Array(n); this.drag = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    for (const [k, a, s] of [['position', this.pos, 3], ['color', this.col, 3], ['size', this.size, 1], ['alpha', this.alpha, 1]]) g.setAttribute(k, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    this.uScale = { value: 500 };
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale },
      vertexShader: 'attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale; void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; vA *= smoothstep(1.5, 9.0, -mv.z); gl_PointSize = alpha > 0.0 ? clamp(size * uScale / max(0.5, -mv.z), 1.0, 160.0) : 0.0; }',
      fragmentShader: 'varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; float a = vA * (1.0 - r) * (1.0 - r); gl_FragColor = vec4(vC * a, 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.pts.frustumCulled = false; this.pts.renderOrder = 8; scene.add(this.pts);
  }
  emit(x, y, z, vx, vy, vz, c, size, life, drag = 1.5, grow = 0) {
    const i = this.i = (this.i + 1) % this.n, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b; this.size[i] = this.s0[i] = size; this.grow[i] = grow; this.life[i] = this.max[i] = life; this.alpha[i] = 1; this.drag[i] = drag;
  }
  burst(x, y, z, n, c, sp, size, life, drag = 2, grow = 0) {
    n = Math.max(1, Math.round(n * this.k));
    for (let k = 0; k < n; k++) {
      const u = Math.random() * 2 - 1, a = Math.random() * TAU, q = Math.sqrt(1 - u * u), s = sp * (0.3 + Math.random() * 0.7);
      this.emit(x, y, z, Math.cos(a) * q * s, u * s, Math.sin(a) * q * s, c, size * (0.6 + Math.random() * 0.7), life * (0.6 + Math.random() * 0.7), drag, grow);
    }
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt; const j = i * 3;
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[j] *= d; this.vel[j + 1] *= d; this.vel[j + 2] *= d;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = this.life[i] / this.max[i];
      this.alpha[i] = Math.min(1, f * 1.8); this.size[i] = this.s0[i] * (1 + this.grow[i] * (1 - f));
    }
    const a = this.pts.geometry.attributes; a.position.needsUpdate = a.alpha.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = true;
  }
}

// ───────── instanced pool written from scratch every frame (optional per-instance flash for ship materials)
class Inst {
  constructor(scene, geo, mat, max, o = {}) {
    if (o.flash) { this.fl = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); this.fl.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('iFlash', this.fl); }
    this.m = new THREE.InstancedMesh(geo, mat, max); this.m.count = 0; this.m.frustumCulled = false;
    this.m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (o.color !== false) { this.m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3); this.m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    if (o.order != null) this.m.renderOrder = o.order;
    scene.add(this.m); this.n = 0; this.max = max;
  }
  begin() { this.n = 0; }
  // basis: left (lx..), up, forward, position, uniform scale
  basis(lx, ly, lz, ux, uy, uz, fx, fy, fz, x, y, z, s, sz = s) {
    if (this.n >= this.max) return -1;
    M4.set(lx * s, ux * s, fx * sz, x, ly * s, uy * s, fy * sz, y, lz * s, uz * s, fz * sz, z, 0, 0, 0, 1);
    this.m.setMatrixAt(this.n, M4); return this.n++;
  }
  // along a direction (z axis = dir), width w, length l
  along(x, y, z, dx, dy, dz, w, l) {
    if (this.n >= this.max) return -1;
    V.set(dx, dy, dz).normalize(); Q.setFromUnitVectors(ZF, V); V2.set(x, y, z); M4.compose(V2, Q, V.set(w, w, l));
    this.m.setMatrixAt(this.n, M4); return this.n++;
  }
  at(x, y, z, s) { if (this.n >= this.max) return -1; M4.makeScale(s, s, s); M4.setPosition(x, y, z); this.m.setMatrixAt(this.n, M4); return this.n++; }
  color(i, c, k = 1) { if (i >= 0 && this.m.instanceColor) this.m.instanceColor.setXYZ(i, c.r * k, c.g * k, c.b * k); }
  flash(i, v) { if (i >= 0 && this.fl) this.fl.setX(i, v); }
  end() { this.m.count = this.n; this.m.instanceMatrix.needsUpdate = true; if (this.m.instanceColor) this.m.instanceColor.needsUpdate = true; if (this.fl) this.fl.needsUpdate = true; }
}

// additive effects fade out when they get very close to the camera (a ring or a flash right on the lens is a white wall)
function nearFade(m, d0, d1) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vDepth;').replace('#include <project_vertex>', '#include <project_vertex>\nvDepth = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vDepth;').replace('#include <dithering_fragment>', `#include <dithering_fragment>\ngl_FragColor.rgb *= smoothstep(${d0.toFixed(1)}, ${d1.toFixed(1)}, vDepth);`);
  };
  m.customProgramCacheKey = () => `nearfade-${d0}-${d1}`;
  return m;
}
// fresnel bubble (shields): instanced, colour = instance colour x intensity
function bubbleMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vC; void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); vC = instanceColor; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vC; void main(){ float f = 1.0 - abs(dot(normalize(vN), vV)); f = pow(f, 2.2); gl_FragColor = vec4(vC * (0.06 + f * 1.1), 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
function domeMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uK: { value: 0.35 }, uT: { value: 0 }, uH: { value: 0.05 } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = position; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uC; uniform float uK; uniform float uT; uniform float uH; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), vV)), 3.0); float hex = smoothstep(0.82, 1.0, abs(sin(vP.x * 9.0 + uT * 2.0) * sin(vP.z * 4.0 - uT * 1.3) * sin(vP.y * 9.0))); gl_FragColor = vec4(uC * uK * (f * 1.2 + hex * uH), 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
function glowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,220,180,0.35)') {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, inner); gr.addColorStop(0.18, mid); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const srgb8 = (c) => (c <= 0 ? 0 : c >= 1 ? 255 : (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255);
// cheap seeded value noise for the baked sky
function noise3(seed) {
  const h = (x, y, z) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ seed; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = sm(x - xi), yf = sm(y - yi), zf = sm(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), xf), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), xf), yf), l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), xf), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), xf), yf), zf);
  };
}

export class CometaView {
  // o: { tier, views (human seats shown), paints: [paint id per seat], preserve }
  constructor(canvas, sim, o = {}) {
    this.sim = sim; this.o = o; this.tier = o.tier || 'high'; this.nv = Math.max(1, o.views || 1);
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.tier !== 'low' && this.nv < 2, powerPreference: 'high-performance', preserveDrawingBuffer: !!o.preserve });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    const sky = this.skyP = SKIES[sim.sky] || SKIES.ghiaccio;
    r.setClearColor(sky.c, 1);
    const scene = this.scene = new THREE.Scene();
    this.sunDir = new THREE.Vector3(0.55, 0.35, -0.75).normalize();
    scene.add(new THREE.HemisphereLight(new THREE.Color(sky.b).lerp(new THREE.Color('#ffffff'), 0.5), new THREE.Color(sky.a).multiplyScalar(0.6), 0.9));
    const sun = new THREE.DirectionalLight(sky.sun, 2.2); sun.position.copy(this.sunDir).multiplyScalar(100); scene.add(sun);
    const fill = new THREE.DirectionalLight(sky.b, 0.5); fill.position.set(-0.6, -0.4, 0.6); scene.add(fill);
    this.buildSky();
    this.buildRocks();
    // fighters: one instanced mesh per type
    const smat = this.smat = shipMaterial();
    this.shipI = KINDS.map((k) => new Inst(scene, shipGeometry(k), smat, MAXS, { flash: true }));
    this.paints = sim.S.map((s, i) => this.paintFor(s, i));
    // engine flames (cone pointing back), bolts + halos, missiles
    const fg = new THREE.ConeGeometry(0.5, 1, 8, 1, true); fg.rotateX(-Math.PI / 2); fg.translate(0, 0, -0.5);
    const add = (o2 = {}) => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, ...o2 });
    this.flameI = new Inst(scene, fg, add({ side: THREE.DoubleSide }), MAXS * 3, { order: 6 });
    // engine trail: a long thin cone that fades to nothing (vertex colour x instance colour)
    const tg = new THREE.CylinderGeometry(0.5, 0.05, 1, 8, 6, true); tg.rotateX(-Math.PI / 2); tg.translate(0, 0, -0.5);
    const tcol = new Float32Array(tg.attributes.position.count * 3);
    for (let k = 0; k < tg.attributes.position.count; k++) { const f = Math.pow(1 + tg.attributes.position.getZ(k), 1.6); tcol[k * 3] = tcol[k * 3 + 1] = tcol[k * 3 + 2] = f; }
    tg.setAttribute('color', new THREE.BufferAttribute(tcol, 3));
    this.tailI = new Inst(scene, tg, add({ side: THREE.DoubleSide, vertexColors: true }), MAXS * 3, { order: 5 });
    const bg = new THREE.CylinderGeometry(1, 1, 1, 6, 1); bg.rotateX(Math.PI / 2);
    this.boltI = new Inst(scene, bg, add(), MAXB, { order: 7 });
    this.haloI = new Inst(scene, bg, nearFade(add({ opacity: 0.35 }), 3, 12), MAXB, { order: 7 });
    const mg = missileGeometry(); this.missI = new Inst(scene, mg, smat, MAXM, { flash: true, color: false });
    // shield bubbles, flashes, debris
    this.bubbleI = new Inst(scene, new THREE.IcosahedronGeometry(1, 4), bubbleMaterial(), 24, { order: 9 });
    this.bubbles = [];
    this.flashI = new Inst(scene, new THREE.IcosahedronGeometry(1, 2), nearFade(add(), 6, 30), 48, { order: 9 });
    this.flashes = [];
    const dg = new THREE.TetrahedronGeometry(1, 0);
    this.debrisI = new Inst(scene, dg, new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), 220);
    this.debris = [];
    this.ringI = new Inst(scene, new THREE.RingGeometry(0.85, 1, 48), nearFade(add({ side: THREE.DoubleSide }), 8, 40), 32, { order: 9 });
    this.rings = [];
    // capital ships
    this.caps = [];
    this.parts = new Particles(scene, this.tier === 'high' ? 4500 : this.tier === 'med' ? 2400 : 1200);
    // cameras, speed lines
    this.cams = Array.from({ length: this.nv }, (_, i) => this.makeCam(i));
    this.vps = [{ x: 0, y: 0, w: 1, h: 1 }];
    if (this.tier === 'high' && this.nv === 1) {
      const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(r, rt);
      this.renderPass = new RenderPass(scene, this.cams[0].cam);
      this.composer.addPass(this.renderPass);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.82);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.clock = 0; this.trailK = this.tier === 'low' ? 0.4 : this.tier === 'med' ? 0.7 : 1;
    this.sched = []; // delayed explosions (capital ship death)
  }
  paintFor(s, i) {
    const S = this.sim;
    if (s.player >= 0) { const p = PAINTS.find((x) => x.id === this.o.paints?.[s.player]) || PAINTS[s.player % PAINTS.length]; return new THREE.Color(p.c); }
    if (S.type === 'skirmish') return new THREE.Color(S.o.skirmish?.kind === 'squadre' ? (s.team === 1 ? '#ff6a5e' : '#7fc8ff') : FFA_COLORS[i % FFA_COLORS.length]);
    if (FOES[s.kind]) return new THREE.Color(FOES[s.kind].color);
    return new THREE.Color('#b9c6d8');
  }

  // ---------------------------------------------------------------- sky: baked nebula, stars, planet, sun
  buildSky() {
    const P = this.skyP, g = this.skyG = new THREE.Group(); this.scene.add(g);
    const seed = (this.sim.o.seed | 0) ^ 0x51ed;
    const n = noise3(seed), TW = this.tier === 'low' ? 512 : this.tier === 'med' ? 768 : 1024, TH = TW >> 1;
    const cvs = document.createElement('canvas'); cvs.width = TW; cvs.height = TH;
    const cx = cvs.getContext('2d'), img = cx.createImageData(TW, TH), px = img.data;
    const ca = new THREE.Color(P.a), cb = new THREE.Color(P.b), cc = new THREE.Color(P.c), tmp = new THREE.Color();
    const band = new THREE.Vector3(0.2, 1, 0.35).normalize();
    for (let r = 0; r < TH; r++) {
      const th = ((r + 0.5) / TH) * Math.PI, st = Math.sin(th), ct = Math.cos(th);
      for (let q = 0; q < TW; q++) {
        const ph = ((q + 0.5) / TW) * TAU;
        V.set(-Math.cos(ph) * st, ct, Math.sin(ph) * st);
        const x = V.x * 2.2, y = V.y * 2.2, z = V.z * 2.2;
        let f = 0, amp = 0.55, fr = 1;
        for (let o = 0; o < 5; o++) { f += n(x * fr + 7, y * fr, z * fr) * amp; amp *= 0.5; fr *= 2.1; }
        const b = Math.exp(-Math.pow(V.dot(band) * 2.6, 2)); // a bright band across the sky
        const neb = Math.max(0, f - 0.42) * 2.2 * (0.45 + b), hot = Math.max(0, n(x * 3 + 2, y * 3, z * 3) - 0.55) * 2 * b;
        tmp.copy(cc).lerp(ca, Math.min(1, neb * 1.2)).lerp(cb, Math.min(1, hot * 0.9 + neb * neb * 0.25));
        const sunK = Math.pow(Math.max(0, V.dot(this.sunDir)), 6) * 0.35, dith = (((Math.imul(q, 73856093) ^ Math.imul(r, 19349663)) >>> 0) % 9) * 0.0009;
        const j = (r * TW + q) * 4;
        px[j] = srgb8(tmp.r + sunK + dith); px[j + 1] = srgb8(tmp.g + sunK * 0.9 + dith); px[j + 2] = srgb8(tmp.b + sunK * 0.7 + dith); px[j + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    const skyTex = this.skyTex = new THREE.CanvasTexture(cvs); skyTex.colorSpace = THREE.SRGBColorSpace; skyTex.generateMipmaps = false; skyTex.minFilter = THREE.LinearFilter;
    const skyM = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }));
    skyM.renderOrder = -10; g.add(skyM);
    // stars
    const R = new Rng(seed), N = this.tier === 'low' ? 1400 : this.tier === 'med' ? 2400 : 3600;
    const sp = new Float32Array(N * 3), sc = new Float32Array(N * 3), ss = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = R.next() * 2 - 1, a = R.next() * TAU, q = Math.sqrt(1 - u * u);
      sp[i * 3] = Math.cos(a) * q * 3500; sp[i * 3 + 1] = u * 3500; sp[i * 3 + 2] = Math.sin(a) * q * 3500;
      const t = R.next(); C.setHSL(t < 0.2 ? 0.6 : t < 0.3 ? 0.08 : 0.15, t < 0.4 ? 0.6 : 0.1, 0.75 + R.next() * 0.25);
      sc[i * 3] = C.r; sc[i * 3 + 1] = C.g; sc[i * 3 + 2] = C.b; ss[i] = R.next() < 0.03 ? 3.2 : 1 + R.next() * 1.4;
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3)); sg.setAttribute('size', new THREE.BufferAttribute(ss, 1));
    this.starU = { uPR: { value: 1 }, uT: { value: 0 } };
    const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: this.starU,
      vertexShader: 'attribute float size; attribute vec3 color; varying vec3 vC; uniform float uPR; uniform float uT; void main(){ vC = color * (0.8 + 0.2 * sin(uT * 2.0 + position.x)); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * uPR * 1.6; }',
      fragmentShader: 'varying vec3 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; gl_FragColor = vec4(vC * (1.0 - r), 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    stars.renderOrder = -9; stars.frustumCulled = false; g.add(stars);
    // a planet with an atmosphere rim, away from the sun
    const pd = new THREE.Vector3(-0.7, -0.25, 0.65).normalize(), pr = 620;
    const pgeo = new THREE.SphereGeometry(pr, 48, 32), pc = new Float32Array(pgeo.attributes.position.count * 3);
    for (let i = 0; i < pgeo.attributes.position.count; i++) {
      const y = pgeo.attributes.position.getY(i) / pr, x = pgeo.attributes.position.getX(i) / pr;
      const s = 0.5 + 0.5 * Math.sin(y * 14 + n(x * 3, y * 9, 1) * 6);
      C.set(P.rock).lerp(C2.set(P.b), 0.25 + s * 0.3); pc.set([C.r, C.g, C.b], i * 3);
    }
    pgeo.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    const planet = new THREE.Mesh(pgeo, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }));
    planet.position.copy(pd).multiplyScalar(2900); planet.rotation.z = 0.4; planet.renderOrder = -8; g.add(planet);
    const atm = new THREE.Mesh(new THREE.SphereGeometry(pr * 1.06, 48, 32), domeMaterial(P.b)); atm.material.uniforms.uK.value = 0.9; atm.material.uniforms.uH.value = 0;
    atm.position.copy(planet.position); atm.renderOrder = -7; g.add(atm);
    this.planet = planet;
    // the sun: two additive sprites
    this.glowTex = glowTexture();
    const sunS = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: P.sun, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, fog: false }));
    sunS.position.copy(this.sunDir).multiplyScalar(3400); sunS.scale.setScalar(900); sunS.renderOrder = -8; g.add(sunS);
    const halo = sunS.clone(); halo.material = sunS.material.clone(); halo.material.opacity = 0.25; halo.scale.setScalar(2600); g.add(halo);
  }
  buildRocks() {
    const S = this.sim, P = this.skyP;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: P.rock });
    this.rockI = [0, 1, 2].map((v) => { const list = S.A.map((a, i) => i).filter((i) => S.A[i].v === v); const I = new Inst(this.scene, rockGeometry(v), mat, Math.max(1, list.length), { color: false }); I.list = list; return I; });
    this.rockQ = S.A.map((a) => ({ q: new THREE.Quaternion().setFromEuler(new THREE.Euler(a.s * 6, a.s * 17, a.s * 3)), ax: new THREE.Vector3(Math.sin(a.s * 40), Math.cos(a.s * 23), Math.sin(a.s * 9)).normalize(), w: (0.04 + a.s * 0.12) * (a.r < 15 ? 2 : 1) }));
    this.updateRocks(0);
  }
  updateRocks(t) {
    const S = this.sim;
    for (const I of this.rockI) {
      I.begin();
      for (const j of I.list) { const a = S.A[j], R = this.rockQ[j]; Q.setFromAxisAngle(R.ax, t * R.w).multiply(R.q); V.set(a.x, a.y, a.z); M4.compose(V, Q, V2.setScalar(a.r * 0.92)); if (I.n < I.max) I.m.setMatrixAt(I.n++, M4); }
      I.end();
    }
  }
  // ---------------------------------------------------------------- capital ships (built on first sight)
  capView(c) {
    let v = this.caps[c.id];
    if (v && v.kind === c.kind && v.uid === c.ox + c.oz) return v;
    if (v) this.disposeCap(v);
    const g = new THREE.Group(), mat = hullMaterial();
    const hull = new THREE.Mesh(capGeometry(c.kind), mat); g.add(hull);
    const subs = c.subs.map((u) => {
      const m = new THREE.Mesh(subGeometry(u.kind), mat); m.position.set(-u.lx, u.ly, u.lz);
      if (u.ly < 0 && u.kind !== 'hangar') m.rotation.z = Math.PI;
      if (u.kind === 'motore') m.rotation.set(0, 0, 0);
      g.add(m);
      const w = new THREE.Mesh(this.wreckG || (this.wreckG = wreckGeometry()), mat); w.position.copy(m.position); w.rotation.copy(m.rotation); w.visible = false; g.add(w);
      return { m, w, smoke: 0 };
    });
    const D = CAPS[c.kind];
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), domeMaterial(c.team === 1 ? '#ff7a5a' : '#7fe8ff'));
    const wid = Math.max(...D.hull.map((h) => h.r ?? h[2])) * 1.35;
    dome.scale.set(wid, wid * 0.85, D.len * 0.62); dome.visible = false; g.add(dome);
    this.scene.add(g);
    v = this.caps[c.id] = { g, hull, subs, dome, mat, kind: c.kind, uid: c.ox + c.oz, flash: 0, fireT: 0 };
    return v;
  }
  disposeCap(v) { this.scene.remove(v.g); v.g.traverse((o) => { if (o.geometry && o.geometry !== this.wreckG) o.geometry.dispose(); }); v.mat.dispose(); v.dome.material.dispose(); }

  // ---------------------------------------------------------------- cameras, viewports
  makeCam() {
    const cam = new THREE.PerspectiveCamera(70, 1, 0.5, 6000);
    const N = 70, pos = new Float32Array(N * 6), seeds = Array.from({ length: N }, () => [Math.random() * TAU, 12 + Math.random() * 22, -Math.random() * 120]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#cfe8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    lines.frustumCulled = false; lines.matrixAutoUpdate = false; lines.renderOrder = 10; lines.visible = false; this.scene.add(lines);
    return { cam, lines, seeds, fov: 70, shake: 0, pos: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), look: new THREE.Vector3(), snap: true, deadT: 0, speedK: 0 };
  }
  // n views over W x H css px: side by side when wide, stacked when tall
  resize(W, H, pr) {
    this.W = W; this.H = H; this.pr = pr;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(W, H, false);
    this.composer?.setPixelRatio?.(pr); this.composer?.setSize(W, H);
    if (this.nv === 1) this.vps = [{ x: 0, y: 0, w: W, h: H }];
    else if (W >= H) this.vps = [{ x: 0, y: 0, w: Math.floor(W / 2) - 1, h: H }, { x: Math.ceil(W / 2) + 1, y: 0, w: Math.floor(W / 2) - 1, h: H }];
    else this.vps = [{ x: 0, y: 0, w: W, h: Math.floor(H / 2) - 1 }, { x: 0, y: Math.ceil(H / 2) + 1, w: W, h: Math.floor(H / 2) - 1 }];
    this.vps.forEach((v, i) => { const c = this.cams[i].cam; c.aspect = v.w / v.h; c.fov = this.fovFor(v); c.updateProjectionMatrix(); this.cams[i].fov = c.fov; });
    const h = this.vps[0].h;
    this.parts.uScale.value = (h * pr) / (2 * Math.tan((70 * Math.PI) / 360));
    this.starU.uPR.value = pr;
  }
  fovFor(v) { const a = v.w / v.h; return a < 0.8 ? 84 : a < 1.2 ? 76 : 68; }
  kick(i, a) { const c = this.cams[i]; if (c) c.shake = Math.min(1.3, c.shake + a * (reduceMotion() ? 0.3 : 1)); }
  kickNear(x, y, z, a, r = 300) {
    this.cams.forEach((c, i) => { const s = this.sim.S[i]; if (!s) return; const d = Math.hypot(s.x - x, s.y - y, s.z - z); if (d < r) this.kick(i, a * (1 - d / r)); });
  }
  setQuality(step) {
    if (step === 'bloom') { if (!this.composer) return false; this.composer.dispose?.(); this.composer = null; return true; }
    if (step === 'particles') { if (this.parts.k < 1) return false; this.parts.k = 0.5; this.trailK *= 0.5; return true; }
    if (step === 'rocks') { if (this.rockStill) return false; this.rockStill = true; return true; }
    return false;
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    const S = this.sim;
    this.clock += dt;
    if (dt > 0 && !this.rockStill) this.updateRocks(this.clock);
    this.starU.uT.value = this.clock;
    // fighters
    for (const I of this.shipI) I.begin();
    this.flameI.begin(); this.tailI.begin();
    const P = this.parts, emitK = this.trailK;
    for (const s of S.S) {
      if (!s.alive) continue;
      const I = this.shipI[KINDS.indexOf(s.kind)]; if (!I) continue;
      // visual roll: bank into the turn, plus the barrel roll
      let b = s.yr * 0.6;
      if (s.rollT > 0) b += s.rollDir * TAU * ease(1 - s.rollT / ROLL_T);
      const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
      const cb = Math.cos(b), sb = Math.sin(b);
      const Rx = rx * cb - s.ux * sb, Ry = ry * cb - s.uy * sb, Rz = rz * cb - s.uz * sb;
      const Ux = s.ux * cb + rx * sb, Uy = s.uy * cb + ry * sb, Uz = s.uz * cb + rz * sb;
      const k = I.basis(-Rx, -Ry, -Rz, Ux, Uy, Uz, s.fx, s.fy, s.fz, s.x, s.y, s.z, 1);
      const pk = this.pk || (this.pk = []);
      if (pk[s.i] !== s.id) { this.paints[s.i] = this.paintFor(s, s.i); pk[s.i] = s.id; }
      I.color(k, this.paints[s.i]);
      const inv = s.iT > 0 && s.rollT <= 0 ? (Math.sin(this.clock * 30) > 0 ? 0.35 : 0) : 0;
      I.flash(k, s.hitT > 0 ? 0.55 : inv);
      // engines: flames scaled by speed and boost, trail particles
      const st = s.st, sp = Math.max(0, (s.spd - st.speed * 0.5) / (st.boost - st.speed * 0.5));
      const len = 1.4 + sp * 4.5 + (s.boosting ? 2.5 : 0) + Math.sin(this.clock * 40 + s.i) * 0.3;
      const foe = !!FOES[s.kind];
      C.set(foe ? '#ff8a3d' : s.boosting ? '#bfe9ff' : '#5fc8ff');
      for (const e of ENGINES[s.kind] || []) {
        const ex = s.x - Rx * e[0] + Ux * e[1] + s.fx * e[2], ey = s.y - Ry * e[0] + Uy * e[1] + s.fy * e[2], ez = s.z - Rz * e[0] + Uz * e[1] + s.fz * e[2];
        const w = s.kind === 'testuggine' || s.kind === 'bombardiere' ? 0.9 : 0.62;
        const f = this.flameI.basis(-Rx, -Ry, -Rz, Ux, Uy, Uz, s.fx, s.fy, s.fz, ex, ey, ez, w, len);
        this.flameI.color(f, C, 0.9);
        const tl = this.tailI.basis(-Rx, -Ry, -Rz, Ux, Uy, Uz, s.fx, s.fy, s.fz, ex - s.fx * 0.4, ey - s.fy * 0.4, ez - s.fz * 0.4, w * 0.7, 5 + sp * 14 + (s.boosting ? 8 : 0));
        this.tailI.color(tl, C, s.boosting ? 0.42 : 0.26);
        if (dt > 0 && Math.random() < emitK * (s.player >= 0 ? 0.7 : 0.35)) {
          C2.copy(C).multiplyScalar(s.boosting ? 0.35 : 0.2);
          P.emit(ex - s.fx * len, ey - s.fy * len, ez - s.fz * len, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, C2, s.boosting ? 0.45 : 0.32, s.boosting ? 0.4 : 0.28, 0.5, 0.5);
        }
      }
      // damage smoke
      if (dt > 0 && s.hp < s.maxHp * 0.35 && Math.random() < 0.35 * emitK) P.emit(s.x, s.y, s.z, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, C.set('#ff6a2a').multiplyScalar(0.6), 0.9, 0.45, 1, 1.2);
    }
    for (const I of this.shipI) I.end();
    this.flameI.end(); this.tailI.end();
    // bolts
    const B = S.B; this.boltI.begin(); this.haloI.begin();
    const sq = S.type === 'skirmish' && S.o.skirmish?.kind !== 'squadre';
    for (let i = 0; i < B.n; i++) {
      const vx = B.vx[i], vy = B.vy[i], vz = B.vz[i], kind = B.kind[i];
      const L = kind === 2 ? 3.5 : kind === 1 ? 6 : 8, w = kind === 2 ? 0.5 : 0.22;
      const x = B.x[i] - vx * 0.012, y = B.y[i] - vy * 0.012, z = B.z[i] - vz * 0.012;
      const a = this.boltI.along(x, y, z, vx, vy, vz, w, L), h = this.haloI.along(x, y, z, vx, vy, vz, w * 4, L * 1.4);
      if (kind === 2) C.set('#ffcf4d'); else if (kind === 1) C.set('#ff5a3a'); else if (sq) C.set(FFA_COLORS[B.own[i] % FFA_COLORS.length]); else C.set(B.team[i] === 0 ? '#7fe8ff' : '#ff5a3a');
      this.boltI.color(a, C, 1.6); this.haloI.color(h, C, 0.6);
    }
    this.boltI.end(); this.haloI.end();
    // missiles + smoke
    this.missI.begin();
    for (const m of S.M) {
      if (!m.on) continue;
      const k = this.missI.along(m.x, m.y, m.z, m.vx, m.vy, m.vz, m.kind ? 2.2 : 1, m.kind ? 2.2 : 1); this.missI.flash(k, m.kind ? 0.6 : 0);
      if (dt > 0 && Math.random() < 0.9 * this.trailK + 0.2) { const l = Math.hypot(m.vx, m.vy, m.vz) || 1; P.emit(m.x - m.vx / l * 1.5, m.y - m.vy / l * 1.5, m.z - m.vz / l * 1.5, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, m.kind ? C.set('#c45cff').multiplyScalar(0.6) : C.set('#d8d2c8').multiplyScalar(0.3), m.kind ? 1.6 : 0.9, 0.7, 1.2, 1.2); P.emit(m.x, m.y, m.z, 0, 0, 0, C.set('#ffd27a'), 1.2, 0.08, 0); }
    }
    this.missI.end();
    // capital ships
    for (const c of S.C) {
      if (!c.on) { const v = this.caps[c.id]; if (v) v.g.visible = false; continue; }
      const v = this.capView(c);
      v.g.visible = !(c.dead && c.deadT > 1.1);
      v.g.position.set(c.x, c.y, c.z); v.g.rotation.set(0, c.h, 0);
      c.subs.forEach((u, k) => { const sv = v.subs[k]; sv.m.visible = u.alive; sv.w.visible = !u.alive; if (u.kind === 'torretta' && u.alive) sv.m.rotation.y = Math.sin(this.clock * 0.6 + k) * 0.8; if (!u.alive && dt > 0 && Math.random() < 0.25 * this.trailK) P.emit(u.x, u.y + 2, u.z, (Math.random() - 0.5) * 3, 4 + Math.random() * 3, (Math.random() - 0.5) * 3, C.set(Math.random() < 0.5 ? '#ff7a2a' : '#5a4a44').multiplyScalar(0.45), 2 + Math.random() * 2, 1.0, 0.6, 1.2); });
      v.dome.visible = c.shieldsUp && !c.dead;
      v.dome.material.uniforms.uT.value = this.clock;
      v.flash = Math.max(0, v.flash - dt * 2.5);
      v.dome.material.uniforms.uK.value = 0.32 + v.flash * 0.9; v.dome.material.uniforms.uH.value = 0.12 + v.flash * 0.5;
      v.mat.emissive.setRGB(c.hitT > 0 ? 0.25 : 0, c.hitT > 0 ? 0.12 : 0, c.hitT > 0 ? 0.08 : 0);
      // a burning hull below half
      if (!c.dead && c.hp < c.maxHp * 0.5 && dt > 0 && Math.random() < 0.4 * this.trailK) { const h = c.hull[(Math.random() * c.hull.length) | 0]; P.emit(h.x + (Math.random() - 0.5) * h.r, h.y + h.r * 0.6, h.z + (Math.random() - 0.5) * h.r, 0, 5, 0, C.set('#ff6a2a').multiplyScalar(0.5), 3.5, 0.8, 0.5, 1); }
    }
    // delayed booms
    for (let i = this.sched.length - 1; i >= 0; i--) { const e = this.sched[i]; if ((e.t -= dt) <= 0) { this.sched.splice(i, 1); this.boom(e.x, e.y, e.z, e.r, e.c); } }
    // bubbles, flashes, debris, rings
    this.bubbleI.begin();
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i]; b.t -= dt; if (b.t <= 0) { this.bubbles.splice(i, 1); continue; }
      const s = S.S[b.i]; if (!s.alive) { this.bubbles.splice(i, 1); continue; }
      const mine = s.player >= 0 && s.player < this.nv, k = this.bubbleI.at(s.x, s.y, s.z, s.st.r * (mine ? 1.45 : 1.7)); this.bubbleI.color(k, C.set(b.c), (b.t / b.max) * (mine ? 0.32 : 1));
    }
    this.bubbleI.end();
    this.flashI.begin();
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]; f.t += dt; if (f.t >= f.max) { this.flashes.splice(i, 1); continue; }
      const u = f.t / f.max, k = this.flashI.at(f.x, f.y, f.z, f.r0 + (f.r1 - f.r0) * Math.sqrt(u)); this.flashI.color(k, C.set(f.c), (1 - u) * (1 - u) * 1.6);
    }
    this.flashI.end();
    this.debrisI.begin();
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.t += dt; if (d.t >= d.max) { this.debris.splice(i, 1); continue; }
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.a += d.w * dt;
      Q.setFromAxisAngle(d.ax, d.a); V.set(d.x, d.y, d.z); M4.compose(V, Q, V2.setScalar(d.s * (1 - (d.t / d.max) ** 3)));
      if (this.debrisI.n < this.debrisI.max) { this.debrisI.m.setMatrixAt(this.debrisI.n, M4); this.debrisI.color(this.debrisI.n, d.c); this.debrisI.n++; }
      if (dt > 0 && d.fire && Math.random() < 0.5 * this.trailK) P.emit(d.x, d.y, d.z, 0, 0, 0, C.set('#ff8a3d').multiplyScalar(0.6), 0.9 * d.s, 0.3, 0, 0.8);
    }
    this.debrisI.end();
    this.ringI.begin();
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt; if (r.t >= r.max) { this.rings.splice(i, 1); continue; }
      const u = r.t / r.max, k = this.ringI.basis(r.lx, r.ly, r.lz, r.ux, r.uy, r.uz, r.fx, r.fy, r.fz, r.x, r.y, r.z, r.r0 + (r.r1 - r.r0) * ease(u));
      this.ringI.color(k, C.set(r.c), (1 - u) * 1.4);
    }
    this.ringI.end();
    P.update(dt);
    // cameras
    this.cams.forEach((c, i) => this.updateCam(i, dt));
  }
  updateCam(i, dt) {
    const c = this.cams[i], cam = c.cam, s = this.sim.S[i];
    if (this.camOverride) { this.camOverride(cam, i); return; }
    if (!s) return;
    const k = 1 - Math.exp(-dt * 9), ku = 1 - Math.exp(-dt * 5);
    if (s.alive) {
      c.deadT = 0;
      const st = s.st, boostK = Math.max(0, Math.min(1, (s.spd - st.speed) / (st.boost - st.speed)));
      const D = 15 + boostK * 4 + st.r * 1.4, Hh = 4 + st.r * 0.5;
      V.set(s.x - s.fx * D + s.ux * Hh, s.y - s.fy * D + s.uy * Hh, s.z - s.fz * D + s.uz * Hh);
      // a little lag on the yaw / pitch input keeps the ship off-centre while turning
      const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
      V.x -= rx * s.yr * 2.2 + s.ux * s.pr * 1.2; V.y -= ry * s.yr * 2.2 + s.uy * s.pr * 1.2; V.z -= rz * s.yr * 2.2 + s.uz * s.pr * 1.2;
      if (c.snap) { c.pos.copy(V); c.up.set(s.ux, s.uy, s.uz); c.snap = false; }
      else c.pos.lerp(V, k);
      c.up.lerp(V2.set(s.ux, s.uy, s.uz), ku).normalize();
      c.look.set(s.x + s.fx * 40 + s.ux * 2, s.y + s.fy * 40 + s.uy * 2, s.z + s.fz * 40 + s.uz * 2);
      const fov = (this.fovFor(this.vps[i] || this.vps[0])) + boostK * 12;
      c.fov += (fov - c.fov) * Math.min(1, dt * 4);
      c.speedK += ((s.boosting ? 1 : boostK * 0.5) - c.speedK) * Math.min(1, dt * 4);
    } else {
      // shot down: drift back and watch the wreck
      c.deadT += dt;
      V.set(s.x, s.y, s.z);
      c.look.lerp(V, k * 0.5);
      c.pos.lerp(V2.set(s.x - s.fx * 40 + 12, s.y + 18, s.z - s.fz * 40), k * 0.2);
      c.speedK *= 0.9;
      if (s.respT > 0 && s.respT < 0.1) c.snap = true;
    }
    cam.position.copy(c.pos); cam.up.copy(c.up); cam.lookAt(c.look);
    if (c.shake > 0) { c.shake = Math.max(0, c.shake - dt * 2.4); const a = c.shake * c.shake * 0.9, t = this.clock * 47; cam.position.x += Math.sin(t * 1.1) * a; cam.position.y += Math.cos(t * 1.3) * a; cam.position.z += Math.sin(t * 0.9) * a * 0.6; }
    if (Math.abs(cam.fov - c.fov) > 0.05) { cam.fov = c.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    // speed lines live in camera space
    const L = c.lines, pos = L.geometry.attributes.position.array, sp = s?.alive ? s.spd : 0, len = 1.5 + c.speedK * 9;
    for (let j = 0; j < c.seeds.length; j++) {
      const q = c.seeds[j]; q[2] += sp * dt * 1.4; if (q[2] > 4) { q[2] -= 124; q[0] = Math.random() * TAU; q[1] = 12 + Math.random() * 22; }
      const x = Math.cos(q[0]) * q[1], y = Math.sin(q[0]) * q[1] * 0.7;
      pos[j * 6] = x; pos[j * 6 + 1] = y; pos[j * 6 + 2] = q[2]; pos[j * 6 + 3] = x; pos[j * 6 + 4] = y; pos[j * 6 + 5] = q[2] - len;
    }
    L.geometry.attributes.position.needsUpdate = true;
    L.matrix.copy(cam.matrixWorld); L.matrixWorld.copy(cam.matrixWorld);
    L.material.opacity = Math.min(0.4, Math.max(0, c.speedK - 0.15) * 0.5) * (reduceMotion() ? 0.4 : 1);
  }
  render() {
    const r = this.renderer, W = this.W, H = this.H;
    const one = (i) => { const c = this.cams[i]; this.skyG.position.copy(c.cam.position); this.cams.forEach((q, j) => { q.lines.visible = j === i && q.lines.material.opacity > 0.01; }); };
    if (this.vps.length === 1) {
      one(0); r.setScissorTest(false); r.setViewport(0, 0, W, H);
      if (this.composer) this.composer.render(); else r.render(this.scene, this.cams[0].cam);
      return;
    }
    r.setScissorTest(true);
    this.vps.forEach((v, i) => { one(i); const y = H - v.y - v.h; r.setViewport(v.x, y, v.w, v.h); r.setScissor(v.x, y, v.w, v.h); r.render(this.scene, this.cams[i].cam); });
    r.setScissorTest(false);
  }
  // world → CSS px on the whole canvas for view i; out = [x, y, inFront, ndcX, ndcY]
  project(i, x, y, z, out) {
    const v = this.vps[i] || this.vps[0], cam = this.cams[i].cam;
    V.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    const front = V.z < 0;
    V.applyMatrix4(cam.projectionMatrix);
    let nx = V.x, ny = V.y;
    if (!front) { nx = -nx; ny = -ny; }
    out[0] = v.x + (nx + 1) / 2 * v.w; out[1] = v.y + (1 - ny) / 2 * v.h; out[2] = front ? 1 : 0; out[3] = nx; out[4] = ny;
    return out;
  }

  // ---------------------------------------------------------------- events → effects
  boom(x, y, z, r, c = '#ffb347') {
    const P = this.parts;
    P.burst(x, y, z, 14 + r * 5, C.set(c).multiplyScalar(0.8), r * 8, r * 0.6, 0.6, 2.4, 1.1);
    P.burst(x, y, z, 8 + r * 2, C.set('#fff4d0'), r * 4, r * 0.55, 0.25, 3, 1);
    P.burst(x, y, z, 10 + r * 3, C.set('#ff6a2a'), r * 14, 0.5, 1.0, 1.2);
    this.flashes.push({ x, y, z, r0: r * 0.5, r1: r * 3.2, t: 0, max: 0.45, c });
    if (this.flashes.length > 46) this.flashes.shift();
    this.kickNear(x, y, z, Math.min(1, 0.15 + r * 0.1), 160 + r * 30);
  }
  ring(x, y, z, r0, r1, max, c, nx = 0, ny = 1, nz = 0) {
    // ring plane facing n
    V.set(nx, ny, nz).normalize(); V2.set(0, 1, 0); if (Math.abs(V.y) > 0.9) V2.set(1, 0, 0);
    const l = new THREE.Vector3().crossVectors(V2, V).normalize(), u = new THREE.Vector3().crossVectors(V, l);
    this.rings.push({ x, y, z, r0, r1, t: 0, max, c, lx: l.x, ly: l.y, lz: l.z, ux: u.x, uy: u.y, uz: u.z, fx: V.x, fy: V.y, fz: V.z });
    if (this.rings.length > 30) this.rings.shift();
  }
  chunks(x, y, z, n, sp, s, col, vx = 0, vy = 0, vz = 0, fire = true) {
    n = Math.round(n * (this.tier === 'low' ? 0.5 : 1));
    for (let k = 0; k < n; k++) {
      const u = Math.random() * 2 - 1, a = Math.random() * TAU, q = Math.sqrt(1 - u * u), v = sp * (0.4 + Math.random() * 0.6);
      this.debris.push({ x, y, z, vx: vx * 0.5 + Math.cos(a) * q * v, vy: vy * 0.5 + u * v, vz: vz * 0.5 + Math.sin(a) * q * v, a: 0, w: 2 + Math.random() * 6, ax: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), t: 0, max: 1.2 + Math.random() * 1.2, s: s * (0.5 + Math.random()), c: new THREE.Color(col).multiplyScalar(0.6 + Math.random() * 0.4), fire: fire && Math.random() < 0.5 });
    }
    while (this.debris.length > 210) this.debris.shift();
  }
  onEvent(e) {
    const P = this.parts, S = this.sim;
    switch (e.k) {
      case 'shot': if (e.p >= 0 || Math.random() < 0.5) P.emit(e.x, e.y, e.z, 0, 0, 0, C.set(e.team === 1 ? '#ff8a5a' : '#bff4ff'), e.p >= 0 ? 1.4 : 1, 0.06, 0); break;
      case 'flak': P.emit(e.x, e.y + 3, e.z, 0, 0, 0, C.set('#ffcf4d'), 2.5, 0.08, 0); break;
      case 'hurt': {
        const s = S.S[e.i];
        if (e.sh) {
          // one bubble a ship: a burst of hits keeps it lit instead of piling up glowing spheres over the reticle
          const b = this.bubbles.find((q) => q.i === e.i); if (b) b.t = b.max; else this.bubbles.push({ i: e.i, t: 0.3, max: 0.3, c: s?.team === 1 && !s.player ? '#ff9a7a' : '#7fe8ff' });
          if (this.bubbles.length > 22) this.bubbles.shift(); P.burst(e.x, e.y, e.z, 5, C.set('#9ff0ff'), 18, 0.6, 0.25, 3);
        } else P.burst(e.x, e.y, e.z, 7, C.set('#ffcf7a'), 22, 0.55, 0.35, 3);
        if (e.p >= 0) this.kick(e.p, e.sh ? 0.25 : 0.45);
        break;
      }
      case 'kill': {
        const big = e.kind === 'bombardiere' ? 1.7 : e.kind === 'asso' ? 1.4 : 1;
        this.boom(e.x, e.y, e.z, 3.2 * big, FOES[e.kind] ? '#ffb347' : '#9fe8ff');
        this.chunks(e.x, e.y, e.z, 10 * big, 26, 0.55 * big, this.paints[e.i] || '#888888', e.vx, e.vy, e.vz);
        this.ring(e.x, e.y, e.z, 1, 18 * big, 0.5, '#ffd7a0', Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
        if (e.p >= 0 && e.p < this.cams.length) this.kick(e.p, 0.2);
        if (e.victim >= 0 && e.victim < this.cams.length) this.kick(e.victim, 1);
        break;
      }
      case 'sub': this.boom(e.x, e.y, e.z, 5, '#ffb347'); this.chunks(e.x, e.y, e.z, 12, 30, 1.6, '#5a4a44'); this.ring(e.x, e.y, e.z, 2, 30, 0.6, '#ffcf8a'); break;
      case 'cap-dead': {
        const c = S.C[e.c], n = Math.round(e.len / 12);
        for (let k = 0; k < n; k++) { const h = c.hull[k % c.hull.length]; this.sched.push({ t: k * 0.12 + Math.random() * 0.1, x: h.x + (Math.random() - 0.5) * h.r * 1.5, y: h.y + (Math.random() - 0.5) * h.r, z: h.z + (Math.random() - 0.5) * h.r * 1.5, r: 5 + Math.random() * 5, c: k % 3 ? '#ffb347' : '#ffffff' }); }
        this.sched.push({ t: n * 0.12 + 0.2, x: e.x, y: e.y, z: e.z, r: e.len / 9, c: '#fff1c0' });
        setTimeout(() => { if (!this.parts) return; this.chunks(e.x, e.y, e.z, 40, 60, 4, '#5a4a44'); this.ring(e.x, e.y, e.z, 5, e.len * 1.6, 1.4, '#ffd7a0'); this.ring(e.x, e.y, e.z, 5, e.len * 1.1, 1.1, '#ffffff', 0.3, 0.2, 0.9); }, (n * 0.12 + 0.2) * 1000);
        this.kickNear(e.x, e.y, e.z, 1.2, 900);
        break;
      }
      case 'mboom': this.boom(e.x, e.y, e.z, e.big ? 4 : 2.2, e.big ? '#d68aff' : '#ffb347'); break;
      case 'spark': P.burst(e.x, e.y, e.z, 3, C.set('#ffd7a0'), 12, 0.5, 0.25, 3); break;
      case 'deflect': { const v = this.caps[e.c]; if (v) v.flash = Math.min(1, v.flash + 0.25); P.burst(e.x, e.y, e.z, 3, C.set('#9ff0ff'), 10, 0.8, 0.25, 3); break; }
      case 'shields-down': { const v = this.caps[e.c]; if (v) v.flash = 1; this.ring(e.x, e.y, e.z, 20, 160, 1, '#7fe8ff'); break; }
      case 'bump': P.burst(e.x, e.y, e.z, 10, C.set(e.metal ? '#ffd7a0' : '#8a8070'), 16, 1.2, 0.6, 2); if (e.p >= 0) this.kick(e.p, 0.7); break;
      case 'respawn': this.ring(e.x, e.y, e.z, 1, 26, 0.6, '#7fe8ff', 0, 1, 0); P.burst(e.x, e.y, e.z, 20, C.set('#bff4ff'), 20, 0.8, 0.5); if (e.p >= 0 && this.cams[e.p]) this.cams[e.p].snap = true; break;
      case 'jump': this.flashes.push({ x: e.x, y: e.y, z: e.z, r0: 10, r1: 60, t: 0, max: 0.6, c: '#bff4ff' }); this.ring(e.x, e.y, e.z, 10, 90, 0.8, '#7fe8ff', 0, 0, 1); break;
      case 'launch': P.burst(e.x, e.y, e.z, 12, C.set('#ffcf8a'), 14, 1.4, 0.5); break;
      case 'boost': if (e.p >= 0) this.kick(e.p, 0.12); break;
      case 'missile': case 'torpedo': P.burst(e.x, e.y, e.z, 6, C.set('#ffd7a0'), 10, 1, 0.3); break;
      case 'shake': this.boom(e.x, e.y, e.z, 1.5, '#ffd7a0'); break;
    }
  }
  dispose() {
    for (const v of this.caps) if (v) this.disposeCap(v);
    this.parts = null;
    this.scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); }); });
    this.glowTex?.dispose(); this.skyTex?.dispose(); this.wreckG?.dispose();
    this.composer?.dispose?.();
    this.renderer.dispose(); this.renderer.forceContextLoss?.();
  }
}
