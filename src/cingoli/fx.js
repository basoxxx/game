// Cingoli — effects pools: point-sprite particles (smoke / sparks / fire), tumbling debris, shockwave rings,
// scorch marks and tread stamps. Everything is a ring-buffer pool: no allocation per frame.
import * as THREE from 'three';

const VS = 'attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale; void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = alpha > 0.0 ? clamp(size * uScale / max(1.0, -mv.z), 1.0, 96.0) : 0.0; }';
const FS_ADD = 'varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; float a = vA * (1.0 - r); gl_FragColor = vec4(vC * a, 1.0); }';
const FS_MIX = 'varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; float a = vA * (1.0 - r * r) ; gl_FragColor = vec4(vC, a); }';

export class Parts {
  constructor(scene, n, additive, { gravity = 0, drag = 2, order = 5 } = {}) {
    this.n = n; this.i = 0; this.g = gravity; this.drag = drag;
    this.pos = new Float32Array(n * 3).fill(-999); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.life = new Float32Array(n); this.max = new Float32Array(n); this.alpha = new Float32Array(n); this.grow = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    for (const [k, a, s] of [['position', this.pos, 3], ['color', this.col, 3], ['size', this.size, 1], ['alpha', this.alpha, 1]]) geo.setAttribute(k, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    this.uScale = { value: 500 };
    this.pts = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: { uScale: this.uScale }, vertexShader: VS, fragmentShader: additive ? FS_ADD : FS_MIX, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    this.pts.frustumCulled = false; this.pts.renderOrder = order; scene.add(this.pts); this.live = 0;
  }
  emit(x, y, z, vx, vy, vz, r, g, b, size, life, grow = 0) {
    const i = this.i = (this.i + 1) % this.n, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = r; this.col[j + 1] = g; this.col[j + 2] = b; this.size[i] = size; this.life[i] = this.max[i] = life; this.alpha[i] = 1; this.grow[i] = grow; this.live++;
  }
  update(dt) {
    if (!this.live) return;
    let any = 0; const d = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt; const j = i * 3;
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.pos[j + 1] = -999; continue; }
      any++;
      this.vel[j] *= d; this.vel[j + 2] *= d; this.vel[j + 1] = this.vel[j + 1] * d - this.g * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] = Math.max(0.05, this.pos[j + 1] + this.vel[j + 1] * dt); this.pos[j + 2] += this.vel[j + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const k = this.life[i] / this.max[i]; this.alpha[i] = Math.min(1, k * 2.2);
    }
    this.live = any;
    const a = this.pts.geometry.attributes; a.position.needsUpdate = a.alpha.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.alpha.fill(0); this.pos.fill(-999); this.live = 0; this.update(0.001); this.live = 1; }
}

// tumbling cubes (crate splinters, tank scrap)
export class Debris {
  constructor(scene, n) {
    this.n = n; this.i = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.r = new Float32Array(n * 3); this.w = new Float32Array(n * 3); this.life = new Float32Array(n); this.s = new Float32Array(n);
    const m = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < n; i++) { this.mesh.setMatrixAt(i, m); this.mesh.setColorAt(i, new THREE.Color('#fff')); }
    scene.add(this.mesh); this.live = 0; this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.pv = new THREE.Vector3(); this.sv = new THREE.Vector3(); this.c = new THREE.Color();
  }
  emit(x, y, z, vx, vy, vz, size, color, life = 1.6) {
    const i = this.i = (this.i + 1) % this.n, j = i * 3;
    this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z; this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.r[j] = Math.random() * 6; this.r[j + 1] = Math.random() * 6; this.r[j + 2] = Math.random() * 6;
    this.w[j] = (Math.random() - 0.5) * 16; this.w[j + 1] = (Math.random() - 0.5) * 16; this.w[j + 2] = (Math.random() - 0.5) * 16;
    this.s[i] = size; this.life[i] = life; this.mesh.setColorAt(i, this.c.set(color)); this.mesh.instanceColor.needsUpdate = true; this.live++;
  }
  update(dt) {
    if (!this.live) return;
    let any = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt; const j = i * 3;
      if (this.life[i] <= 0) { this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
      any++;
      this.v[j + 1] -= 16 * dt; this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      const sz = this.s[i];
      if (this.p[j + 1] < sz * 0.5) { this.p[j + 1] = sz * 0.5; this.v[j + 1] *= -0.35; this.v[j] *= 0.6; this.v[j + 2] *= 0.6; this.w[j] *= 0.5; this.w[j + 1] *= 0.5; this.w[j + 2] *= 0.5; }
      this.r[j] += this.w[j] * dt; this.r[j + 1] += this.w[j + 1] * dt; this.r[j + 2] += this.w[j + 2] * dt;
      const k = Math.min(1, this.life[i] * 2);
      this.e.set(this.r[j], this.r[j + 1], this.r[j + 2]); this.q.setFromEuler(this.e); this.pv.set(this.p[j], this.p[j + 1], this.p[j + 2]); this.sv.setScalar(sz * k);
      this.mesh.setMatrixAt(i, this.m.compose(this.pv, this.q, this.sv));
    }
    this.live = any; this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.life.fill(0); for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); this.mesh.instanceMatrix.needsUpdate = true; this.live = 0; }
}

// expanding flat rings (explosions, pickups, shield pops)
export class Rings {
  constructor(scene, n = 10) {
    this.items = [];
    const geo = new THREE.RingGeometry(0.82, 1, 28); geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); m.visible = false; m.renderOrder = 4; scene.add(m); this.items.push({ m, t: 0, d: 0, r: 1 }); }
    this.k = 0;
  }
  add(x, z, r, color, dur = 0.45, y = 0.08) {
    const it = this.items[this.k = (this.k + 1) % this.items.length]; it.t = dur; it.d = dur; it.r = r; it.m.position.set(x, y, z); it.m.material.color.set(color); it.m.visible = true;
  }
  update(dt) {
    for (const it of this.items) {
      if (it.t <= 0) continue; it.t -= dt;
      if (it.t <= 0) { it.m.visible = false; continue; }
      const k = 1 - it.t / it.d; it.m.scale.setScalar(0.15 + it.r * (1 - (1 - k) * (1 - k))); it.m.material.opacity = (1 - k) * 0.85;
    }
  }
  clear() { for (const it of this.items) { it.t = 0; it.m.visible = false; } }
}

// scorch marks (explosions) and tread stamps: flat instanced discs that shrink away
export class Marks {
  constructor(scene, n, color, y, life, tex) {
    this.n = n; this.i = 0; this.life = life;
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: tex ? 1 : 0.4, depthWrite: false, map: tex || null }), n);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.t = new Float32Array(n); this.x = new Float32Array(n); this.z = new Float32Array(n); this.a = new Float32Array(n); this.s = new Float32Array(n); this.y = y;
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.pv = new THREE.Vector3(); this.sv = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    scene.add(this.mesh); this.dirty = false;
  }
  add(x, z, size, ang = 0) { const i = this.i = (this.i + 1) % this.n; this.x[i] = x; this.z[i] = z; this.s[i] = size; this.a[i] = ang; this.t[i] = this.life; this.dirty = true; }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.t[i] <= 0) continue; this.t[i] -= dt; any = true;
      const k = Math.max(0, Math.min(1, this.t[i] / this.life * 1.6));
      this.q.setFromAxisAngle(this.up, this.a[i]); this.pv.set(this.x[i], this.y, this.z[i]); this.sv.set(this.s[i] * k * (this.stretch || 1), 1, this.s[i] * k);
      this.mesh.setMatrixAt(i, this.m.compose(this.pv, this.q, this.sv));
    }
    if (any || this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; }
  }
  clear() { this.t.fill(0); for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); this.mesh.instanceMatrix.needsUpdate = true; }
}
