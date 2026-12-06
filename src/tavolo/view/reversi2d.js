// Tavolo Baso — 2D Reversi (Bassa quality / no WebGL): same API as Reversi3D on a canvas.
const reduce = () => document.documentElement.classList.contains('reduce-motion');
export class Reversi2D {
  constructor(canvas, { theme, set }) {
    this.canvas = canvas; this.g = canvas.getContext('2d'); this.theme = theme; this.set = set;
    this.discs = new Map(); this.anims = []; this.marks = {}; this.w = 0; this.h = 0; this.dirty = true;
    this.stage = { dirty: false }; this.loop = this.loop.bind(this); this.last = performance.now(); this.raf = requestAnimationFrame(this.loop);
  }
  geo() { const s = Math.floor(Math.min(this.w, this.h) / 8.8); return { s, ox: Math.round((this.w - s * 8) / 2), oy: Math.round((this.h - s * 8) / 2) }; }
  resize() { const c = this.canvas, w = c.clientWidth || 1, h = c.clientHeight || 1, dpr = Math.min(2, devicePixelRatio || 1); if (w === this.w && h === this.h) return false; this.w = w; this.h = h; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); this.g.setTransform(dpr, 0, 0, dpr, 0, 0); this.dirty = true; return true; }
  animate(dur, fn, delay = 0) { if (reduce()) { dur = 0.08; delay = 0; } return new Promise((res) => { this.anims.push({ t: -delay, dur, fn, res }); this.dirty = true; }); }
  flush() { for (const a of this.anims.splice(0)) { a.fn(1); a.res(); } this.dirty = true; }
  setBoard(cells, { instant = false, from = -1 } = {}) {
    const jobs = [], fx = from >= 0 ? from & 7 : 3.5, fy = from >= 0 ? from >> 3 : 3.5;
    for (let i = 0; i < 64; i++) {
      const p = cells[i], d = this.discs.get(i);
      if (!p) { if (d) this.discs.delete(i); continue; }
      if (!d) {
        const q = { p, shown: p, drop: 0, flip: 0 }; this.discs.set(i, q);
        if (!instant) { q.drop = 1; jobs.push(this.animate(0.3, (k) => { q.drop = 1 - k; })); }
      } else if (d.p !== p) {
        d.p = p;
        if (instant) { d.shown = p; d.flip = 0; continue; }
        const delay = Math.hypot((i & 7) - fx, (i >> 3) - fy) * 0.07 + 0.15;
        jobs.push(this.animate(0.4, (k) => { d.flip = k; d.shown = k < 0.5 ? 3 - p : p; if (k >= 1) d.flip = 0; }, delay));
      }
    }
    this.dirty = true; return Promise.all(jobs);
  }
  setMarks(m = {}) { this.marks = m; this.dirty = true; }
  setWin() {}
  view() {} setFlat() {}
  quads() { const { s, ox, oy } = this.geo(), out = []; for (let i = 0; i < 64; i++) { const x = ox + (i & 7) * s, y = oy + (i >> 3) * s; out.push({ id: `${i & 7},${i >> 3}`, pts: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] }); } return out; }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    if (this.resize()) this.onLayout?.();
    if (this.anims.length) { this.dirty = true; for (const a of this.anims.slice()) { a.t += dt; if (a.t < 0) continue; const k = Math.min(1, a.t / a.dur); a.fn(k); if (k >= 1) { this.anims.splice(this.anims.indexOf(a), 1); a.res(); } } }
    if (!this.dirty) return; this.dirty = false; this.draw();
  }
  disc(x, y, r, col, sx = 1, lift = 0) {
    const g = this.g; g.save(); g.translate(x, y - lift);
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(2, lift + 3, r * Math.max(0.05, sx), r, 0, 0, Math.PI * 2); g.fill();
    g.scale(Math.max(0.04, sx), 1);
    const gr = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(0.45, col); gr.addColorStop(1, col);
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = Math.max(1, r * 0.07); g.beginPath(); g.arc(0, 0, r * 0.7, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  draw() {
    const g = this.g, { s, ox, oy } = this.geo(), th = this.theme, m = this.marks;
    g.fillStyle = th.table; g.fillRect(0, 0, this.w, this.h);
    g.fillStyle = th.frame; g.fillRect(ox - s * 0.3, oy - s * 0.3, s * 8.6, s * 8.6);
    g.fillStyle = '#1e6b3d'; g.fillRect(ox, oy, s * 8, s * 8);
    g.strokeStyle = 'rgba(0,20,8,.7)'; g.lineWidth = 1.5;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(ox + i * s, oy); g.lineTo(ox + i * s, oy + 8 * s); g.moveTo(ox, oy + i * s); g.lineTo(ox + 8 * s, oy + i * s); g.stroke(); }
    const ring = (i, col, k = 0.42) => { g.strokeStyle = col; g.lineWidth = Math.max(2, s * 0.07); g.strokeRect(ox + (i & 7) * s + s * (0.5 - k), oy + (i >> 3) * s + s * (0.5 - k), s * 2 * k, s * 2 * k); };
    if (m.last != null && m.last >= 0) ring(m.last, '#ffd23f');
    for (const i of m.moves || []) { g.globalAlpha = 0.6; g.fillStyle = '#e8ffe0'; g.beginPath(); g.arc(ox + (i & 7) * s + s / 2, oy + (i >> 3) * s + s / 2, s * 0.14, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
    for (const [i, d] of this.discs) {
      const x = ox + (i & 7) * s + s / 2, y = oy + (i >> 3) * s + s / 2;
      const sx = d.flip ? Math.abs(Math.cos(d.flip * Math.PI)) : 1, lift = d.flip ? Math.sin(d.flip * Math.PI) * s * 0.3 : d.drop * s * 1.2;
      this.disc(x, y, s * 0.42, this.set.discs[d.shown - 1], sx, lift);
    }
    if (m.hint != null && m.hint >= 0) ring(m.hint, '#41e08a', 0.4);
    if (m.cursor != null && m.cursor >= 0) ring(m.cursor, '#ffe066', 0.5);
  }
  dispose() { cancelAnimationFrame(this.raf); }
}
