// Biliardo Baso — three.js view: the table (cloth, cushions, wooden rails, pockets, diamonds), numbered
// balls rolling with their real spin, 5 birilli pins, the cue, the aim guide (line, ghost ball, object and
// cue ball directions), placement ring, trick zone, camera (top-down or tilted orbit). Reads the sim only.
import * as THREE from 'three';
import { ballColor, CLOTHS } from './meta.js';

const UP = new THREE.Vector3(0, 1, 0);
function ballTexture(id, mode) {
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), col = ballColor(id, mode);
  const stripe = mode !== 'bir' && id > 8;
  g.fillStyle = stripe ? '#f6f1e3' : col; g.fillRect(0, 0, W, H);
  if (stripe) { g.fillStyle = col; g.fillRect(0, H * 0.27, W, H * 0.46); }
  if (mode !== 'bir' && id > 0) {
    for (const u of [0.25, 0.75]) {
      g.fillStyle = '#f6f1e3'; g.beginPath(); g.ellipse(u * W, H / 2, H * 0.15, H * 0.15, 0, 0, 6.3); g.fill();
      g.fillStyle = '#111'; g.font = `bold ${Math.round(H * 0.2)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(id), u * W, H / 2 + 1);
      if (id === 6 || id === 9) g.fillRect(u * W - H * 0.06, H / 2 + H * 0.1, H * 0.12, H * 0.018);
    }
  }
  if (mode !== 'bir' && id === 0) { g.fillStyle = '#d8392b'; for (const u of [0.25, 0.75]) { g.beginPath(); g.arc(u * W, H / 2, H * 0.035, 0, 6.3); g.fill(); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(0.6, 'rgba(0,0,0,.25)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function clothTexture(hex) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = hex; g.fillRect(0, 0, 256, 256);
  const im = g.getImageData(0, 0, 256, 256), d = im.data; let s = 7;
  for (let i = 0; i < d.length; i += 4) { s = (s * 16807) % 2147483647; const n = ((s % 1000) / 1000 - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 5); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BilView {
  constructor(renderer, T, o = {}) {
    this.r = renderer; this.T = T; this.mode = o.mode; this.tier = o.tier || 'high';
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d0f14');
    scene.fog = new THREE.Fog('#0d0f14', 6, 14);
    this.camera = new THREE.PerspectiveCamera(45, 1.6, 0.02, 40);
    scene.add(new THREE.HemisphereLight('#fff6e8', '#20242c', 0.75));
    const key = new THREE.DirectionalLight('#fff3dc', 1.6); key.position.set(0.4, 3, 0.8); scene.add(key);
    const fill = new THREE.DirectionalLight('#bcd4ff', 0.35); fill.position.set(-2, 1.5, -1.5); scene.add(fill);
    this.disposables = [];
    this.buildTable(o.cloth || 'verde');
    this.balls = new Map();
    this.blob = blobTexture(); this.disposables.push(this.blob);
    this.sphere = new THREE.SphereGeometry(T.R, 32, 20); this.disposables.push(this.sphere);
    this.buildAim();
    this.buildCue();
    this.anims = [];
  }
  track(x) { this.disposables.push(x); return x; }
  buildTable(clothId) {
    const T = this.T, cl = CLOTHS.find((c) => c.id === clothId) || CLOTHS[0], s = this.scene;
    const cw = 0.05, rw = 0.13, ch = 0.04;
    const clothMat = this.track(new THREE.MeshStandardMaterial({ color: '#ffffff', map: this.track(clothTexture(cl.c)), roughness: 0.95 }));
    const cushMat = this.track(new THREE.MeshStandardMaterial({ color: cl.d, roughness: 0.85 }));
    const wood = this.track(new THREE.MeshStandardMaterial({ color: '#5a2f17', roughness: 0.45, metalness: 0.05 }));
    const dark = this.track(new THREE.MeshStandardMaterial({ color: '#2a160b', roughness: 0.6 }));
    const black = this.track(new THREE.MeshBasicMaterial({ color: '#050505' }));
    const cloth = new THREE.Mesh(this.track(new THREE.PlaneGeometry(T.L + 2 * cw, T.W + 2 * cw)), clothMat); cloth.rotation.x = -Math.PI / 2; s.add(cloth);
    // cushions: the nose on the segment, the body behind it, mouth throats at the ends
    for (const q of T.segs) {
      const bx = -q.nx * cw, bz = -q.nz * cw;
      const ext = T.pool ? cw * 0.7 : 0;
      const sh = new THREE.Shape();
      const P = [[q.ax, q.az], [q.bx, q.bz], [q.bx + bx + q.tx * ext, q.bz + bz + q.tz * ext], [q.ax + bx - q.tx * ext, q.az + bz - q.tz * ext]];
      sh.moveTo(P[0][0], -P[0][1]); for (let i = 1; i < 4; i++) sh.lineTo(P[i][0], -P[i][1]);
      const g = this.track(new THREE.ExtrudeGeometry(sh, { depth: ch, bevelEnabled: false }));
      const m = new THREE.Mesh(g, cushMat); m.rotation.x = -Math.PI / 2; s.add(m);
    }
    // wooden rails
    const ox = T.hx + cw, oz = T.hz + cw;
    const railY = ch + 0.006;
    const rail = (w, d, x, z) => { const m = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, 0.07, d)), wood); m.position.set(x, railY - 0.035, z); s.add(m); };
    rail(2 * (ox + rw), rw, 0, -(oz + rw / 2)); rail(2 * (ox + rw), rw, 0, oz + rw / 2);
    rail(rw, 2 * oz, -(ox + rw / 2), 0); rail(rw, 2 * oz, ox + rw / 2, 0);
    const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(2 * (ox + rw) - 0.04, 0.32, 2 * (oz + rw) - 0.04)), dark); body.position.y = -0.2; s.add(body);
    const floor = new THREE.Mesh(this.track(new THREE.CircleGeometry(9, 48)), this.track(new THREE.MeshStandardMaterial({ color: '#191b22', roughness: 1 }))); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.75; s.add(floor);
    // diamonds
    const dia = this.track(new THREE.CircleGeometry(0.009, 4)), dm = this.track(new THREE.MeshStandardMaterial({ color: '#efe6cf', roughness: 0.3, metalness: 0.2 }));
    for (let k = 1; k < 8; k++) { if (k === 4 && T.pool) continue; for (const sz of [-1, 1]) { const m = new THREE.Mesh(dia, dm); m.rotation.x = -Math.PI / 2; m.position.set(-T.hx + k * T.L / 8, railY + 0.0005, sz * (oz + rw * 0.45)); s.add(m); } }
    for (let k = 1; k < 4; k++) for (const sx of [-1, 1]) { const m = new THREE.Mesh(dia, dm); m.rotation.x = -Math.PI / 2; m.position.set(sx * (ox + rw * 0.45), railY + 0.0005, -T.hz + k * T.W / 4); s.add(m); }
    // pockets
    this.pocketPos = [];
    if (T.pool) {
      const rim = this.track(new THREE.MeshStandardMaterial({ color: '#b7b2a6', roughness: 0.35, metalness: 0.7 }));
      for (const p of T.pockets) {
        const px = p.x + (p.side ? 0 : Math.sign(p.x) * 0.004), pz = p.z + Math.sign(p.z) * (p.side ? 0.012 : 0.004);
        const hole = new THREE.Mesh(this.track(new THREE.CircleGeometry(p.side ? 0.058 : 0.062, 28)), black); hole.rotation.x = -Math.PI / 2; hole.position.set(px, railY + 0.001, pz); s.add(hole);
        const ring = new THREE.Mesh(this.track(new THREE.RingGeometry(p.side ? 0.058 : 0.062, (p.side ? 0.058 : 0.062) + 0.012, 28, 1, 0, Math.PI * 2)), rim); ring.rotation.x = -Math.PI / 2; ring.position.set(px, railY + 0.0012, pz); s.add(ring);
        const cup = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.06, 0.05, 0.1, 20, 1, true)), black); cup.position.set(p.x, -0.03, p.z); s.add(cup);
        // dark mouth on the cloth so the opening reads from above
        const mouth = new THREE.Mesh(this.track(new THREE.CircleGeometry(0.05, 20)), black); mouth.rotation.x = -Math.PI / 2; mouth.position.set(p.x, 0.0006, p.z); s.add(mouth);
        this.pocketPos.push([p.x, p.z]);
      }
    }
    // spots and head string
    const spotM = this.track(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45 }));
    for (const x of [T.head, T.foot]) { const m = new THREE.Mesh(this.track(new THREE.CircleGeometry(0.006, 12)), spotM); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.0008, 0); s.add(m); }
    if (T.pool) { const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(0.003, T.W)), this.track(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12 }))); m.rotation.x = -Math.PI / 2; m.position.set(T.head, 0.0007, 0); s.add(m); }
    // lamp shade over the table (seen in the tilted view)
    const shade = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.18, 0.42, 0.22, 24, 1, true)), this.track(new THREE.MeshStandardMaterial({ color: '#1c5c3a', side: THREE.DoubleSide, roughness: 0.6, emissive: '#0b1f14' })));
    shade.position.set(0, 1.55, 0); s.add(shade);
    const bulb = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.07, 16, 10)), this.track(new THREE.MeshBasicMaterial({ color: '#fff4d6' }))); bulb.position.set(0, 1.47, 0); s.add(bulb);
  }
  // ── balls
  setBalls(list) {
    for (const b of list) {
      let o = this.balls.get(b.id);
      if (!o) {
        const tex = this.track(ballTexture(b.id, this.mode));
        const mat = this.track(new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.18, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12 }));
        const mesh = new THREE.Mesh(this.sphere, mat);
        mesh.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2 + (b.id * 0.7) % 1, b.id * 1.3, 0.4));
        const sh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(this.T.R * 3.4, this.T.R * 3.4)), this.track(new THREE.MeshBasicMaterial({ map: this.blob, transparent: true, depthWrite: false })));
        sh.rotation.x = -Math.PI / 2;
        this.scene.add(mesh); this.scene.add(sh);
        o = { mesh, sh, drop: null };
        this.balls.set(b.id, o);
      }
      o.drop = null;
      o.mesh.visible = o.sh.visible = b.on !== false;
      o.mesh.position.set(b.x, this.T.R, b.z); o.sh.position.set(b.x + 0.006, 0.0009, b.z + 0.01);
      o.mesh.scale.setScalar(1);
    }
  }
  // from a running sim: positions and rolling (the quaternion integrates the real angular velocity)
  syncSim(sim, dt) {
    const q = new THREE.Quaternion(), ax = new THREE.Vector3();
    for (let i = 0; i < sim.n; i++) {
      const o = this.balls.get(sim.id[i]); if (!o) continue;
      if (o.drop) continue;
      if (!sim.on[i]) { o.mesh.visible = o.sh.visible = false; continue; }
      o.mesh.visible = o.sh.visible = true;
      o.mesh.position.set(sim.x[i], this.T.R, sim.z[i]); o.sh.position.set(sim.x[i] + 0.006, 0.0009, sim.z[i] + 0.01);
      const wx = sim.wx[i], wy = sim.wy[i], wz = sim.wz[i], w = Math.sqrt(wx * wx + wy * wy + wz * wz);
      if (w > 1e-6 && dt > 0) { ax.set(wx / w, wy / w, wz / w); q.setFromAxisAngle(ax, w * dt); o.mesh.quaternion.premultiply(q); }
    }
  }
  potAnim(id, pocket) {
    const o = this.balls.get(id); if (!o) return;
    const p = this.T.pockets[pocket]; if (!p) { o.mesh.visible = o.sh.visible = false; return; }
    o.drop = { t: 0, x0: o.mesh.position.x, z0: o.mesh.position.z, px: p.x, pz: p.z };
    o.sh.visible = false;
  }
  // ── pins (5 birilli)
  setPins(pins) {
    if (!this.pins) {
      this.pins = [];
      const white = this.track(new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.35 })), red = this.track(new THREE.MeshStandardMaterial({ color: '#d02a2a', roughness: 0.35 }));
      const body = this.track(new THREE.CylinderGeometry(0.0045, 0.0075, 0.03, 14)); body.translate(0, 0.015, 0);
      const head = this.track(new THREE.SphereGeometry(0.0062, 14, 10)); head.translate(0, 0.034, 0);
      for (const p of pins) {
        const g = new THREE.Group(); const m = p.red ? red : white;
        g.add(new THREE.Mesh(body, m), new THREE.Mesh(head, m));
        g.position.set(p.x, 0, p.z); this.scene.add(g);
        this.pins.push({ g, fall: 0, dir: 0 });
      }
    }
    pins.forEach((p, i) => { const P = this.pins[i]; P.g.visible = true; P.fall = p.up ? 0 : 1; P.dir = 0; P.g.rotation.set(0, 0, 0); P.g.position.set(p.x, 0, p.z); if (!p.up) P.g.visible = false; });
  }
  knockPin(i, ballDx, ballDz) {
    const P = this.pins?.[i]; if (!P) return;
    P.fall = 0.001; P.dir = Math.atan2(ballDx, ballDz);
  }
  // ── aim guide
  buildAim() {
    const s = this.scene;
    const mk = (color, op) => { const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(1, 1)), this.track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false }))); m.rotation.x = -Math.PI / 2; m.visible = false; s.add(m); return m; };
    this.aimLines = [mk('#ffffff', 0.75), mk('#ffffff', 0.45), mk('#ffe07a', 0.8), mk('#9fe8ff', 0.6)];
    this.ghost = new THREE.Mesh(this.track(new THREE.SphereGeometry(this.T.R, 20, 14)), this.track(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, depthWrite: false })));
    this.ghost.visible = false; s.add(this.ghost);
    const ring = this.track(new THREE.RingGeometry(this.T.R * 1.15, this.T.R * 1.45, 32));
    this.ring = new THREE.Mesh(ring, this.track(new THREE.MeshBasicMaterial({ color: '#7dffb0', transparent: true, opacity: 0.8, depthWrite: false }))); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; s.add(this.ring);
    this.zone = new THREE.Mesh(this.track(new THREE.PlaneGeometry(1, 1)), this.track(new THREE.MeshBasicMaterial({ color: '#5dff8f', transparent: true, opacity: 0.16, depthWrite: false }))); this.zone.rotation.x = -Math.PI / 2; this.zone.visible = false; s.add(this.zone);
    this.kitchen = new THREE.Mesh(this.track(new THREE.PlaneGeometry(1, 1)), this.track(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.06, depthWrite: false }))); this.kitchen.rotation.x = -Math.PI / 2; this.kitchen.visible = false; s.add(this.kitchen);
  }
  seg(m, ax, az, bx, bz, w = 0.004, y = 0.0012) {
    const dx = bx - ax, dz = bz - az, L = Math.sqrt(dx * dx + dz * dz);
    if (L < 1e-4) { m.visible = false; return; }
    m.visible = true; m.scale.set(L, w, 1); m.position.set((ax + bx) / 2, y, (az + bz) / 2); m.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx));
  }
  // g: { from:[x,z], to:[x,z], ghost:[x,z]|null, obj:[[x,z],[x,z]]|null, cue:[[x,z],[x,z]]|null, bounce:[[x,z],[x,z]]|null } or null
  setAim(g, dim = false) {
    const [L0, L1, L2, L3] = this.aimLines;
    for (const m of this.aimLines) { m.visible = false; m.material.opacity = (m === L0 ? 0.75 : m === L1 ? 0.45 : m === L2 ? 0.8 : 0.6) * (dim ? 0.45 : 1); }
    this.ghost.visible = false;
    if (!g) return;
    this.seg(L0, g.from[0], g.from[1], g.to[0], g.to[1], 0.0035);
    if (g.bounce) this.seg(L1, g.bounce[0][0], g.bounce[0][1], g.bounce[1][0], g.bounce[1][1], 0.003);
    if (g.ghost) { this.ghost.visible = true; this.ghost.position.set(g.ghost[0], this.T.R, g.ghost[1]); this.ghost.material.opacity = dim ? 0.14 : 0.3; }
    if (g.obj) this.seg(L2, g.obj[0][0], g.obj[0][1], g.obj[1][0], g.obj[1][1], 0.004);
    if (g.cue) this.seg(L3, g.cue[0][0], g.cue[0][1], g.cue[1][0], g.cue[1][1], 0.003);
  }
  setRing(x, z, ok = true, on = true) { this.ring.visible = on; if (on) { this.ring.position.set(x, 0.0015, z); this.ring.material.color.set(ok ? '#7dffb0' : '#ff5a5a'); } }
  setZone(r) { if (!r) { this.zone.visible = false; return; } const [x0, x1, z0, z1] = r; this.zone.visible = true; this.zone.scale.set(x1 - x0, z1 - z0, 1); this.zone.position.set((x0 + x1) / 2, 0.001, (z0 + z1) / 2); }
  setKitchen(on) { const T = this.T; this.kitchen.visible = !!on; if (on) { const w = T.head + T.hx; this.kitchen.scale.set(w, T.W, 1); this.kitchen.position.set(-T.hx + w / 2, 0.0009, 0); } }
  // ── cue stick
  buildCue() {
    const g = new THREE.Group();
    const len = 1.45;
    const shaft = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.0065, 0.0105, len * 0.62, 16)), this.track(new THREE.MeshStandardMaterial({ color: '#e9d2a2', roughness: 0.45 })));
    shaft.position.y = len * 0.31;
    const butt = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.0105, 0.015, len * 0.38, 16)), this.track(new THREE.MeshStandardMaterial({ color: '#3a1a0c', roughness: 0.35, metalness: 0.1 })));
    butt.position.y = len * 0.81;
    const tip = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.0062, 0.0065, 0.012, 16)), this.track(new THREE.MeshStandardMaterial({ color: '#2f6fd0', roughness: 0.8 })));
    tip.position.y = 0.006;
    const ferrule = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.0065, 0.0066, 0.02, 16)), this.track(new THREE.MeshStandardMaterial({ color: '#f8f6ee', roughness: 0.3 })));
    ferrule.position.y = 0.022;
    const ring = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.0107, 0.0107, 0.03, 16)), this.track(new THREE.MeshStandardMaterial({ color: '#c9a34a', roughness: 0.3, metalness: 0.8 })));
    ring.position.y = len * 0.62;
    const inner = new THREE.Group(); inner.add(shaft, butt, tip, ferrule, ring);
    inner.rotation.x = -Math.PI / 2; // along -z of the group... we orient the group so +y of the cue points back
    g.add(inner); g.visible = false;
    this.cue = g; this.cueInner = inner; this.scene.add(g);
  }
  // cue behind the ball at (x, z) aiming along (dx, dz), pulled back by `pull` metres, tip offset (a, b)
  setCue(on, x = 0, z = 0, dx = 1, dz = 0, pull = 0, a = 0, b = 0, dim = false) {
    this.cue.visible = on; if (!on) return;
    const R = this.T.R, gap = 0.012 + pull;
    const elev = 0.09; // the butt is raised over the rail
    const px = x - dx * (R + gap) * Math.cos(elev), pz = z - dz * (R + gap) * Math.cos(elev);
    const tx = -dz, tz = dx; // right of the aim
    this.cue.position.set(px + tx * a * 0.6 * R, R + b * 0.6 * R + Math.sin(elev) * (R + gap), pz + tz * a * 0.6 * R);
    // point the group's -z... build a basis: forward (towards the butt) = -(dx, -tan(elev), dz)
    const back = new THREE.Vector3(-dx * Math.cos(elev), Math.sin(elev), -dz * Math.cos(elev)).normalize();
    this.cue.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), back);
    this.cueInner.traverse((o) => { if (o.material) { o.material.transparent = dim; o.material.opacity = dim ? 0.45 : 1; } });
  }
  update(dt) {
    for (const [, o] of this.balls) {
      const D = o.drop; if (!D) continue;
      D.t += dt;
      const k = Math.min(1, D.t / 0.22);
      o.mesh.position.set(D.x0 + (D.px - D.x0) * k, this.T.R - Math.max(0, D.t - 0.12) * 0.5, D.z0 + (D.pz - D.z0) * k);
      o.mesh.scale.setScalar(Math.max(0.3, 1 - Math.max(0, D.t - 0.18) * 2));
      if (D.t > 0.5) { o.mesh.visible = false; o.drop = null; }
    }
    if (this.pins) for (const P of this.pins) {
      if (P.fall > 0 && P.fall < 1) { P.fall = Math.min(1, P.fall + dt * 4); P.g.rotation.set(Math.cos(P.dir) * P.fall * 1.5, 0, -Math.sin(P.dir) * P.fall * 1.5); }
    }
  }
  render(cam) { this.r.render(this.scene, cam || this.camera); }
  dispose() {
    for (const d of this.disposables) { try { d.dispose(); } catch {} }
    this.scene.clear();
  }
}
