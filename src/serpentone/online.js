// Serpentone — online arenas over a started Room (src/net/room.js, fast channel), Botti pattern: host-authoritative.
// The host runs the only real Sim; each guest sends its steering (~30 Hz) and receives
//   - snapshots (~15 Hz, unreliable): per snake head / angle / mass / flags, power-ups, the ring, the clock
//   - food ops ('fd', reliable): [i] = pellet i gone, [i, x, z, v, c, fresh] = pellet i appeared; a full dump ('full')
//     answers the guest's 'hi' (it is also how a late joiner / reconnecting guest gets the whole field)
//   - the sim events worth hearing / showing ('ev'), and the final result ('end')
// The guest keeps a MIRROR Sim built from the same cfg (same seed: same arena, zones, rivals' looks, first spawn)
// that is never stepped: snapshots are interpolated into it and the body path is re-recorded from the moving head,
// so the existing renderer just reads it. No DOM here: src/serpentone/game.js drives these; node tests can too.
//
// Host:  const H = new SpHost(room, sim, { order })   order[i] = room seat of human snake i
//        H.ready()  every connected guest said hello; H.event(e) per sim event; H.update(dt); H.end(result)
// Guest: const G = new SpGuest(room, mirror, { me })
//        G.sendInput(input, dt); G.update(dt) → mirror; takes events into mirror.events; onEnd(result)
import { Snake, HS, radiusOf, lengthOf } from './sim.js';
import { POWERS } from './meta.js';

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 15, INPUT_HZ = 30;
const TYPES = Object.keys(POWERS);
const TAU = Math.PI * 2;
const q = (v, k) => Math.round((v || 0) * k);
const FWD = new Set(['die', 'power', 'spawn']); // always forwarded; 'eat' / 'burn' / 'near' only for humans

export class SpHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.sim = sim; this.order = o.order || sim.players.map((_, i) => i);
    this.seq = 0; this.snapT = 0; this.evq = []; this.hello = new Set([room.mySeat ?? 0]); this.gone = new Set(); this.t0 = nowMs();
    this.base = sim.snakes.length;
    sim.foodLog = [];
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.add(i); sim.autopilot(sim.snakes[i], true); this.onAway?.(i, true); } }),
      room.on('back', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.delete(i); sim.autopilot(sim.snakes[i], false); this.onAway?.(i, false); } }),
    ];
  }
  idx(seat) { return this.order.indexOf(seat); }
  // every human guest that is connected has said hello (or 8 s passed): the match can start
  ready() {
    if (nowMs() - this.t0 > 8000) return true;
    return this.order.every((seat, i) => i === 0 || seat < 0 || this.gone.has(i) || this.hello.has(seat));
  }
  msg(k, d, seat) {
    const i = this.idx(seat); if (i <= 0 || !d) return;
    const s = this.sim.snakes[i]; if (!s) return;
    if (k === 'in') {
      const inp = s.input;
      inp.ta = d.a == null ? null : Math.max(-4, Math.min(4, d.a / 1000)); inp.turn = Math.max(-1, Math.min(1, d.t | 0)); inp.boost = !!d.b;
      if (this.gone.has(i)) { this.gone.delete(i); this.sim.autopilot(s, false); this.onAway?.(i, false); }
    } else if (k === 'hi') { this.hello.add(seat); this.room.sendTo?.(seat, 'full', this.full()); this.room.sendTo?.(seat, 'w', this.snapshot()); }
  }
  // all the live pellets (hundredths) + the roster of snakes added after the start
  full() {
    const S = this.sim, f = [];
    for (let i = 0; i < S.fa.length; i++) if (S.fa[i]) f.push(i, q(S.fx[i], 100), q(S.fz[i], 100), q(S.fv[i], 100), S.fc[i], q(S.ft[i], 100));
    return { f, rv: this.roster() };
  }
  roster() { return this.sim.snakes.slice(this.base).map((s) => [s.name, s.skin, s.pattern, s.hat, s.pers]); }
  event(e) {
    if (e.t === 'eat' || e.t === 'burn' || e.t === 'near') { if (this.sim.snakes[e.s]?.player < 0) return; }
    else if (!FWD.has(e.t)) return;
    const o = { ...e }; for (const k of ['x', 'z']) if (o[k] != null) o[k] = q(o[k], 100) / 100;
    if (o.m != null) o.m = q(o.m, 10) / 10; if (o.v != null) o.v = q(o.v, 100) / 100;
    this.evq.push(o);
  }
  snapshot() {
    const S = this.sim, a = [];
    for (const s of S.snakes) {
      const pw = s.power ? TYPES.indexOf(s.power.type) : -1;
      a.push(q(s.x, 100), q(s.z, 100), q(s.a, 1000), q(s.m, 10), q(s.best, 10), s.kills, (s.alive ? 1 : 0) | (s.boosting ? 2 : 0) | (s.slip ? 4 : 0), pw, q(s.power?.t, 10), s.placed || 0, q(s.spawnT, 10), q(s.ta ?? s.a, 1000));
    }
    const it = [];
    for (const i of S.items) it.push(i.id, q(i.x, 100), q(i.z, 100), TYPES.indexOf(i.type), q(i.t, 10));
    return { n: ++this.seq, t: q(S.time, 1000), l: q(S.left, 10), rg: q(S.ring, 100), S: a, I: it, ns: S.snakes.length, rv: S.snakes.length > this.base ? this.roster() : undefined };
  }
  update(dt) {
    this.snapT += dt;
    if (this.snapT < 1 / SNAP_HZ) return false;
    this.snapT = Math.min(this.snapT - 1 / SNAP_HZ, 1 / SNAP_HZ);
    const log = this.sim.foodLog;
    if (log.length) { this.room.send('fd', log.map((o) => (o.length === 1 ? o : [o[0], q(o[1], 100), q(o[2], 100), q(o[3], 100), o[4], q(o[5], 100)]))); log.length = 0; }
    if (this.evq.length) { this.room.send('ev', this.evq); this.evq = []; }
    this.room.sendFast('w', this.snapshot());
    return true;
  }
  end(r) { this.update(1); this.room.send('end', r); }
  dispose() { for (const f of this.offs) f(); this.offs = []; this.sim.foodLog = null; }
}

export class SpGuest {
  constructor(room, mirror, o = {}) {
    this.room = room; this.M = mirror; this.me = o.me ?? 1; this.base = mirror.snakes.length;
    this.prev = null; this.cur = null; this.curAt = 0; this.gap = 1000 / SNAP_HZ; this.inT = 1; this.got = 0; this.hasFull = false; this.fq = [];
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', {});
  }
  msg(k, d) {
    if (!d) return;
    if (k === 'w' && Array.isArray(d.S)) {
      if (this.cur && d.n < this.cur.n) return; // late packet
      const t = nowMs(); if (this.cur) this.gap = this.gap * 0.8 + Math.min(250, t - this.curAt) * 0.2;
      this.prev = this.cur; this.cur = d; this.curAt = t; this.got++;
      this.roster(d.rv);
    } else if (k === 'fd' && Array.isArray(d)) { if (this.hasFull) this.ops(d); else this.fq.push(d); }
    else if (k === 'full' && Array.isArray(d.f)) {
      const M = this.M; M.fa.fill(0); M.nFood = 0;
      for (let j = 0; j < d.f.length; j += 6) this.add(d.f[j], d.f[j + 1], d.f[j + 2], d.f[j + 3], d.f[j + 4], d.f[j + 5]);
      this.hasFull = true; this.roster(d.rv);
      for (const b of this.fq) this.ops(b); this.fq = [];
    } else if (k === 'ev' && Array.isArray(d)) { for (const e of d) this.M.events.push(e); }
    else if (k === 'end') { this.M.over = true; this.M.result = d; this.M.events.push({ t: 'end', why: d.why }); this.onEnd?.(d); }
  }
  add(i, x, z, v, c, ft) { const M = this.M; if (!M.fa[i]) M.nFood++; M.fx[i] = x / 100; M.fz[i] = z / 100; M.fv[i] = v / 100; M.fc[i] = c; M.fa[i] = 1; M.ft[i] = (ft || 0) / 100; }
  ops(list) { const M = this.M; for (const o of list) { if (o.length === 1) { if (M.fa[o[0]]) { M.fa[o[0]] = 0; M.nFood--; } } else this.add(o[0], o[1], o[2], o[3], o[4], o[5]); } }
  roster(rv) {
    if (!Array.isArray(rv)) return;
    const M = this.M;
    for (let k = M.snakes.length - this.base; k < rv.length; k++) {
      const [name, skin, pattern, hat, pers] = rv[k], s = new Snake(M.snakes.length, { name, skin, pattern, hat, pers });
      s.alive = false; M.snakes.push(s);
    }
  }
  get ready() { return !!this.cur && this.hasFull; }
  sendInput(inp, dt) {
    this.inT += dt;
    if (this.inT < 1 / INPUT_HZ) return false;
    this.inT = Math.min(this.inT - 1 / INPUT_HZ, 1 / INPUT_HZ);
    this.room.sendFast('in', { a: inp.ta == null ? null : q(inp.ta, 1000), t: inp.turn || 0, b: inp.boost ? 1 : 0 });
    return true;
  }
  // the newest snapshot, eased from the previous one, into the mirror
  update(dt) {
    const b = this.cur; if (!b) return false;
    const M = this.M, a = this.prev;
    const f = a ? Math.min(1, (nowMs() - this.curAt) / Math.max(30, this.gap)) : 1;
    M.time = b.t / 1000 + (nowMs() - this.curAt) / 1000; M.left = b.l / 10; M.ring = b.rg / 100;
    for (let i = 0; i < M.snakes.length && i * 12 + 11 < b.S.length; i++) {
      const s = M.snakes[i], k = i * 12, fl = b.S[k + 6];
      const bx = b.S[k] / 100, bz = b.S[k + 1] / 100, ba = b.S[k + 2] / 1000, alive = !!(fl & 1);
      const mass = b.S[k + 3] / 10;
      if (!alive) { s.alive = false; s.m = mass; s.best = b.S[k + 4] / 10; s.kills = b.S[k + 5]; s.placed = b.S[k + 9]; continue; }
      let x = bx, z = bz, an = ba;
      const ak = a && i * 12 + 11 < a.S.length ? i * 12 : -1;
      if (ak >= 0 && a.S[ak + 6] & 1) {
        const ax = a.S[ak] / 100, az = a.S[ak + 1] / 100;
        if (Math.hypot(bx - ax, bz - az) < 8) {
          x = ax + (bx - ax) * f; z = az + (bz - az) * f;
          let d = (ba - a.S[ak + 2] / 1000) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU;
          an = a.S[ak + 2] / 1000 + d * f;
        }
      }
      if (!s.alive || Math.hypot(x - s.x, z - s.z) > 9) s.spawn(x, z, an, mass); // (re)spawn or a jump: a fresh straight tail
      s.x = x; s.z = z; s.a = an; s.m = mass; s.best = b.S[k + 4] / 10; s.kills = b.S[k + 5]; s.boosting = !!(fl & 2); s.slip = !!(fl & 4); s.placed = b.S[k + 9]; s.spawnT = b.S[k + 10] / 10;
      s.ta = b.S[k + 11] / 1000;
      const pw = b.S[k + 7];
      s.power = pw >= 0 && TYPES[pw] ? { type: TYPES[pw], t: b.S[k + 8] / 10, dur: POWERS[TYPES[pw]].dur } : null;
      s.r += (radiusOf(s.m) - s.r) * Math.min(1, dt * 3);
      s.L += (lengthOf(s.m) - s.L) * Math.min(1, dt * 2.5);
      let dx = s.x - s.lx, dz = s.z - s.lz, dd = Math.hypot(dx, dz);
      while (dd >= HS) { s.lx += (dx / dd) * HS; s.lz += (dz / dd) * HS; s.rec(s.lx, s.lz); dx = s.x - s.lx; dz = s.z - s.lz; dd = Math.hypot(dx, dz); }
      s.aliveT += dt;
    }
    M.items.length = 0;
    for (let j = 0; j + 4 < b.I.length; j += 5) if (TYPES[b.I[j + 3]]) M.items.push({ id: b.I[j], x: b.I[j + 1] / 100, z: b.I[j + 2] / 100, type: TYPES[b.I[j + 3]], t: b.I[j + 4] / 10 });
    return true;
  }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
