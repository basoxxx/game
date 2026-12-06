// Tavolo Baso — 3D Mulino: a board of the chosen table's wood or stone with the three squares and the spokes
// cut into it, turned men in the colours of the chosen set that drop, slide and fly, rings on the points a man
// can reach, a red ring on the men that may be taken and a glow on a freshly closed mill.
import { THREE, ease, materialTexture, paintMaterial, radialTexture, ringTexture, discGeometry } from './kit3d.js';
import { coord } from '../mulino/core.js';

export const SC = 1.2, SIDE = 9;
export const px = (i) => (coord(i)[0] - 3) * SC;
export const pz = (i) => (coord(i)[1] - 3) * SC;
let DOT = null;
const dotTex = () => DOT || (DOT = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill(); return new THREE.CanvasTexture(c); })());
export const MILL_LINES = [];
for (let r = 0; r < 3; r++) MILL_LINES.push([r * 8, r * 8 + 2, r * 8 + 4, r * 8 + 6, r * 8]);
for (const k of [1, 3, 5, 7]) MILL_LINES.push([k, 8 + k, 16 + k]);
function boardTexture(th, size) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), u = size / SIDE;
  paintMaterial(g, 0, 0, size, size, th.light, th.mat === 'marble' ? 'marble' : 'wood', 3);
  const P = (i) => [size / 2 + px(i) * u, size / 2 + pz(i) * u];
  const stroke = (col, w) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const l of MILL_LINES) { g.beginPath(); l.forEach((i, k) => { const [x, y] = P(i); k ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
  };
  stroke('rgba(255,255,255,.3)', size / 90 + 3); // lit lower edge of the groove
  stroke(th.frame, size / 120 + 2);
  g.fillStyle = th.frame; for (let i = 0; i < 24; i++) { const [x, y] = P(i); g.beginPath(); g.arc(x, y, size / 70, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export class Mulino3D {
  constructor(stage, { theme, set, flat = false }) {
    this.stage = stage; this.theme = theme; this.set = set; this.flat = flat;
    this.root = new THREE.Group(); stage.scene.add(this.root);
    this.men = new Map(); this.marks = []; this.layoutKey = ''; this.t = 0; this.glow = null;
    this.markGeo = new THREE.PlaneGeometry(1, 1); this.markGeo.rotateX(-Math.PI / 2);
    this.build(); stage.views.push(this);
  }
  build() {
    const th = this.theme, S = this.stage, kind = th.mat === 'marble' ? 'marble' : 'wood';
    this.topTex = boardTexture(th, S.tier === 'low' ? 1024 : 2048);
    const top = new THREE.MeshPhysicalMaterial({ map: this.topTex, roughness: kind === 'marble' ? 0.2 : 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2 });
    const side = new THREE.MeshStandardMaterial({ map: materialTexture(th.frame, kind, 256, 4), roughness: kind === 'marble' ? 0.25 : 0.5 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(SIDE, 0.34, SIDE), [side, side, top, side, side, side]);
    box.position.y = -0.17; box.receiveShadow = true; box.castShadow = true; this.root.add(box);
    this.geo = discGeometry(S.tier === 'high' ? 40 : 24); this.geo.scale(1.1, 0.85, 1.1);
    this.mats = this.set.discs.map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, emissive: c, emissiveIntensity: 0 }));
    this.shadowMat = new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,.55)'), transparent: true, depthWrite: false, opacity: 0.8 });
    this.ringTex = ringTexture('#ffffff');
  }
  makeMan(p) {
    const g = new THREE.Group(), m = new THREE.Mesh(this.geo, this.mats[p - 1].clone());
    m.castShadow = true; m.receiveShadow = true; g.add(m); g.userData = { p, mesh: m };
    const sh = new THREE.Mesh(this.markGeo, this.shadowMat); sh.scale.setScalar(1.2); sh.position.y = 0.006; sh.renderOrder = 1; this.root.add(sh); g.userData.shadow = sh;
    this.root.add(g); return g;
  }
  drop(g) { this.root.remove(g, g.userData.shadow); g.userData.mesh.material.dispose(); }
  // pts: Int8Array(24). opts: { instant, from, to, take } describe the move just played
  setMen(pts, { instant = false, from = -1, to = -1, take = -1 } = {}) {
    const S = this.stage, jobs = [], Y = 0.13;
    // a slide / flight: move the existing man to its new point first
    if (from >= 0 && to >= 0 && this.men.has(from) && !this.men.has(to) && pts[to]) {
      const g = this.men.get(from); this.men.delete(from); this.men.set(to, g);
      if (instant) g.position.set(px(to), Y, pz(to));
      else {
        const x0 = g.position.x, z0 = g.position.z, x1 = px(to), z1 = pz(to), dist = Math.hypot(x1 - x0, z1 - z0), fly = dist > SC * 1.6;
        jobs.push(S.animate(0.3 + Math.min(0.35, dist * 0.06), (k) => { g.position.x = x0 + (x1 - x0) * k; g.position.z = z0 + (z1 - z0) * k; g.position.y = Y + Math.sin(k * Math.PI) * (fly ? 1.4 : 0.35); g.userData.shadow.position.set(g.position.x, 0.006, g.position.z); }, ease.io));
      }
    }
    for (const [i, g] of [...this.men]) {
      if (pts[i] === g.userData.p) continue;
      this.men.delete(i);
      if (instant) { this.drop(g); continue; }
      const delay = (i === take ? 0.5 : 0) + (from >= 0 ? 0.35 : 0.3), y0 = g.position.y;
      jobs.push(new Promise((r) => setTimeout(r, delay * 1000)).then(() => S.animate(0.45, (k) => { g.position.y = y0 + k * 1.8; g.scale.setScalar(Math.max(0.01, 1 - k)); g.userData.shadow.scale.setScalar(1.2 * Math.max(0.01, 1 - k)); }, ease.io)).then(() => this.drop(g)));
    }
    for (let i = 0; i < 24; i++) {
      const p = pts[i]; if (!p || this.men.has(i)) continue;
      const g = this.makeMan(p); this.men.set(i, g); g.position.set(px(i), Y, pz(i)); g.userData.shadow.position.set(px(i), 0.006, pz(i));
      if (!instant) { g.position.y = 2.4; jobs.push(S.animate(0.4, (k) => { g.position.y = Y + (2.4 - Y) * (1 - k); }, ease.bounce)); }
    }
    S.dirty = true;
    return Promise.all(jobs);
  }
  // marks: { sel, targets: [pt], take: [pt], last: [pt], cursor, hint: [pt], mine }
  setMarks(m = {}) {
    for (const x of this.marks) { this.root.remove(x); x.material.dispose(); }
    this.marks = [];
    const add = (i, o) => {
      const me = new THREE.Mesh(this.markGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o.mat }));
      me.position.set(px(i), o.y || 0.012, pz(i)); me.scale.setScalar(o.s || 1); me.renderOrder = 2; this.root.add(me); this.marks.push(me);
    };
    for (const i of m.last || []) add(i, { mat: { map: this.ringTex, color: '#ffd23f', opacity: 0.9 }, s: 1.15, y: 0.011 });
    if (m.sel != null && m.sel >= 0) add(m.sel, { mat: { map: this.ringTex, color: '#3fc8ff', opacity: 1 }, s: 1.25, y: 0.013 });
    for (const i of m.targets || []) add(i, { mat: { map: dotTex(), color: '#41e08a', opacity: 0.8 }, s: 0.38 });
    for (const i of m.take || []) add(i, { mat: { map: this.ringTex, color: '#ff4a3d', opacity: 1 }, s: 1.2, y: 0.014 });
    for (const i of m.hint || []) add(i, { mat: { map: this.ringTex, color: '#41e08a', opacity: 1 }, s: 1.2, y: 0.014 });
    if (m.cursor != null && m.cursor >= 0) add(m.cursor, { mat: { map: this.ringTex, color: '#ffe066', opacity: 0.95 }, s: 1.05, y: 0.015 });
    this.stage.dirty = true;
  }
  // flash the three men of a mill
  setWin(cells) { this.glow = cells && cells.length ? cells.slice() : null; this.t = 0; if (!this.glow) for (const g of this.men.values()) { g.userData.mesh.material.emissiveIntensity = 0; } this.stage.dirty = true; }
  update(dt) {
    if (!this.glow) return false;
    this.t += dt;
    for (const [i, g] of this.men) g.userData.mesh.material.emissiveIntensity = this.glow.includes(i) ? 0.25 + Math.sin(this.t * 6) * 0.2 : 0;
    return true;
  }
  view(dur = 0) {
    const S = this.stage, port = S.h > S.w * 1.05, pitch = this.flat ? Math.PI / 2 - 0.001 : port ? 1.15 : 0.95, pts = [];
    for (const x of [-4.6, 4.6]) for (const z of [-4.6, 4.6]) { pts.push(new THREE.Vector3(x, 0, z)); pts.push(new THREE.Vector3(x * 0.95, 0.9, z * 0.95)); }
    S.frame({ target: [0, 0, 0.2], yaw: 0, pitch, pts, margin: port ? 0.97 : 0.94 }, dur);
  }
  setFlat(f) { this.flat = f; this.view(0.6); }
  onResize() { this.view(0); }
  quads() {
    const S = this.stage, h = SC * 0.46;
    return Array.from({ length: 24 }, (_, i) => ({ id: String(i), pts: [[-h, -h], [h, -h], [h, h], [-h, h]].map(([a, b]) => S.project(px(i) + a, 0.15, pz(i) + b)) }));
  }
  afterRender() {
    const e = this.stage.camera.matrixWorld.elements, k = e.map((v) => v.toFixed(3)).join(',') + this.stage.w + 'x' + this.stage.h;
    if (k !== this.layoutKey) { this.layoutKey = k; this.onLayout?.(); }
  }
  dispose() {
    this.stage.views.splice(this.stage.views.indexOf(this), 1);
    this.geo.dispose(); for (const m of this.mats) m.dispose(); this.markGeo.dispose(); this.topTex.dispose();
    this.stage.scene.remove(this.root);
  }
}
