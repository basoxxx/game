// Torre Baso — stacking timing game simulation (pure logic, deterministic from the seed and the taps).
// A slab slides left and right above the tower; a tap drops it. Whatever hangs over the edge of the block
// below is cut off and falls, so the tower gets narrower; a near-perfect drop keeps the full width, and a
// streak of perfect drops makes the tower grow wider again. The game ends when the slab misses completely.
import { rng, clamp } from './rng.js';

export const HALF = 22, BASE_W = 15, MAX_W = 19, BLOCK_H = 2, SLIDE = 17; // world half-width, widths, slab height, slide amplitude
export const PERFECT = 0.45; // |offset| below this snaps the slab on the tower

export class TorreSim {
  constructor(o = {}) {
    this.o = { seed: 1, speedMul: 1, widthMul: 1, scoreMul: 1, perfectMul: 1, coinMul: 1, god: false, ...o };
    this.r = rng(this.o.seed);
    this.time = 0; this.score = 0; this.over = false; this.result = null; this.events = []; this.auto = false; this.n = 0;
    this.streak = 0; this.bestStreak = 0; this.perfects = 0; this.cut = 0; this.stars = 0; this.nextStar = 4 + this.r.int(0, 3);
    const w0 = BASE_W * this.o.widthMul;
    this.blocks = [{ x: 0, w: w0, hue: this.r.int(0, 5), perfect: false }]; // blocks[0] is the foundation
    this.maxW = Math.max(w0, MAX_W * Math.min(1, this.o.widthMul + 0.15));
    this.dir = this.r() < 0.5 ? 1 : -1; this.pending = false; this.ready = true; this.hueBase = this.blocks[0].hue;
    this.spawn();
  }
  ev(k, extra) { this.events.push({ k, ...extra }); }
  get height() { return this.blocks.length - 1; }
  get top() { return this.blocks[this.blocks.length - 1]; }
  get mult() { return 1 + Math.min(4, Math.floor(this.streak / 3)); }
  speed(n = this.n) { return (11 + Math.min(22, n * 0.42) + (n > 40 ? Math.min(6, (n - 40) * 0.1) : 0)) * this.o.speedMul; }
  // the sliding slab: enters from alternating sides
  spawn() {
    this.dir = -this.dir;
    const t = this.top;
    this.slab = { x: -this.dir * SLIDE, w: t.w, dir: this.dir, hue: (this.hueBase + this.n + 1) % 6 };
    // sometimes a star floats above the slab's path
    this.star = null;
    if (this.n + 1 >= this.nextStar) { this.star = { x: this.r.range(-SLIDE * 0.6, SLIDE * 0.6), got: false }; this.nextStar = this.n + 1 + this.r.int(4, 8); }
  }
  tap() { this.pending = true; }
  step(dt) {
    if (this.over) return;
    dt = Math.min(dt, 0.05);
    const k = Math.ceil(dt / (1 / 120)), d = dt / k;
    for (let i = 0; i < k && !this.over; i++) this.sub(d);
  }
  sub(dt) {
    this.time += dt;
    const s = this.slab;
    if (this.auto) this.autopilot();
    s.x += s.dir * this.speed() * dt;
    if (s.x > SLIDE) { s.x = SLIDE - (s.x - SLIDE); s.dir = -1; } else if (s.x < -SLIDE) { s.x = -SLIDE + (-SLIDE - s.x); s.dir = 1; }
    if (this.pending) { this.pending = false; this.drop(); }
  }
  // the pilot waits until the slab is almost over the tower, with a small human-like error that grows with the speed
  autopilot() {
    const s = this.slab, t = this.top, v = this.speed();
    if (!this.aimErr) this.aimErr = (this.r() - 0.5) * 2;
    const err = this.aimErr * Math.min(0.6, 0.1 + this.n * 0.004);
    const next = s.x + s.dir * v / 120;
    if ((s.x - t.x - err) * (next - t.x - err) <= 0 && Math.abs(s.x - t.x) < 2.5) { this.pending = true; this.aimErr = 0; }
  }
  drop() {
    const t = this.top, s = this.slab, dx = s.x - t.x, tol = PERFECT * this.o.perfectMul;
    const lo = Math.max(s.x - s.w / 2, t.x - t.w / 2), hi = Math.min(s.x + s.w / 2, t.x + t.w / 2), overlap = hi - lo;
    if (overlap <= 0.05 && !this.o.god) { // a complete miss: the slab falls past the tower
      this.ev('miss', { x: s.x, w: s.w, y: this.height + 1, hue: s.hue });
      this.finish(false); return;
    }
    this.n++;
    let nb;
    if (Math.abs(dx) <= tol || overlap <= 0.05) {
      this.streak++; this.perfects++; this.bestStreak = Math.max(this.bestStreak, this.streak);
      let w = t.w;
      if (this.streak >= 3 && w < this.maxW) w = Math.min(this.maxW, w + 0.9); // a hot streak widens the tower again
      nb = { x: t.x, w, hue: s.hue, perfect: true };
      this.blocks.push(nb);
      const pts = this.award((10 + 10 * Math.min(this.streak, 10)) * this.mult);
      this.ev('perfect', { x: t.x, w, y: this.height, hue: s.hue, streak: this.streak, mult: this.mult, pts, grown: w > t.w });
    } else {
      this.streak = 0;
      const w = hi - lo, cx = (lo + hi) / 2;
      nb = { x: cx, w, hue: s.hue, perfect: false };
      this.blocks.push(nb);
      const cutW = s.w - w, side = dx > 0 ? 1 : -1;
      this.cut += cutW;
      const pts = this.award(10);
      this.ev('land', { x: cx, w, y: this.height, hue: s.hue, pts });
      this.ev('cut', { x: side > 0 ? hi + cutW / 2 : lo - cutW / 2, w: cutW, y: this.height, hue: s.hue, side });
      if (w < 1.2 && !this.o.god) { this.finish(false); return; } // a sliver is no tower
    }
    if (this.star && !this.star.got && Math.abs(this.star.x - nb.x) < nb.w / 2 + 1.5) {
      this.star.got = true; this.stars++; const pts = this.award(40 * this.o.coinMul * this.mult); this.ev('star', { x: this.star.x, y: this.height, pts });
    }
    this.spawn();
  }
  award(p) { const q = Math.round(p * this.o.scoreMul); this.score += q; return q; }
  finish(win) {
    if (this.over) return;
    this.over = true;
    this.result = { game: 'torre', score: this.score, win: !!win || this.height >= 40, height: this.height, perfects: this.perfects, streak: this.bestStreak, stars: this.stars, time: Math.round(this.time) };
    this.ev('over', { y: this.height });
  }
}
