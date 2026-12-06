// Raffica — the three.js view. It only READS the simulation: one renderer, one perspective camera at
// ~55 degrees that frames the players (co-op: their bounding box), merged static arena geometry, one
// InstancedMesh per Guasto type, additive instanced bullets, pooled beams, a ring-buffer particle system,
// blob shadows and UnrealBloom on the high tier. Juice: screen shake (reduced with reduce-motion), flashes.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ENEMIES, ENEMY_IDS, WEAPONS, WEAPON_IDS, BOSSES, SHELLS, SHOTS, SEAT_COLORS } from './meta.js';
import { MAXE, MAXPB, MAXEB, MAXPU, MAXBEAM } from './sim.js';
import { enemyGeometry, glowMaterial, playerModel, bossModel, pickupGeometry, barrelGeometry, turretModel, mineModel } from './models.js';

const TAU = Math.PI * 2;
const PITCH = 55 * Math.PI / 180;
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S3 = new THREE.Vector3(), E3 = new THREE.Euler(), C = new THREE.Color(), C2 = new THREE.Color(), C3 = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
const lin = (hex) => new THREE.Color(hex);
const reduceMotion = () => typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion');

class Particles {
  constructor(scene, n) {
    this.n = n; this.i = 0; this.live = 0;
    this.pos = new Float32Array(n * 3).fill(-999); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.life = new Float32Array(n); this.max = new Float32Array(n); this.alpha = new Float32Array(n); this.drag = new Float32Array(n); this.grav = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    for (const [k, a, s] of [['position', this.pos, 3], ['color', this.col, 3], ['size', this.size, 1], ['alpha', this.alpha, 1]]) g.setAttribute(k, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    this.uScale = { value: 500 };
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale },
      vertexShader: 'attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale; void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = alpha > 0.0 ? clamp(size * uScale / max(1.0, -mv.z), 1.0, 90.0) : 0.0; }',
      fragmentShader: 'varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; float a = vA * (1.0 - r) * (1.0 - r); gl_FragColor = vec4(vC * a * 0.9, 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.pts.frustumCulled = false; this.pts.renderOrder = 8; scene.add(this.pts);
    this.k = 1;
  }
  emit(x, y, z, vx, vy, vz, c, size, life, drag = 2.5, grav = 0) {
    const i = this.i = (this.i + 1) % this.n, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b; this.size[i] = size; this.life[i] = this.max[i] = life; this.alpha[i] = 1; this.drag[i] = drag; this.grav[i] = grav;
    this.live = 1;
  }
  burst(x, y, z, n, c, sp, size, life, up = 0.5, grav = -6) {
    n = Math.max(1, Math.round(n * this.k));
    for (let k = 0; k < n; k++) { const a = Math.random() * TAU, s = sp * (0.35 + Math.random() * 0.65); this.emit(x, y, z, Math.cos(a) * s, (Math.random() * 0.8 + 0.2) * sp * up, Math.sin(a) * s, c, size * (0.6 + Math.random() * 0.6), life * (0.6 + Math.random() * 0.6), 3, grav); }
  }
  update(dt) {
    if (!this.live) return;
    let any = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt; const j = i * 3;
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      any = 1;
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[j] *= d; this.vel[j + 2] *= d; this.vel[j + 1] = this.vel[j + 1] * d + this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] = Math.max(0.05, this.pos[j + 1] + this.vel[j + 1] * dt); this.pos[j + 2] += this.vel[j + 2] * dt;
      this.alpha[i] = Math.min(1, (this.life[i] / this.max[i]) * 1.8);
    }
    const a = this.pts.geometry.attributes; a.position.needsUpdate = a.alpha.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = true;
    this.live = any;
  }
}

// a pool of instanced meshes written from scratch every frame
class Inst {
  constructor(scene, geo, mat, max, o = {}) {
    this.m = new THREE.InstancedMesh(geo, mat, max); this.m.count = 0; this.m.frustumCulled = false;
    this.m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (o.color !== false) { this.m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3); this.m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    if (o.order != null) this.m.renderOrder = o.order;
    scene.add(this.m); this.n = 0; this.max = max;
  }
  begin() { this.n = 0; }
  put(x, y, z, ry, sx, sy, sz, r = 1, g = 1, b = 1, rx = 0, rz = 0) {
    if (this.n >= this.max) return;
    E3.set(rx, ry, rz, 'YXZ'); Q.setFromEuler(E3); V.set(x, y, z); S3.set(sx, sy, sz); M4.compose(V, Q, S3);
    this.m.setMatrixAt(this.n, M4);
    if (this.m.instanceColor) this.m.instanceColor.setXYZ(this.n, r, g, b);
    this.n++;
  }
  end() { this.m.count = this.n; this.m.instanceMatrix.needsUpdate = true; if (this.m.instanceColor) this.m.instanceColor.needsUpdate = true; }
}

function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class RafficaView {
  // looks: per seat { shell, trail, shot }
  constructor(canvas, sim, o = {}) {
    this.sim = sim; this.o = o; this.tier = o.tier || 'high';
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.tier !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: !!o.preserve });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    const A = sim.A, pal = A.pal;
    const scene = this.scene = new THREE.Scene();
    scene.background = lin(pal.sky); scene.fog = new THREE.Fog(pal.fog, 30, 70);
    scene.add(new THREE.HemisphereLight('#c8d4ff', '#202030', 1.1));
    const sun = new THREE.DirectionalLight('#ffffff', 1.5); sun.position.set(-8, 20, 10); scene.add(sun);
    const rim = new THREE.DirectionalLight(pal.glow, 0.6); rim.position.set(10, 6, -12); scene.add(rim);
    this.cam = new THREE.PerspectiveCamera(50, 1, 0.5, 200);
    this.fx = { x: 0, y: 0, h: 22, shake: 0, kick: [0, 0], flash: 0 };
    this.uTime = { value: 0 };
    this.buildArena();
    // the Guasti
    this.emat = glowMaterial();
    this.enemyInst = ENEMY_IDS.map((t) => new Inst(scene, enemyGeometry(t, ENEMIES[t].color), this.emat, MAXE));
    // players
    this.looks = o.looks || [];
    this.pl = sim.players.map((p, i) => {
      const L = this.looks[i] || {}, sh = SHELLS.find((s) => s.id === L.shell) || SHELLS[i % 2];
      const g = playerModel(sh.c, SEAT_COLORS[i]); scene.add(g);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.86, 32), new THREE.MeshBasicMaterial({ color: SEAT_COLORS[i], transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; scene.add(ring);
      const bub = new THREE.Mesh(new THREE.IcosahedronGeometry(2.7, 2), new THREE.MeshBasicMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false })); bub.visible = false; scene.add(bub);
      const shield = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.05, 4, 24), new THREE.MeshBasicMaterial({ color: '#36e0ff', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })); shield.rotation.x = Math.PI / 2; scene.add(shield);
      const rev = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.65, 40, 1, 0, TAU), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide })); rev.rotation.x = -Math.PI / 2; rev.position.y = 0.06; rev.visible = false; scene.add(rev);
      const shot = SHOTS.find((s) => s.id === L.shot)?.c || null;
      return { g, ring, bub, shield, rev, trail: L.trail || 'scintille', shot, col: lin(SEAT_COLORS[i]), sc: lin(sh.c[0]), recoil: 0, tilt: 0, lastAim: 0, revK: -1 };
    });
    // bullets
    const nail = new THREE.OctahedronGeometry(1, 0);
    this.pbI = new Inst(scene, nail, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), MAXPB, { order: 5 });
    this.ebCore = new Inst(scene, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), MAXEB, { order: 6 });
    this.ebHalo = new Inst(scene, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), MAXEB, { order: 7 });
    // pickups, barrels
    this.nutI = new Inst(scene, pickupGeometry.nut(), glowMaterial(), MAXPU);
    this.crateI = new Inst(scene, pickupGeometry.crate(), glowMaterial(), 40);
    this.medI = new Inst(scene, pickupGeometry.med(), glowMaterial(), 20);
    this.barrelI = new Inst(scene, barrelGeometry(), glowMaterial(), 16);
    // beams: warning lines and live beams (unit box along +x)
    const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0.5, 0, 0);
    this.warnI = new Inst(scene, bg, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), MAXBEAM + 8, { order: 4 });
    this.beamI = new Inst(scene, bg, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), MAXBEAM + 16, { order: 5 });
    // rings on the floor: spawn markers, shockwaves, teleport marks
    const rg = new THREE.RingGeometry(0.82, 1, 40); rg.rotateX(-Math.PI / 2);
    this.ringI = new Inst(scene, rg, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), 96, { order: 3 });
    this.rings = []; // { x, y, r0, r1, t, max, c, kind }
    // blob shadows
    const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
    this.blobTex = blobTexture();
    this.shadowI = new Inst(scene, sg, new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false, color: '#000000' }), MAXE + 8, { color: false, order: 1 });
    this.shadows = true;
    // lightning arcs
    this.arcMax = 600;
    const ag = new THREE.BufferGeometry(); this.arcPos = new Float32Array(this.arcMax * 3); this.arcCol = new Float32Array(this.arcMax * 3);
    ag.setAttribute('position', new THREE.BufferAttribute(this.arcPos, 3).setUsage(THREE.DynamicDrawUsage)); ag.setAttribute('color', new THREE.BufferAttribute(this.arcCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.arcLines = new THREE.LineSegments(ag, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.arcLines.frustumCulled = false; this.arcLines.renderOrder = 9; scene.add(this.arcLines);
    this.arcs = [];
    // boss, turrets, mines
    this.bossG = null; this.decoyG = [];
    this.turretG = []; this.mineG = [];
    // particles
    this.parts = new Particles(scene, this.tier === 'high' ? 2000 : this.tier === 'med' ? 900 : 400);
    // bloom on the high tier only
    if (this.tier === 'high') {
      const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(r, rt);
      this.composer.addPass(new RenderPass(scene, this.cam));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.36, 0.3, 0.88);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.clock = 0;
    this.snapCam = true;
  }

  // ---------------------------------------------------------------- arena
  buildArena() {
    const S = this.sim, A = S.A, pal = A.pal, scene = this.scene;
    const W = A.W / 2, H = A.H / 2;
    // floor with a neon grid (world space), a darker band outside
    const fm = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uA: { value: lin(pal.floor) }, uG: { value: lin(pal.grid) }, uW: { value: new THREE.Vector2(W, H) }, uRound: { value: A.round || 0 }, fogColor: { value: lin(pal.fog) } },
      vertexShader: 'varying vec2 vP; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform vec3 uA; uniform vec3 uG; uniform vec2 uW; uniform float uRound; uniform float uTime; uniform vec3 fogColor; varying vec2 vP; varying float vD;
        float grid(vec2 p, float s, float w){ vec2 g = abs(fract(p / s - 0.5) - 0.5) * s; return 1.0 - smoothstep(0.0, w, min(g.x, g.y)); }
        void main(){
          float inside = uRound > 0.0 ? step(length(vP), uRound) : step(abs(vP.x), uW.x) * step(abs(vP.y), uW.y);
          float edge = uRound > 0.0 ? smoothstep(uRound - 3.0, uRound, length(vP)) : max(smoothstep(uW.x - 3.0, uW.x, abs(vP.x)), smoothstep(uW.y - 3.0, uW.y, abs(vP.y)));
          vec3 c = uA * (0.9 + 0.1 * grid(vP, 4.0, 2.0));
          float g1 = grid(vP, 2.0, 0.05), g2 = grid(vP, 8.0, 0.09);
          float pulse = 0.6 + 0.4 * sin(uTime * 1.3 - length(vP) * 0.35);
          c += uG * (g1 * 0.13 + g2 * 0.32 * pulse) * inside;
          c += uG * edge * 0.05 * inside;
          c = mix(uA * 0.35, c, inside);
          float f = smoothstep(30.0, 70.0, vD); c = mix(c, fogColor, f);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), fm); floor.rotation.x = -Math.PI / 2; scene.add(floor);
    this.floorMat = fm;
    // walls: dark bodies with glowing top rims, merged in one mesh
    const parts = [];
    const add = (geo, col, glow, x, y, z, ry = 0) => {
      const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); g.rotateY(ry); g.translate(x, y, z);
      const n = g.attributes.position.count, c = new Float32Array(n * 3), gl = new Float32Array(n); C.set(col);
      for (let i = 0; i < n; i++) { c[i * 3] = C.r; c[i * 3 + 1] = C.g; c[i * 3 + 2] = C.b; gl[i] = glow; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('glow', new THREE.BufferAttribute(gl, 1)); parts.push(g);
    };
    for (const w of S.walls) {
      const h = w.border ? 0.9 : 1.5;
      if (w.round) { add(new THREE.CylinderGeometry(w.hw, w.hw * 1.05, h, 16), pal.wall, 0.05, w.x, h / 2, w.y); add(new THREE.CylinderGeometry(w.hw * 0.94, w.hw * 0.94, 0.12, 16), C2.set(pal.wall).lerp(C3.set(pal.top), 0.12).getHex(), 0.06, w.x, h + 0.01, w.y); add(new THREE.TorusGeometry(w.hw * 0.98, 0.06, 4, 24).rotateX(Math.PI / 2), pal.top, 0.75, w.x, h + 0.04, w.y); continue; }
      add(new THREE.BoxGeometry(w.hw * 2, h, w.hh * 2), pal.wall, 0.04, w.x, h / 2, w.y);
      // a dim lid framed by thin neon rims (a full glowing lid reads as a white slab under bloom)
      C2.set(pal.wall).lerp(C3.set(pal.top), 0.12);
      add(new THREE.BoxGeometry(w.hw * 2 - 0.1, 0.06, w.hh * 2 - 0.1), C2.getHex(), 0.06, w.x, h + 0.02, w.y);
      const rim = 0.09;
      for (const [dx, dz, rw, rd] of [[0, -w.hh, w.hw * 2 + 0.04, rim], [0, w.hh, w.hw * 2 + 0.04, rim], [-w.hw, 0, rim, w.hh * 2], [w.hw, 0, rim, w.hh * 2]]) add(new THREE.BoxGeometry(rw, 0.09, rd), pal.top, 0.75, w.x + dx, h + 0.03, w.y + dz);
      if (!w.border) add(new THREE.BoxGeometry(w.hw * 2 + 0.06, 0.06, w.hh * 2 + 0.06), pal.top, 0.35, w.x, 0.04, w.y);
    }
    if (A.round) {
      const R = A.round, n = 56;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU, x = Math.cos(a) * (R + 0.45), z = Math.sin(a) * (R + 0.45), len = (TAU * (R + 0.45)) / n + 0.05;
        add(new THREE.BoxGeometry(0.9, 0.9, len), pal.wall, 0.04, x, 0.45, z, -a);
        add(new THREE.BoxGeometry(0.12, 0.1, len), pal.top, 0.75, x - Math.cos(a) * 0.42, 0.93, z - Math.sin(a) * 0.42, -a);
      }
    }
    // pits: black holes with a glowing rim
    for (const p of A.pits) {
      add(new THREE.BoxGeometry(p.hw * 2, 0.06, p.hh * 2), '#000000', 0, p.x, 0.01, p.y);
      for (const [dx, dz, w, d] of [[0, -p.hh, p.hw * 2 + 0.2, 0.12], [0, p.hh, p.hw * 2 + 0.2, 0.12], [-p.hw, 0, 0.12, p.hh * 2], [p.hw, 0, 0.12, p.hh * 2]]) add(new THREE.BoxGeometry(w, 0.08, d), '#ffd23f', 0.9, p.x + dx, 0.06, p.y + dz);
      for (let k = -p.hw + 0.5; k < p.hw - 0.2; k += 1) add(new THREE.BoxGeometry(0.45, 0.07, 0.16), '#1a1a1a', 0, p.x + k, 0.07, p.y - p.hh - 0.3);
    }
    // decoration outside the playfield
    const deco = (x, z) => {
      if (A.round ? Math.hypot(x, z) < A.round + 2 : Math.abs(x) < W + 1.5 && Math.abs(z) < H + 1.5) return;
      const k = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
      if (this.sim.o.arena === 'serra') { add(new THREE.CylinderGeometry(0.6, 0.45, 0.8, 7), '#5a3a2a', 0, x, 0.4, z); add(new THREE.ConeGeometry(0.9 + k, 2 + k * 2, 6), pal.prop, 0.08, x, 1.6 + k, z); }
      else if (this.sim.o.arena === 'magazzino') { add(new THREE.BoxGeometry(1.6, 1.6 + k * 2, 1.6), pal.prop, 0.02, x, 0.8 + k, z); add(new THREE.BoxGeometry(1.64, 0.08, 1.64), pal.top, 0.15, x, 1.6 + k * 2, z); }
      else if (this.sim.o.arena === 'nucleo') { add(new THREE.CylinderGeometry(0.5, 0.7, 3 + k * 3, 6), pal.prop, 0.04, x, 1.5 + k * 1.5, z); add(new THREE.CylinderGeometry(0.55, 0.55, 0.15, 6), pal.top, 0.45, x, 3 + k * 3, z); }
      else { add(new THREE.CylinderGeometry(0.35, 0.35, 1.5 + k * 3, 8), pal.prop, 0.04, x, 0.75 + k * 1.5, z); add(new THREE.BoxGeometry(0.9, 0.1, 0.9), pal.top, 0.35, x, 1.5 + k * 3, z); }
    };
    for (let x = -W - 9; x <= W + 9; x += 3.2) for (const z of [-H - 2.6, -H - 6, -H - 9.5]) deco(x + (z % 2), z);
    for (let z = -H; z <= H + 6; z += 3.4) for (const x of [-W - 2.8, -W - 6.4, W + 2.8, W + 6.4]) deco(x, z);
    if (A.round) for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; deco(Math.cos(a) * (A.round + 3), Math.sin(a) * (A.round + 3)); }
    const g = mergeGeometries(parts); g.computeBoundingSphere();
    this.arenaMesh = new THREE.Mesh(g, glowMaterial()); scene.add(this.arenaMesh);
    // hazards with moving parts
    this.crushers = A.crushers.map((c) => {
      const grp = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(c.hw * 2, c.hh * 2), new THREE.MeshBasicMaterial({ color: '#ff2d2d', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false })); plate.rotation.x = -Math.PI / 2; plate.position.y = 0.05;
      const blk = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2, 1.2, c.hh * 2), new THREE.MeshLambertMaterial({ color: '#4a4f5c', flatShading: true, emissive: '#ff2d2d', emissiveIntensity: 0 }));
      const stripes = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2 + 0.05, 0.16, c.hh * 2 + 0.05), new THREE.MeshBasicMaterial({ color: '#ffd23f', toneMapped: false })); stripes.position.y = -0.5; blk.add(stripes);
      grp.add(plate, blk); grp.position.set(c.x, 0, c.y); this.scene.add(grp);
      return { c, plate, blk };
    });
    this.vents = A.vents.map((v) => {
      const disk = new THREE.Mesh(new THREE.CircleGeometry(v.r, 24), new THREE.MeshBasicMaterial({ color: '#ff5b2e', transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false })); disk.rotation.x = -Math.PI / 2; disk.position.set(v.x, 0.03, v.y);
      const grate = new THREE.Mesh(new THREE.RingGeometry(v.r * 0.95, v.r * 1.08, 24), new THREE.MeshBasicMaterial({ color: '#ffb21f', toneMapped: false })); grate.rotation.x = -Math.PI / 2; grate.position.set(v.x, 0.04, v.y);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(v.r * 0.9, v.r, 4, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#ff7a2f', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); col.position.set(v.x, 2, v.y); col.visible = false;
      this.scene.add(disk, grate, col);
      return { v, disk, col };
    });
    this.conveyors = A.conveyors.map((c) => {
      const m = new THREE.ShaderMaterial({
        uniforms: { uTime: this.uTime, uDir: { value: new THREE.Vector2(c.dx, c.dy) }, uSpd: { value: c.spd }, uC: { value: lin(pal.glow) } },
        vertexShader: 'varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: 'uniform float uTime; uniform vec2 uDir; uniform float uSpd; uniform vec3 uC; varying vec2 vW; void main(){ float u = dot(vW, uDir) - uTime * uSpd; float v = dot(vW, vec2(-uDir.y, uDir.x)); float ch = fract(u * 0.5 - abs(v) * 0.5); float a = smoothstep(0.0, 0.1, ch) * (1.0 - smoothstep(0.35, 0.45, ch)); gl_FragColor = vec4(mix(vec3(0.05, 0.05, 0.07), uC * 0.5, a), 1.0); }',
      });
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(c.hw * 2, c.hh * 2), m); pl.rotation.x = -Math.PI / 2; pl.position.set(c.x, 0.02, c.y); this.scene.add(pl);
      return pl;
    });
    if (A.laser) {
      const L = A.laser;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 2.2, 10), new THREE.MeshLambertMaterial({ color: '#1f5a7a', emissive: pal.glow, emissiveIntensity: 0.6, flatShading: true })); core.position.set(L.x, 1.1, L.y); this.scene.add(core);
      this.laserCore = core;
    }
    if (A.airlock) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.2, 8), new THREE.MeshLambertMaterial({ color: '#3a4280', emissive: '#ff2d2d', emissiveIntensity: 0, flatShading: true }));
      door.position.set(A.W / 2 + 0.6, 1.1, 0); this.scene.add(door); this.door = door;
      const st = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 8), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false })); st.rotation.x = -Math.PI / 2; st.position.set(A.W / 2 - 1.2, 0.03, 0); this.scene.add(st); this.doorFloor = st;
    }
  }

  // ---------------------------------------------------------------- frame
  resize(w, h, pr) {
    this.W = w; this.H = h;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false); this.composer?.setPixelRatio?.(pr); this.composer?.setSize(w, h);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.parts.uScale.value = (h * pr) / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
  }
  setQuality(step) {
    if (step === 'bloom') { if (!this.composer) return false; this.composer.dispose?.(); this.composer = null; return true; }
    if (step === 'particles') { if (this.parts.k < 1) return false; this.parts.k = 0.5; return true; }
    if (step === 'shadows') { if (!this.shadows) return false; this.shadows = false; this.shadowI.m.visible = false; return true; }
    return false;
  }
  kick(a) { this.fx.shake = Math.min(1.4, this.fx.shake + a * (reduceMotion() ? 0.3 : 1)); }

  update(dt) {
    const S = this.sim;
    this.clock += dt; this.uTime.value = this.clock;
    this.updateCamera(dt);
    this.syncEnemies(dt);
    this.syncPlayers(dt);
    this.syncBullets();
    this.syncPickups();
    this.syncBeams();
    this.syncBoss(dt);
    this.syncGadgets(dt);
    this.syncHazards(dt);
    this.syncRings(dt);
    this.syncArcs(dt);
    this.parts.update(dt);
    if (this.fx.flash > 0) this.fx.flash = Math.max(0, this.fx.flash - dt * 3);
  }
  // camera: frames the active players (co-op bounding box), leads towards the aim
  updateCamera(dt) {
    const S = this.sim, F = this.fx, cam = this.cam;
    if (this.camOverride) { this.camOverride(cam); return; }
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, lx = 0, ly = 0, n = 0;
    for (const p of S.players) {
      if (!p.alive) continue;
      const k = S.players.length === 1 ? 2.2 : 0.8;
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      lx += p.aimX * k; ly += p.aimY * k; n++;
    }
    if (!n) { x0 = x1 = F.x; y0 = y1 = F.y; n = 1; }
    let tx = (x0 + x1) / 2 + lx / n, ty = (y0 + y1) / 2 + ly / n;
    const bossOn = !!(S.boss && S.boss.hp > 0);
    if (bossOn && S.players.length === 1) { tx = tx * 0.65 + S.boss.x * 0.35; ty = ty * 0.65 + S.boss.y * 0.35; }
    const asp = Math.max(0.3, cam.aspect), vfov = (cam.fov * Math.PI) / 180;
    // visible half-width wanted: 12 units (landscape), at least 7.5 on phones; more when the group spreads
    const spreadX = (x1 - x0) / 2 + 5, spreadY = (y1 - y0) / 2 + 4;
    let half = Math.max(asp >= 1 ? 14 : 8.8, spreadX, spreadY * asp);
    // boss fights: pull back so the boss, its telegraphs and the player all fit
    if (bossOn) half = Math.max(half, asp >= 1 ? 16.5 : 11);
    half = Math.min(half, asp >= 1 ? 19 : 13);
    // distance so that `half` units fit horizontally at the focus
    const dist = half / (Math.tan(vfov / 2) * asp);
    // clamp the focus so the camera does not wander far past the arena
    const A = S.A, mx = A.round ? A.round * 0.55 : A.W / 2 - Math.min(A.W / 2, half) * 0.55, my = A.round ? A.round * 0.6 : A.H / 2 * 0.62;
    tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my - 1, Math.min(my + 1.5, ty));
    const k = this.snapCam ? 1 : 1 - Math.exp(-dt * 4.5);
    F.x += (tx - F.x) * k; F.y += (ty - F.y) * k; F.h = this.snapCam ? dist : F.h + (dist - F.h) * (1 - Math.exp(-dt * 2.2));
    this.snapCam = false;
    let sx = 0, sz = 0;
    if (F.shake > 0) { F.shake = Math.max(0, F.shake - dt * 2.6); const a = F.shake * F.shake * 0.45, t = this.clock * 50; sx = Math.sin(t * 1.13) * a; sz = Math.cos(t * 1.37) * a; }
    const h = Math.sin(PITCH) * F.h, back = Math.cos(PITCH) * F.h;
    cam.position.set(F.x + sx, h, F.y + back + sz);
    cam.lookAt(F.x + sx * 0.6, 0, F.y + sz * 0.6);
  }
  syncEnemies(dt) {
    const S = this.sim, t = this.clock;
    for (const I of this.enemyInst) I.begin();
    const sh = this.shadowI; sh.begin();
    for (const e of S.E) {
      if (!e.alive) continue;
      const I = this.enemyInst[e.type], type = ENEMY_IDS[e.type];
      let sc = e.r, y = 0;
      if (e.spawnT > 0) { const k = Math.max(0, 1 - e.spawnT / 0.7); sc *= k * k; y = (1 - k) * 2; }
      let ry = -e.face, rz = 0, rx = 0, r = 1, g = 1, b = 1;
      if (type === 'rotella') { ry = -t * 9 - e.id; y += Math.abs(Math.sin(t * 14 + e.id)) * 0.08; }
      else if (type === 'saldatore') y += 0.3 + Math.sin(t * 4 + e.id) * 0.15;
      else if (type === 'botto') { y += Math.abs(Math.sin(t * 10 + e.id)) * 0.12; if (e.st === 1) { const bl = Math.sin(t * 40) > 0 ? 2.6 : 1; r = bl * 1.6; g = bl; b = bl; sc *= 1 + (0.55 - e.fuse) * 0.6; } }
      else if (type === 'ariete' && e.st === 1) { rz = Math.sin(t * 50) * 0.05; r = 1.6; g = 0.9; b = 0.9; }
      else if (type === 'ariete' && e.st === 3) { rx = Math.sin(t * 30) * 0.15; }
      else if (type === 'sputa' && e.st === 1) { const k = 1 + Math.sin(t * 30) * 0.5 + 0.6; r = k; g = k * 0.8; b = k; sc *= 1 + 0.08 * Math.sin(t * 30); }
      else if (type === 'cecchino' && e.st === 1) { r = 1.7; g = 1.2; b = 1.8; }
      else if (type === 'nido') sc *= 1 + Math.sin(t * 3 + e.id) * 0.04;
      if (e.elite) { if (e.mod === 1) { r *= 1.25; g *= 1.15; b *= 0.6; } else if (e.mod === 2) { r *= 0.75; g *= 0.85; b *= 1.3; } else if (e.mod === 3) { r *= 0.8; g *= 1.3; b *= 0.8; } }
      if (e.slowT > 0) { r *= 0.6; g *= 0.85; b *= 1.6; }
      if (e.burnT > 0 && Math.sin(t * 25 + e.id) > 0) { r *= 1.5; g *= 1.05; }
      if (e.flash > 0) { r = g = b = 5; }
      I.put(e.x, y, e.y, ry, sc, sc, sc, r, g, b, rx, rz);
      if (this.shadows) sh.put(e.x + 0.12, 0.02, e.y + 0.1, 0, e.r * 2.6, 1, e.r * 2.6);
      // smoke and sparks on hurt / burning Guasti
      if (e.burnT > 0 && Math.random() < 0.2) this.parts.emit(e.x, 0.8, e.y, (Math.random() - 0.5), 2, (Math.random() - 0.5), C.set('#ff7a2f'), 0.4, 0.5);
    }
    for (const I of this.enemyInst) I.end();
    // players and boss shadows
    if (this.shadows) {
      for (const p of S.players) if (p.alive) sh.put(p.x + 0.1, 0.02, p.y + 0.1, 0, 1.5, 1, 1.5);
      if (S.boss && S.boss.hp > 0) sh.put(S.boss.x, 0.02, S.boss.y + 0.2, 0, S.boss.r * 2.8, 1, S.boss.r * 2.8);
      for (const b of S.barrels) if (b.alive) sh.put(b.x + 0.1, 0.02, b.y + 0.1, 0, 1.3, 1, 1.3);
    }
    sh.end();
  }
  syncPlayers(dt) {
    const S = this.sim, t = this.clock;
    S.players.forEach((p, i) => {
      const v = this.pl[i], G = v.g, U = G.userData;
      G.visible = !!p.alive; v.ring.visible = !!p.alive && S.players.length > 1;
      v.rev.visible = false; v.bub.visible = false; v.shield.visible = false;
      if (!p.alive) return;
      const blink = p.hurtT > 0 && p.dashT <= 0 && Math.sin(t * 40) > 0.3;
      U.body.visible = !blink;
      G.position.set(p.x, 0, p.y);
      const aim = Math.atan2(p.aimY, p.aimX);
      U.body.rotation.y = -aim;
      v.recoil = Math.max(0, v.recoil - dt * 8);
      U.gun.position.x = 0.2 - v.recoil * 0.15;
      // lean into the movement, squash on dash
      const sp = Math.hypot(p.vx, p.vy);
      v.tilt += ((p.dashT > 0 ? 0.35 : Math.min(0.18, sp * 0.02)) - v.tilt) * Math.min(1, dt * 10);
      U.body.rotation.z = 0; U.body.rotation.x = 0;
      G.rotation.set(0, 0, 0);
      if (sp > 0.1) { const ma = Math.atan2(p.vy, p.vx); G.rotation.x = Math.sin(ma) * v.tilt; G.rotation.z = -Math.cos(ma) * v.tilt; }
      U.body.position.y = p.down ? -0.25 : Math.abs(Math.sin(t * 12)) * 0.04 * Math.min(1, sp / 4);
      if (p.down) { G.rotation.z = 0.9; U.gl.emissiveIntensity = 0.3 + 0.3 * Math.sin(t * 6); } else U.gl.emissiveIntensity = 1.4;
      v.ring.position.set(p.x, 0.04, p.y);
      if (p.down) { v.rev.visible = true; v.rev.position.set(p.x, 0.06, p.y); const k = p.reviveP / 2; if (Math.abs(k - v.revK) > 0.01) { v.revK = k; v.rev.geometry.dispose(); v.rev.geometry = new THREE.RingGeometry(1.4, 1.65, 40, 1, Math.PI / 2, Math.max(0.01, k * TAU)); } }
      if (p.bubbleT > 0) { v.bub.visible = true; v.bub.position.set(p.x, 0.6, p.y); v.bub.material.opacity = 0.12 + 0.06 * Math.sin(t * 8) + (p.bubbleT < 1 && Math.sin(t * 30) > 0 ? 0.1 : 0); v.bub.rotation.y = t; }
      if (p.shield) { v.shield.visible = true; v.shield.position.set(p.x, 0.6 + Math.sin(t * 3) * 0.1, p.y); v.shield.rotation.z = t * 2; }
      // trail
      if (sp > 2 && v.trail !== 'nessuna' && Math.random() < (p.dashT > 0 ? 1 : 0.35) * this.parts.k) {
        const c = this.trailColor(v, i);
        this.parts.emit(p.x - p.vx * 0.03 + (Math.random() - 0.5) * 0.3, 0.25 + Math.random() * 0.2, p.y - p.vy * 0.03 + (Math.random() - 0.5) * 0.3, -p.vx * 0.1, v.trail === 'fumo' ? 0.8 : 0.4, -p.vy * 0.1, c, v.trail === 'fumo' ? 0.7 : 0.35, v.trail === 'fumo' ? 0.8 : 0.45, 2, v.trail === 'fiamme' ? 2 : 0);
      }
      if (p.dashT > 0 && Math.random() < 0.8) this.parts.emit(p.x, 0.5, p.y, 0, 0, 0, v.col, 1.1, 0.25, 0, 0);
    });
  }
  trailColor(v, i) {
    switch (v.trail) {
      case 'fumo': return C.setRGB(0.25, 0.25, 0.3);
      case 'stelle': return C.set('#ffe27a');
      case 'fiamme': return C.set(['#ff3b1f', '#ff8a1f', '#ffd23f'][(Math.random() * 3) | 0]);
      case 'prisma': return C.setHSL((this.clock * 0.6 + Math.random() * 0.2) % 1, 1, 0.6);
      default: return C.copy(v.col);
    }
  }
  shotColor(owner, kind) {
    const v = this.pl[owner];
    if (v?.shot) return C.set(v.shot);
    const p = this.sim.players[owner]; const w = p ? this.sim.weapon(p).id : 'chiodi';
    if (kind === 3) return C.set(WEAPONS.sega.color); if (kind === 4) return C.set(WEAPONS.droni.color); if (kind === 2) return C.set(WEAPONS.bulloni.color); if (kind === 1) return C.set(WEAPONS.spargi.color);
    return C.set(WEAPONS[w]?.color || '#ffd23f');
  }
  syncBullets() {
    const S = this.sim, P = S.pb, I = this.pbI, t = this.clock;
    I.begin();
    for (let i = 0; i < P.n; i++) {
      const k = P.kind[i], a = Math.atan2(P.vy[i], P.vx[i]), r = P.r[i];
      const c = this.shotColor(P.owner[i], k);
      if (k === 0) I.put(P.x[i], 0.75, P.y[i], -a, r * 3.4, r * 0.8, r * 0.8, c.r * 2, c.g * 2, c.b * 2);
      else if (k === 1) I.put(P.x[i], 0.7, P.y[i], -a, r * 2.2, r, r, c.r * 2, c.g * 2, c.b * 2);
      else if (k === 2) I.put(P.x[i], 0.8, P.y[i], t * 10, r * 1.6, r * 1.6, r * 1.6, c.r * 2, c.g * 2, c.b * 2);
      else if (k === 3) I.put(P.x[i], 0.6, P.y[i], t * 25 + i, r * 1.6, r * 0.35, r * 1.6, c.r * 2, c.g * 2, c.b * 2);
      else I.put(P.x[i], 0.9, P.y[i], -a, r * 2.6, r * 0.9, r * 0.9, c.r * 2, c.g * 2, c.b * 2);
      if (k === 4 && Math.random() < 0.4 * this.parts.k) this.parts.emit(P.x[i], 0.9, P.y[i], 0, 0.3, 0, c, 0.35, 0.3, 1, 0);
    }
    I.end();
    const E = S.eb, A = this.ebCore, B = this.ebHalo;
    A.begin(); B.begin();
    const pulse = 1 + 0.15 * Math.sin(t * 18);
    for (let i = 0; i < E.n; i++) {
      const k = E.kind[i], r = E.r[i];
      const col = k === 1 ? [1.9, 0.25, 1.5] : k === 2 ? [1.9, 0.7, 0.15] : [2, 0.45, 0.2];
      A.put(E.x[i], 0.75, E.y[i], 0, r * 0.7, r * 0.7, r * 0.7, 1.25, 1.1, 1.1);
      B.put(E.x[i], 0.75, E.y[i], 0, r * 1.5 * pulse, r * 1.1, r * 1.5 * pulse, col[0], col[1], col[2]);
    }
    A.end(); B.end();
  }
  syncPickups() {
    const S = this.sim, U = S.pu, t = this.clock;
    this.nutI.begin(); this.crateI.begin(); this.medI.begin();
    for (let i = 0; i < U.n; i++) {
      const blink = U.life[i] < 4 && Math.sin(t * 20) > 0;
      if (blink) continue;
      const k = U.k[i], bob = Math.sin(t * 4 + i) * 0.12;
      if (k === 0) { const s = U.v[i] >= 5 ? 1.7 : U.v[i] >= 2 ? 1.3 : 1; this.nutI.put(U.x[i], 0.45 + bob, U.y[i], t * 3 + i, s, s, s, 1.2, 1.1, 1); }
      else if (k === 1) { C.set(WEAPONS[WEAPON_IDS[U.v[i]]]?.color || '#ffffff'); this.crateI.put(U.x[i], 0.6 + bob, U.y[i], t * 1.5, 1, 1, 1, C.r * 1.3, C.g * 1.3, C.b * 1.3); if (Math.random() < 0.15) this.parts.emit(U.x[i], 0.4, U.y[i], 0, 2, 0, C, 0.5, 0.6, 1, 0); }
      else this.medI.put(U.x[i], 0.55 + bob, U.y[i], t * 2, 1, 1, 1);
    }
    this.nutI.end(); this.crateI.end(); this.medI.end();
    this.barrelI.begin();
    for (const b of S.barrels) if (b.alive) { const f = b.fuse > 0 ? 3 : 1; this.barrelI.put(b.x, 0, b.y, 0, 0.9, 0.9, 0.9, f, f, f); }
    this.barrelI.end();
  }
  syncBeams() {
    const S = this.sim, W = this.warnI, L = this.beamI, t = this.clock;
    W.begin(); L.begin();
    for (const b of S.beams) {
      if (!b.on) continue;
      const warn = b.t < b.warn;
      if (b.kind === 0 && warn) {
        // telegraph: thin red line that thickens as the shot nears
        const k = b.t / b.warn, fl = Math.sin(t * (20 + k * 40)) > 0 ? 1 : 0.55;
        W.put(b.x, 0.25, b.y, -b.ang, b.len, 0.04, b.w * (0.35 + k * 0.9), 3 * fl, 0.4 * fl, 0.5 * fl);
      } else if (b.kind === 0) L.put(b.x, 0.9, b.y, -b.ang, b.len, 0.3, b.w * 2, 2, 0.7, 2.1);
      else if (b.kind === 1) {
        if (warn) W.put(b.x, 0.5, b.y, -b.ang, b.len, 0.06, 0.25, 3, 0.8, 0.2);
        else { L.put(b.x, 0.75, b.y, -b.ang, b.len, 0.35, b.w * 1.9, 1.4, 0.6, 0.1); L.put(b.x, 0.75, b.y, -b.ang, b.len, 0.18, b.w * 0.6, 1.2, 1, 0.55); }
      } else if (b.kind === 2) {
        if (warn) { const k = b.t / b.warn, fl = Math.sin(t * (18 + k * 50)) > 0 ? 1 : 0.4; W.put(b.x, 0.1, b.y, -b.ang, b.len, 0.03, 0.12 + k * 0.5, 2.6 * fl, 0.6 * fl, 3 * fl); }
        else L.put(b.x, 0.8, b.y, -b.ang, b.len, 0.5, b.w * 2.2, 1.8, 0.5, 2.1);
      }
    }
    // the players' laser
    S.players.forEach((p, i) => {
      if (!p.alive || p.down || !p.laserOn) return;
      const c = this.pl[i].shot ? C.set(this.pl[i].shot) : C.set(WEAPONS.laser.color), h = 0.4 + p.heat * 0.8;
      L.put(p.x + p.aimX * 0.6, 0.72, p.y + p.aimY * 0.6, -Math.atan2(p.aimY, p.aimX), Math.max(0.1, p.laserLen - 0.6), 0.12 + p.heat * 0.12, 0.16 + p.heat * 0.22, c.r * 2 * h, c.g * 2 * h, c.b * 2 * h);
      L.put(p.x + p.aimX * 0.6, 0.72, p.y + p.aimY * 0.6, -Math.atan2(p.aimY, p.aimX), Math.max(0.1, p.laserLen - 0.6), 0.06, 0.07, 2.5, 2.5, 2.5);
      if (Math.random() < 0.6 * this.parts.k) this.parts.emit(p.x + p.aimX * p.laserLen, 0.7, p.y + p.aimY * p.laserLen, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, c, 0.4, 0.3, 3, -8);
    });
    // reactor laser
    const A = S.A;
    if (A.laser) {
      const a = S.t * A.laser.spd * S.speedK;
      for (const s of [1, -1]) { const ang = a + (s < 0 ? Math.PI : 0); L.put(A.laser.x + Math.cos(ang) * 1.1, 0.9, A.laser.y + Math.sin(ang) * 1.1, -ang, A.laser.len, 0.3, 0.5, 0.6, 2.2, 3.2); L.put(A.laser.x + Math.cos(ang) * 1.1, 0.9, A.laser.y + Math.sin(ang) * 1.1, -ang, A.laser.len, 0.12, 0.16, 2.6, 3, 3); }
      if (this.laserCore) this.laserCore.rotation.y = -a;
    }
    W.end(); L.end();
  }
  syncBoss(dt) {
    const S = this.sim, B = S.boss, t = this.clock;
    if (B && B.hp > 0) {
      if (!this.bossG || this.bossG.userData.id !== B.id) {
        this.clearBoss();
        this.bossG = bossModel(B.id, BOSSES[B.id].color); this.bossG.userData.id = B.id; this.scene.add(this.bossG);
        if (B.decoys?.length) this.decoyG = B.decoys.map(() => { const g = bossModel(B.id, '#7d5bff'); g.userData.crown && (g.userData.crown.visible = false); g.visible = false; this.scene.add(g); return g; });
      }
      const G = this.bossG, U = G.userData;
      G.visible = true; G.position.set(B.x, B.id === 'custode' ? Math.sin(t * 2) * 0.2 : 0, B.y);
      if (B.id === 'trebbia') U.body.rotation.y = -B.ang * 1.0;
      if (B.id === 'alveare') { U.body.rotation.y = -B.ang; if (U.shield) { U.shield.visible = !!B.shielded; U.shield.rotation.y = t * 0.5; U.shield.material.opacity = 0.14 + 0.06 * Math.sin(t * 5); } }
      if (B.id === 'custode') { U.body.rotation.y = -B.ang; U.rings[0].rotation.y = t * 1.3; U.rings[1].rotation.x = t * 1.7; }
      const f = B.flash > 0 ? 1.15 : B.inv > 0 ? 1 + Math.sin(t * 30) * 0.15 : 0.85;
      U.core.scale.setScalar(1 + (B.flash > 0 ? 0.04 : 0));
      U.mat.emissive?.setScalar?.(0);
      U.core.material.color.setScalar(f);
      this.decoyG.forEach((g, j) => { const d = B.decoys[j]; g.visible = !!d?.on; if (d?.on) { g.position.set(d.x, Math.sin(t * 2 + j) * 0.2, d.y); g.userData.body.rotation.y = -B.ang * (j ? -1 : 1); g.userData.core.material.color.setScalar(d.flash > 0 ? 1.35 : 0.8); } });
    } else if (this.bossG) this.clearBoss();
  }
  clearBoss() {
    for (const g of [this.bossG, ...this.decoyG]) { if (!g) continue; this.scene.remove(g); g.traverse((o) => { o.geometry?.dispose?.(); }); }
    this.bossG = null; this.decoyG = [];
  }
  syncGadgets(dt) {
    const S = this.sim, t = this.clock;
    while (this.turretG.length < S.turrets.length) { const g = turretModel('#ffd23f'); this.scene.add(g); this.turretG.push(g); }
    this.turretG.forEach((g, j) => { const T = S.turrets[j]; g.visible = !!T; if (!T) return; g.position.set(T.x, 0, T.y); g.userData.head.rotation.y = -T.ang; g.scale.setScalar(T.t < 1 && Math.sin(t * 25) > 0 ? 0.9 : 1); });
    while (this.mineG.length < S.mines.length) { const g = mineModel(); this.scene.add(g); this.mineG.push(g); }
    this.mineG.forEach((g, j) => { const M = S.mines[j]; g.visible = !!M; if (!M) return; g.position.set(M.x, 0, M.y); g.scale.setScalar(1 + (Math.sin(t * 30) > 0 ? 0.2 : 0)); });
  }
  syncHazards(dt) {
    const S = this.sim, t = this.clock;
    for (const h of this.crushers) {
      const c = h.c, st = S.hz(c.period, c.phase, 1.1, 0.25), ph = (S.t + c.phase) % c.period;
      // raised high, drops on the slam, rises slowly
      const y = st === 2 ? 0.6 : ph < 1.4 ? 0.6 + (ph - 0.25) / 1.15 * 2.4 : st === 1 ? 3 + Math.sin(t * 40) * 0.05 : 3;
      h.blk.position.y = y; h.plate.material.opacity = st === 1 ? 0.25 + 0.25 * Math.sin(t * 25) : st === 2 ? 0.6 : 0.05;
      h.blk.material.emissiveIntensity = st === 1 ? 0.5 : 0;
    }
    for (const h of this.vents) {
      const v = h.v, st = S.hz(v.period, v.phase, 1.1, 1.4);
      h.disk.material.opacity = st === 1 ? 0.35 + 0.3 * Math.sin(t * 25) : st === 2 ? 0.8 : 0.12;
      h.col.visible = st === 2; if (st === 2) { h.col.scale.set(1 + Math.sin(t * 30) * 0.05, 1, 1); if (Math.random() < 0.7 * this.parts.k) this.parts.emit(v.x + (Math.random() - 0.5) * v.r, 0.3, v.y + (Math.random() - 0.5) * v.r, 0, 6 + Math.random() * 4, 0, C.set('#ffb21f'), 0.6, 0.6, 1, 0); }
    }
    if (this.door) {
      const st = S.airSt || 0;
      this.door.material.emissiveIntensity = st === 1 ? (Math.sin(t * 12) > 0 ? 0.8 : 0) : st === 2 ? 0.3 : 0;
      this.door.position.y = st === 2 ? 3.4 : 1.1;
      this.doorFloor.material.opacity = st === 1 ? 0.25 + 0.2 * Math.sin(t * 12) : st === 2 ? 0.45 : 0.08;
      if (st === 2) for (let k = 0; k < 3 * this.parts.k; k++) this.parts.emit(-S.A.W / 2 + Math.random() * S.A.W, 0.3 + Math.random() * 1.2, (Math.random() - 0.5) * S.A.H, 18, 0, 0, C.setRGB(0.5, 0.55, 0.7), 0.25, 0.7, 0, 0);
    }
  }
  ring(x, y, r0, r1, life, color, kind = 0) { if (this.rings.length < 90) this.rings.push({ x, y, r0, r1, t: 0, max: life, c: lin(color), kind }); }
  syncRings(dt) {
    const I = this.ringI; I.begin();
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const R = this.rings[i]; R.t += dt;
      if (R.t >= R.max) { this.rings.splice(i, 1); continue; }
      const k = R.t / R.max, e = R.kind === 1 ? k : 1 - (1 - k) * (1 - k), r = R.r0 + (R.r1 - R.r0) * e;
      const a = R.kind === 1 ? (0.4 + 0.6 * (Math.sin(R.t * 30) > 0 ? 1 : 0.4)) : (1 - k);
      I.put(R.x, 0.07 + i * 0.001, R.y, 0, r, 1, r, R.c.r * a * 2, R.c.g * a * 2, R.c.b * a * 2);
    }
    I.end();
  }
  syncArcs(dt) {
    let n = 0; const P = this.arcPos, Cc = this.arcCol;
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const A = this.arcs[i]; A.t -= dt; if (A.t <= 0) { this.arcs.splice(i, 1); continue; }
      const a = A.t / A.max;
      for (let j = 0; j + 3 < A.pts.length; j += 2) {
        const x0 = A.pts[j], y0 = A.pts[j + 1], x1 = A.pts[j + 2], y1 = A.pts[j + 3], seg = 5;
        let px = x0, py = y0;
        for (let s = 1; s <= seg && n < this.arcMax - 2; s++) {
          const u = s / seg, jit = s < seg ? 0.45 : 0;
          const qx = x0 + (x1 - x0) * u + (Math.random() - 0.5) * jit, qy = y0 + (y1 - y0) * u + (Math.random() - 0.5) * jit;
          P[n * 3] = px; P[n * 3 + 1] = 0.8; P[n * 3 + 2] = py; Cc[n * 3] = A.c.r * 2 * a; Cc[n * 3 + 1] = A.c.g * 2 * a; Cc[n * 3 + 2] = A.c.b * 2 * a; n++;
          P[n * 3] = qx; P[n * 3 + 1] = 0.8; P[n * 3 + 2] = qy; Cc[n * 3] = A.c.r * 2 * a; Cc[n * 3 + 1] = A.c.g * 2 * a; Cc[n * 3 + 2] = A.c.b * 2 * a; n++;
          px = qx; py = qy;
        }
      }
    }
    const g = this.arcLines.geometry; g.setDrawRange(0, n); g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
  }

  // ---------------------------------------------------------------- events → particles, rings, shake
  onEvent(e) {
    const S = this.sim, P = this.parts;
    switch (e.k) {
      case 'shot': { const v = this.pl[e.p]; if (v) v.recoil = 1; const c = this.shotColor(e.p, e.w === 'spargi' ? 1 : 0); if (Math.random() < 0.6) P.emit(e.x, 0.75, e.y, Math.cos(e.a) * 4, 0.5, Math.sin(e.a) * 4, c, e.w === 'spargi' ? 1.2 : 0.7, 0.08, 6, 0); break; }
      case 'hit': { const c = e.boss ? C.set('#ffffff') : C.set('#fff2c0'); P.burst(e.x, 0.75, e.y, 3, c, 6, 0.35, 0.25, 0.4, -10); break; }
      case 'spark': case 'ricochet': P.burst(e.x, 0.7, e.y, 2, C.set('#ffd23f'), 4, 0.3, 0.2, 0.5, -8); break;
      case 'espark': P.burst(e.x, 0.7, e.y, 2, C.set('#ff4fd8'), 3, 0.3, 0.2, 0.5, -8); break;
      case 'block': P.burst(e.x, 0.8, e.y, 4, C.set('#36e0ff'), 7, 0.35, 0.25, 0.6, -6); break;
      case 'pop': P.burst(e.x, 0.8, e.y, 4, C.set('#7fe8ff'), 5, 0.35, 0.3, 0.4, -4); break;
      case 'kill': {
        const T = ENEMIES[ENEMY_IDS[e.t]], c = C.set(T?.color || '#ffffff'), big = e.elite ? 2.2 : 1;
        P.burst(e.x, 0.7, e.y, 14 * big, c, 9 * big, 0.6, 0.55, 0.9, -12);
        P.burst(e.x, 0.7, e.y, 6 * big, C.set('#ffffff'), 6 * big, 0.5, 0.25, 0.5, -6);
        P.burst(e.x, 0.5, e.y, 4 * big, C.setRGB(0.2, 0.2, 0.25), 3, 1.1, 0.8, 0.6, 1.5);
        this.ring(e.x, e.y, 0.3, (e.r || 0.5) * 3 * big, 0.3, T?.color || '#ffffff');
        if (e.elite) this.kick(0.7);
        break;
      }
      case 'boom': { const c = e.kind === 2 ? '#ff3b3b' : e.kind === 4 ? '#ff7a2f' : e.kind === 3 ? '#ff4fd8' : '#ffb21f'; P.burst(e.x, 0.6, e.y, 18 + e.r * 6, C.set(c), e.r * 5, 0.9, 0.5, 0.8, -6); P.burst(e.x, 0.6, e.y, 10, C.set('#fff4c0'), e.r * 3, 0.8, 0.25, 0.5, -3); P.burst(e.x, 0.6, e.y, 6, C.setRGB(0.07, 0.06, 0.06), 2, 1.3, 0.8, 0.8, 1.5); this.ring(e.x, e.y, 0.3, e.r, 0.35, c); this.fx.flash = Math.max(this.fx.flash, 0.2); this.kick(Math.min(0.8, e.r * 0.18)); break; }
      case 'spawn': this.ring(e.x, e.y, (e.elite ? 2.6 : 1.4), 0.2, e.delay || 0.6, e.elite ? '#ffd23f' : '#ff4fd8', 1); break;
      case 'hurt': { const v = this.pl[e.p]; P.burst(e.x, 0.8, e.y, 12, C.set('#ff3b3b'), 7, 0.5, 0.4, 0.8, -10); this.kick(0.55 + Math.min(0.5, e.dmg / 50)); this.fx.flash = 0.35; break; }
      case 'shield': P.burst(e.x, 0.8, e.y, 16, C.set('#36e0ff'), 7, 0.5, 0.4, 0.6, -6); this.ring(e.x, e.y, 0.5, 2.2, 0.35, '#36e0ff'); break;
      case 'dash': this.ring(e.x, e.y, 0.4, 1.4, 0.25, SEAT_COLORS[e.p] || '#ffffff'); break;
      case 'xp': if (Math.random() < 0.5) P.emit(e.x, 0.6, e.y, 0, 2.5, 0, C.set('#ffd23f'), 0.4, 0.3, 2, 0); break;
      case 'weapon': P.burst(e.x, 0.8, e.y, 20, C.set(WEAPONS[e.w]?.color || '#fff'), 7, 0.5, 0.6, 1, -4); this.ring(e.x, e.y, 0.4, 2.4, 0.4, WEAPONS[e.w]?.color || '#ffffff'); break;
      case 'heal': P.burst(e.x, 0.8, e.y, 12, C.set('#7dff5a'), 4, 0.4, 0.6, 1.2, 2); break;
      case 'arc': { const c = this.pl[e.p]?.shot ? C.set(this.pl[e.p].shot) : C.set(WEAPONS.arco.color); this.arcs.push({ pts: e.pts, t: 0.12, max: 0.12, c: c.clone() }); for (let j = 2; j < e.pts.length; j += 2) P.burst(e.pts[j], 0.8, e.pts[j + 1], 3, c, 5, 0.35, 0.2, 0.5, -6); break; }
      case 'zap': this.kick(0.15); P.burst(e.x, 0.9, e.y, 6, C.set('#c07bff'), 5, 0.4, 0.3); break;
      case 'charge': this.ring(e.x, e.y, 0.4, 2, 0.25, '#ff5b2e'); break;
      case 'slam': this.kick(0.25); P.burst(e.x, 0.4, e.y, 10, C.setRGB(0.5, 0.5, 0.55), 5, 0.6, 0.5, 0.7, -6); break;
      case 'crush': this.kick(0.5); P.burst(e.x, 0.3, e.y, 20, C.setRGB(0.55, 0.55, 0.6), 7, 0.7, 0.6, 0.5, -6); break;
      case 'fall': case 'efall': P.burst(e.x, 0.2, e.y, 10, C.set('#7d8cff'), 3, 0.5, 0.6, -0.5, -4); break;
      case 'gadget': this.ring(e.x, e.y, 0.5, 3, 0.4, e.g === 'rallenta' ? '#7d8cff' : e.g === 'bolla' ? '#7fe8ff' : '#ffd23f'); if (e.g === 'rallenta') this.fx.flash = 0.3; break;
      case 'turret-off': P.burst(e.x, 0.6, e.y, 10, C.set('#ffd23f'), 4, 0.4, 0.4); break;
      case 'down': this.kick(0.8); P.burst(e.x, 0.7, e.y, 24, C.set('#ff3b3b'), 8, 0.6, 0.7); break;
      case 'dead': this.kick(1.2); P.burst(e.x, 0.7, e.y, 40, C.set('#ff7a2f'), 10, 0.8, 0.9); break;
      case 'revive': case 'second': this.ring(e.x, e.y, 0.5, 3, 0.5, '#7dff5a'); P.burst(e.x, 0.8, e.y, 20, C.set('#7dff5a'), 6, 0.5, 0.7, 1, 2); break;
      case 'boss': this.kick(0.6); this.ring(e.x, e.y, 1, 8, 0.8, BOSSES[e.id]?.color || '#ffffff'); break;
      case 'phase': this.kick(1.2); this.fx.flash = 0.6; this.ring(e.x, e.y, 1, 12, 0.6, '#ffffff'); P.burst(e.x, 1.5, e.y, 50, C.set(BOSSES[e.id]?.color || '#fff'), 12, 0.9, 0.8); break;
      case 'boss-dead': this.kick(1.4); this.fx.flash = 0.9; for (let k = 0; k < 4; k++) this.ring(e.x, e.y, 1, 6 + k * 4, 0.6 + k * 0.2, k & 1 ? '#ffffff' : BOSSES[e.id]?.color || '#ffd23f'); P.burst(e.x, 1.5, e.y, 160, C.set(BOSSES[e.id]?.color || '#fff'), 16, 1, 1.3, 1, -8); P.burst(e.x, 1.5, e.y, 60, C.set('#ffffff'), 10, 0.8, 0.7); break;
      case 'tele-warn': this.ring(e.x, e.y, 3, 0.4, 0.9, '#c07bff', 1); break;
      case 'tele': this.ring(e.x, e.y, 0.5, 4, 0.4, e.decoy ? '#7d5bff' : '#c07bff'); P.burst(e.x, 2, e.y, 24, C.set('#c07bff'), 8, 0.6, 0.5); break;
      case 'decoy': P.burst(e.x, 2, e.y, 30, C.set('#7d5bff'), 9, 0.6, 0.6); this.ring(e.x, e.y, 0.5, 3, 0.3, '#7d5bff'); break;
      case 'vent': this.kick(0.15); break;
      case 'nest': this.ring(e.x, e.y, 2.5, 0.3, 1, '#a6ff4d', 1); break;
      case 'barrel': this.ring(e.x, e.y, 0.3, 1.2, 0.4, '#ffd23f'); break;
      case 'tshot': P.emit(e.x + Math.cos(e.a) * 0.8, 0.85, e.y + Math.sin(e.a) * 0.8, 0, 0, 0, C.set('#ffd23f'), 0.5, 0.06, 0, 0); break;
      case 'wave': case 'clear': break;
    }
  }
  render() {
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.cam);
  }
  // world point → CSS pixels on the canvas (labels, pops)
  project(x, y, z, out) { V.set(x, y, z).project(this.cam); out[0] = (V.x + 1) / 2 * this.W; out[1] = (1 - V.y) / 2 * this.H; return V.z < 1; }
  // CSS pixel → ground point (mouse aim)
  ground(px, py, out) {
    V.set((px / this.W) * 2 - 1, -(py / this.H) * 2 + 1, 0.5).unproject(this.cam).sub(this.cam.position).normalize();
    if (V.y > -0.01) return false;
    const k = -(this.cam.position.y - 0.7) / V.y;
    out[0] = this.cam.position.x + V.x * k; out[1] = this.cam.position.z + V.z * k; return true;
  }
  dispose() {
    this.clearBoss();
    this.scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); }); });
    this.blobTex?.dispose();
    this.composer?.dispose?.();
    this.renderer.dispose(); this.renderer.forceContextLoss?.();
  }
}
