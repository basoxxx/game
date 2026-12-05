// Vola Baso — one-button flapper simulation (pure logic, deterministic from the seed and the taps).
// World: y 0..H (up), x = distance flown. Gates (a pair of neon pillars with a gap) come one after the other,
// some of them sway; stars and power-ups float along the way. Every gate is reachable from the previous one:
// the gap centre never moves further than the hero can climb / fall in the time between the two.
import { rng, clamp } from './rng.js';

export const H = 100, HERO_R = 3, GATE_W = 5.5, FLOOR = 0, LOOKAHEAD = 240;
export const POWERS = {
  scudo: { name: 'Scudo', color: '#36e0ff', dur: 0 },
  magnete: { name: 'Calamita', color: '#ff4fd8', dur: 9 },
  lento: { name: 'Tempo lento', color: '#7d8cff', dur: 6 },
  doppio: { name: 'Punti doppi', color: '#ffd23f', dur: 10 },
  piuma: { name: 'Piuma', color: '#3dffb0', dur: 7 },
};
const POWER_LIST = ['scudo', 'scudo', 'magnete', 'lento', 'doppio', 'piuma'];
const G = 175, FLAP = 56;

export class VolaSim {
  constructor(o = {}) {
    this.o = { seed: 1, startSpeed: 1, gapMul: 1, coinMul: 1, scoreMul: 1, god: false, ...o };
    this.r = rng(this.o.seed);
    this.H = H; this.time = 0; this.dist = 0; this.score = 0; this.over = false; this.result = null; this.events = []; this.auto = false;
    this.state = 'ready'; this.hero = { y: H / 2, vy: 0, inv: 0, shield: 0, wing: 0 };
    this.gates = []; this.stars = []; this.orbs = []; this.n = 0; this.nextX = 70; this.lastY = H / 2;
    this.gatesPassed = 0; this.streak = 0; this.bestStreak = 0; this.coins = 0; this.fx = {}; this.pending = false; this.powers = 0; this.perfects = 0;
    this.speedMul = 1;
    this.genTo(this.dist + LOOKAHEAD);
  }
  ev(k, x, y, extra) { this.events.push({ k, x, y, ...extra }); }
  get speed() { return (34 * this.o.startSpeed + Math.min(28, this.dist * 0.011)) * ((this.fx.lento || 0) > 0 ? 0.68 : 1); }
  get mult() { return 1 + Math.min(4, Math.floor(this.streak / 4)); }
  flap() { this.pending = true; }
  gap(n) { return Math.max(25, 39 - n * 0.4) * this.o.gapMul; }
  genTo(x) {
    while (this.nextX < x) {
      const n = this.n++, r = this.r, gap = this.gap(n), spacing = Math.max(42, 56 - n * 0.3), v = 34 * this.o.startSpeed + Math.min(28, this.nextX * 0.011);
      const dtG = spacing / v, up = clamp(0.5 * dtG * 34, 7, 26), down = 24;
      const sway = n >= 7 && r() < Math.min(0.5, 0.15 + n * 0.015) ? clamp(4 + n * 0.25, 4, 11) : 0;
      const lo = gap / 2 + 7 + sway, hi = H - gap / 2 - 7 - sway;
      const sw = ((this.lastSway || 0) + sway) * 0.7; // swaying gates eat into what the hero can do between two gates
      let y = n === 0 ? H / 2 : clamp(this.lastY + r.range(-Math.max(6, down - sw), Math.max(4, up - sw)), lo, hi);
      if (n > 0 && lo > hi) y = H / 2;
      const gate = { x: this.nextX, y, gap, sway, ph: r() * 6.28, sp: 1.1 + r() * 0.8, w: GATE_W, passed: false, n, hue: n % 6 };
      this.gates.push(gate);
      // stars along the way to the next gate (the next gate's height is not known yet: follow a straight line to a plausible one)
      if (n > 0) {
        const prev = this.gates[this.gates.length - 2], x0 = prev.x + 12, x1 = gate.x - 12;
        const star = r() < 0.9, pow = n >= 3 && r() < 0.13;
        for (let i = 0; i < 4; i++) {
          const f = (i + 0.5) / 4, sx = x0 + (x1 - x0) * f, sy = prev.y + (gate.y - prev.y) * f;
          if (pow && i === 1) this.orbs.push({ x: sx, y: sy, type: r.pick(POWER_LIST), r: 3.2, got: false });
          else if (star) this.stars.push({ x: sx, y: sy, got: false, r: 2.2 });
        }
      }
      this.lastY = y; this.lastSway = sway; this.nextX += spacing;
    }
  }
  gateY(g, t = this.time) { return g.sway ? g.y + Math.sin(t * g.sp + g.ph) * g.sway : g.y; }
  autopilot() {
    const h = this.hero; if (this.state === 'ready') { this.pending = true; return; }
    const g = this.gates.find((q) => q.x + q.w / 2 + HERO_R > this.dist); if (!g) return;
    const v = this.speed, t = Math.max(0, (g.x - this.dist) / v), i = this.gates.indexOf(g), pv = this.gates[i - 1];
    // stay on the line of the gate being crossed until it is behind, then go for the next one (aim a bit low: a flap lifts ~9 units)
    const cur = pv && this.dist < pv.x + pv.w / 2 + HERO_R * 0.85 ? pv : g, nx = this.gates[this.gates.indexOf(cur) + 1];
    let target = this.gateY(cur, cur === g ? this.time + t : this.time) - 2.5;
    // do not climb so high that the next gate (if it is lower) cannot be reached
    if (nx) target = Math.max(this.gateY(cur) - cur.gap / 2 + 4.5, Math.min(target, this.gateY(nx, this.time + (nx.x - this.dist) / v) + nx.gap / 2 - 11));
    if (h.vy <= 2 && h.y < target - 1) this.pending = true;
  }
  step(dt) {
    if (this.over) return;
    dt = Math.min(dt, 0.05);
    const h = this.hero, steps = Math.ceil(dt / (1 / 120)), d = dt / steps;
    if (this.auto) this.autopilot();
    for (let i = 0; i < steps && !this.over; i++) this.sub(d);
    if (this.state === 'play') this.time += dt;
    this.pending = false;
    h.wing = Math.max(0, h.wing - dt * 6);
  }
  sub(dt) {
    const h = this.hero, f = this.fx;
    for (const k in f) if (f[k] > 0) f[k] -= dt;
    if (h.inv > 0) h.inv -= dt;
    if (this.state === 'ready') {
      h.y = H / 2; h.vy = 0; // hovering until the first tap
      if (this.pending) { this.state = 'play'; this.doFlap(); }
      return;
    }
    if (this.pending) { this.doFlap(); this.pending = false; }
    const lightG = f.piuma > 0 ? 0.55 : 1;
    h.vy -= G * lightG * dt; h.y += h.vy * dt;
    const v = this.speed * dt; this.dist += v;
    this.genTo(this.dist + LOOKAHEAD);
    // ceiling: a soft bump; floor: crash
    if (h.y > H - HERO_R) { h.y = H - HERO_R; if (h.vy > 0) h.vy = 0; }
    if (h.y < FLOOR + HERO_R) { if (!this.hurt('floor')) return; h.y = FLOOR + HERO_R; h.vy = FLAP * 0.9; }
    // gates
    for (const g of this.gates) {
      if (g.x - g.w / 2 - HERO_R > this.dist) break;
      const gy = this.gateY(g), lo = gy - g.gap / 2, hi = gy + g.gap / 2, dx = Math.abs(this.dist - g.x);
      if (dx < g.w / 2 + HERO_R * 0.8 && (h.y - HERO_R * 0.85 < lo || h.y + HERO_R * 0.85 > hi)) { if (!this.hurt('gate')) return; }
      if (!g.passed && this.dist > g.x + g.w / 2) {
        g.passed = true; this.gatesPassed++;
        const perfect = Math.abs(h.y - gy) < g.gap * 0.18;
        if (perfect) { this.streak++; this.perfects++; } else this.streak = 0;
        this.bestStreak = Math.max(this.bestStreak, this.streak);
        const pts = this.award((50 + (perfect ? 25 : 0)) * this.mult);
        this.ev('pass', g.x, gy, { perfect, mult: this.mult, pts, n: this.gatesPassed });
      }
    }
    // stars (the magnet pulls them in), power-ups
    for (const s of this.stars) {
      if (s.got) continue;
      const dx = s.x - this.dist, dy = s.y - h.y, dd = Math.hypot(dx, dy);
      if (f.magnete > 0 && dd < 26 && dd > 0.1) { const k = Math.min(1, 70 * dt / dd); s.x -= dx * k; s.y -= dy * k; }
      if (dd < HERO_R + s.r) { s.got = true; this.coins++; const pts = this.award(25 * this.o.coinMul * this.mult); this.ev('star', s.x, s.y, { pts }); }
    }
    for (const o of this.orbs) {
      if (o.got) continue;
      if (Math.hypot(o.x - this.dist, o.y - h.y) < HERO_R + o.r) { o.got = true; this.power(o.type, o.x, o.y); }
    }
    // forget what is behind
    if (this.gates.length > 6 && this.gates[1].x < this.dist - 90) this.gates.shift();
    while (this.stars.length && this.stars[0].x < this.dist - 90) this.stars.shift();
    while (this.orbs.length && this.orbs[0].x < this.dist - 90) this.orbs.shift();
  }
  award(p) { const q = Math.round(p * ((this.fx.doppio || 0) > 0 ? 2 : 1) * this.o.scoreMul); this.score += q; return q; }
  doFlap() { this.hero.vy = FLAP * (this.fx.piuma > 0 ? 0.82 : 1); this.hero.wing = 1; this.ev('flap', this.dist, this.hero.y); }
  power(type, x, y) {
    this.powers++;
    if (type === 'scudo') this.hero.shield = 1; else this.fx[type] = POWERS[type].dur;
    this.ev('power', x, y, { type });
  }
  // false when the hero dies; a shield, a god-mode pilot or the invulnerability after a shield hit survives
  hurt(what) {
    const h = this.hero;
    if (this.o.god || h.inv > 0) return true;
    if (h.shield) { h.shield = 0; h.inv = 1.4; this.streak = 0; this.ev('shield', this.dist, h.y); return true; }
    this.finish(false); return false;
  }
  finish(win) {
    if (this.over) return;
    this.over = true;
    this.result = { game: 'vola', score: this.score, win: !!win || this.gatesPassed >= 25, gates: this.gatesPassed, coins: this.coins, streak: this.bestStreak, perfects: this.perfects, powers: this.powers, dist: Math.round(this.dist), time: Math.round(this.time) };
    this.ev('crash', this.dist, this.hero.y);
  }
}
