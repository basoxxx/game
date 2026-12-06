// Calcetto Baso — online Amichevole over a started Room (src/net/room.js, fast channel). Host-authoritative, the
// same pattern as src/botti/online.js: every guest sends its stick (pitch space) and buttons up (~30 Hz; A and B
// presses are also counted, so a quick tap between two packets still passes or tackles), the host runs the only
// real Sim and sends compact snapshots down (~20 Hz: players, ball, clock, score) plus the sim events (reliable).
// Each human is one sim seat: the sim switches them to the team-mate nearest the ball, the rest is CPU.
// No DOM: src/calcetto/game.js drives these; node tests can use a fake room.
//
// Host:  const H = new CcHost(room, sim, { order })   order[i] = room seat of sim seat i (every sim seat is human)
//        H.input(i)        { x, y, a, b } for remote seat i this frame (disconnected → idle, the sim's AI takes over)
//        H.event(e), H.update(dt), H.end(r)
// Guest: const G = new CcGuest(room, mirror, { me })  mirror = a Sim built from the same cfg, never stepped
//        G.sendInput({ x, y, a, b }, dt), G.update() → interpolated state in the mirror, G.takeEvents(), onEnd(r)
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 20, INPUT_HZ = 30;
const q = (v) => Math.round((v || 0) * 100);
const PK = 18; // numbers per player in a snapshot

export function netSnap(sim) {
  const P = [];
  for (const p of sim.players) P.push(q(p.x), q(p.y), q(p.vx), q(p.vy), q(p.fx), q(p.fy), q(p.charge), q(p.dash), q(p.dx), q(p.dy), q(p.stun), q(p.rec), q(p.stam), p.exh ? 1 : 0, p.ctrl, q(p.inp.x), q(p.inp.y), p.sprint ? 1 : 0);
  const b = sim.ball;
  return { n: sim.tick, ph: sim.phase, t: q(sim.t), c: q(sim.clock), gT: q(sim.goldenT), g: sim.golden ? 1 : 0, s: sim.score.slice(), o: q(sim.overT), P, B: [q(b.x), q(b.y), q(b.vx), q(b.vy), b.owner] };
}
export function applyNetSnap(sim, s) {
  sim.tick = s.n; sim.phase = s.ph; sim.t = s.t / 100; sim.clock = s.c / 100; sim.goldenT = s.gT / 100; sim.golden = !!s.g; sim.score = s.s.slice(); sim.overT = s.o / 100;
  sim.players.forEach((p, i) => {
    const k = i * PK, P = s.P; if (k + PK > P.length) return;
    p.x = P[k] / 100; p.y = P[k + 1] / 100; p.vx = P[k + 2] / 100; p.vy = P[k + 3] / 100; p.fx = P[k + 4] / 100; p.fy = P[k + 5] / 100;
    p.charge = P[k + 6] / 100; p.dash = P[k + 7] / 100; p.dx = P[k + 8] / 100; p.dy = P[k + 9] / 100; p.stun = P[k + 10] / 100; p.rec = P[k + 11] / 100; p.stam = P[k + 12] / 100;
    p.exh = !!P[k + 13]; p.ctrl = P[k + 14]; p.inp.x = P[k + 15] / 100; p.inp.y = P[k + 16] / 100; p.sprint = !!P[k + 17];
  });
  sim.seats.forEach((st, i) => { const p = sim.players.find((x) => x.ctrl === i); st.ctrl = p ? p.id : -1; });
  const b = sim.ball; b.x = s.B[0] / 100; b.y = s.B[1] / 100; b.vx = s.B[2] / 100; b.vy = s.B[3] / 100; b.owner = s.B[4];
}

export class CcHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.sim = sim; this.order = o.order || sim.seats.map((_, i) => i);
    const n = this.order.length;
    this.cur = Array.from({ length: n }, () => ({ x: 0, y: 0, a: false, b: false }));
    this.seen = Array.from({ length: n }, () => ({ a: -1, b: -1 })); this.pulse = Array.from({ length: n }, () => ({ a: 0, b: 0, ha: -1, hb: -1 }));
    this.evq = []; this.snapT = 0; this.gone = new Set(); this.sent = 0;
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.add(i); this.cur[i] = { x: 0, y: 0, a: false, b: false }; this.onAway?.(i, true); } }),
      room.on('back', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.delete(i); this.seen[i] = { a: -1, b: -1 }; this.onAway?.(i, false); } }),
    ];
  }
  idx(seat) { return this.order.indexOf(seat); }
  msg(k, d, seat) {
    const i = this.idx(seat); if (i <= 0 || !d) return;
    if (k === 'in' && Array.isArray(d.i)) {
      const [x, y, ha, hb, na, nb] = d.i, c = this.cur[i], s = this.seen[i], P = this.pulse[i];
      c.x = Math.max(-1, Math.min(1, (x | 0) / 100)); c.y = Math.max(-1, Math.min(1, (y | 0) / 100)); c.a = !!ha; c.b = !!hb;
      if (s.a < 0) s.a = na | 0; else if ((na | 0) > s.a) { P.a += Math.min(3, (na | 0) - s.a); s.a = na | 0; }
      if (s.b < 0) s.b = nb | 0; else if ((nb | 0) > s.b) { P.b += Math.min(3, (nb | 0) - s.b); s.b = nb | 0; }
      if (this.gone.has(i)) { this.gone.delete(i); this.onAway?.(i, false); }
    } else if (k === 'hi') { this.seen[i] = { a: -1, b: -1 }; this.room.sendTo?.(seat, 'w', this.snapshot()); }
  }
  // a counted press the held state missed is held until the sim has ticked once, then released (the sim reads edges)
  input(i) {
    const c = this.cur[i], P = this.pulse[i], tick = this.sim.tick, out = { x: c.x, y: c.y, a: c.a, b: c.b };
    for (const k of ['a', 'b']) {
      const hk = k === 'a' ? 'ha' : 'hb';
      if (P[hk] >= 0) { if (tick > P[hk]) { P[hk] = -2; out[k] = false; } else out[k] = true; } // pressed: keep it down for one tick
      else if (P[hk] === -2) { P[hk] = -1; out[k] = false; } // released for a frame so the next press is an edge
      else if (P[k] > 0 && !c[k]) { P[k]--; P[hk] = tick; out[k] = true; }
      else if (P[k] > 0) P[k] = 0; // already seen held
    }
    return out;
  }
  event(e) {
    const r = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
    this.evq.push({ ...e, x: r(e.x), y: r(e.y), s: r(e.s), c: r(e.c), speed: r(e.speed) });
    if (this.evq.length > 200) this.evq.splice(0, this.evq.length - 200);
  }
  snapshot() { const s = netSnap(this.sim); s.ts = Math.round(nowMs()); return s; }
  update(dt) {
    this.snapT += dt;
    if (this.evq.length) { this.room.send('ev', this.evq); this.evq = []; }
    if (this.snapT < 1 / SNAP_HZ) return false;
    this.snapT = Math.min(this.snapT - 1 / SNAP_HZ, 1 / SNAP_HZ);
    this.room.sendFast('w', this.snapshot()); this.sent++;
    return true;
  }
  end(r) { if (this.evq.length) { this.room.send('ev', this.evq); this.evq = []; } this.room.send('end', r); }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}

export class CcGuest {
  constructor(room, mirror, o = {}) {
    this.room = room; this.M = mirror; this.me = o.me ?? 1;
    this.prev = null; this.cur = null; this.curAt = 0; this.gap = 1000 / SNAP_HZ; this.evq = []; this.inT = 1; this.na = 0; this.nb = 0; this.pa = false; this.pb = false; this.got = 0;
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', {});
  }
  msg(k, d) {
    if (k === 'w' && d && Array.isArray(d.P) && Array.isArray(d.B)) {
      if (this.cur && d.n < this.cur.n) return; // late packet
      const t = nowMs(); if (this.cur) this.gap = this.gap * 0.8 + Math.min(250, t - this.curAt) * 0.2;
      this.prev = this.cur; this.cur = d; this.curAt = t; this.got++;
    } else if (k === 'ev' && Array.isArray(d)) { for (const e of d) if (e && typeof e.k === 'string') this.evq.push(e); }
    else if (k === 'end' && d) this.onEnd?.(d);
  }
  get ready() { return !!this.cur; }
  sendInput(rec, dt) {
    if (rec.a && !this.pa) this.na++; this.pa = !!rec.a;
    if (rec.b && !this.pb) this.nb++; this.pb = !!rec.b;
    this.inT += dt;
    if (this.inT < 1 / INPUT_HZ) return false;
    this.inT = Math.min(this.inT - 1 / INPUT_HZ, 1 / INPUT_HZ);
    this.room.sendFast('in', { i: [q(rec.x), q(rec.y), rec.a ? 1 : 0, rec.b ? 1 : 0, this.na, this.nb] });
    return true;
  }
  update() {
    if (!this.cur) return false;
    const M = this.M, a = this.prev, b = this.cur;
    applyNetSnap(M, b);
    if (a && a.ph === b.ph) {
      const f = Math.min(1, (nowMs() - this.curAt) / Math.max(30, this.gap)), L = (x0, x1) => x0 + (x1 - x0) * f;
      M.players.forEach((p, i) => { const k = i * PK; if (k + 1 < a.P.length && Math.hypot(a.P[k] - b.P[k], a.P[k + 1] - b.P[k + 1]) < 600) { p.x = L(a.P[k], b.P[k]) / 100; p.y = L(a.P[k + 1], b.P[k + 1]) / 100; } });
      if (Math.hypot(a.B[0] - b.B[0], a.B[1] - b.B[1]) < 900) { M.ball.x = L(a.B[0], b.B[0]) / 100; M.ball.y = L(a.B[1], b.B[1]) / 100; }
    }
    return true;
  }
  takeEvents() { const out = this.evq; this.evq = []; return out; }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
