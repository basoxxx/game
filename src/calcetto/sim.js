// Calcetto Baso — the simulation. Pure JS, deterministic (fixed 60 Hz tick, seeded rng), no DOM / three.js.
// 2D circles on a small walled pitch: players, a ball with friction and wall bounces, no spin.
//   const sim = new Sim({ seed, seats: [{ team: 0 }, { team: 1 }], skill: [0.7, 0.7] });
//   sim.setInput(seat, { x, y, a, b });  // pitch space (+x = team 0 attacks right); a = pass / shoot, b = sprint / tackle
//   sim.step(dt);                         // advances in fixed ticks; events via sim.drainEvents()
//   sim.snapshot() / sim.restore(s);      // full state (online rollback / spectators); sim.log = input records
// Variants share the physics: 'calcio' (3 + keeper), 'dischetto' (air hockey, 1 or 2 strikers a side).
// RigoriSim (bottom of the file) reuses everything for penalty kicks.
export const TICK = 1 / 60;
export const VARIANTS = {
  calcio: {
    W: 60, H: 36, gh: 5.2, gd: 3.4, cr: 4.5, ballR: 0.75, ballM: 0.4, drag: 0.5, roll: 1.1, wallE: 0.72, postE: 0.6, maxBall: 40, pe: 0.5,
    pR: 1.3, pM: 1, gkR: 1.5, gkM: 1.7, speed: 9.2, sprint: 1.4, accel: 44, dribble: true, field: 3, gk: true, duration: 180, goldenMax: 90, scoreLimit: 0,
  },
  dischetto: {
    W: 46, H: 28, gh: 5.8, gd: 2.6, cr: 5, ballR: 1.0, ballM: 0.6, drag: 0.14, roll: 0, wallE: 0.97, postE: 0.9, maxBall: 46, pe: 0.92,
    pR: 2.0, pM: 3.2, gkR: 2, gkM: 3, speed: 12, sprint: 1.25, accel: 90, dribble: false, field: 1, gk: false, duration: 120, goldenMax: 60, scoreLimit: 7,
  },
};
VARIANTS.rigori = { ...VARIANTS.calcio, dribble: false, pe: 0.3, field: 1, duration: 0, gh: 6.2, gkR: 1.3 };
const CHARGE_T = 0.7, CTL_EXTRA = 0.85;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const hyp = Math.hypot;
function rnd(s) { s.v = (s.v + 0x6D2B79F5) | 0; let t = Math.imul(s.v ^ (s.v >>> 15), 1 | s.v); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const q2 = (v) => Math.round(v * 100) / 100;

const IDLE_T = 1.5; // seconds without any input before the AI plays for a controlled player (ball carrier at once, otherwise twice as long)
export class Sim {
  constructor(o = {}) {
    this.o = { variant: 'calcio', seed: 1, seats: [], skill: [0.7, 0.7], per: 1, duration: null, golden: true, ...o };
    this.cfg = { ...VARIANTS[this.o.variant] };
    if (this.o.duration) this.cfg.duration = this.o.duration;
    if (this.o.scoreLimit != null) this.cfg.scoreLimit = this.o.scoreLimit;
    this.rg = { v: this.o.seed | 0 };
    this.tick = 0; this.acc = 0; this.phase = 'ready'; this.t = 3.4; this.clock = this.cfg.duration; this.goldenT = 0; this.golden = false;
    this.score = [0, 0]; this.kickTeam = 0; this.result = null; this.overT = 0; this.goalInfo = null; this.pendingEnd = 0; this.lastCount = -1;
    this.events = []; this.log = []; this.stats = [{ shots: 0, passes: 0, tackles: 0, poss: 0 }, { shots: 0, passes: 0, tackles: 0, poss: 0 }];
    this.players = []; this.ball = { x: 0, y: 0, vx: 0, vy: 0, r: this.cfg.ballR, owner: -1, last: -1, lastTeam: -1 };
    this.seats = this.o.seats.map((s) => ({ team: s.team, ctrl: -1, lock: 0, idle: 0, pb: false }));
    this.seatIn = this.seats.map(() => ({ x: 0, y: 0, a: false, b: false }));
    this.build();
    this.reset(0, true);
  }
  rand() { return rnd(this.rg); }
  build() {
    const c = this.cfg, per = c.gk ? c.field : (this.o.per || 1);
    this.players = [];
    for (let team = 0; team < 2; team++) {
      if (c.gk) this.players.push(this.mk(team, 'gk', 0));
      for (let s = 0; s < per; s++) this.players.push(this.mk(team, 'f', s));
    }
    this.players.forEach((p, i) => { p.id = i; });
    this.indexTeams();
  }
  indexTeams() { this.fieldOf = [0, 1].map((t) => this.players.filter((p) => p.team === t && p.role === 'f')); }
  mk(team, role, slot) {
    const c = this.cfg, gk = role === 'gk';
    return {
      id: 0, team, role, slot, r: gk ? c.gkR : c.pR, m: gk ? c.gkM : c.pM, x: 0, y: 0, vx: 0, vy: 0, fx: team ? -1 : 1, fy: 0,
      stam: 1, exh: false, charge: 0, holdT: 0, kickCd: 0, tackleCd: 0, stun: 0, noCtl: 0, dash: 0, dx: 0, dy: 0, rec: 0, hit: false, ctrl: -1, pend: 0, pendC: 0,
      sprint: false, inp: { x: 0, y: 0, a: false, b: false }, pa: false, pb: false, ai: { t: 0, mode: 'idle', ax: 0, ay: 0, hold: 0, errY: null, react: null }, run: 0,
    };
  }
  dir(team) { return team === 0 ? 1 : -1; }
  skill(team) { return this.o.skill[team] ?? 0.7; }
  // kick-off / formation spots in pitch space
  spot(p, kick) {
    const c = this.cfg, d = this.dir(p.team), hx = c.W / 2;
    let u, y;
    if (!c.gk) { u = -hx * 0.42; y = (this.o.per || 1) > 1 ? (p.slot === 0 ? -5 : 5) : 0; }
    else if (p.role === 'gk') { u = -hx + 2.4; y = 0; }
    else if (p.slot === 0) { u = -hx * 0.46; y = 0; }
    else if (p.slot === 1) { u = kick ? -2.4 : -hx * 0.2; y = kick ? 0 : -9; }
    else { u = kick ? -hx * 0.18 : -hx * 0.2; y = kick ? 6.5 : 9; }
    return [u * d, y];
  }
  reset(kickTeam, first = false) {
    const b = this.ball; this.kickTeam = kickTeam;
    b.x = 0; b.y = 0; b.vx = 0; b.vy = 0; b.owner = -1; b.last = -1; b.lastTeam = -1;
    for (const p of this.players) {
      const [x, y] = this.spot(p, p.team === kickTeam);
      Object.assign(p, { x, y, vx: 0, vy: 0, fx: this.dir(p.team), fy: 0, charge: 0, holdT: 0, kickCd: 0, tackleCd: 0, stun: 0, noCtl: 0, dash: 0, rec: 0, pend: 0, pa: false, pb: false, sprint: false, run: 0, exh: false });
      p.inp = { x: 0, y: 0, a: false, b: false };
      p.ai = { t: 0, mode: 'idle', ax: 0, ay: 0, hold: 0, errY: null, react: null };
      if (first) p.stam = 1;
    }
    this.assignSeats();
    this.phase = 'ready'; this.t = first ? 3.4 : 1.7; this.lastCount = first ? -1 : 99; this.goalInfo = null; this.pendingEnd = 0;
  }
  assignSeats() {
    for (const p of this.players) p.ctrl = -1;
    const used = new Set();
    this.seats.forEach((s, i) => {
      const list = this.fieldOf[s.team].filter((p) => !used.has(p.id)).sort((a, b) => hyp(a.x - this.ball.x, a.y - this.ball.y) - hyp(b.x - this.ball.x, b.y - this.ball.y));
      const p = list[0]; if (!p) { s.ctrl = -1; return; }
      s.ctrl = p.id; s.lock = 0.3; p.ctrl = i; used.add(p.id);
    });
  }
  setInput(seat, inp) {
    const cur = this.seatIn[seat]; if (!cur) return;
    const x = q2(clamp(inp.x || 0, -1, 1)), y = q2(clamp(inp.y || 0, -1, 1)), a = !!inp.a, b = !!inp.b;
    if (cur.x !== x || cur.y !== y || cur.a !== a || cur.b !== b) {
      cur.x = x; cur.y = y; cur.a = a; cur.b = b;
      this.log.push([this.tick, seat, Math.round(x * 100), Math.round(y * 100), a ? 1 : 0, b ? 1 : 0]);
    }
  }
  emit(e) { this.events.push(e); if (this.events.length > 300) this.events.shift(); }
  drainEvents() { const e = this.events; this.events = []; return e; }

  step(dt) {
    this.acc += Math.min(dt, 0.1);
    let n = 0;
    while (this.acc >= TICK && n++ < 8) { this.acc -= TICK; this.tick1(); }
  }
  tick1() {
    this.tick++;
    const dt = TICK, c = this.cfg;
    if (this.phase === 'ready') {
      this.t -= dt;
      const n = Math.ceil(this.t - 0.4);
      if (this.tick > 2 && n !== this.lastCount && n >= 1 && n <= 3) { this.lastCount = n; this.emit({ k: 'count', n }); }
      for (const p of this.players) this.settle(p, dt);
      if (this.t <= 0) { this.phase = 'play'; this.emit({ k: 'whistle', type: 'start' }); }
      this.ballStep(dt);
      return;
    }
    if (this.phase === 'play') {
      if (this.clock > 0) { this.clock -= dt; if (this.clock <= 0) { this.clock = 0; this.timeUp(); } } else if (this.golden) { this.goldenT += dt; if (this.goldenT > c.goldenMax) this.finish(-1, 'draw'); }
    }
    if (this.phase === 'play') {
      this.autoSwitch(dt);
      this.control(dt);
      for (const p of this.players) this.stepPlayer(p, dt);
      this.contacts();
      this.ballStep(dt);
      if (this.ball.owner >= 0) this.stats[this.players[this.ball.owner].team].poss += dt;
      this.checkGoal();
    } else {
      for (const p of this.players) this.settle(p, dt);
      this.ballStep(dt);
      if (this.phase === 'goal') {
        this.t -= dt;
        if (this.t <= 0) {
          if (this.pendingEnd) this.finish(this.pendingEnd - 1, this.golden ? 'golden' : 'limit');
          else this.reset(1 - this.goalInfo.team);
        }
      } else if (this.phase === 'over') this.overT += dt;
    }
  }
  timeUp() {
    const [a, b] = this.score;
    if (a !== b) this.finish(a > b ? 0 : 1, 'time');
    else if (this.o.golden) { this.golden = true; this.goldenT = 0; this.emit({ k: 'golden' }); }
    else this.finish(-1, 'draw');
  }
  finish(winner, why) {
    this.phase = 'over'; this.overT = 0; this.pendingEnd = 0;
    this.result = { winner, why, score: this.score.slice(), golden: this.golden, draw: winner < 0 };
    this.emit({ k: 'whistle', type: 'end', winner });
  }
  settle(p, dt) {
    const f = Math.exp(-9 * dt);
    p.vx *= f; p.vy *= f; p.x += p.vx * dt; p.y += p.vy * dt;
    p.charge = 0; p.holdT = 0; p.dash = 0; p.pa = false; p.pb = false; p.sprint = false; p.run += hyp(p.vx, p.vy) * dt;
    this.wallPlayer(p);
  }

  // ───────── seats: the nearest player is switched to automatically
  autoSwitch(dt) {
    const b = this.ball;
    this.seats.forEach((s, i) => {
      s.lock = Math.max(0, s.lock - dt);
      let cur = this.players[s.ctrl];
      if (!cur) cur = null;
      const dist = (p) => hyp(p.x - b.x, p.y - b.y) - (b.owner === p.id ? 3 : 0);
      let best = cur, bd = cur ? dist(cur) : 1e9;
      for (const p of this.fieldOf[s.team]) {
        if (p === cur || (p.ctrl >= 0 && p.ctrl !== i)) continue;
        const d = dist(p);
        if (!cur || (d < bd - 1.6 && s.lock <= 0)) { best = p; bd = d; }
      }
      // manual switch (gk variants): a tap on B while the controlled player is not on the ball hands control to the
      // teammate closest to it, but only when that teammate is clearly better placed (so sprinting after the ball never swaps)
      const si = this.seatIn[i], tap = !!si.b && !s.pb; s.pb = !!si.b;
      if (tap && cur && this.cfg.gk && best === cur && b.owner !== cur.id) {
        let alt = null, ad = hyp(cur.x - b.x, cur.y - b.y) - 2.5;
        for (const p of this.fieldOf[s.team]) { if (p === cur || (p.ctrl >= 0 && p.ctrl !== i)) continue; const d = hyp(p.x - b.x, p.y - b.y); if (d < ad) { ad = d; alt = p; } }
        if (alt) { best = alt; s.lock = 0.9; alt.pb = true; }
      }
      if (best && best !== cur) { if (cur) cur.ctrl = -1; best.ctrl = i; s.ctrl = best.id; s.lock = Math.max(s.lock, 0.3); this.emit({ k: 'switch', seat: i, p: best.id }); }
    });
  }
  // ───────── controllers (humans read seatIn, the rest are AI)
  control(dt) {
    const c = this.cfg, ctx = this.ctx = this.context();
    for (const p of this.players) {
      if (p.ctrl >= 0) {
        const s = this.seatIn[p.ctrl], seat = this.seats[p.ctrl];
        seat.idle = (hyp(s.x, s.y) > 0.12 || s.a || s.b) ? 0 : (seat.idle || 0) + dt;
        // a human who lets go of everything while holding the ball for a moment gets the AI to play it for them
        if (c.gk && p.role === 'f' && seat.idle > (ctx.owner === p ? IDLE_T : IDLE_T * 2)) this.aiField(p, dt, ctx);
        else { p.inp.x = s.x; p.inp.y = s.y; p.inp.a = s.a; p.inp.b = s.b; }
      }
      else if (p.role === 'gk') this.aiKeeper(p, dt, ctx);
      else this.aiField(p, dt, ctx);
    }
  }
  context() {
    const b = this.ball, owner = b.owner >= 0 ? this.players[b.owner] : null, chaser = [null, null];
    for (let t = 0; t < 2; t++) {
      let bd = 1e9;
      for (const p of this.fieldOf[t]) {
        const d = hyp(p.x - b.x, p.y - b.y) + (p.stun > 0 ? 8 : 0) - (owner === p ? 6 : 0);
        if (d < bd) { bd = d; chaser[t] = p; }
      }
    }
    return { owner, chaser };
  }

  // ───────── players
  stepPlayer(p, dt) {
    const c = this.cfg, inp = p.inp;
    p.kickCd = Math.max(0, p.kickCd - dt); p.tackleCd = Math.max(0, p.tackleCd - dt); p.stun = Math.max(0, p.stun - dt); p.noCtl = Math.max(0, p.noCtl - dt); p.rec = Math.max(0, p.rec - dt);
    let mx = inp.x, my = inp.y; const mag = hyp(mx, my); if (mag > 1) { mx /= mag; my /= mag; }
    const moving = mag > 0.12;
    p.sprint = false;
    if (p.exh && p.stam > 0.3) p.exh = false;
    if (inp.b && moving && !p.exh && p.stam > 0 && p.stun <= 0) { p.sprint = true; p.stam = Math.max(0, p.stam - 0.42 * dt); if (p.stam <= 0) p.exh = true; }
    else p.stam = Math.min(1, p.stam + (moving ? 0.2 : 0.34) * dt);
    if (inp.a && p.stun <= 0) { p.holdT += dt; p.charge = Math.min(1, p.charge + dt / CHARGE_T); }
    else if (p.pa) { this.release(p); p.charge = 0; p.holdT = 0; }
    if (p.pend > 0) { p.pend -= dt; if (this.tryKick(p, p.pendC)) p.pend = 0; }
    if (inp.b && !p.pb && c.gk && p.role === 'f') this.tackle(p);
    p.pa = inp.a; p.pb = inp.b;
    if (moving) {
      const ta = Math.atan2(my, mx), ca = Math.atan2(p.fy, p.fx);
      let d = ta - ca; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const na = ca + clamp(d, -16 * dt, 16 * dt);
      p.fx = Math.cos(na); p.fy = Math.sin(na);
    }
    if (p.dash > 0) {
      p.dash -= dt; p.vx = p.dx; p.vy = p.dy;
      if (p.dash <= 0) { p.vx *= 0.45; p.vy *= 0.45; if (!p.hit && c.gk && p.role === 'f') p.rec = 0.38; }
    } else {
      let sp = c.speed * (p.sprint ? c.sprint : 1) * (p.stun > 0 ? 0.35 : 1) * (p.rec > 0 ? 0.55 : 1) * (p.charge > 0.05 && c.gk ? 0.88 : 1);
      if (p.role === 'gk') sp *= 1.1;
      if (p.ctrl < 0 && p.role === 'f') sp *= lerp(0.88, 1.03, this.skill(p.team));
      const tx = mx * sp, ty = my * sp, ax = tx - p.vx, ay = ty - p.vy, al = hyp(ax, ay), lim = c.accel * (moving ? 1 : 1.15) * dt;
      if (al > lim) { p.vx += (ax / al) * lim; p.vy += (ay / al) * lim; } else { p.vx = tx; p.vy = ty; }
    }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.run += hyp(p.vx, p.vy) * dt;
    this.wallPlayer(p);
  }
  aimOf(p) { const m = hyp(p.inp.x, p.inp.y); return m > 0.3 ? [p.inp.x / m, p.inp.y / m] : [p.fx, p.fy]; }
  release(p) {
    const c = this.cfg;
    if (!c.gk) { // air hockey: a charged smash
      if (p.charge < 0.12 || p.dash > 0) return;
      const [ax, ay] = this.aimOf(p), sp = 15 + 17 * p.charge;
      p.dash = 0.2; p.dx = ax * sp; p.dy = ay * sp; p.hit = false; this.emit({ k: 'smash', p: p.id, c: p.charge });
      return;
    }
    if (p.stun > 0) return;
    if (!this.tryKick(p, p.charge)) { p.pend = 0.22; p.pendC = p.charge; }
  }
  reach(p) { return p.r + this.ball.r + 1.15 + (p.role === 'gk' ? 0.5 : 0); }
  tryKick(p, cg) {
    const b = this.ball;
    if (hyp(b.x - p.x, b.y - p.y) > this.reach(p)) return false;
    this.kickBall(p, cg);
    return true;
  }
  kickBall(p, cg) {
    const c = this.cfg, b = this.ball, d = this.dir(p.team), hx = c.W / 2;
    const [ax, ay] = this.aimOf(p);
    let ang = Math.atan2(ay, ax), speed;
    // a person's quick tap right in front of the goal, facing it, is a shot (nobody means a soft pass there)
    const tapShot = cg < 0.3 && p.ctrl >= 0 && p.role === 'f' && this.facingGoal(p, ang), isPass = cg < 0.3 && p.role === 'f' && !tapShot;
    if (tapShot) cg = 0.42;
    if (p.role === 'gk') speed = 22 + 8 * cg;
    else if (isPass) {
      let best = null, bs = 1e9;
      for (const m of this.fieldOf[p.team]) {
        if (m === p) continue;
        const dx = m.x - b.x, dy = m.y - b.y, dist = hyp(dx, dy); if (dist < 3 || dist > 44) continue;
        let da = Math.atan2(dy, dx) - ang; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
        if (Math.abs(da) > 0.62) continue;
        const sc = Math.abs(da) * 1.6 + dist / 60;
        if (sc < bs) { bs = sc; best = m; }
      }
      if (best) {
        const dist = hyp(best.x - b.x, best.y - b.y); speed = clamp(12 + dist * 0.8, 15, 30);
        const lead = (dist / speed) * 0.55;
        ang = Math.atan2(best.y + best.vy * lead - b.y, best.x + best.vx * lead - b.x);
      } else speed = 16 + 7 * (cg / 0.3);
      this.stats[p.team].passes++;
    } else {
      speed = 19 + 17 * ((cg - 0.3) / 0.7);
      const gx = d * hx;
      if (Math.cos(ang) * d > 0.3) { // shot assist: lines that would end near the goal are pulled between the posts
        const yh = b.y + (gx - b.x) * Math.tan(ang), dd = Math.abs(gx - b.x);
        if (dd < 42 && Math.abs(yh) < c.gh + 3) { const yt = clamp(yh, -(c.gh - 1), c.gh - 1); ang = Math.atan2(yt - b.y, gx - b.x); }
      }
      if (cg > 0.8) ang += (this.rand() - 0.5) * (cg - 0.8) * 0.55;
      this.stats[p.team].shots++;
    }
    b.vx = Math.cos(ang) * speed; b.vy = Math.sin(ang) * speed; b.owner = -1; b.last = p.id; b.lastTeam = p.team;
    p.noCtl = 0.28; p.kickCd = 0.2; p.fx = Math.cos(ang); p.fy = Math.sin(ang);
    this.emit({ k: 'kick', p: p.id, team: p.team, s: speed, pass: isPass, x: b.x, y: b.y });
  }
  facingGoal(p, ang) {
    const b = this.ball, d = this.dir(p.team), dx = d * this.cfg.W / 2 - b.x;
    return Math.abs(dx) < 15 && Math.cos(ang) * d > 0.3 && Math.abs(b.y + dx * Math.tan(ang)) < this.cfg.gh + 1.5;
  }
  tackle(p) {
    if (p.tackleCd > 0 || p.stun > 0 || p.dash > 0) return;
    const b = this.ball, o = b.owner >= 0 ? this.players[b.owner] : null;
    const near = (o && o.team !== p.team && hyp(o.x - p.x, o.y - p.y) < 5) || (b.owner < 0 && hyp(b.x - p.x, b.y - p.y) < 4.2);
    if (!near) return;
    const tgt = o && o.team !== p.team ? o : b;
    let ax = tgt.x - p.x, ay = tgt.y - p.y; const m = hyp(ax, ay) || 1; ax /= m; ay /= m;
    if (p.ctrl >= 0 && hyp(p.inp.x, p.inp.y) > 0.3) { const [sx, sy] = this.aimOf(p); ax = ax * 0.4 + sx * 0.6; ay = ay * 0.4 + sy * 0.6; const mm = hyp(ax, ay) || 1; ax /= mm; ay /= mm; }
    p.dash = 0.27; p.dx = ax * 17; p.dy = ay * 17; p.tackleCd = 0.95; p.hit = false;
    this.emit({ k: 'dash', p: p.id });
  }

  // ───────── contacts: players vs players, players vs ball
  contacts() {
    const P = this.players, b = this.ball, c = this.cfg;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const p = P[i], q = P[j];
      let dx = q.x - p.x, dy = q.y - p.y; const d = hyp(dx, dy), md = p.r + q.r;
      if (d >= md || d < 1e-6) continue;
      dx /= d; dy /= d;
      const mp = p.m * (p.dash > 0 ? 1.7 : 1), mq = q.m * (q.dash > 0 ? 1.7 : 1), sum = mp + mq, ov = md - d;
      p.x -= dx * ov * (mq / sum); p.y -= dy * ov * (mq / sum); q.x += dx * ov * (mp / sum); q.y += dy * ov * (mp / sum);
      const vn = (q.vx - p.vx) * dx + (q.vy - p.vy) * dy;
      if (vn < 0) {
        const jn = (-(1 + 0.25) * vn) / (1 / mp + 1 / mq);
        p.vx -= (jn / mp) * dx; p.vy -= (jn / mp) * dy; q.vx += (jn / mq) * dx; q.vy += (jn / mq) * dy;
        if (c.gk && p.team !== q.team && -vn > 15) {
          if (b.owner === p.id) this.dropBall(p, 0.4, -dx, -dy);
          else if (b.owner === q.id) this.dropBall(q, 0.4, dx, dy);
        }
      }
    }
    if (c.gk) for (const p of P) { // slide tackles that reach the ball carrier
      if (p.dash <= 0 || p.hit || p.role !== 'f') continue;
      const o = b.owner >= 0 ? P[b.owner] : null;
      if (o && o.team !== p.team && hyp(o.x - p.x, o.y - p.y) < p.r + o.r + 0.4) {
        p.hit = true; o.stun = 0.5; o.noCtl = 0.6; b.owner = -1;
        const m = hyp(p.dx, p.dy) || 1, sx = p.dx / m, sy = p.dy / m, side = this.rand() < 0.5 ? 1 : -1;
        b.vx = sx * 13 - sy * side * 3; b.vy = sy * 13 + sx * side * 3; b.last = p.id; b.lastTeam = p.team;
        o.vx *= 0.3; o.vy *= 0.3; p.noCtl = 0;
        this.stats[p.team].tackles++;
        this.emit({ k: 'tackle', p: p.id, v: o.id, x: o.x, y: o.y });
      }
    }
    this.ballPlayers();
  }
  dropBall(o, t, nx, ny) {
    const b = this.ball; b.owner = -1; o.noCtl = t; b.vx += nx * 4; b.vy += ny * 4;
    this.emit({ k: 'loose', p: o.id });
  }
  ballPlayers() {
    const b = this.ball, P = this.players, c = this.cfg;
    if (c.dribble) {
      let own = b.owner >= 0 ? P[b.owner] : null;
      if (own) {
        const d = hyp(own.x - b.x, own.y - b.y), rel = hyp(b.vx - own.vx, b.vy - own.vy);
        if (own.noCtl > 0 || own.stun > 0 || d > own.r + b.r + CTL_EXTRA * 1.5 || rel > 26) { b.owner = -1; own = null; }
      }
      if (!own) {
        let best = null, bd = 1e9;
        for (const p of P) {
          if (p.noCtl > 0 || p.stun > 0 || p.dash > 0) continue;
          const d = hyp(p.x - b.x, p.y - b.y), rel = hyp(b.vx - p.vx, b.vy - p.vy);
          const lim = p.role === 'gk' ? 17 : b.lastTeam === p.team ? 19 : 14;
          if (d < p.r + b.r + CTL_EXTRA && rel < lim && d < bd) { bd = d; best = p; }
        }
        if (best) {
          const sp = hyp(b.vx, b.vy);
          b.owner = best.id; b.t = 0; b.last = best.id; b.lastTeam = best.team; best.hit = false;
          if (best.role === 'gk') { this.emit({ k: 'save', p: best.id, s: sp, grab: true }); best.ai.hold = 0; }
          else this.emit({ k: 'trap', p: best.id });
        }
      }
    }
    for (const p of P) {
      if (b.owner === p.id) continue;
      let dx = b.x - p.x, dy = b.y - p.y; const d = hyp(dx, dy), md = p.r + b.r;
      if (d >= md || d < 1e-6) continue;
      dx /= d; dy /= d;
      const ov = md - d; b.x += dx * ov; b.y += dy * ov;
      const vn = (b.vx - p.vx) * dx + (b.vy - p.vy) * dy;
      if (vn < 0) {
        const sp0 = hyp(b.vx, b.vy), mb = c.ballM, mp = p.m * (p.dash > 0 ? 1.6 : 1), jn = (-(1 + c.pe) * vn) / (1 / mb + 1 / mp);
        b.vx += (jn / mb) * dx; b.vy += (jn / mb) * dy; p.vx -= (jn / mp) * dx * 0.5; p.vy -= (jn / mp) * dy * 0.5;
        b.last = p.id; b.lastTeam = p.team;
        const sp = hyp(b.vx, b.vy);
        if (sp > 6) this.emit({ k: 'bump', p: p.id, s: sp });
        if (p.role === 'gk' && sp0 > 11) this.emit({ k: 'save', p: p.id, s: sp0 });
      }
    }
  }

  // ───────── ball + walls
  ballStep(dt) {
    const b = this.ball, c = this.cfg;
    const own = c.dribble && b.owner >= 0 && this.phase === 'play' ? this.players[b.owner] : null;
    if (own) b.t = (b.t || 0) + dt; // how long the carrier has had it
    if (own) { // the dribble spring pulls the ball to the spot just in front of the owner
      const dd = own.r + b.r + 0.18, tx = own.x + own.fx * dd, ty = own.y + own.fy * dd;
      b.vx += ((tx - b.x) * 260 - (b.vx - own.vx) * 28) * dt; b.vy += ((ty - b.y) * 260 - (b.vy - own.vy) * 28) * dt;
      const sp = hyp(b.vx, b.vy); if (sp > 30) { b.vx *= 30 / sp; b.vy *= 30 / sp; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      const ex = b.x - own.x, ey = b.y - own.y, ed = hyp(ex, ey), md = own.r + b.r - 0.02;
      if (ed < md && ed > 1e-6) { b.x = own.x + (ex / ed) * md; b.y = own.y + (ey / ed) * md; }
    } else {
      const f = Math.exp(-c.drag * dt); b.vx *= f; b.vy *= f;
      const sp = hyp(b.vx, b.vy);
      if (sp > 0 && c.roll > 0) { const ns = Math.max(0, sp - c.roll * dt), k = ns / sp; b.vx *= k; b.vy *= k; }
      if (sp > c.maxBall) { b.vx *= c.maxBall / sp; b.vy *= c.maxBall / sp; }
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
    this.wallBall();
  }
  wallBall() {
    const b = this.ball, c = this.cfg, hx = c.W / 2, hy = c.H / 2, gh = c.gh, r = b.r = c.ballR, E = c.wallE;
    const hit = (s) => { if (s > 7) this.emit({ k: 'wall', s }); };
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { // the four posts
      const px = sx * hx, py = sy * gh;
      let dx = b.x - px, dy = b.y - py; const d = hyp(dx, dy), md = r + 0.45;
      if (d < md && d > 1e-6) {
        dx /= d; dy /= d; b.x = px + dx * md; b.y = py + dy * md;
        const vn = b.vx * dx + b.vy * dy;
        if (vn < 0) { b.vx -= (1 + c.postE) * vn * dx; b.vy -= (1 + c.postE) * vn * dy; if (-vn > 5) this.emit({ k: 'post', s: -vn, x: b.x, y: b.y }); }
      }
    }
    if (Math.abs(b.x) <= hx) {
      if (b.y > hy - r) { b.y = hy - r; if (b.vy > 0) { hit(b.vy); b.vy *= -E; } } else if (b.y < -hy + r) { b.y = -hy + r; if (b.vy < 0) { hit(-b.vy); b.vy *= -E; } }
      if (Math.abs(b.y) > gh) {
        if (b.x > hx - r) { b.x = hx - r; if (b.vx > 0) { hit(b.vx); b.vx *= -E; } } else if (b.x < -hx + r) { b.x = -hx + r; if (b.vx < 0) { hit(-b.vx); b.vx *= -E; } }
      }
      const cx = hx - c.cr, cy = hy - c.cr, ax = Math.abs(b.x), ay = Math.abs(b.y);
      if (ax > cx && ay > cy) {
        const dx = ax - cx, dy = ay - cy, d = hyp(dx, dy), lim = c.cr - r;
        if (d > lim && d > 1e-6) {
          const nx = (dx / d) * Math.sign(b.x), ny = (dy / d) * Math.sign(b.y);
          b.x = Math.sign(b.x) * (cx + (dx / d) * lim); b.y = Math.sign(b.y) * (cy + (dy / d) * lim);
          const vn = b.vx * nx + b.vy * ny; if (vn > 0) { hit(vn); b.vx -= (1 + E) * vn * nx; b.vy -= (1 + E) * vn * ny; }
        }
      }
    } else { // inside a goal pocket
      const sx = Math.sign(b.x);
      if (b.y > gh - r) { b.y = gh - r; if (b.vy > 0) b.vy *= -0.4; } else if (b.y < -gh + r) { b.y = -gh + r; if (b.vy < 0) b.vy *= -0.4; }
      const bx = hx + c.gd - r;
      if (Math.abs(b.x) > bx) { b.x = sx * bx; if (b.vx * sx > 0) { if (b.vx * sx > 6) this.emit({ k: 'net', s: b.vx * sx }); b.vx *= -0.25; } }
    }
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) { b.x = 0; b.y = 0; b.vx = b.vy = 0; }
  }
  wallPlayer(p) {
    const c = this.cfg, hx = c.W / 2, hy = c.H / 2, r = p.r;
    if (p.x > hx - r) { p.x = hx - r; if (p.vx > 0) p.vx = 0; } else if (p.x < -hx + r) { p.x = -hx + r; if (p.vx < 0) p.vx = 0; }
    if (p.y > hy - r) { p.y = hy - r; if (p.vy > 0) p.vy = 0; } else if (p.y < -hy + r) { p.y = -hy + r; if (p.vy < 0) p.vy = 0; }
    const cx = hx - c.cr, cy = hy - c.cr, ax = Math.abs(p.x), ay = Math.abs(p.y);
    if (ax > cx && ay > cy) {
      const dx = ax - cx, dy = ay - cy, d = hyp(dx, dy), lim = c.cr - r * 0.5;
      if (d > lim && d > 1e-6) { p.x = Math.sign(p.x) * (cx + (dx / d) * lim); p.y = Math.sign(p.y) * (cy + (dy / d) * lim); }
    }
    if (!c.gk) { // air hockey: each side keeps to its own half
      const d = this.dir(p.team); if (p.x * d > -r * 0.3) { p.x = -d * r * 0.3; if (p.vx * d > 0) p.vx = 0; }
    }
    if (p.role === 'gk' && this.o.variant !== 'rigori') { // the keeper stays in his area
      const d = this.dir(p.team), u = p.x * d; if (u > -hx + 8) { p.x = (-hx + 8) * d; if (p.vx * d > 0) p.vx = 0; }
      if (p.y > 8.5) { p.y = 8.5; if (p.vy > 0) p.vy = 0; } else if (p.y < -8.5) { p.y = -8.5; if (p.vy < 0) p.vy = 0; }
    }
  }
  checkGoal() {
    const b = this.ball, c = this.cfg, hx = c.W / 2;
    if (Math.abs(b.x) > hx + 0.25 && Math.abs(b.y) < c.gh) {
      const team = b.x > 0 ? 0 : 1; // team 0 attacks +x
      this.score[team]++;
      const by = b.lastTeam === team ? b.last : -1, ends = this.golden || (c.scoreLimit > 0 && this.score[team] >= c.scoreLimit);
      this.goalInfo = { team, by, x: b.x, y: b.y };
      this.emit({ k: 'goal', team, by, golden: this.golden, score: this.score.slice(), speed: hyp(b.vx, b.vy) });
      this.phase = 'goal'; this.t = ends ? 3.6 : 3.0; b.owner = -1;
      this.pendingEnd = ends ? team + 1 : 0;
    }
  }

  // ───────── AI
  nearestOpp(p, rad) {
    for (const q of this.players) if (q.team !== p.team && q.role === 'f' && hyp(q.x - p.x, q.y - p.y) < rad) return q;
    return null;
  }
  aiKeeper(p, dt, ctx) {
    const c = this.cfg, b = this.ball, ai = p.ai, d = this.dir(p.team), hx = c.W / 2, sk = this.skill(p.team), inp = p.inp;
    const gx = -d * hx, kx = gx + d * 2.4;
    inp.a = false; inp.b = false; inp.x = 0; inp.y = 0;
    if (b.owner === p.id) { // holding the ball: look for a team-mate, then throw it out
      ai.hold += dt;
      let tm = null, bs = -1e9;
      for (const m of this.fieldOf[p.team]) { const sc = (m.x - p.x) * d * 0.3 - Math.abs(m.y) * 0.4 - (this.nearestOpp(m, 6) ? 8 : 0); if (sc > bs) { bs = sc; tm = m; } }
      if (tm) { const dx = tm.x - p.x, dy = tm.y - p.y, m = hyp(dx, dy) || 1; inp.x = dx / m; inp.y = dy / m; } else inp.x = d;
      if (ai.hold > 0.6 + (1 - sk) * 0.5) { b.owner = -1; b.vx = b.vy = 0; b.x = p.x + inp.x * 2.4; b.y = p.y + inp.y * 2.4; p.fx = inp.x; p.fy = inp.y; this.kickBall(p, 0.35); }
      return;
    }
    const toward = b.vx * -d > 2.5 && Math.abs(b.x - gx) < 38;
    let ty = clamp(b.y * 0.42, -c.gh + 0.5, c.gh - 0.5), tx = kx;
    if (toward) {
      const tt = Math.abs((b.x - kx) / (b.vx || 1e-6));
      let yp = b.y + b.vy * tt;
      while (Math.abs(yp) > c.H / 2) yp = Math.sign(yp) * c.H - yp;
      if (ai.errY == null) ai.errY = (this.rand() - 0.5) * (1 - sk) * 6;
      yp += ai.errY;
      if (tt < 1.6) ty = clamp(yp, -c.gh - 1.2, c.gh + 1.2);
      if (tt < 0.55 && Math.abs(yp - p.y) > 1.6 && p.tackleCd <= 0 && p.dash <= 0 && ai.react == null) ai.react = this.tick + Math.round((0.03 + (1 - sk) * 0.2) * 60);
      if (ai.react != null && this.tick >= ai.react && p.tackleCd <= 0 && p.dash <= 0 && tt < 0.6) {
        const dy = yp - p.y, m = Math.abs(dy) || 1;
        p.dash = 0.3; p.dx = 0; p.dy = (dy / m) * 17; p.tackleCd = 1.1; p.hit = true; ai.react = null; this.emit({ k: 'dash', p: p.id });
      }
    } else { ai.errY = null; ai.react = null; }
    const bu = b.x * d + hx; // distance of the ball from the keeper's goal line
    if (!toward && bu < 10 && Math.abs(b.y) < 9 && hyp(b.vx, b.vy) < 6 && b.owner < 0) { tx = b.x; ty = clamp(b.y, -7, 7); }
    else if (bu < 16) tx = gx + d * clamp(1.6 + (16 - bu) * 0.16, 1.6, 4.6);
    const dx = tx - p.x, dy = ty - p.y, m = hyp(dx, dy);
    if (m > 0.15) { inp.x = clamp(dx * 2, -1, 1); inp.y = clamp(dy * 2, -1, 1); }
    ai.hold = 0;
  }
  laneClear(p, tx, ty, w) { // no opposing field player near the segment p -> (tx, ty)
    const ax = p.x, ay = p.y, dx = tx - ax, dy = ty - ay, L2 = dx * dx + dy * dy || 1;
    for (const q of this.players) {
      if (q.team === p.team || q.role === 'gk') continue;
      const t = clamp(((q.x - ax) * dx + (q.y - ay) * dy) / L2, 0, 1);
      if (hyp(q.x - (ax + dx * t), q.y - (ay + dy * t)) < q.r + w) return false;
    }
    return true;
  }
  isSecondChaser(p) {
    const b = this.ball; let rank = 0; const dp = hyp(p.x - b.x, p.y - b.y);
    for (const q of this.fieldOf[p.team]) if (q !== p && hyp(q.x - b.x, q.y - b.y) < dp) rank++;
    return rank === 1 && p.slot !== 0 && dp < 12;
  }
  aiField(p, dt, ctx) {
    const c = this.cfg, b = this.ball, ai = p.ai, d = this.dir(p.team), hx = c.W / 2, sk = this.skill(p.team), inp = p.inp;
    inp.a = false; inp.b = false; inp.x = 0; inp.y = 0;
    if (!c.gk) return this.aiStriker(p, dt);
    const owner = ctx.owner, mine = owner && owner.team === p.team, theirs = owner && owner.team !== p.team;
    ai.t -= dt;
    if (ai.hold > 0) { // a pass or a shot being charged
      ai.hold -= dt; inp.x = ai.ax; inp.y = ai.ay; inp.a = ai.hold > 0.001; if (!inp.a) ai.hold = 0;
      return;
    }
    if (owner === p) {
      const goalX = d * hx, dg = hyp(goalX - p.x, p.y), opp = this.nearestOpp(p, 3.3);
      if (ai.t <= 0) {
        ai.t = 0.14 + (1 - sk) * 0.2 + this.rand() * 0.08;
        const gk = this.players.find((q) => q.team !== p.team && q.role === 'gk');
        if (dg < 23 - (1 - sk) * 7 && (this.laneClear(p, goalX, 0, 1.5) || dg < 11) && this.rand() < 0.35 + sk * 0.6) {
          const side = gk && gk.y > 0.3 ? -1 : gk && gk.y < -0.3 ? 1 : (this.rand() < 0.5 ? -1 : 1);
          const ty = side * (c.gh - 1.05) * (0.75 + 0.25 * this.rand()) + (this.rand() - 0.5) * (1 - sk) * 3.4;
          const ang = Math.atan2(ty - p.y, goalX - p.x);
          ai.ax = Math.cos(ang); ai.ay = Math.sin(ang); ai.mode = 'shoot'; ai.hold = clamp(0.22 + (dg / 40) * 0.38 + this.rand() * 0.1, 0.22, 0.62);
          inp.x = ai.ax; inp.y = ai.ay; inp.a = true; return;
        }
        let best = null, bs = 0.3 - (opp ? 0.9 : 0);
        for (const m of this.fieldOf[p.team]) {
          if (m === p || m.stun > 0) continue;
          const dist = hyp(m.x - p.x, m.y - p.y); if (dist < 5 || dist > 34) continue;
          if (!this.laneClear(p, m.x, m.y, 1.5)) continue;
          const adv = ((m.x - p.x) * d) / 30, open = this.nearestOpp(m, 4.5) ? -0.5 : 0.3;
          const sc = adv * 1.1 + open + (opp ? 0.9 : 0) - dist / 90 + (this.rand() - 0.5) * 0.25;
          if (sc > bs) { bs = sc; best = m; }
        }
        if (best && (opp || this.rand() < 0.25)) {
          const dx = best.x - p.x, dy = best.y - p.y, m = hyp(dx, dy);
          ai.ax = dx / m; ai.ay = dy / m; ai.hold = 0.06; ai.mode = 'pass'; inp.x = ai.ax; inp.y = ai.ay; inp.a = true; return;
        }
        ai.mode = 'drive';
      }
      let dx = goalX - p.x, dy = -p.y * 0.4, m = hyp(dx, dy) || 1; dx /= m; dy /= m;
      for (const q of this.players) { // steer around opponents
        if (q.team === p.team) continue;
        const ex = p.x - q.x, ey = p.y - q.y, ed = hyp(ex, ey);
        if (ed < 5.5 && ed > 0.01 && (q.x - p.x) * d > -1.5) {
          const w = ((5.5 - ed) / 5.5) * 1.6, pxn = -dy, pyn = dx, side = Math.sign(ex * pxn + ey * pyn) || 1;
          dx += (ex / ed) * w * 0.7 + pxn * side * w * 0.6; dy += (ey / ed) * w * 0.7 + pyn * side * w * 0.6;
        }
      }
      m = hyp(dx, dy) || 1; inp.x = dx / m; inp.y = dy / m;
      inp.b = p.stam > 0.35 && !opp;
      return;
    }
    const chaser = ctx.chaser[p.team];
    let gx = 0, gy = 0, go = false, sprint = false;
    if (chaser === p || (theirs && sk > 0.5 && this.isSecondChaser(p))) {
      const dist = hyp(b.x - p.x, b.y - p.y), lead = clamp(dist / 13, 0, 0.7);
      gx = b.x + b.vx * lead; gy = b.y + b.vy * lead; go = true;
      if (theirs) { gx = owner.x + owner.vx * 0.15; gy = owner.y + owner.vy * 0.15; }
      sprint = p.stam > 0.4 && dist > 4;
      if (theirs && hyp(owner.x - p.x, owner.y - p.y) < 3.2 && p.tackleCd <= 0 && p.rec <= 0 && ai.t <= 0 && (b.t || 0) > 0.25 + (1 - sk) * 0.9) {
        // a weaker side gives the carrier a moment, then goes in less often
        ai.t = 0.45 + (1 - sk) * 0.7;
        if (this.rand() < 0.1 + sk * 0.6) { const m = hyp(owner.x - p.x, owner.y - p.y) || 1; inp.x = (owner.x - p.x) / m; inp.y = (owner.y - p.y) / m; inp.b = true; p.pb = false; return; }
      }
      if (!owner && p.stun <= 0 && hyp(b.x - p.x, b.y - p.y) < this.reach(p) && ai.t <= 0) { // boot a loose ball upfield
        const goalX = d * hx, ang = Math.atan2(clamp(-p.y * 0.2, -4, 4) - p.y + (this.rand() - 0.5) * 2, goalX - p.x);
        ai.ax = Math.cos(ang); ai.ay = Math.sin(ang); ai.hold = 0.1 + this.rand() * 0.2; ai.t = 0.5; inp.x = ai.ax; inp.y = ai.ay; inp.a = true; return;
      }
    } else {
      const slot = p.slot, bu = b.x * d, att = mine || (!owner && bu > 0);
      let u = slot === 0 ? -hx * 0.46 : -hx * 0.14, y = slot === 0 ? 0 : slot === 1 ? -9.5 : 9.5;
      u += clamp(bu / hx, -1, 1) * (slot === 0 ? 7 : 12) + (att ? (slot === 0 ? 3 : 7) : -2);
      y += b.y * 0.3;
      if (slot === 0) { u = Math.min(u, bu - 3.5); y = clamp(y, -7, 7); }
      if (mine && slot !== 0) u += 4;
      u = clamp(u, -hx + 5, hx - 4.5); y = clamp(y, -c.H / 2 + 2.5, c.H / 2 - 2.5);
      gx = u * d; gy = y; go = hyp(gx - p.x, gy - p.y) > 0.9;
      sprint = p.stam > 0.5 && hyp(gx - p.x, gy - p.y) > 9;
    }
    if (go) { const dx = gx - p.x, dy = gy - p.y, m = hyp(dx, dy) || 1, s = clamp(m / 1.2, 0, 1); inp.x = (dx / m) * s; inp.y = (dy / m) * s; }
    inp.b = sprint && go;
  }
  aiStriker(p, dt) { // air hockey
    const c = this.cfg, b = this.ball, ai = p.ai, d = this.dir(p.team), hx = c.W / 2, sk = this.skill(p.team), inp = p.inp;
    ai.t -= dt;
    if (ai.hold > 0) { ai.hold -= dt; inp.x = ai.ax; inp.y = ai.ay; inp.a = ai.hold > 0.001; if (!inp.a) ai.hold = 0; return; }
    const bu = b.x * d, mates = this.fieldOf[p.team];
    const primary = mates.length === 1 || mates.slice().sort((q, r) => hyp(q.x - b.x, q.y - b.y) - hyp(r.x - b.x, r.y - b.y))[0] === p;
    let tx, ty;
    if (bu < 0.5 && primary) { // line up behind the puck, then smash it at the goal
      const gxo = d * hx, ax = gxo - b.x, ay = (this.rand() - 0.5) * 0.4 * c.gh - b.y, am = hyp(ax, ay) || 1;
      tx = b.x - (ax / am) * 3.8; ty = b.y - (ay / am) * 3.8;
      if (hyp(p.x - tx, p.y - ty) < 2.6 && hyp(p.x - b.x, p.y - b.y) < 7 && ai.t <= 0 && p.dash <= 0) {
        ai.t = 0.55 + (1 - sk) * 0.5; ai.ax = ax / am; ai.ay = ay / am; ai.hold = 0.08 + this.rand() * 0.25 * sk; inp.x = ai.ax; inp.y = ai.ay; inp.a = true; return;
      }
    } else { // guard the goal
      tx = -d * hx * 0.5 - (primary ? 0 : 3) * d;
      ty = clamp(b.y * 0.55, -c.gh - 1, c.gh + 1) + (mates.length === 1 ? 0 : (p.slot === 0 ? -2.5 : 2.5));
    }
    const dx = tx - p.x, dy = ty - p.y, m = hyp(dx, dy), s = clamp(m / 1.6, 0, 1);
    if (m > 0.1) { inp.x = (dx / m) * s; inp.y = (dy / m) * s; }
    inp.b = m > 7 && p.stam > 0.4;
  }

  // ───────── state
  extraState() { return null; }
  snapshot() {
    return JSON.parse(JSON.stringify({
      v: 1, tick: this.tick, acc: this.acc, phase: this.phase, t: this.t, clock: this.clock, goldenT: this.goldenT, golden: this.golden, score: this.score, kickTeam: this.kickTeam,
      result: this.result, overT: this.overT, goalInfo: this.goalInfo, pendingEnd: this.pendingEnd, rg: this.rg.v, stats: this.stats, lastCount: this.lastCount,
      ball: this.ball, players: this.players, seats: this.seats, seatIn: this.seatIn, extra: this.extraState(),
    }));
  }
  restore(s) {
    const o = JSON.parse(JSON.stringify(s));
    this.tick = o.tick; this.acc = o.acc; this.phase = o.phase; this.t = o.t; this.clock = o.clock; this.goldenT = o.goldenT; this.golden = o.golden; this.score = o.score; this.kickTeam = o.kickTeam;
    this.result = o.result; this.overT = o.overT; this.goalInfo = o.goalInfo; this.pendingEnd = o.pendingEnd; this.rg.v = o.rg; this.stats = o.stats; this.lastCount = o.lastCount;
    this.ball = o.ball; this.players = o.players; this.seats = o.seats; this.seatIn = o.seatIn;
    this.indexTeams();
    if (o.extra) this.restoreExtra(o.extra);
  }
  restoreExtra() {}
  hash() {
    let h = 2166136261 >>> 0;
    const mix = (v) => { const n = Math.round(v * 1000) | 0; h = Math.imul(h ^ n, 16777619) >>> 0; };
    mix(this.tick); mix(this.score[0]); mix(this.score[1]); mix(this.clock);
    mix(this.ball.x); mix(this.ball.y); mix(this.ball.vx); mix(this.ball.vy);
    for (const p of this.players) { mix(p.x); mix(p.y); mix(p.vx); mix(p.vy); mix(p.stam); }
    return h.toString(16);
  }
}

// ───────── penalty kicks: one kicker, one keeper, always shooting at the right-hand goal.
// Human kicker: stick moves the aim marker along the goal, hold A to charge, release to shoot.
// Human keeper: stick slides along the line, A / B dives toward the stick.
export class RigoriSim extends Sim {
  constructor(o = {}) {
    super({ ...o, variant: 'rigori', golden: false });
  }
  build() {
    const o = this.o;
    this.rs = { n: o.kicks || 5, first: o.first || 0, seq: [], i: 0, taken: [0, 0], goals: [0, 0], st: 'setup', t: 1.4, aimY: 0, charge: 0, held: false, out: null, shotT: 0, touched: false, dived: false, last: null, sudden: 0, res: [[], []] };
    this.players = [this.mk(0, 'f', 0), this.mk(1, 'gk', 0)];
    this.players.forEach((p, i) => { p.id = i; });
    this.indexTeams();
    for (let i = 0; i < this.rs.n; i++) { this.rs.seq.push(this.rs.first); if (!o.solo) this.rs.seq.push(1 - this.rs.first); }
  }
  extraState() { return this.rs; }
  restoreExtra(e) { this.rs = e; }
  reset() { this.nextKick(true); }
  nextKick(first = false) {
    const r = this.rs, c = this.cfg, hx = c.W / 2, kt = r.seq[r.i];
    const k = this.players[0], g = this.players[1];
    k.team = kt; g.team = 1 - kt; k.role = 'f'; g.role = 'gk'; this.indexTeams();
    k.x = hx - 11 - 1.8; k.y = 0; k.vx = k.vy = 0; k.fx = 1; k.fy = 0; k.charge = 0; k.dash = 0;
    g.x = hx - 1.7; g.y = 0; g.vx = g.vy = 0; g.fx = -1; g.fy = 0; g.dash = 0; g.tackleCd = 0; g.stun = 0; g.hit = false; g.ai = { t: 0, mode: 'idle', ax: 0, ay: 0, hold: 0, errY: null, react: null };
    const b = this.ball; b.x = hx - 11; b.y = 0; b.vx = b.vy = 0; b.owner = -1; b.last = -1; b.lastTeam = -1;
    r.st = 'setup'; r.t = first ? 2.2 : 1.5; r.aimY = 0; r.charge = 0; r.held = false; r.out = null; r.shotT = 0; r.touched = false; r.dived = false; r.cpuAt = 0.9 + this.rand() * 0.9;
    this.phase = 'ready'; this.t = r.t;
    this.players[0].ctrl = this.seats.findIndex((s) => s.team === kt); this.players[1].ctrl = this.seats.findIndex((s) => s.team === 1 - kt);
    this.emit({ k: 'round', team: kt, i: r.i, sudden: r.sudden > 0 });
  }
  seatInput(pl) { const si = pl.ctrl; return si >= 0 ? this.seatIn[si] : null; }
  tick1() {
    this.tick++;
    const dt = TICK, r = this.rs, c = this.cfg, hx = c.W / 2, k = this.players[0], g = this.players[1], b = this.ball;
    if (r.st === 'over') { this.overT += dt; this.ballStep(dt); return; }
    r.t -= dt;
    const ki = this.seatInput(k), gi = this.seatInput(g);
    if (r.st === 'setup') {
      this.phase = 'ready';
      if (r.t <= 0) { r.st = 'aim'; r.aimT = 0; this.phase = 'play'; this.emit({ k: 'whistle', type: 'start' }); }
    } else if (r.st === 'aim') {
      this.phase = 'play'; r.aimT += dt;
      const sk = this.skill(k.team);
      if (ki) {
        r.aimY = clamp(r.aimY + ki.y * 13 * dt, -c.gh - 1.4, c.gh + 1.4);
        if (ki.a) { r.held = true; r.charge = Math.min(1, r.charge + dt / 0.9); } else if (r.held) { this.shoot(r.charge); }
        else r.charge = 0;
        if (r.aimT > 9) this.shoot(Math.max(0.5, r.charge));
      } else if (r.aimT > r.cpuAt) {
        const side = this.rand() < 0.5 ? -1 : 1;
        r.aimY = side * (c.gh - 1.5 - (1 - sk) * this.rand() * 2.4 - this.rand() * 0.5) + (this.rand() - 0.5) * (1 - sk) * 2;
        this.shoot(0.55 + this.rand() * 0.35);
      }
      // keeper idles and sways (human: slides with the stick)
      if (gi) g.vy = gi.y * 9; else g.vy = Math.sin(this.tick * 0.07) * 2.5;
    } else if (r.st === 'shot') {
      r.shotT += dt;
      // keeper
      if (!r.dived && g.dash <= 0) {
        if (gi) { g.vy = gi.y * 9; if ((gi.a || gi.b) || Math.abs(gi.y) > 0.8) { this.dive(Math.sign(gi.y) || Math.sign(b.y - g.y) || 1); } }
        else if (r.shotT > r.reactT) {
          const sk = this.skill(g.team), line = r.line;
          const right = this.rand() < 0.15 + 0.55 * sk;
          const target = right ? clamp(line + (this.rand() - 0.5) * 2, -7, 7) : -(Math.sign(line) || 1) * (3 + this.rand() * 2);
          this.dive(Math.sign(target - g.y) || 1, Math.abs(target - g.y) < 1 ? 0 : 1);
        }
      }
      if (g.dash <= 0 && r.dived) { g.vy *= Math.exp(-5 * dt); }
      if (r.st === 'shot') this.judge();
    } else if (r.st === 'result') {
      this.phase = 'goal';
      g.vy *= Math.exp(-4 * dt);
      if (r.t <= 0) this.advance();
    }
    // physics
    if (r.st !== 'shot') { /* kicker is rooted */ }
    g.y += g.vy * dt;
    if (g.dash > 0) { g.dash -= dt; g.vy = g.dy; if (g.dash <= 0) g.vy *= 0.2; }
    g.y = clamp(g.y, -8.5, 8.5); g.tackleCd = Math.max(0, g.tackleCd - dt);
    g.x = hx - 1.7 + (g.dash > 0 ? -0.0 : 0);
    k.charge = r.st === 'aim' ? r.charge : 0;
    this.ballStep(dt);
    this.ballPlayersRigori();
  }
  ballPlayersRigori() {
    const b = this.ball, g = this.players[1];
    let dx = b.x - g.x, dy = b.y - g.y; const d = hyp(dx, dy), md = g.r + b.r;
    if (d < md && d > 1e-6) {
      dx /= d; dy /= d; b.x = g.x + dx * md; b.y = g.y + dy * md;
      const vn = (b.vx - 0) * dx + (b.vy - g.vy) * dy;
      if (vn < 0) {
        const sp0 = hyp(b.vx, b.vy), e = 0.28;
        b.vx -= (1 + e) * vn * dx * 0.9; b.vy -= (1 + e) * vn * dy * 0.9 - g.vy * 0.25;
        const sp = hyp(b.vx, b.vy); if (sp > 14) { b.vx *= 14 / sp; b.vy *= 14 / sp; }
        this.rs.touched = true; this.emit({ k: 'save', p: g.id, s: sp0 });
      }
    }
  }
  shoot(cg) {
    const r = this.rs, c = this.cfg, hx = c.W / 2, k = this.players[0], b = this.ball;
    cg = clamp(cg, 0.15, 1);
    const speed = 17 + 17 * cg, err = (this.rand() - 0.5) * 2 * (0.012 + 0.075 * Math.pow(cg, 2.2));
    const ang = Math.atan2(r.aimY, hx - b.x) + err;
    b.vx = Math.cos(ang) * speed; b.vy = Math.sin(ang) * speed; b.last = 0; b.lastTeam = k.team;
    r.st = 'shot'; r.shotT = 0; r.held = false; r.charge = 0; r.line = b.y + Math.tan(ang) * (hx - 1.7 - b.x);
    r.reactT = 0.1 + (1 - this.skill(this.players[1].team)) * 0.3 + this.rand() * 0.08;
    this.stats[k.team].shots++;
    this.emit({ k: 'kick', p: 0, team: k.team, s: speed, pass: false, x: b.x, y: b.y });
  }
  dive(dir, amount = 1) {
    const g = this.players[1], r = this.rs;
    r.dived = true; if (!amount) return;
    g.dash = 0.32; g.dx = 0; g.dy = dir * 17; g.tackleCd = 2; this.emit({ k: 'dash', p: g.id });
  }
  judge() {
    const r = this.rs, c = this.cfg, hx = c.W / 2, b = this.ball, k = this.players[0];
    const sp = hyp(b.vx, b.vy);
    if (b.x > hx + 0.25 && Math.abs(b.y) < c.gh) { this.settleKick('goal'); return; }
    if (r.shotT > 0.35 && sp < 2.2) { this.settleKick(r.touched ? 'saved' : 'miss'); return; }
    if (b.x > hx - b.r - 0.05 && Math.abs(b.y) > c.gh && b.vx < 3) { this.settleKick(r.touched ? 'saved' : 'miss'); return; }
    if (r.shotT > 3) this.settleKick(r.touched ? 'saved' : 'miss');
  }
  settleKick(out) {
    const r = this.rs, k = this.players[0], kt = k.team;
    r.out = out; r.taken[kt]++; if (out === 'goal') { r.goals[kt]++; this.score[kt]++; }
    r.res[kt].push(out === 'goal' ? 1 : 0);
    r.st = 'result'; r.t = out === 'goal' ? 2.4 : 1.9; this.phase = 'goal';
    this.goalInfo = { team: kt, by: 0, x: this.ball.x, y: this.ball.y };
    this.emit({ k: out === 'goal' ? 'goal' : 'miss', team: kt, by: 0, out, golden: false, speed: 0, score: this.score.slice(), rigori: true });
  }
  decided() {
    const r = this.rs, n = r.n;
    if (this.o.solo) return r.i >= r.seq.length;
    if (r.sudden > 0) { const pair = r.taken[0] === r.taken[1] && r.taken[0] > n; return pair && r.goals[0] !== r.goals[1]; }
    const left = [n - r.taken[0], n - r.taken[1]];
    if (r.goals[0] > r.goals[1] + left[1]) return true;
    if (r.goals[1] > r.goals[0] + left[0]) return true;
    return false;
  }
  advance() {
    const r = this.rs;
    r.i++;
    if (this.decided() || (r.sudden > 7 && r.taken[0] === r.taken[1])) {
      let w = this.o.solo ? (r.goals[r.first] >= 3 ? r.first : 1 - r.first) : r.goals[0] > r.goals[1] ? 0 : r.goals[1] > r.goals[0] ? 1 : (this.rand() < 0.5 ? 0 : 1);
      r.st = 'over'; this.phase = 'over'; this.overT = 0;
      this.result = { winner: w, why: 'rigori', score: r.goals.slice(), golden: false, draw: false, penalties: true };
      this.emit({ k: 'whistle', type: 'end', winner: w });
      return;
    }
    if (r.i >= r.seq.length && !this.o.solo) { // all regulation kicks taken and level: sudden death pairs
      if (r.goals[0] === r.goals[1]) { r.sudden++; r.seq.push(r.first, 1 - r.first); } else { this.advance(); return; }
    }
    this.nextKick();
  }
  step(dt) { super.step(dt); }
}
