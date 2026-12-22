// Calcetto Baso — the three.js view of the simulation: floodlit stadium (pitch, boards, goals with nets,
// stands full of instanced fans), chunky procedural players, ball / puck, particles and the camera.
// It only READS the sim (src/calcetto/sim.js); the game (game.js) feeds it states and events.
import * as THREE from 'three';

const SKIN = ['#f1c27d', '#e0a370', '#c68642', '#8d5524', '#ffdbac', '#a9714b'];
const HAIR = ['#2b1a10', '#6b3e1b', '#d8b45a', '#111111', '#8a5a2b', '#4a4a4a'];
const ADS = [['BASO HUB', '#ffd23f', '#1a2540'], ['PASTA & CO', '#ffffff', '#c1272d'], ['OLIO D’ORO', '#2b1a10', '#ffd23f'], ['RADIO BASO', '#ffffff', '#2563eb'], ['GELATI DEL CORSO', '#ffffff', '#ec4899'], ['TRATTORIA DA BASO', '#ffffff', '#15803d']];
const PITCH_A = '#2f9e44', PITCH_B = '#37b24d';
const tmp = new THREE.Vector3(), tq = new THREE.Quaternion(), tm = new THREE.Matrix4(), te = new THREE.Euler(), ts = new THREE.Vector3(1, 1, 1);
const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

class Particles {
  constructor(scene, n, additive) {
    this.n = n; this.i = 0; this.g = additive ? 0 : 9;
    this.pos = new Float32Array(n * 3).fill(-999); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.life = new Float32Array(n); this.max = new Float32Array(n); this.alpha = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    for (const [k, a, s] of [['position', this.pos, 3], ['color', this.col, 3], ['size', this.size, 1], ['alpha', this.alpha, 1]]) g.setAttribute(k, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
    this.uScale = { value: 500 };
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale },
      vertexShader: 'attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale; void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = alpha > 0.0 ? clamp(size * uScale / max(1.0, -mv.z), 1.0, 90.0) : 0.0; }',
      fragmentShader: additive
        ? 'varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; float a = vA * (1.0 - r); gl_FragColor = vec4(vC * a, 1.0); }'
        : 'varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; if (abs(d.x) > 0.5 || abs(d.y) > 0.5) discard; gl_FragColor = vec4(vC, 1.0); }',
      transparent: !!additive, depthWrite: !additive, blending: additive ? THREE.AdditiveBlending : THREE.NoBlending,
    }));
    this.pts.frustumCulled = false; this.pts.renderOrder = 6; scene.add(this.pts);
  }
  emit(x, y, z, vx, vy, vz, r, g, b, size, life) {
    const i = this.i = (this.i + 1) % this.n, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = r; this.col[j + 1] = g; this.col[j + 2] = b; this.size[i] = size; this.life[i] = this.max[i] = life; this.alpha[i] = 1; this.dirty = true;
  }
  update(dt) {
    if (!this.dirty) return;
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt; const j = i * 3;
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.pos[j + 1] = -999; continue; }
      any = true;
      const d = Math.exp(-(this.g ? 0.9 : 2.4) * dt);
      this.vel[j] *= d; this.vel[j + 2] *= d; this.vel[j + 1] = this.vel[j + 1] * d - this.g * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] = Math.max(0.12, this.pos[j + 1] + this.vel[j + 1] * dt); this.pos[j + 2] += this.vel[j + 2] * dt;
      this.alpha[i] = Math.min(1, (this.life[i] / this.max[i]) * 2.2);
    }
    const a = this.pts.geometry.attributes; a.position.needsUpdate = a.alpha.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = true;
    this.dirty = any;
  }
}

const hexRGB = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

export class CalcettoView {
  // sim: the Sim (read for its config), kits: [{c1,c2,gk}, ...], opts: { tier, seats: [{color,label}], orient: 'land' | 'port' }
  constructor(renderer, sim, kits, opts = {}) {
    this.r = renderer; this.sim = sim; this.cfg = sim.cfg; this.kits = kits; this.tier = opts.tier || 'high';
    this.seatCols = (opts.seats || []).map((s) => s.color); this.seatLabels = (opts.seats || []).map((s) => s.label);
    this.orient = opts.orient || 'land'; this.puck = sim.o.variant === 'dischetto'; this.rigori = sim.o.variant === 'rigori';
    this.scene = new THREE.Scene(); const bgc = this.puck ? '#060a16' : '#0b1426'; this.scene.background = new THREE.Color(bgc); this.scene.fog = new THREE.Fog(bgc, 140, 320);
    this.cam = new THREE.PerspectiveCamera(36, 1, 1, 600);
    this.clock = 0; this.excite = 0; this.shake = 0; this.flash = 0; this.zoomPunch = 0; this.hop = { h: 0, v: 0 }; this.ballQ = new THREE.Quaternion();
    this.kick = []; this.celebrate = -1; this.rigoriFocus = 0; this.lastCtrl = [];
    const hi = this.tier !== 'low';
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);
    this.lights();
    this.buildPitch();
    this.buildBoards();
    this.buildGoals();
    this.buildStands();
    this.buildPlayers();
    this.buildBall();
    this.spark = new Particles(this.scene, hi ? 500 : 200, true);
    this.conf = new Particles(this.scene, hi ? 700 : 260, false);
    this.dust = new Particles(this.scene, 160, true);
    this.buildMarkers();
    this.layout(opts.w || 800, opts.h || 450, opts.band);
  }

  // ───────── scene
  lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#dbe9ff', '#38503a', 1.05));
    const sun = new THREE.DirectionalLight('#fff4de', 1.35); sun.position.set(-26, 70, 34); s.add(sun);
    const fill = new THREE.DirectionalLight('#9ab6ff', 0.45); fill.position.set(30, 30, -40); s.add(fill);
  }
  buildPitch() {
    const c = this.cfg, hx = c.W / 2, hy = c.H / 2, X0 = hx + c.gd, hi = this.tier !== 'low';
    const w = hi ? 2048 : 1024, h = Math.round((w * c.H) / (2 * X0)), sc = w / (2 * X0);
    const tex = canvasTex(w, h, (g) => {
      const X = (x) => (x + X0) * sc, Z = (z) => (z + hy) * sc;
      if (this.puck) return this.tableTex(g, w, h, X, Z, sc);
      g.fillStyle = '#1b5e2a'; g.fillRect(0, 0, w, h);
      // mown stripes
      const n = this.puck ? 8 : 10, sw = (2 * hx) / n;
      for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? PITCH_A : PITCH_B; g.fillRect(X(-hx + i * sw), 0, sw * sc + 1, h); }
      g.strokeStyle = 'rgba(255,255,255,.92)'; g.fillStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 0.24 * sc; g.lineJoin = 'round';
      g.beginPath(); g.roundRect(X(-hx), Z(-hy), 2 * hx * sc, 2 * hy * sc, c.cr * sc); g.stroke();
      g.beginPath(); g.moveTo(X(0), Z(-hy)); g.lineTo(X(0), Z(hy)); g.stroke();
      g.beginPath(); g.arc(X(0), Z(0), (this.puck ? 5 : 6) * sc, 0, 7); g.stroke();
      g.beginPath(); g.arc(X(0), Z(0), 0.5 * sc, 0, 7); g.fill();
      if (this.puck) {
        for (const s of [-1, 1]) { g.beginPath(); g.arc(X(s * hx), Z(0), (c.gh + 2.2) * sc, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2, false); g.stroke(); }
      } else {
        for (const s of [-1, 1]) {
          const ax = s * hx, d = 8 * s; // penalty area and goal area
          g.strokeRect(Math.min(X(ax), X(ax - d)), Z(-9.5), 8 * sc, 19 * sc);
          g.strokeRect(Math.min(X(ax), X(ax - 3.2 * s)), Z(-c.gh - 1.6), 3.2 * sc, (c.gh + 1.6) * 2 * sc);
          g.beginPath(); g.arc(X(ax - 11 * s), Z(0), 0.38 * sc, 0, 7); g.fill();
          g.beginPath(); g.arc(X(ax - 11 * s), Z(0), 4.6 * sc, s > 0 ? Math.PI * 0.62 : -Math.PI * 0.38, s > 0 ? Math.PI * 1.38 : Math.PI * 0.38, false); g.lineWidth = 0.18 * sc; g.stroke(); g.lineWidth = 0.24 * sc;
        }
      }
      // goal mouths
      g.fillStyle = 'rgba(0,0,0,.18)';
      for (const s of [-1, 1]) g.fillRect(s > 0 ? X(hx) : X(-X0), Z(-c.gh), c.gd * sc, 2 * c.gh * sc);
    });
    tex.anisotropy = this.maxAniso;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * X0, c.H), new THREE.MeshBasicMaterial({ map: tex }));
    m.rotation.x = -Math.PI / 2; this.scene.add(m);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshLambertMaterial({ color: this.puck ? '#060c1a' : '#16213a' }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = this.puck ? -2.6 : -0.05; this.scene.add(ground);
  }
  // Dischetto: an arcade air-hockey table instead of a grass pitch (dark glossy surface, neon lines)
  tableTex(g, w, h, X, Z, sc) {
    const c = this.cfg, hx = c.W / 2, hy = c.H / 2, X0 = hx + c.gd;
    g.fillStyle = '#071a2e'; g.fillRect(0, 0, w, h);
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.55); gr.addColorStop(0, '#12456b'); gr.addColorStop(0.6, '#0b2c4a'); gr.addColorStop(1, '#061626'); g.fillStyle = gr; g.fillRect(X(-hx), Z(-hy), 2 * hx * sc, 2 * hy * sc);
    // air-hole dot grid
    g.fillStyle = 'rgba(150,220,255,.13)';
    for (let x = -hx + 1.5; x < hx; x += 3) for (let z = -hy + 1.5; z < hy; z += 3) { g.beginPath(); g.arc(X(x), Z(z), 0.16 * sc, 0, 7); g.fill(); }
    const neon = (col, lw, draw) => { g.save(); g.strokeStyle = col; g.fillStyle = col; g.lineJoin = 'round'; g.shadowColor = col; g.shadowBlur = 0.9 * sc; g.lineWidth = lw * sc; draw(); g.restore(); };
    neon('#38e1ff', 0.28, () => { g.beginPath(); g.roundRect(X(-hx), Z(-hy), 2 * hx * sc, 2 * hy * sc, c.cr * sc); g.stroke(); g.beginPath(); g.moveTo(X(0), Z(-hy)); g.lineTo(X(0), Z(hy)); g.stroke(); g.beginPath(); g.arc(X(0), Z(0), 5 * sc, 0, 7); g.stroke(); });
    neon('#ffd23f', 0.3, () => { g.beginPath(); g.arc(X(0), Z(0), 0.7 * sc, 0, 7); g.fill(); });
    for (const s of [-1, 1]) neon(s < 0 ? '#ff4d8d' : '#46f0ff', 0.3, () => { g.beginPath(); g.arc(X(s * hx), Z(0), (c.gh + 2.2) * sc, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2, false); g.stroke(); });
    for (const s of [-1, 1]) { const gg = g.createLinearGradient(X(s * hx), 0, X(s * (hx + c.gd)), 0); gg.addColorStop(0, s < 0 ? 'rgba(255,77,141,.55)' : 'rgba(70,240,255,.55)'); gg.addColorStop(1, 'rgba(0,0,0,.6)'); g.fillStyle = gg; g.fillRect(Math.min(X(s * hx), X(s * (hx + c.gd))), Z(-c.gh), c.gd * sc, 2 * c.gh * sc); }
    void X0;
  }
  buildTable() {
    const c = this.cfg, hx = c.W / 2, hy = c.H / 2;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(2 * (hx + c.gd + 3.5), 2.4, 2 * hy + 7), new THREE.MeshLambertMaterial({ color: '#0d1b33' })); slab.position.y = -1.3; this.scene.add(slab);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(2 * (hx + c.gd + 3.6), 0.25, 2 * hy + 7.2), new THREE.MeshBasicMaterial({ color: '#2b7bff' })); glow.position.y = -2.2; this.scene.add(glow);
  }
  buildBoards() {
    const c = this.cfg, hx = c.W / 2, hy = c.H / 2, cr = c.cr, H = 1.5, T = 0.9, hi = this.tier !== 'low';
    const adTex = canvasTex(1024, 96, (g, w, h) => {
      g.fillStyle = '#101a30'; g.fillRect(0, 0, w, h);
      const seg = w / ADS.length;
      ADS.forEach(([t, fg, bg], i) => { g.fillStyle = bg; g.fillRect(i * seg + 4, 6, seg - 8, h - 12); g.fillStyle = fg; g.font = '900 34px "Barlow Condensed", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, i * seg + seg / 2, h / 2 + 2, seg - 24); });
    }, true);
    adTex.anisotropy = this.maxAniso;
    const base = new THREE.MeshLambertMaterial({ color: this.puck ? '#0c1830' : '#1b2a4a' }), rail = this.puck ? new THREE.MeshBasicMaterial({ color: '#38e1ff' }) : new THREE.MeshLambertMaterial({ color: '#f1f5f9' });
    const wallBox = (len, inner, cx, cz, rotY) => {
      const t = adTex.clone(); t.needsUpdate = true; t.repeat.set(len / 11, 1);
      const ad = new THREE.MeshBasicMaterial({ map: t, color: '#dfe6f5' });
      const mats = [base, base, base, base, base, base]; mats[inner] = ad;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, H, T), mats);
      mesh.position.set(cx, H / 2, cz); mesh.rotation.y = rotY; this.scene.add(mesh);
      const r = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, T + 0.1), rail); r.position.set(cx, H + 0.06, cz); r.rotation.y = rotY; this.scene.add(r);
    };
    // box faces (z-length boxes rotated): inner face index 4 = +z, 5 = -z when un-rotated
    const lenS = 2 * (hx - cr);
    wallBox(lenS, 5, 0, hy + T / 2, 0); wallBox(lenS, 4, 0, -hy - T / 2, 0);
    const lenE = hy - cr - c.gh - 0.45;
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      // end walls run along z: rotate the box 90 degrees; the inner face then points toward the pitch centre
      wallBox(lenE, s > 0 ? 4 : 5, s * (hx + T / 2), t * (c.gh + 0.45 + lenE / 2), Math.PI / 2 * -1);
    }
    // rounded corners
    const mkCorner = (cx, cz, a0) => {
      const sh = new THREE.Shape(); sh.absarc(0, 0, cr + T, a0, a0 + Math.PI / 2, false); sh.absarc(0, 0, cr, a0 + Math.PI / 2, a0, true);
      const eg = new THREE.ExtrudeGeometry(sh, { depth: H, bevelEnabled: false, curveSegments: hi ? 10 : 5 });
      const m = new THREE.Mesh(eg, base); m.rotation.x = -Math.PI / 2; m.position.set(cx, 0, cz); this.scene.add(m);
      const sh2 = new THREE.Shape(); sh2.absarc(0, 0, cr + T + 0.05, a0, a0 + Math.PI / 2, false); sh2.absarc(0, 0, cr - 0.05, a0 + Math.PI / 2, a0, true);
      const m2 = new THREE.Mesh(new THREE.ExtrudeGeometry(sh2, { depth: 0.14, bevelEnabled: false, curveSegments: hi ? 10 : 5 }), rail); m2.rotation.x = -Math.PI / 2; m2.position.set(cx, H, cz); this.scene.add(m2);
    };
    // shape lives in the XY plane and is rotated onto XZ with y -> -z, so angles flip sign for z
    mkCorner(hx - cr, -(hy - cr), 0); mkCorner(-(hx - cr), -(hy - cr), Math.PI / 2); mkCorner(-(hx - cr), hy - cr, Math.PI); mkCorner(hx - cr, hy - cr, -Math.PI / 2);
  }
  buildGoals() {
    const c = this.cfg, hx = c.W / 2, gh = c.gh, gd = c.gd, Hh = this.puck ? 1.1 : 2.5;
    const white = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#7b8696' });
    const netTex = canvasTex(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 0); g.moveTo(0, 0); g.lineTo(0, 64); g.stroke(); }, true);
    this.nets = [];
    const netMat = () => new THREE.MeshBasicMaterial({ map: netTex.clone(), transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, color: '#ffffff' });
    const net = (w, h, x, y, z, rx, ry, rep) => {
      const m = netMat(); m.map.needsUpdate = true; m.map.repeat.set(rep[0], rep[1]);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.set(rx, ry, 0); p.renderOrder = 3; this.scene.add(p); this.nets.push(m);
    };
    const cyl = (r, len, x, y, z, rx, rz) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), white); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); this.scene.add(m); };
    this.goalGroups = [];
    for (const s of [-1, 1]) {
      const fx = s * hx, bx = s * (hx + gd);
      cyl(0.26, Hh, fx, Hh / 2, -gh, 0, 0); cyl(0.26, Hh, fx, Hh / 2, gh, 0, 0); // posts
      cyl(0.26, 2 * gh + 0.5, fx, Hh, 0, Math.PI / 2, 0); // crossbar
      cyl(0.12, Hh, bx, Hh / 2, -gh, 0, 0); cyl(0.12, Hh, bx, Hh / 2, gh, 0, 0);
      cyl(0.12, 2 * gh, bx, Hh, 0, Math.PI / 2, 0);
      for (const t of [-1, 1]) cyl(0.12, gd, s * (hx + gd / 2), Hh, t * gh, 0, Math.PI / 2);
      net(2 * gh, Hh, bx, Hh / 2, 0, 0, Math.PI / 2, [gh * 1.1, Hh * 1.1]); // back
      for (const t of [-1, 1]) net(gd, Hh, s * (hx + gd / 2), Hh / 2, t * gh, 0, 0, [gd * 1.1, Hh * 1.1]); // sides
      net(gd, 2 * gh, s * (hx + gd / 2), Hh, 0, -Math.PI / 2, Math.PI / 2, [gd * 1.1, gh * 2.2]); // roof
    }
  }
  buildStands() {
    const c = this.cfg, hx = c.W / 2, hy = c.H / 2, hi = this.tier !== 'low';
    const g = new THREE.Group(); this.scene.add(g);
    const tierMat = new THREE.MeshLambertMaterial({ color: '#27334f' }), tierMat2 = new THREE.MeshLambertMaterial({ color: '#34456b' });
    const gap = 3.2, depth = 2.5, rows = 4, seatsH = 1.35, EX = hx + c.gd + gap, EZ = hy + gap;
    const spots = []; // crowd positions
    const side = (sz) => { // long stands along x at z = sz * (EZ + ...)
      const lenX = 2 * (EX + rows * depth);
      for (let k = 0; k < rows; k++) {
        const zc = sz * (EZ + k * depth + depth / 2), h = (k + 1) * seatsH;
        const m = new THREE.Mesh(new THREE.BoxGeometry(lenX, h, depth), k % 2 ? tierMat : tierMat2); m.position.set(0, h / 2, zc); g.add(m);
        const n = Math.floor(lenX / 1.2);
        for (let i = 0; i < n; i++) spots.push([-lenX / 2 + (i + 0.5) * (lenX / n), h, sz * (EZ + k * depth + depth * 0.5), sz]);
      }
    };
    const end = (sx) => {
      const lenZ = 2 * EZ;
      for (let k = 0; k < rows; k++) {
        const xc = sx * (EX + k * depth + depth / 2), h = (k + 1) * seatsH;
        const m = new THREE.Mesh(new THREE.BoxGeometry(depth, h, lenZ), k % 2 ? tierMat : tierMat2); m.position.set(xc, h / 2, 0); g.add(m);
        const n = Math.floor(lenZ / 1.2);
        for (let i = 0; i < n; i++) spots.push([sx * (EX + k * depth + depth * 0.5), h, -lenZ / 2 + (i + 0.5) * (lenZ / n), 0]);
      }
    };
    side(1); side(-1); end(1); end(-1);
    const step = hi ? 1 : 2, use = spots.filter((_, i) => i % step === 0);
    this.crowdN = use.length;
    const kitsC = [this.kits[0].c1, this.kits[0].c2, this.kits[1].c1, this.kits[1].c2, '#f8fafc', '#fbbf24', '#ef4444', '#60a5fa'];
    const heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.42, hi ? 1 : 0), new THREE.MeshLambertMaterial({ color: '#ffffff' }), use.length);
    const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(0.85, 0.9, 0.55), new THREE.MeshLambertMaterial({ color: '#ffffff' }), use.length);
    const col = new THREE.Color(); this.crowd = { heads, bodies, spots: use, phase: new Float32Array(use.length), amp: new Float32Array(use.length) };
    let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    use.forEach((p, i) => {
      // fans of the left end wear team 0, the right end team 1, the sides are mixed
      const bias = p[0] < -hx ? 0 : p[0] > hx ? 2 : (rnd() < 0.5 ? 0 : 2), pick = rnd() < 0.7 ? kitsC[bias + (rnd() < 0.6 ? 0 : 1)] : kitsC[4 + Math.floor(rnd() * 4)];
      bodies.setColorAt(i, col.set(pick)); heads.setColorAt(i, col.set(SKIN[Math.floor(rnd() * SKIN.length)]));
      this.crowd.phase[i] = rnd() * 6.28; this.crowd.amp[i] = 0.4 + rnd() * 0.6;
    });
    bodies.frustumCulled = heads.frustumCulled = false; g.add(bodies, heads);
    this.updateCrowd(0, true);
    if (this.puck) { g.visible = false; this.buildTable(); return; }
    // floodlights
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fffbe6' }), pole = new THREE.MeshLambertMaterial({ color: '#2a3550' });
    const halo = canvasTex(128, 128, (gg) => { const gr = gg.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,.55)'); gr.addColorStop(1, 'rgba(255,240,200,0)'); gg.fillStyle = gr; gg.fillRect(0, 0, 128, 128); });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (EX + rows * depth + 2), z = sz * (EZ + rows * depth + 1);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 26, 8), pole); p.position.set(x, 13, z); g.add(p);
      const l = new THREE.Mesh(new THREE.BoxGeometry(7, 3.6, 0.8), lampMat); l.position.set(x, 27, z); l.lookAt(0, 8, 0); g.add(l);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 })); sp.scale.set(30, 30, 1); sp.position.set(x - sx * 1.5, 27, z - sz * 1.5); g.add(sp);
    }
  }
  updateCrowd(dt, init) {
    const C = this.crowd; if (!C) return;
    const ex = this.excite, t = this.clock, n = C.spots.length;
    for (let i = 0; i < n; i++) {
      const sp = C.spots[i], jump = ex > 0.02 ? Math.max(0, Math.sin(t * (7 + C.phase[i] % 3) + C.phase[i])) * C.amp[i] * ex * 0.9 : 0, idle = Math.sin(t * 1.6 + C.phase[i]) * 0.05;
      const y = sp[1] + 0.5 + jump + idle;
      tm.makeTranslation(sp[0], y, sp[2]); C.bodies.setMatrixAt(i, tm);
      tm.makeTranslation(sp[0], y + 0.72, sp[2]); C.heads.setMatrixAt(i, tm);
    }
    C.bodies.instanceMatrix.needsUpdate = C.heads.instanceMatrix.needsUpdate = true;
    if (init) { C.bodies.instanceColor.needsUpdate = C.heads.instanceColor.needsUpdate = true; }
  }

  // ───────── players
  buildPlayers() {
    this.pl = this.sim.players.map((p, i) => this.makePlayer(p, i));
    this.ringMats = this.seatCols.map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    this.seatMarks = this.seatCols.map((c, i) => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.3, 32), this.ringMats[i]); ring.rotation.x = -Math.PI / 2; { const disc = new THREE.Mesh(new THREE.CircleGeometry(1.6, 24), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide })); ring.add(disc); } ring.position.y = 0.06; ring.renderOrder = 2; ring.visible = false; this.scene.add(ring);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.1, 4), new THREE.MeshBasicMaterial({ color: c })); arrow.rotation.x = Math.PI; arrow.rotation.y = Math.PI / 4; arrow.visible = false; this.scene.add(arrow);
      let tag = null;
      if (this.seatCols.length > 1) {
        const tex = canvasTex(96, 96, (g) => { g.fillStyle = c; g.beginPath(); g.arc(48, 48, 40, 0, 7); g.fill(); g.lineWidth = 6; g.strokeStyle = '#10151f'; g.stroke(); g.fillStyle = '#10151f'; g.font = '900 44px "Barlow Condensed", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.seatLabels[i] || `G${i + 1}`, 48, 52); });
        tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })); tag.scale.set(2.4, 2.4, 1); tag.renderOrder = 8; tag.visible = false; this.scene.add(tag);
      }
      return { ring, arrow, tag };
    });
  }
  makePlayer(p, i) {
    const hi = this.tier !== 'low', seg = hi ? 10 : 6;
    const M = (c) => new THREE.MeshLambertMaterial({ color: c });
    const mats = { shirt: M('#fff'), trim: M('#fff'), shorts: M('#fff'), sock: M('#fff'), skin: M(SKIN[i % SKIN.length]), hair: M(HAIR[(i * 3 + 1) % HAIR.length]), boot: M('#14171f'), eye: new THREE.MeshBasicMaterial({ color: '#10151f' }), glove: M('#fff') };
    const g = new THREE.Group(), pivot = new THREE.Group(), body = new THREE.Group(); g.add(pivot); pivot.add(body);
    const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    const torso = add(new THREE.CapsuleGeometry(0.8, 0.5, 3, seg + 2), mats.shirt, 0, 2.3, 0); torso.scale.set(1, 1, 0.82);
    const band = add(new THREE.CylinderGeometry(0.83, 0.83, 0.3, seg + 2), mats.trim, 0, 2.38, 0); band.scale.set(1, 1, 0.82);
    add(new THREE.CylinderGeometry(0.72, 0.8, 0.6, seg), mats.shorts, 0, 1.4, 0).scale.set(1, 1, 0.85);
    const legs = [-1, 1].map((s) => { const hip = new THREE.Group(); hip.position.set(s * 0.4, 1.15, 0); body.add(hip); add(new THREE.CapsuleGeometry(0.26, 0.45, 2, seg), mats.sock, 0, -0.5, 0, hip); add(new THREE.BoxGeometry(0.56, 0.32, 0.9), mats.boot, 0, -1.0, 0.14, hip); return hip; });
    const arms = [-1, 1].map((s) => { const sh = new THREE.Group(); sh.position.set(s * 1.0, 2.85, 0); body.add(sh); add(new THREE.CapsuleGeometry(0.21, 0.5, 2, seg), mats.shirt, 0, -0.45, 0, sh); add(new THREE.SphereGeometry(0.27, seg, 6), mats.glove, 0, -0.95, 0, sh); return sh; });
    const head = add(new THREE.SphereGeometry(0.68, seg + 4, seg), mats.skin, 0, 3.6, 0.02);
    const hair = add(new THREE.SphereGeometry(0.71, seg + 4, seg, 0, Math.PI * 2, 0, Math.PI * 0.52), mats.hair, 0, 3.64, -0.03);
    add(new THREE.SphereGeometry(0.1, 6, 5), mats.eye, -0.25, 3.62, 0.62); add(new THREE.SphereGeometry(0.1, 6, 5), mats.eye, 0.25, 3.62, 0.62);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(1.5, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.32, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.04; sh.renderOrder = 1; this.scene.add(sh);
    // a disc in the shirt colour under everybody's feet: from above one sees more hair than shirt
    let foot = null;
    if (!this.puck) { foot = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.55, 24), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false })); foot.position.z = 0.01; foot.renderOrder = 1; sh.add(foot); }
    this.scene.add(g);
    const o = { g, foot, pivot, body, legs, arms, head, mats, sh, phase: i * 1.7, team: -1, role: '', kick: 0, kickLeg: 0, face: 0, lastV: 0 };
    return o;
  }
  dress(o, p) {
    if (o.team === p.team && o.role === p.role) return;
    o.team = p.team; o.role = p.role;
    const k = this.kits[p.team], gk = p.role === 'gk', M = o.mats;
    if (o.foot) { const hsl = {}; o.foot.material.color.set(k.c1).getHSL(hsl); if (hsl.h > 0.2 && hsl.h < 0.42 && hsl.s > 0.25) o.foot.material.color.set(k.c2); } // (green shirts: the other colour, it must show on the grass)
    M.shirt.color.set(gk ? k.gk : k.c1); M.trim.color.set(gk ? '#10151f' : k.c2); M.shorts.color.set(gk ? '#10151f' : k.c2); M.sock.color.set(gk ? k.gk : k.c1); M.glove.color.set(gk ? '#f8fafc' : '#' + M.skin.color.getHexString());
  }
  buildBall() {
    const c = this.cfg, R = c.ballR;
    if (this.puck) {
      this.ballMesh = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.45, 24), new THREE.MeshLambertMaterial({ color: '#f1f6ff', emissive: '#6a7a90' }));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.98, 0.1, 6, 24), new THREE.MeshBasicMaterial({ color: '#ffd23f' })); rim.rotation.x = Math.PI / 2;
      this.ballMesh.add(body, rim); this.ballRoll = false;
    } else {
      const tex = canvasTex(256, 128, (g, w, h) => {
        g.fillStyle = '#fafafa'; g.fillRect(0, 0, w, h); g.fillStyle = '#171a22';
        for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) { const x = (i + (j ? 0.5 : 0)) * (w / 6) + 20, y = h * (0.28 + j * 0.46); g.beginPath(); for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283 - 1.57; g.lineTo(x + Math.cos(a) * 15, y + Math.sin(a) * 15); } g.closePath(); g.fill(); }
      });
      this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(R, 20, 14), new THREE.MeshLambertMaterial({ map: tex, emissive: '#303338' })); this.ballRoll = true;
    }
    this.scene.add(this.ballMesh);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(1, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.4, depthWrite: false })); this.ballShadow.rotation.x = -Math.PI / 2; this.ballShadow.position.y = 0.05; this.ballShadow.renderOrder = 1; this.scene.add(this.ballShadow);
  }
  buildMarkers() {
    // aim arrows (one per seat), stamina bars, penalty aim marker
    const arrowShape = new THREE.Shape(); arrowShape.moveTo(0, -0.5); arrowShape.lineTo(1, -0.5); arrowShape.lineTo(1, -1.1); arrowShape.lineTo(2, 0); arrowShape.lineTo(1, 1.1); arrowShape.lineTo(1, 0.5); arrowShape.lineTo(0, 0.5); arrowShape.closePath();
    this.arrows = this.seatCols.map((col) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })); m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2; m.position.y = 0.08; m.renderOrder = 2; m.visible = false; this.scene.add(m); return m; });
    this.bars = this.seatCols.map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.38), new THREE.MeshBasicMaterial({ color: '#46f0ff', transparent: true, opacity: 0.9, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.09; m.renderOrder = 3; m.visible = false; this.scene.add(m); return m; });
    this.aimMark = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.8, 24), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide })); this.aimMark.rotation.x = -Math.PI / 2; this.aimMark.position.y = 0.1; this.aimMark.visible = false; this.aimMark.renderOrder = 4; this.scene.add(this.aimMark);
    this.aimLine = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.22), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.6, depthWrite: false })); this.aimLine.rotation.order = 'YXZ'; this.aimLine.rotation.x = -Math.PI / 2; this.aimLine.position.y = 0.09; this.aimLine.visible = false; this.scene.add(this.aimLine);
  }

  // ───────── camera / layout
  // band = [yMin, yMax] in NDC the pitch should occupy (room for the scoreboard on top, touch buttons below)
  layout(w, h, band) {
    this.w = w; this.h = h; this.band = band || this.band || [-0.95, 0.8];
    const port = h > w; this.orient = port ? 'port' : 'land';
    const cam = this.cam; cam.aspect = w / h; cam.up.set(port ? 1 : 0, 0, port ? 0 : -1);
    const c = this.cfg, ex = c.W / 2 + c.gd + 1.2, ez = c.H / 2 + 2.6, phi = (port ? 70 : 60) * Math.PI / 180;
    const pts = [[-ex, 0, -ez], [ex, 0, -ez], [ex, 0, ez], [-ex, 0, ez], [-ex, 1.8, -ez], [ex, 1.8, -ez], [ex, 1.8, ez], [-ex, 1.8, ez]];
    this.phi = phi; this.fitPts = pts;
    this.fit();
    this.spark?.uScale && (this.spark.uScale.value = this.conf.uScale.value = this.dust.uScale.value = (h * this.r.getPixelRatio()) / (2 * Math.tan((cam.fov * Math.PI) / 360)));
  }
  place(D, shake) {
    const cam = this.cam, phi = this.phi, port = this.orient === 'port';
    const fx = port ? -1 : 0, fz = port ? 0 : 1; // direction from the target toward the camera on the ground
    const zoom = this.rigoriFocus;
    const tx = zoom * (this.cfg.W / 2 - 6), tz = 0;
    const d = D * (1 - zoom * 0.52);
    cam.position.set(tx + fx * Math.cos(phi) * d + (shake?.x || 0), Math.sin(phi) * d + (shake?.y || 0), tz + fz * Math.cos(phi) * d + (shake?.z || 0));
    cam.lookAt(tx, 0, tz); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  }
  fit() {
    const cam = this.cam, [y0, y1] = this.band, hv = (y1 - y0) / 2, saved = this.rigoriFocus; this.rigoriFocus = 0; cam.clearViewOffset();
    let D = 30;
    for (let i = 0; i < 160; i++) {
      this.place(D);
      let ok = true;
      for (const p of this.fitPts) { tmp.set(p[0], p[1], p[2]).project(cam); if (Math.abs(tmp.x) > 0.97 || Math.abs(tmp.y) > hv) { ok = false; break; } }
      if (ok) break; D *= 1.025;
    }
    this.D = D; this.rigoriFocus = saved;
    this.place(D);
    const mid = (y0 + y1) / 2;
    cam.setViewOffset(this.w, this.h, 0, (mid * this.h) / 2, this.w, this.h);
    cam.updateProjectionMatrix();
  }
  // world position on the pitch plane -> normalised device coordinates
  project(x, z, y = 0) { tmp.set(x, y, z).project(this.cam); return [tmp.x, tmp.y]; }
  screenToPitch(sx, sy) { // screen-space stick (x right, y down) -> pitch-space
    return this.orient === 'port' ? [-sy, sx] : [sx, sy];
  }

  // ───────── per frame
  event(e) {
    const c = this.cfg;
    const burst = (n, x, z, y, vmin, vmax, col, size, life, sys = this.spark, up = 2) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = vmin + Math.random() * (vmax - vmin); sys.emit(x, y, z, Math.cos(a) * s, up * Math.random() + 1, Math.sin(a) * s, col[0], col[1], col[2], size, life * (0.6 + Math.random() * 0.6)); } };
    switch (e.k) {
      case 'switch': { const o = this.pl[e.p]; if (o) burst(8, o.g.position.x, o.g.position.z, 0.2, 3, 7, this.seatCols[e.seat] ? hexRGB(this.seatCols[e.seat]) : [1, 1, 1], 0.6, 0.3); this.swPulse = this.swPulse || []; this.swPulse[e.seat] = 0.35; break; }
      case 'kick': {
        const o = this.pl[e.p]; if (o) { o.kick = 0.22; o.kickLeg = Math.random() < 0.5 ? 0 : 1; }
        this.hop.v = Math.min(8, 1.2 + e.s * 0.13) * (e.pass ? 0.45 : 1);
        burst(e.s > 24 ? 14 : 6, e.x, e.y, 0.5, 2, e.s * 0.22, e.s > 28 ? [1, 0.82, 0.3] : [1, 1, 1], 0.7, 0.35); break;
      }
      case 'smash': { const o = this.pl[e.p]; if (o) o.kick = 0.25; break; }
      case 'tackle': burst(18, e.x, e.y, 0.4, 2, 9, [0.75, 0.62, 0.42], 1.1, 0.7, this.dust); this.shake = Math.max(this.shake, 0.18); break;
      case 'dash': { const p = this.sim.players[e.p]; if (p) burst(6, p.x, p.y, 0.3, 1, 4, [0.8, 0.8, 0.7], 0.9, 0.45, this.dust); break; }
      case 'post': burst(16, e.x, e.y, 1, 2, 10, [1, 0.95, 0.7], 0.8, 0.5); this.shake = Math.max(this.shake, 0.22); break;
      case 'save': { const b = this.sim.ball; burst(10, b.x, b.y, 1, 2, 8, [0.5, 0.9, 1], 0.8, 0.5); this.shake = Math.max(this.shake, 0.12); break; }
      case 'goal': {
        const s = e.team, hx = c.W / 2 * (s === 0 ? 1 : -1);
        this.celebrate = e.team; this.excite = 1; this.shake = 0.5; this.flash = 1; this.zoomPunch = 1;
        for (const m of this.nets) { m.color.set('#ffe58a'); m.opacity = 1; }
        const cols = ['#ffd23f', '#ff5ca8', '#38e1ff', '#7dff7a', '#ffffff', this.kits[e.team].c1, this.kits[e.team].c2];
        if (!e.rigori || this.rigori) for (let i = 0; i < (this.tier === 'low' ? 80 : 220); i++) { const cc = hexRGB(cols[i % cols.length]), a = Math.random() * 6.283, sp = 3 + Math.random() * 10; this.conf.emit(hx + (Math.random() - 0.5) * 6, 2 + Math.random() * 2, (Math.random() - 0.5) * 12, Math.cos(a) * sp * 0.6, 8 + Math.random() * 10, Math.sin(a) * sp, cc[0], cc[1], cc[2], 0.5 + Math.random() * 0.5, 2.4 + Math.random() * 1.6); }
        burst(40, hx, 0, 1.4, 4, 16, [1, 0.85, 0.3], 1.2, 0.9); break;
      }
      case 'wall': if (e.s > 14) { const b = this.sim.ball; burst(4, b.x, b.y, 0.6, 1, 4, [1, 1, 1], 0.5, 0.25); } break;
      case 'miss': this.excite = Math.max(this.excite, 0.4); break;
      default:
    }
  }
  sync(dt, S, opt = {}) {
    const c = this.cfg, hx = c.W / 2;
    this.clock += dt;
    const cel = S.phase === 'goal' || S.phase === 'over' ? this.celebrate : -1;
    if (S.phase === 'play' || S.phase === 'ready') this.celebrate = -1;
    // players
    S.players.forEach((p, i) => {
      const o = this.pl[i]; this.dress(o, p);
      const sp = Math.hypot(p.vx, p.vy), g = o.g;
      g.position.set(p.x, 0, p.y);
      o.sh.position.x = p.x; o.sh.position.z = p.y;
      o.phase += sp * dt * 0.95 + dt * 0.5;
      const run = Math.min(1, sp / 7), sw = Math.sin(o.phase * 1.5) * 0.95 * run;
      o.face = Math.atan2(p.fx, p.fy); // local +z -> facing
      o.pivot.rotation.set(0, 0, 0); o.pivot.rotation.y = o.face; o.body.position.y = Math.abs(Math.sin(o.phase * 1.5)) * 0.2 * run; o.body.rotation.set(0, 0, 0);
      o.pivot.rotation.x = Math.min(0.28, sp / 36);
      let l0 = -sw, l1 = sw, a0 = sw * 0.9, a1 = -sw * 0.9, az = 0.08;
      if (o.kick > 0) { o.kick -= dt; const k = Math.sin(Math.max(0, o.kick) / 0.22 * Math.PI); if (o.kickLeg) l1 = -1.5 * k; else l0 = -1.5 * k; o.pivot.rotation.x = -0.15 * k; }
      if (p.charge > 0.05 && S.phase === 'play') { const k = Math.min(1, p.charge * 1.5); (o.kickLeg ? (l1 = 0.9 * k) : (l0 = 0.9 * k)); o.pivot.rotation.x -= 0.18 * k; a0 = -0.6 * k; a1 = -0.6 * k; az = 0.5 * k; }
      if (p.dash > 0) {
        if (p.role === 'gk') { const lat = p.dy * p.fx - p.dx * p.fy; o.pivot.rotation.z = Math.sign(lat || 1) * 1.25; o.body.position.y = 0.7; a0 = a1 = -2.6; az = 0; }
        else { o.pivot.rotation.x = 1.15; o.body.position.y = -0.55; l0 = -0.7; l1 = 0.9; a0 = a1 = -1.2; }
      }
      if (p.stun > 0) { o.pivot.rotation.x = -0.4; o.pivot.rotation.z = Math.sin(this.clock * 24) * 0.28; a0 = a1 = -0.3; az = 0.9; }
      if (p.rec > 0 && p.dash <= 0) o.pivot.rotation.x += 0.25;
      if (cel >= 0) {
        if (p.team === cel) { o.body.position.y = Math.abs(Math.sin(this.clock * 8 + i * 1.3)) * 1.1; a0 = a1 = Math.PI * 0.95; az = 0.45; l0 = l1 = 0; o.pivot.rotation.x = 0; o.pivot.rotation.y += Math.sin(this.clock * 4 + i) * 0.5; }
        else { o.pivot.rotation.x = 0.4; a0 = a1 = 0.1; l0 = l1 = 0; }
      }
      o.legs[0].rotation.x = l0; o.legs[1].rotation.x = l1;
      o.arms[0].rotation.x = a0; o.arms[1].rotation.x = a1; o.arms[0].rotation.z = az; o.arms[1].rotation.z = -az;
    });
    // ball
    const b = S.ball, R = c.ballR;
    this.hop.v -= 34 * dt; this.hop.h += this.hop.v * dt; if (this.hop.h < 0) { this.hop.h = 0; this.hop.v = Math.abs(this.hop.v) > 2.5 ? -this.hop.v * 0.42 : 0; }
    if (this.puck || b.owner >= 0 && Math.hypot(b.vx, b.vy) < 12) this.hop.h *= 0.8;
    const bm = this.ballMesh; bm.position.set(b.x, (this.puck ? 0.25 : R) + this.hop.h, b.y);
    if (this.ballRoll) {
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 0.05) { tmp.set(b.vy, 0, -b.vx).normalize(); tq.setFromAxisAngle(tmp, (sp * dt) / R); bm.quaternion.premultiply(tq); }
    } else bm.rotation.y += dt * 0.3;
    const sh = this.ballShadow; sh.position.x = b.x; sh.position.z = b.y; sh.scale.setScalar(R * (1.15 - Math.min(0.5, this.hop.h * 0.15))); sh.material.opacity = 0.42 - Math.min(0.2, this.hop.h * 0.08);
    // fast shots leave a spark trail
    const bs = Math.hypot(b.vx, b.vy);
    if (bs > 26 && !this.puck && S.phase === 'play' && this.tier !== 'low') { this.spark.emit(b.x, 0.9 + this.hop.h, b.y, -b.vx * 0.05, 0.5, -b.vy * 0.05, 1, 0.75, 0.3, 0.8, 0.35); }
    if (this.puck && bs > 14) this.spark.emit(b.x, 0.5, b.y, (Math.random() - 0.5) * 2, 0.6, (Math.random() - 0.5) * 2, 1, 0.8, 0.3, 0.55, 0.3);
    // markers
    const port = this.orient === 'port', dnx = port ? -1 : 0, dnz = port ? 0 : 1;
    const used = new Set();
    this.seatMarks.forEach((m, i) => {
      const p = S.players.find((q) => q.ctrl === i && !(this.rigori && false));
      m.ring.visible = m.arrow.visible = !!p && !this.rigori; if (m.tag) m.tag.visible = !!p;
      this.arrows[i].visible = false; this.bars[i].visible = false;
      if (!p) return;
      m.ring.position.x = p.x; m.ring.position.z = p.y;
      const sw = Math.max(0, this.swPulse?.[i] || 0); if (sw > 0) this.swPulse[i] = sw - 1 / 60; const pulse = 1 + Math.sin(this.clock * 6) * 0.06 + sw * 1.1; m.ring.scale.setScalar(pulse * (p.role === 'gk' ? 1.1 : 1));
      m.arrow.position.set(p.x, 5.4 + Math.sin(this.clock * 6) * 0.25, p.y);
      if (m.tag) m.tag.position.set(p.x, 6.9, p.y);
      if (p.charge > 0.04 && S.phase === 'play') {
        const a = this.arrows[i], mag = Math.hypot(p.inp.x, p.inp.y), ax = mag > 0.3 ? p.inp.x / mag : p.fx, ay = mag > 0.3 ? p.inp.y / mag : p.fy, len = 2.2 + p.charge * 9;
        a.visible = true; a.position.x = p.x + ax * 1.6; a.position.z = p.y + ay * 1.6; a.rotation.y = -Math.atan2(ay, ax); a.scale.set(len / 2, 0.9 + p.charge * 0.6, 1);
        a.material.color.set(p.charge > 0.8 ? '#ff5a3c' : p.charge > 0.3 ? '#ffd23f' : this.seatCols[i]);
      }
      if (p.stam < 0.97 && S.phase === 'play') { const bar = this.bars[i]; bar.visible = true; bar.position.set(p.x + dnx * 2.7, 0.09, p.y + dnz * 2.7); bar.rotation.set(-Math.PI / 2, 0, port ? Math.PI / 2 : 0); bar.scale.x = Math.max(0.05, p.stam * 2.6); bar.material.color.set(p.exh ? '#ff5a3c' : '#46f0ff'); }
    });
    // rigori: aim marker on the goal, camera slides toward the goal
    if (this.rigori && S.rs) {
      const r = S.rs, show = r.st === 'aim' && S.players[0].ctrl >= 0;
      this.aimMark.visible = r.st === 'aim'; this.aimLine.visible = r.st === 'aim';
      if (r.st === 'aim') {
        const tx = hx + 0.3, ty = r.aimY; this.aimMark.position.set(tx, 0.1, ty); this.aimMark.scale.setScalar(1 + Math.sin(this.clock * 8) * 0.1 + r.charge * 0.5);
        this.aimMark.material.color.set(r.charge > 0.8 ? '#ff5a3c' : '#ffd23f');
        const bx = S.ball.x, bz = S.ball.y, dx = tx - bx, dz = ty - bz, len = Math.hypot(dx, dz); this.aimLine.position.set(bx + dx / 2, 0.09, bz + dz / 2); this.aimLine.scale.x = len; this.aimLine.rotation.y = -Math.atan2(dz, dx);
        this.aimLine.material.opacity = 0.35 + r.charge * 0.5;
      }
    }
    const wantFocus = this.rigori ? 1 : 0; this.rigoriFocus += (wantFocus - this.rigoriFocus) * Math.min(1, dt * 2.2);
    // decay effects
    this.excite = Math.max(this.excite - dt * 0.28, 0); this.shake = Math.max(0, this.shake - dt * 1.6); this.flash = Math.max(0, this.flash - dt * 1.4); this.zoomPunch = Math.max(0, this.zoomPunch - dt * 0.9);
    for (const m of this.nets) { m.opacity += (0.5 - m.opacity) * Math.min(1, dt * 2.2); m.color.lerp(new THREE.Color('#ffffff'), Math.min(1, dt * 2.2)); }
    this.crowdT = (this.crowdT || 0) - dt; if (this.crowdT <= 0) { this.crowdT = this.excite > 0.02 ? 0.033 : 0.12; this.updateCrowd(dt); }
    this.spark.update(dt); this.conf.update(dt); this.dust.update(dt);
    // camera
    const shk = this.shake * this.shake;
    const t = this.clock * 40;
    if (this.rigoriFocus > 0.001 || this.shake > 0.001 || this.zoomPunch > 0.001) {
      this.cam.clearViewOffset(); this.place(this.D * (1 - this.zoomPunch * 0.06), { x: Math.sin(t * 1.1) * shk * 1.4, y: Math.abs(Math.sin(t * 1.7)) * shk * 0.8, z: Math.cos(t * 1.3) * shk * 1.4 });
      const mid = (this.band[0] + this.band[1]) / 2; this.cam.setViewOffset(this.w, this.h, 0, (mid * this.h) / 2, this.w, this.h); this.cam.updateProjectionMatrix();
    }
  }
  render() { this.r.render(this.scene, this.cam); }
  dispose() {
    this.scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); }); });
  }
}

