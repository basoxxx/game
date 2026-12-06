// Botti — online battles over a started Room (src/net/room.js, fast channel). Host-authoritative:
// guests send inputs up (~30 Hz), the host runs the only real BottiSim and sends small snapshots down (~15 Hz,
// sim.snapshot(): positions in hundredths, the 15x13 cells as a string, ~1 kB) plus the sim events (reliable).
// No DOM: src/botti/game.js drives these; node tests can drive them over a fake transport.
//
// Host:  const H = new BtHost(room, sim, { order })      order[i] = room seat of player i (-1 = CPU)
//        H.input(i, out)   the record of a remote player for this tick (bomb / act presses are counted on the
//                          guest, so a press between two packets is never lost); disconnected → autopilot
//        H.event(e)        sim events, batched to the guests; H.update(dt) sends; H.end(r) shares the results
// Guest: const G = new BtGuest(room, mirror, { me })    mirror = a BottiSim built from the same cfg, never stepped
//        G.sendInput(rec, dt), G.update(dt) → interpolated world in the mirror, G.takeEvents(), onEnd(r)
import { blankInput } from './sim.js';

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 15, INPUT_HZ = 30;
const q = (v) => Math.round((v || 0) * 100);

export class BtHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.sim = sim; this.order = o.order || sim.players.map((_, i) => i);
    this.cur = sim.players.map(() => ({ mx: 0, my: 0, b: 0, a: 0 })); this.seen = sim.players.map(() => ({ b: -1, a: -1 }));
    this.pulse = sim.players.map(() => ({ b: 0, a: 0, hb: false, ha: false }));
    this.evq = []; this.snapT = 0; this.gone = new Set(); this.sent = 0;
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.add(i); this.sim.autopilot(i, true); this.onAway?.(i, true); } }),
      room.on('back', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.delete(i); this.sim.autopilot(i, false); this.seen[i] = { b: -1, a: -1 }; this.onAway?.(i, false); } }),
    ];
  }
  idx(seat) { return this.order.indexOf(seat); }
  msg(k, d, seat) {
    const i = this.idx(seat); if (i <= 0 || !d) return;
    if (k === 'in' && Array.isArray(d.i)) {
      const [mx, my, b, a] = d.i, c = this.cur[i], s = this.seen[i], P = this.pulse[i];
      c.mx = Math.max(-1, Math.min(1, (mx | 0) / 100)); c.my = Math.max(-1, Math.min(1, (my | 0) / 100));
      // counters: each increment is one press
      if (s.b < 0) s.b = b | 0; else if ((b | 0) > s.b) { P.b += Math.min(3, (b | 0) - s.b); s.b = b | 0; }
      if (s.a < 0) s.a = a | 0; else if ((a | 0) > s.a) { P.a += Math.min(3, (a | 0) - s.a); s.a = a | 0; }
      if (this.gone.has(i)) { this.gone.delete(i); this.sim.autopilot(i, false); this.onAway?.(i, false); }
    } else if (k === 'hi') { this.seen[i] = { b: -1, a: -1 }; this.room.sendTo?.(seat, 'w', this.snapshot()); }
  }
  // a press is held for one tick then released, so the sim sees an edge
  input(i, out = blankInput()) {
    const c = this.cur[i], P = this.pulse[i];
    out.mx = c.mx; out.my = c.my;
    if (P.hb) { out.bomb = false; P.hb = false; } else if (P.b > 0) { P.b--; out.bomb = true; P.hb = true; } else out.bomb = false;
    if (P.ha) { out.act = false; P.ha = false; } else if (P.a > 0) { P.a--; out.act = true; P.ha = true; } else out.act = false;
    return out;
  }
  event(e) { if (e.t === 'boom' || e.t === 'crate' || e.t === 'place' || e.t === 'die' || e.t === 'pick' || e.t === 'round' || e.t === 'go' || e.t === 'roundEnd' || e.t === 'over' || e.t === 'hurry' || e.t === 'fall' || e.t === 'shield' || e.t === 'kick' || e.t === 'remote' || e.t === 'item' || e.t === 'burnItem' || e.t === 'stop') this.evq.push({ ...e, x: e.x != null ? Math.round(e.x * 100) / 100 : e.x, y: e.y != null ? Math.round(e.y * 100) / 100 : e.y }); }
  snapshot() { const s = this.sim.snapshot(); s.ts = Math.round(nowMs()); return s; }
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

export class BtGuest {
  constructor(room, mirror, o = {}) {
    this.room = room; this.M = mirror; this.me = o.me ?? 1;
    this.prev = null; this.cur = null; this.curAt = 0; this.gap = 1000 / SNAP_HZ; this.evq = []; this.inT = 1; this.nb = 0; this.na = 0; this.pb = false; this.pa = false; this.got = 0;
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', {});
  }
  msg(k, d) {
    if (k === 'w' && d && typeof d.c === 'string') {
      if (this.cur && d.n < this.cur.n) return; // late packet
      const t = nowMs(); if (this.cur) this.gap = this.gap * 0.8 + Math.min(250, t - this.curAt) * 0.2;
      this.prev = this.cur; this.cur = d; this.curAt = t; this.got++;
    } else if (k === 'ev' && Array.isArray(d)) { for (const e of d) this.evq.push(e); }
    else if (k === 'end') this.onEnd?.(d);
  }
  get ready() { return !!this.cur; }
  // presses become counters (never lost between packets)
  sendInput(rec, dt) {
    if (rec.bomb && !this.pb) this.nb++; this.pb = !!rec.bomb;
    if (rec.act && !this.pa) this.na++; this.pa = !!rec.act;
    this.inT += dt;
    if (this.inT < 1 / INPUT_HZ) return false;
    this.inT = Math.min(this.inT - 1 / INPUT_HZ, 1 / INPUT_HZ);
    this.room.sendFast('in', { i: [q(rec.mx), q(rec.my), this.nb, this.na] });
    return true;
  }
  // the newest snapshot into the mirror, moving things eased from the previous one
  update() {
    if (!this.cur) return false;
    const M = this.M, a = this.prev, b = this.cur;
    M.applySnapshot(b);
    if (a && a.rd === b.rd) {
      const f = Math.min(1, (nowMs() - this.curAt) / Math.max(30, this.gap));
      const L = (x0, x1) => x0 + (x1 - x0) * f;
      M.players.forEach((p, i) => { const k = i * 12; if (k + 1 < a.P.length && Math.hypot(a.P[k] - b.P[k], a.P[k + 1] - b.P[k + 1]) < 150) { p.x = L(a.P[k], b.P[k]) / 100; p.y = L(a.P[k + 1], b.P[k + 1]) / 100; } });
      const ea = new Map(); for (let j = 0; j < a.E.length; j += 8) ea.set(a.E[j], j);
      for (let j = 0, e = 0; j < b.E.length; j += 8, e++) { const ja = ea.get(b.E[j]); const en = M.enemies[e]; if (ja != null && en) { en.x = L(a.E[ja + 2], b.E[j + 2]) / 100; en.y = L(a.E[ja + 3], b.E[j + 3]) / 100; } }
      const ba = new Map(); for (let j = 0; j < a.B.length; j += 7) ba.set(a.B[j], j);
      for (let j = 0, k = 0; j < b.B.length; j += 7, k++) { const ja = ba.get(b.B[j]); const bo = M.bombs[k]; if (ja != null && bo) { bo.x = L(a.B[ja + 2], b.B[j + 2]) / 100; bo.y = L(a.B[ja + 3], b.B[j + 3]) / 100; } }
    }
    return true;
  }
  takeEvents() { const out = this.evq; this.evq = []; return out; }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
