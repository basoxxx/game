// Festa Baso — three later minigames: Pioggia di botti (dodge the falling Botti of Raffica), Rigori (a
// penalty duel in the spirit of Calcetto Baso: everybody keeps goal in turn) and Assalto dei guasti
// (survive Raffica's broken machines in a round arena, auto-fire). Pure simulations, see base.js.
import { Base } from './base.js';
import { clamp, aimAt } from '../util.js';

const TAU = Math.PI * 2;

// ─────────────────────────────── Pioggia di botti: bombs drop on the square, a red ring marks the blast.
// Three lives each; the last one standing (or whoever has more lives at the bell) wins.
export class Bombe extends Base {
  constructor(o) {
    super(o, 40);
    this.W = 12; this.H = 8; this.unit = 'vite';
    const sx = [-1, 1, -1, 1], sy = [-1, 1, 1, -1];
    this.p = Array.from({ length: this.n }, (_, i) => ({ x: sx[i] * 7, y: sy[i] * 4.5, vx: 0, vy: 0, lives: 3, inv: 1, dash: 0, cd: 0, out: -1, hits: 0, aiT: 0, tx: 0, ty: 0 }));
    this.b = []; this.id = 0; this.spawnT = 1;
  }
  alive() { return this.p.filter((p) => p.out < 0); }
  bomb(x, y) {
    const k = Math.min(1, this.t / this.dur);
    this.b.push({ id: this.id++, x: clamp(x, -this.W + 1, this.W - 1), y: clamp(y, -this.H + 1, this.H - 1), fuse: 1.7 - k * 0.6, f0: 1.7 - k * 0.6, R: 2.1 + k * 0.9 });
  }
  update(dt, inp) {
    const r = this.r, k = Math.min(1, this.t / this.dur);
    this.spawnT -= dt; this.lineT = (this.lineT ?? 5) - dt;
    if (this.spawnT <= 0) {
      this.spawnT = 0.55 - k * 0.33;
      const al = this.alive();
      // half of the bombs are aimed at somebody, the rest anywhere
      if (al.length && r() < 0.5) { const q = al[Math.floor(r() * al.length)]; this.bomb(q.x + q.vx * 0.4 + (r() - 0.5) * 2.5, q.y + q.vy * 0.4 + (r() - 0.5) * 2.5); }
      else this.bomb((r() * 2 - 1) * this.W, (r() * 2 - 1) * this.H);
      if (k > 0.4 && r() < 0.4) this.bomb((r() * 2 - 1) * this.W, (r() * 2 - 1) * this.H);
    }
    // every few seconds a whole row (or column) of Botti with one gap
    if (this.lineT <= 0) {
      this.lineT = 6 - k * 2.5;
      const col = r() < 0.5, L = col ? this.H : this.W, at = (r() * 2 - 1) * (col ? this.W : this.H) * 0.7, gap = (r() * 2 - 1) * L * 0.6;
      for (let u = -L + 1; u <= L - 1; u += 2.6) if (Math.abs(u - gap) > 2.2) (col ? this.bomb(at, u) : this.bomb(u, at));
    }
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i], I = inp[i];
      if (p.out >= 0) continue;
      p.inv = Math.max(0, p.inv - dt); p.cd = Math.max(0, p.cd - dt); p.dash = Math.max(0, p.dash - dt);
      if (I.ap && p.cd <= 0 && Math.hypot(I.x, I.y) > 0.2) { p.dash = 0.22; p.cd = 1.2; this.ev('dash', { i }); }
      const sp = p.dash > 0 ? 17 : 6.6;
      p.vx += (I.x * sp - p.vx) * Math.min(1, dt * (p.dash > 0 ? 30 : 12)); p.vy += (I.y * sp - p.vy) * Math.min(1, dt * (p.dash > 0 ? 30 : 12));
      p.x = clamp(p.x + p.vx * dt, -this.W + 0.5, this.W - 0.5); p.y = clamp(p.y + p.vy * dt, -this.H + 0.5, this.H - 0.5);
    }
    for (let j = this.b.length - 1; j >= 0; j--) {
      const b = this.b[j]; b.fuse -= dt;
      if (b.fuse > 0) continue;
      this.b.splice(j, 1); this.ev('boom', { x: b.x, y: b.y, R: b.R });
      for (let i = 0; i < this.n; i++) {
        const p = this.p[i]; if (p.out >= 0 || p.inv > 0) continue;
        const d = Math.hypot(p.x - b.x, p.y - b.y); if (d > b.R) continue;
        p.lives--; p.hits++; p.inv = 1.6;
        const a = d > 0.01 ? Math.atan2(p.y - b.y, p.x - b.x) : r() * TAU; p.vx = Math.cos(a) * 14; p.vy = Math.sin(a) * 14;
        this.ev('hit', { i, x: p.x, y: p.y });
        if (p.lives <= 0) { p.out = this.t; this.ev('out', { i, x: p.x, y: p.y }); }
      }
    }
    this.score = this.p.map((p) => Math.max(0, p.lives));
    if (this.n > 1 && this.alive().length <= 1 && this.t > 1) this.finish();
  }
  // danger of standing at (x, y) in `ahead` seconds
  danger(x, y, ahead, sk) {
    let d = 0;
    for (const b of this.b) {
      if (b.fuse > ahead + 0.9 * sk + 0.2) continue;
      const q = Math.hypot(x - b.x, y - b.y); if (q < b.R + 0.7) d += 3 + (b.R + 0.7 - q);
    }
    d += Math.max(0, Math.abs(x) - this.W + 1.5) + Math.max(0, Math.abs(y) - this.H + 1.5);
    return d;
  }
  ai(i, inp, dt) {
    const p = this.p[i], sk = this.skill[i]; if (p.out >= 0) return;
    p.aiT -= dt;
    if (p.aiT <= 0) {
      p.aiT = 0.12 + (1 - sk) * 0.3;
      let best = null, bs = 1e9;
      for (let k = 0; k < 13; k++) {
        const a = (k / 12) * TAU, L = k === 12 ? 0 : 1.6 + sk;
        const x = p.x + Math.cos(a) * L, y = p.y + Math.sin(a) * L;
        const s = this.danger(x, y, 0.5, sk) + Math.hypot(x, y) * 0.04 + this.ar() * (1 - sk) * 2;
        if (s < bs) { bs = s; best = [x, y]; }
      }
      if (this.ar() < (1 - sk) * 0.35) best = [p.x + (this.ar() - 0.5) * 4, p.y + (this.ar() - 0.5) * 4]; // a moment of panic
      p.tx = best[0]; p.ty = best[1]; p.wantDash = sk > 0.45 && this.danger(p.x, p.y, 0.35, sk) > 0 && this.ar() < sk;
    }
    aimAt(inp, p.x, p.y, p.tx, p.ty, 0.25);
    inp.a = inp.ap = !!p.wantDash && p.cd <= 0; if (inp.ap) p.wantDash = false;
  }
  hud(i) { const p = this.p[i]; return p.out >= 0 ? 'Eliminato' : `${'♥'.repeat(p.lives)}${p.cd > 0 ? '' : ' · scatto'}`; }
  tie() { return this.p.map((p) => (p.out >= 0 ? p.out : 1000) - p.hits * 0.01); }
}

// ─────────────────────────────── Rigori: each round one player keeps goal, the others shoot at once.
// Shooters steer their aim along the goal and shoot with A (or the clock shoots for them); the keeper
// slides with the stick and dives with A. Goal = 1 point to the shooter, save = 1 point to the keeper.
export class Rigori extends Base {
  constructor(o) {
    super(o, 0);
    this.GW = 4; this.GY = -8; this.SY = 4; this.unit = 'punti';
    this.rounds = this.n === 4 ? 4 : 6; this.round = 0;
    this.goals = new Array(this.n).fill(0); this.saves = new Array(this.n).fill(0);
    this.keeper = { x: 0, vx: 0, dive: 0, dd: 0, cd: 0 };
    this.newRound();
  }
  get kp() { return this.round % this.n; }
  shooters() { return Array.from({ length: this.n }, (_, i) => i).filter((i) => i !== this.kp); }
  newRound() {
    this.ph = 'aim'; this.pt = 0;
    const sh = this.shooters();
    this.s = Array.from({ length: this.n }, (_, i) => {
      const k = sh.indexOf(i);
      return { aim: (this.r() * 2 - 1) * 2.5, shot: false, ball: null, at: (k - (sh.length - 1) / 2) * 2.4, res: null, aiT: 0.6 + this.ar() * 1.6, tgt: (this.ar() < 0.5 ? -1 : 1) * (2 + this.ar() * 1.6) };
    });
    Object.assign(this.keeper, { x: 0, vx: 0, dive: 0, dd: 0, cd: 0, seen: 0 });
    this.ev('round', { k: this.kp });
  }
  shoot(i) {
    const s = this.s[i]; if (s.shot) return;
    s.shot = true; const x0 = s.at, y0 = this.SY - 0.6;
    s.ball = { x: x0, y: y0, x0, y0, tx: s.aim, t: 0, T: 0.5, done: false };
    this.ev('shot', { i });
  }
  update(dt, inp) {
    this.pt += dt;
    const kp = this.kp, K = this.keeper, sh = this.shooters();
    if (this.ph === 'show') { if (this.pt > 1.1) { this.round++; if (this.round >= this.rounds) this.finish(); else this.newRound(); } return; }
    // shooters
    for (const i of sh) {
      const s = this.s[i], I = inp[i];
      if (!s.shot) {
        s.aim = clamp(s.aim + I.x * 7 * dt, -this.GW - 0.8, this.GW + 0.8);
        if ((I.ap && this.pt > 0.35) || this.pt > 3.2) this.shoot(i);
      }
      const b = s.ball;
      if (b && !b.done) {
        b.t += dt; const u = Math.min(1, b.t / b.T);
        b.x = b.x0 + (b.tx - b.x0) * u; b.y = b.y0 + (this.GY - b.y0) * u;
        if (u >= 1) {
          b.done = true;
          const wide = Math.abs(b.tx) > this.GW - 0.15, reach = K.dive > 0 ? 1.55 : 1.05;
          if (wide) { s.res = 'wide'; this.ev('wide', { i, x: b.x }); }
          else if (Math.abs(K.x - b.x) < reach) { s.res = 'save'; this.score[kp]++; this.saves[kp]++; this.ev('save', { i, k: kp, x: b.x }); }
          else { s.res = 'goal'; this.score[i]++; this.goals[i]++; this.ev('goal', { i, x: b.x }); }
        }
      }
    }
    // keeper
    {
      const I = inp[kp];
      K.cd = Math.max(0, K.cd - dt);
      if (K.dive > 0) { K.dive -= dt; K.x += K.dd * 15 * dt; }
      else {
        K.vx += (I.x * 7 - K.vx) * Math.min(1, dt * 14); K.x += K.vx * dt;
        if (I.ap && K.cd <= 0) {
          let d = Math.sign(I.x);
          if (!d) { const nb = this.s.filter((s) => s.ball && !s.ball.done).sort((a, b) => (a.ball.T - a.ball.t) - (b.ball.T - b.ball.t))[0]; d = nb ? Math.sign(nb.ball.tx - K.x) || 1 : 0; }
          if (d) { K.dive = 0.26; K.dd = d; K.cd = 0.7; this.ev('dive', { i: kp }); }
        }
      }
      K.x = clamp(K.x, -this.GW + 0.3, this.GW - 0.3);
    }
    if (sh.every((i) => this.s[i].ball?.done)) { this.ph = 'show'; this.pt = 0; }
  }
  ai(i, inp, dt) {
    const sk = this.skill[i];
    if (this.ph !== 'aim') return;
    if (i === this.kp) {
      const K = this.keeper;
      // reaction: the keeper "sees" a shot only after a delay that shrinks with skill
      const live = this.s.filter((s) => s.ball && !s.ball.done && s.ball.t > 0.24 - sk * 0.16).sort((a, b) => (a.ball.T - a.ball.t) - (b.ball.T - b.ball.t));
      const tx = live.length ? live[0].ball.tx + (this.ar() - 0.5) * (1 - sk) * 1.2 : (this.shooters().reduce((a, j) => a + (this.s[j].shot ? 0 : this.s[j].aim), 0) / this.shooters().length) * 0.35 * sk;
      const d = tx - K.x;
      inp.x = clamp(d * 2.5, -1, 1);
      if (live.length && Math.abs(d) > 1.1 && Math.abs(d) < 3.2 && K.cd <= 0 && this.ar() < 0.15 + sk * 0.6) { inp.x = Math.sign(d); inp.a = inp.ap = true; }
      return;
    }
    const s = this.s[i]; if (s.shot) return;
    const err = (1 - sk) * 1.4;
    const want = clamp(s.tgt, -this.GW + 0.35 + err * 0.3, this.GW - 0.35 - err * 0.3);
    const d = want - s.aim; inp.x = Math.abs(d) > 0.15 ? clamp(d * 2, -1, 1) : 0;
    s.aiT -= dt;
    if (s.aiT <= 0 && Math.abs(d) < 0.4) { s.aim += (this.ar() - 0.5) * err; inp.a = inp.ap = true; }
  }
  hud(i) {
    const role = this.ph === 'aim' ? (i === this.kp ? 'Portiere' : this.s[i].shot ? 'Tirato' : 'Tira!') : (i === this.kp ? 'Portiere' : { goal: 'Gol!', save: 'Parata', wide: 'Fuori' }[this.s[i].res] || '');
    return `${this.score[i]} · ${role}`;
  }
  tie() { return this.goals.map((g, i) => g * 10 + this.saves[i]); }
}

// ─────────────────────────────── Assalto dei guasti: Raffica's broken machines pour into the arena.
// Everybody fires on their own at the nearest machine; A = shock wave (every 4 s). Being hit costs points.
export const AS_KINDS = [
  { id: 'rotella', hp: 1, sp: 3.9, r: 0.6, pts: 1 },
  { id: 'botto', hp: 2, sp: 2.5, r: 0.75, pts: 2 },
  { id: 'ariete', hp: 5, sp: 4.8, r: 0.9, pts: 3 },
];
export class Assalto extends Base {
  constructor(o) {
    super(o, 40);
    this.RA = 15; this.unit = 'punti';
    this.p = Array.from({ length: this.n }, (_, i) => { const a = (i / this.n) * TAU + 0.6; return { x: Math.cos(a) * 3.5, y: Math.sin(a) * 3.5, fire: 0, cd: 1, stun: 0, inv: 1, kills: 0, hits: 0, aim: 0 }; });
    this.e = []; this.sh = []; this.id = 0; this.spawnT = 0.5;
  }
  spawn() {
    const r = this.r, k = Math.min(1, this.t / this.dur);
    const roll = r(), kind = roll < 0.6 - k * 0.25 ? 0 : roll < 0.88 - k * 0.1 ? 1 : 2;
    const a0 = r() * TAU, K = AS_KINDS[kind], m = kind === 0 ? 3 : kind === 1 ? 2 : 1; // rotelle come in packs
    for (let q = 0; q < m; q++) { const a = a0 + (q - (m - 1) / 2) * 0.12; this.e.push({ id: this.id++, k: kind, x: Math.cos(a) * (this.RA + 1), y: Math.sin(a) * (this.RA + 1), hp: K.hp, h: a + Math.PI, flash: 0 }); }
  }
  update(dt, inp) {
    const k = Math.min(1, this.t / this.dur);
    this.spawnT -= dt;
    while (this.spawnT <= 0) { this.spawnT += (0.85 - k * 0.4) * (4 / (this.n + 2)); if (this.e.length < 70) this.spawn(); }
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i], I = inp[i];
      p.stun = Math.max(0, p.stun - dt); p.inv = Math.max(0, p.inv - dt); p.cd = Math.max(0, p.cd - dt); p.fire -= dt;
      const sp = p.stun > 0 ? 2.5 : 7.5;
      p.x += I.x * sp * dt; p.y += I.y * sp * dt;
      const d = Math.hypot(p.x, p.y); if (d > this.RA - 0.6) { p.x *= (this.RA - 0.6) / d; p.y *= (this.RA - 0.6) / d; }
      if (p.stun > 0) continue;
      if (I.ap && p.cd <= 0) {
        p.cd = 4; this.ev('wave', { i, x: p.x, y: p.y });
        for (const e of this.e) if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) < 4.2) this.kill(e, i);
      }
      if (p.fire <= 0) {
        let best = null, bd = 8.5;
        for (const e of this.e) { if (e.dead) continue; const q = Math.hypot(e.x - p.x, e.y - p.y); if (q < bd) { bd = q; best = e; } }
        if (best) { p.fire = 0.36; p.aim = Math.atan2(best.y - p.y, best.x - p.x); this.sh.push({ i, x: p.x, y: p.y, vx: Math.cos(p.aim) * 26, vy: Math.sin(p.aim) * 26, life: 0.45 }); }
      }
    }
    for (let j = this.sh.length - 1; j >= 0; j--) {
      const s = this.sh[j]; s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
      let hit = false;
      for (const e of this.e) { if (e.dead) continue; const R = AS_KINDS[e.k].r + 0.25; if (Math.abs(e.x - s.x) < R && Math.hypot(e.x - s.x, e.y - s.y) < R) { e.hp--; e.flash = 0.1; if (e.hp <= 0) this.kill(e, s.i); hit = true; break; } }
      if (hit || s.life <= 0) this.sh.splice(j, 1);
    }
    for (const e of this.e) {
      if (e.dead) continue;
      const K = AS_KINDS[e.k]; e.flash = Math.max(0, e.flash - dt);
      let t = null, td = 1e9;
      for (const p of this.p) { const q = Math.hypot(p.x - e.x, p.y - e.y) + (p.inv > 0 ? 6 : 0); if (q < td) { td = q; t = p; } }
      const want = Math.atan2(t.y - e.y, t.x - e.x); let dh = want - e.h; while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
      e.h += clamp(dh, -3 * dt, 3 * dt);
      e.x += Math.cos(e.h) * K.sp * dt; e.y += Math.sin(e.h) * K.sp * dt;
      for (let i = 0; i < this.n; i++) {
        const p = this.p[i]; if (p.inv > 0) continue;
        if (Math.hypot(p.x - e.x, p.y - e.y) < K.r + 0.5) {
          p.stun = 1.1; p.inv = 2.2; p.hits++; this.score[i] = Math.max(0, this.score[i] - 3);
          e.dead = true; this.ev('hit', { i, x: p.x, y: p.y, k: e.k });
          break;
        }
      }
    }
    if (this.e.some((e) => e.dead)) this.e = this.e.filter((e) => !e.dead);
  }
  kill(e, i) {
    if (e.dead) return; e.dead = true;
    const K = AS_KINDS[e.k]; this.score[i] += K.pts; this.p[i].kills++;
    this.ev('kill', { i, x: e.x, y: e.y, k: e.k });
  }
  ai(i, inp) {
    const p = this.p[i], sk = this.skill[i];
    // run from the close machines, drift back towards the middle, stay within firing range of something
    let fx = -p.x * 0.04, fy = -p.y * 0.04, near = 0;
    for (const e of this.e) {
      if (e.dead) continue; const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
      if (d < 4.2) near++;
      if (d < 6.5) { const w = (6.5 - d) / (d * d + 0.5) * (0.6 + sk); fx += dx * w; fy += dy * w; }
    }
    for (let j = 0; j < this.n; j++) if (j !== i) { const q = this.p[j], dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy); if (d < 2.5) { fx += dx * 0.15; fy += dy * 0.15; } }
    fx += Math.sin(this.t * 0.7 + i * 2) * 0.12; fy += Math.cos(this.t * 0.6 + i) * 0.12;
    const m = Math.hypot(fx, fy); if (m > 0.05) { inp.x = fx / Math.max(m, 0.4); inp.y = fy / Math.max(m, 0.4); const q = Math.hypot(inp.x, inp.y); if (q > 1) { inp.x /= q; inp.y /= q; } }
    if (near >= 3 - Math.round(sk) && p.cd <= 0 && this.ar() < 0.2 + sk * 0.5) inp.a = inp.ap = true;
  }
  hud(i) { const p = this.p[i]; return `${this.score[i]} · ${p.stun > 0 ? 'stordito' : p.cd > 0 ? `onda ${Math.ceil(p.cd)}` : 'onda pronta'}`; }
  tie() { return this.p.map((p) => p.kills - p.hits * 0.5); }
}
