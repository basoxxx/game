// Tavolo Baso — 2D Mulino (Bassa quality / no WebGL): same API as Mulino3D on a canvas.
import { coord } from '../mulino/core.js';
import { MILL_LINES } from './mulino3d.js';

const reduce = () => document.documentElement.classList.contains('reduce-motion');
export class Mulino2D {
  constructor(canvas, { theme, set }) {
    this.canvas = canvas; this.g = canvas.getContext('2d'); this.theme = theme; this.set = set;
    this.men = new Map(); this.anims = []; this.marks = {}; this.glow = null; this.t = 0; this.w = 0; this.h = 0; this.dirty = true;
    this.stage = { dirty: false }; this.loop = this.loop.bind(this); this.last = performance.now(); this.raf = requestAnimationFrame(this.loop);
  }
  geo() { const s = Math.floor(Math.min(this.w, this.h) / 7.8); return { s, cx: this.w / 2, cy: this.h / 2 }; }
  pos(i) { const { s, cx, cy } = this.geo(), [x, y] = coord(i); return [cx + (x - 3) * s, cy + (y - 3) * s]; }
  resize() { const c = this.canvas, w = c.clientWidth || 1, h = c.clientHeight || 1, dpr = Math.min(2, devicePixelRatio || 1); if (w === this.w && h === this.h) return false; this.w = w; this.h = h; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); this.g.setTransform(dpr, 0, 0, dpr, 0, 0); this.dirty = true; return true; }
  animate(dur, fn, delay = 0) { if (reduce()) { dur = 0.08; delay = 0; } return new Promise((res) => { this.anims.push({ t: -delay, dur, fn, res }); this.dirty = true; }); }
  flush() { for (const a of this.anims.splice(0)) { a.fn(1); a.res(); } this.dirty = true; }
  setMen(pts, { instant = false, from = -1, to = -1 } = {}) {
    const jobs = [];
    if (from >= 0 && to >= 0 && this.men.has(from) && !this.men.has(to) && pts[to]) {
      const q = this.men.get(from); this.men.delete(from); this.men.set(to, q);
      if (!instant) { const fly = this.pos(from), tp = this.pos(to), dist = Math.hypot(tp[0] - fly[0], tp[1] - fly[1]); q.k = 0; q.from = fly; q.to = tp; jobs.push(this.animate(0.3 + Math.min(0.3, dist / 800), (k) => { q.k = k; if (k >= 1) q.from = null; })); }
    }
    for (const [i, q] of [...this.men]) {
      if (typeof i === 'string' || pts[i] === q.p) continue;
      this.men.delete(i);
      if (!instant) { const ghost = { ...q, gone: 0, i }; this.men.set('x' + i + Math.random(), ghost); jobs.push(this.animate(0.4, (k) => { ghost.gone = k; if (k >= 1) for (const [id, v] of this.men) if (v === ghost) this.men.delete(id); }, 0.3)); }
    }
    for (let i = 0; i < 24; i++) {
      const p = pts[i]; if (!p || this.men.has(i)) continue;
      const q = { p, drop: 0 }; this.men.set(i, q);
      if (!instant) { q.drop = 1; jobs.push(this.animate(0.3, (k) => { q.drop = 1 - k; })); }
    }
    this.dirty = true; return Promise.all(jobs);
  }
  setMarks(m = {}) { this.marks = m; this.dirty = true; }
  setWin(cells) { this.glow = cells && cells.length ? cells.slice() : null; this.t = 0; this.dirty = true; }
  view() {} setFlat() {}
  quads() { const { s } = this.geo(), h = s * 0.46; return Array.from({ length: 24 }, (_, i) => { const [x, y] = this.pos(i); return { id: String(i), pts: [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]] }; }); }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    if (this.resize()) this.onLayout?.();
    if (this.anims.length) { this.dirty = true; for (const a of this.anims.slice()) { a.t += dt; if (a.t < 0) continue; const k = Math.min(1, a.t / a.dur); a.fn(k); if (k >= 1) { this.anims.splice(this.anims.indexOf(a), 1); a.res(); } } }
    if (this.glow) { this.t += dt; this.dirty = true; }
    if (!this.dirty) return; this.dirty = false; this.draw();
  }
  man(x, y, r, col, a = 1, glow = 0) {
    const g = this.g; g.globalAlpha = a;
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x + 2, y + 3, r, r * 0.95, 0, 0, Math.PI * 2); g.fill();
    const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(0.45, col); gr.addColorStop(1, col);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * (1 + glow * 0.06), 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = Math.max(1, r * 0.07); g.beginPath(); g.arc(x, y, r * 0.7, 0, Math.PI * 2); g.stroke();
    if (glow) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); }
    g.globalAlpha = 1;
  }
  draw() {
    const g = this.g, { s, cx, cy } = this.geo(), th = this.theme, m = this.marks;
    g.fillStyle = th.table; g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = th.light; g.fillRect(cx - s * 3.9, cy - s * 3.9, s * 7.8, s * 7.8);
    g.strokeStyle = th.frame; g.lineWidth = s * 0.14; g.strokeRect(cx - s * 3.9, cy - s * 3.9, s * 7.8, s * 7.8);
    g.strokeStyle = th.frame; g.lineWidth = Math.max(2, s * 0.07); g.lineCap = 'round'; g.lineJoin = 'round';
    for (const l of MILL_LINES) { g.beginPath(); l.forEach((i, k) => { const [x, y] = this.pos(i); k ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
    g.fillStyle = th.frame; for (let i = 0; i < 24; i++) { const [x, y] = this.pos(i); g.beginPath(); g.arc(x, y, s * 0.09, 0, Math.PI * 2); g.fill(); }
    const ring = (i, col, k = 0.5) => { const [x, y] = this.pos(i); g.strokeStyle = col; g.lineWidth = Math.max(2, s * 0.07); g.beginPath(); g.arc(x, y, s * k, 0, Math.PI * 2); g.stroke(); };
    for (const i of m.last || []) ring(i, '#ffd23f');
    for (const i of m.targets || []) { const [x, y] = this.pos(i); g.fillStyle = 'rgba(65,224,138,.85)'; g.beginPath(); g.arc(x, y, s * 0.17, 0, Math.PI * 2); g.fill(); }
    for (const q of this.men.values()) {
      if (q.gone != null) { const [x, y] = this.pos(q.i); this.man(x, y - q.gone * s, s * 0.4 * (1 - q.gone * 0.8), this.set.discs[q.p - 1], 1 - q.gone); continue; }
    }
    for (const [i, q] of this.men) {
      if (q.gone != null) continue;
      let x, y;
      if (q.from) { x = q.from[0] + (q.to[0] - q.from[0]) * q.k; y = q.from[1] + (q.to[1] - q.from[1]) * q.k - Math.sin(q.k * Math.PI) * s * 0.3; } else { [x, y] = this.pos(i); y -= (q.drop || 0) * s * 1.4; }
      this.man(x, y, s * 0.4, this.set.discs[q.p - 1], 1, this.glow?.includes(i) ? 1 + Math.sin(this.t * 6) : 0);
    }
    if (m.sel != null && m.sel >= 0) ring(m.sel, '#3fc8ff', 0.55);
    for (const i of m.take || []) ring(i, '#ff4a3d', 0.55);
    for (const i of m.hint || []) ring(i, '#41e08a', 0.55);
    if (m.cursor != null && m.cursor >= 0) ring(m.cursor, '#ffe066', 0.5);
  }
  dispose() { cancelAnimationFrame(this.raf); }
}
