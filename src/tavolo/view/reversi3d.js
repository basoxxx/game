// Tavolo Baso — 3D Reversi: a wooden frame round an 8x8 green felt, two-faced discs (the discs of the chosen
// set, same turned rim as Quattro in fila) that drop on the felt and flip over with a little hop, a dot on
// every legal square, a ring on the last move and a cursor for the keyboard / controller.
import { THREE, ease, materialTexture, radialTexture, ringTexture, discGeometry } from './kit3d.js';

export const wx = (x) => x - 3.5, wz = (y) => y - 3.5;
const sqX = (i) => i & 7, sqY = (i) => i >> 3;
let DOT = null;
const dotTex = () => DOT || (DOT = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill(); return new THREE.CanvasTexture(c); })());
function feltTexture(base, size = 1024) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), s = size / 8;
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  const im = g.getImageData(0, 0, size, size), d = im.data; let r = 12345;
  for (let i = 0; i < d.length; i += 4) { r = (r * 16807) % 2147483647; const n = ((r / 2147483647) - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
  g.strokeStyle = 'rgba(0,20,8,.7)'; g.lineWidth = Math.max(2, size / 300);
  for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, size); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(size, i * s); g.stroke(); }
  g.fillStyle = 'rgba(0,20,8,.75)';
  for (const [a, b] of [[2, 2], [6, 2], [2, 6], [6, 6]]) { g.beginPath(); g.arc(a * s, b * s, s * 0.06, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export class Reversi3D {
  constructor(stage, { theme, set, flat = false }) {
    this.stage = stage; this.theme = theme; this.set = set; this.flat = flat;
    this.root = new THREE.Group(); stage.scene.add(this.root);
    this.discs = new Map(); this.marks = []; this.layoutKey = '';
    this.markGeo = new THREE.PlaneGeometry(1, 1); this.markGeo.rotateX(-Math.PI / 2);
    this.build(); stage.views.push(this);
  }
  build() {
    const th = this.theme, S = this.stage, kind = th.mat === 'marble' ? 'marble' : 'wood';
    const fr = new THREE.MeshPhysicalMaterial({ map: materialTexture(th.frame, kind, 256, 4), roughness: kind === 'marble' ? 0.25 : 0.45, clearcoat: 0.45, clearcoatRoughness: 0.25 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(9.1, 0.34, 9.1), fr); base.position.y = -0.17; base.receiveShadow = true; base.castShadow = true; this.root.add(base);
    for (const [w, d, x, z] of [[9.1, 0.55, 0, -4.275], [9.1, 0.55, 0, 4.275], [0.55, 8, -4.275, 0], [0.55, 8, 4.275, 0]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), fr); b.position.set(x, 0.07, z); b.castShadow = true; b.receiveShadow = true; this.root.add(b);
    }
    this.feltTex = feltTexture('#1e6b3d', S.tier === 'low' ? 512 : 1024);
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ map: this.feltTex, roughness: 0.92 }));
    felt.rotation.x = -Math.PI / 2; felt.position.y = 0.003; felt.receiveShadow = true; this.root.add(felt);
    const seg = S.tier === 'high' ? 40 : 24;
    this.geo = discGeometry(seg); this.geo.scale(1.14, 0.42, 1.14);
    this.mats = this.set.discs.map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 }));
    this.shadowMat = new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,.55)'), transparent: true, depthWrite: false, opacity: 0.8 });
    this.ringTex = ringTexture('#ffffff');
  }
  makeDisc(p) {
    const g = new THREE.Group(), top = new THREE.Mesh(this.geo, this.mats[0]), bot = new THREE.Mesh(this.geo, this.mats[1]);
    top.position.y = 0.063; bot.position.y = -0.063; for (const m of [top, bot]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
    g.rotation.x = p === 1 ? 0 : Math.PI;
    const sh = new THREE.Mesh(this.markGeo, this.shadowMat); sh.scale.setScalar(1.05); sh.position.y = 0.006; sh.renderOrder = 1; this.root.add(sh); g.userData.shadow = sh;
    this.root.add(g); return g;
  }
  // cells: Int8Array(64) of 0 / 1 / 2. opts: { instant, from: placed square, flips: [squares] }
  setBoard(cells, { instant = false, from = -1, flips = [] } = {}) {
    const S = this.stage, jobs = [], fx = from >= 0 ? sqX(from) : 3.5, fy = from >= 0 ? sqY(from) : 3.5;
    for (let i = 0; i < 64; i++) {
      const p = cells[i], g = this.discs.get(i);
      if (!p) { if (g) { this.root.remove(g, g.userData.shadow); this.discs.delete(i); } continue; }
      const x = wx(sqX(i)), z = wz(sqY(i));
      if (!g) {
        const d = this.makeDisc(p); d.userData.p = p; d.position.set(x, 0.13, z); d.userData.shadow.position.set(x, 0.006, z); this.discs.set(i, d);
        if (!instant) { d.position.y = 2.2; jobs.push(S.animate(0.38, (k) => { d.position.y = 0.13 + (2.2 - 0.13) * (1 - k); }, ease.bounce)); }
        continue;
      }
      if (g.userData.p !== p) {
        g.userData.p = p;
        const target = Math.round(g.rotation.x / Math.PI) * Math.PI + Math.PI, r0 = g.rotation.x;
        if (instant) { g.rotation.x = target; continue; }
        const delay = (Math.hypot(sqX(i) - fx, sqY(i) - fy) * 0.07) + 0.18;
        jobs.push(new Promise((res) => setTimeout(res, delay * 1000)).then(() => S.animate(0.42, (k) => { g.rotation.x = r0 + (target - r0) * k; g.position.y = 0.13 + Math.sin(k * Math.PI) * 0.7; }, ease.io)).then(() => { g.rotation.x = target; g.position.y = 0.13; }));
      }
    }
    void flips;
    S.dirty = true;
    return Promise.all(jobs);
  }
  // marks: { moves: [sq], last: sq, hint: sq, cursor: sq, mine: 1|2 (colour of the dots) }
  setMarks(m = {}) {
    for (const x of this.marks) { this.root.remove(x); x.material.dispose(); }
    this.marks = [];
    const add = (i, o) => {
      const me = new THREE.Mesh(this.markGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o.mat }));
      me.position.set(wx(sqX(i)), o.y || 0.012, wz(sqY(i))); me.scale.setScalar(o.s || 1); me.renderOrder = 2; this.root.add(me); this.marks.push(me);
    };
    if (m.last != null && m.last >= 0) add(m.last, { mat: { map: this.ringTex, color: '#ffd23f', opacity: 0.95 }, s: 0.92, y: 0.011 });
    for (const i of m.moves || []) add(i, { mat: { map: dotTex(), color: '#e8ffe0', opacity: 0.55 }, s: 0.28 });
    if (m.hint != null && m.hint >= 0) add(m.hint, { mat: { map: this.ringTex, color: '#41e08a', opacity: 0.95 }, s: 0.8 });
    if (m.cursor != null && m.cursor >= 0) add(m.cursor, { mat: { map: this.ringTex, color: '#ffe066', opacity: 0.95 }, s: 1, y: 0.014 });
    this.stage.dirty = true;
  }
  setWin() {}
  view(dur = 0) {
    const S = this.stage, port = S.h > S.w * 1.05, pitch = this.flat ? Math.PI / 2 - 0.001 : port ? 1.15 : 0.95, pts = [];
    for (const x of [-4.7, 4.7]) for (const z of [-4.7, 4.7]) { pts.push(new THREE.Vector3(x, 0, z)); pts.push(new THREE.Vector3(x * 0.95, 0.9, z * 0.95)); }
    S.frame({ target: [0, 0, 0.2], yaw: 0, pitch, pts, margin: port ? 0.97 : 0.94 }, dur);
  }
  setFlat(f) { this.flat = f; this.view(0.6); }
  onResize() { this.view(0); }
  quads() {
    const S = this.stage, out = [];
    for (let i = 0; i < 64; i++) {
      const x = wx(sqX(i)), z = wz(sqY(i));
      out.push({ id: `${sqX(i)},${sqY(i)}`, pts: [[x - 0.5, z - 0.5], [x + 0.5, z - 0.5], [x + 0.5, z + 0.5], [x - 0.5, z + 0.5]].map(([a, b]) => S.project(a, 0.05, b)) });
    }
    return out;
  }
  afterRender() {
    const e = this.stage.camera.matrixWorld.elements, k = e.map((v) => v.toFixed(3)).join(',') + this.stage.w + 'x' + this.stage.h;
    if (k !== this.layoutKey) { this.layoutKey = k; this.onLayout?.(); }
  }
  dispose() {
    this.stage.views.splice(this.stage.views.indexOf(this), 1);
    this.geo.dispose(); for (const m of this.mats) m.dispose(); this.markGeo.dispose(); this.feltTex.dispose();
    this.stage.scene.remove(this.root);
  }
}
