// Territorio — online matches over a started Room (src/net/room.js, fast channel), Botti pattern: host-authoritative.
// The host runs the only real Sim. Guests send their heading (~30 Hz); the host sends
//   - snapshots (~15 Hz, unreliable): every player's head / heading / timers / score counters, power-ups, the clock
//   - board changes ('og' own-land cells, 'tg' trail cells, reliable): found by diffing the grids against what was
//     last sent, so captures and wipes cost only the cells that changed; a full copy ('full') answers a guest's 'hi'
//   - the events worth showing ('ev') and the final numbers ('end')
// The guest keeps a MIRROR Sim built from the same options (same seed: same obstacles, rivals and first spawn)
// that is never stepped: it only receives these, so the existing renderer reads it as if it were running it.
// No DOM here: src/territorio/game.js drives these; node tests can too.
//
// Host:  const H = new TrHost(room, sim, { order })   order[i] = room seat of the i-th human (sim slot i)
//        H.ready(); H.event(e) per sim event; H.update(dt); H.end()
// Guest: const G = new TrGuest(room, mirror); G.sendInput(heading, dt); G.update(dt); onEnd(r)
import { POWERS } from './sim.js';

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 15, INPUT_HZ = 30;
const KINDS = Object.keys(POWERS);
const q = (v, k) => Math.round((v || 0) * k);
const TAU = Math.PI * 2;
const PN = 19; // numbers per player in a snapshot

export class TrHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.sim = sim; this.humans = sim.players.filter((p) => p.human);
    this.order = o.order || this.humans.map((_, i) => i);
    this.seq = 0; this.snapT = 0; this.evq = []; this.hello = new Set([room.mySeat ?? 0]); this.gone = new Set(); this.t0 = nowMs();
    this.lastOwn = Uint8Array.from(sim.own); this.lastTrail = Uint8Array.from(sim.trail);
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.add(i); this.humans[i].auto = true; this.onAway?.(i, true); } }),
      room.on('back', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.delete(i); this.humans[i].auto = false; this.onAway?.(i, false); } }),
    ];
  }
  idx(seat) { return this.order.indexOf(seat); }
  ready() {
    if (nowMs() - this.t0 > 8000) return true;
    return this.order.every((seat, i) => i === 0 || seat < 0 || this.gone.has(i) || this.hello.has(seat));
  }
  msg(k, d, seat) {
    const i = this.idx(seat); if (i <= 0 || !d) return;
    const p = this.humans[i]; if (!p) return;
    if (k === 'in') {
      if (typeof d.a === 'number' && p.alive && !p.auto) p.want = Math.max(-4, Math.min(4, d.a / 1000));
      if (this.gone.has(i)) { this.gone.delete(i); p.auto = false; this.onAway?.(i, false); }
    } else if (k === 'hi') { this.hello.add(seat); this.room.sendTo?.(seat, 'full', this.full()); this.room.sendTo?.(seat, 'w', this.snapshot()); }
  }
  full() {
    const S = this.sim, own = S.own, rle = [], tr = [];
    let run = 0, cur = own[0];
    for (let c = 0; c < own.length; c++) { if (own[c] === cur && run < 60000) run++; else { rle.push(cur, run); cur = own[c]; run = 1; } }
    rle.push(cur, run);
    for (let c = 0; c < S.trail.length; c++) if (S.trail[c]) tr.push(c, S.trail[c]);
    return { own: rle, tr };
  }
  event(e) {
    if (e.type === 'bump' || e.type === 'end') return;
    const o = { type: e.type, p: e.p ? e.p.id - 1 : -1, by: e.by ? e.by.id - 1 : -1 };
    for (const k of ['n', 'len', 'combo', 'mult', 'pts', 'why', 'kind']) if (e[k] !== undefined) o[k] = e[k];
    if (e.pct !== undefined) o.pct = Math.round(e.pct * 100) / 100;
    for (const k of ['x', 'y']) if (e[k] !== undefined) o[k] = Math.round(e[k] * 100) / 100;
    this.evq.push(o);
  }
  rec(p) {
    const S = this.sim;
    return [q(p.x, 100), q(p.y, 100), q(p.ang, 1000), (p.alive ? 1 : 0) | (p.out ? 2 : 0), q(p.turbo, 10), q(p.shield, 10), q(p.frozen, 10), p.combo, p.comboAt == null ? -1 : q(S.t - p.comboAt, 10), Math.round(p.points), p.kills, p.deaths, q(p.best, 10000), p.captured, q(p.respawnT, 10), p.powers, p.loops, p.bigLoop, p.bestCombo];
  }
  snapshot() {
    const S = this.sim, P = [];
    for (const p of S.players) P.push(...this.rec(p));
    const W = [];
    for (const w of S.powers) if (!w.taken) W.push(w.id, q(w.x, 100), q(w.y, 100), KINDS.indexOf(w.kind), q(w.life, 10));
    return { n: ++this.seq, t: q(S.t, 1000), tm: q(S.time, 10), P, W };
  }
  diffs() {
    const S = this.sim, og = [], tg = [];
    for (let c = 0; c < S.own.length; c++) {
      if (S.own[c] !== this.lastOwn[c]) { og.push(c, S.own[c]); this.lastOwn[c] = S.own[c]; }
      if (S.trail[c] !== this.lastTrail[c]) { tg.push(c, S.trail[c]); this.lastTrail[c] = S.trail[c]; }
    }
    if (og.length) this.room.send('og', og);
    if (tg.length) this.room.send('tg', tg);
  }
  update(dt) {
    this.snapT += dt;
    if (this.snapT < 1 / SNAP_HZ) return false;
    this.snapT = Math.min(this.snapT - 1 / SNAP_HZ, 1 / SNAP_HZ);
    this.diffs();
    if (this.evq.length) { this.room.send('ev', this.evq); this.evq = []; }
    this.room.sendFast('w', this.snapshot());
    return true;
  }
  // the final numbers: everything the ranking and the results read
  end() {
    const S = this.sim; this.snapT = 1; this.update(0);
    const lands = [...new Set(S.players.map((p) => p.land))];
    this.room.send('end', { why: S.why, w: S.winnerP ? S.winnerP.id : 0, P: S.players.flatMap((p) => this.rec(p)), C: lands.flatMap((l) => [l, S.count[l]]), t: q(S.t, 1000) });
  }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}

export class TrGuest {
  constructor(room, mirror, o = {}) {
    this.room = room; this.M = mirror; this.prev = null; this.cur = null; this.curAt = 0; this.gap = 1000 / SNAP_HZ; this.inT = 1; this.hasFull = false;
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', {});
  }
  msg(k, d) {
    const M = this.M;
    if (!d) return;
    if (k === 'w' && Array.isArray(d.P)) {
      if (this.cur && d.n < this.cur.n) return;
      const t = nowMs(); if (this.cur) this.gap = this.gap * 0.8 + Math.min(250, t - this.curAt) * 0.2;
      this.prev = this.cur; this.cur = d; this.curAt = t;
    } else if (k === 'og' && this.hasFull && Array.isArray(d)) { for (let j = 0; j + 1 < d.length; j += 2) M.setOwn(d[j], d[j + 1]); M.dirty = M.dirtyStamp = true; }
    else if (k === 'tg' && this.hasFull && Array.isArray(d)) { for (let j = 0; j + 1 < d.length; j += 2) this.setTrail(d[j], d[j + 1]); M.dirty = true; }
    else if (k === 'full' && Array.isArray(d.own)) {
      let c = 0; for (let j = 0; j + 1 < d.own.length; j += 2) for (let r = 0; r < d.own[j + 1]; r++) M.own[c++] = d.own[j];
      M.count.fill(0); for (let i = 0; i < M.own.length; i++) M.count[M.own[i]]++;
      M.trail.fill(0); for (const p of M.players) p.trail = [];
      for (let j = 0; j + 1 < d.tr.length; j += 2) this.setTrail(d.tr[j], d.tr[j + 1]);
      M.dirty = M.dirtyStamp = true; this.hasFull = true;
    } else if (k === 'ev' && Array.isArray(d)) {
      for (const e of d) M.events.push({ ...e, p: e.p >= 0 ? M.players[e.p] : null, by: e.by >= 0 ? M.players[e.by] : null });
    } else if (k === 'end') {
      for (let i = 0; i < M.players.length; i++) this.put(M.players[i], d.P.slice(i * PN, (i + 1) * PN), true);
      for (let j = 0; j + 1 < d.C.length; j += 2) M.count[d.C[j]] = d.C[j + 1];
      M.t = d.t / 1000; M.over = true; M.why = d.why; M.winnerP = d.w ? M.players[d.w - 1] : null;
      M.events.push({ type: 'end', why: d.why, p: M.winnerP });
      this.onEnd?.(d);
    }
  }
  setTrail(c, id) {
    const M = this.M, old = M.trail[c];
    if (old === id) return;
    if (old) { const p = M.players[old - 1]; if (p) { const k = p.trail.indexOf(c); if (k >= 0) p.trail.splice(k, 1); } }
    M.trail[c] = id;
    if (id) { const p = M.players[id - 1]; if (p) p.trail.push(c); }
  }
  get ready() { return !!this.cur && this.hasFull; }
  sendInput(want, dt) {
    this.inT += dt;
    if (this.inT < 1 / INPUT_HZ) return false;
    this.inT = Math.min(this.inT - 1 / INPUT_HZ, 1 / INPUT_HZ);
    this.room.sendFast('in', { a: q(want, 1000) });
    return true;
  }
  // one player's record into the mirror (position handled by the caller unless `pos`)
  put(p, r, pos) {
    const M = this.M;
    if (pos) { p.x = r[0] / 100; p.y = r[1] / 100; p.ang = r[2] / 1000; }
    p.alive = !!(r[3] & 1); p.out = !!(r[3] & 2); p.turbo = r[4] / 10; p.shield = r[5] / 10; p.frozen = r[6] / 10; p.combo = r[7];
    p.comboAt = r[8] < 0 ? null : M.t - r[8] / 10;
    p.points = r[9]; p.kills = r[10]; p.deaths = r[11]; p.best = r[12] / 10000; p.captured = r[13]; p.respawnT = r[14] / 10; p.powers = r[15]; p.loops = r[16]; p.bigLoop = r[17]; p.bestCombo = r[18];
    p.want = p.ang;
  }
  update() {
    const b = this.cur; if (!b) return false;
    const M = this.M, a = this.prev, W = M.W;
    const f = a ? Math.min(1, (nowMs() - this.curAt) / Math.max(30, this.gap)) : 1;
    M.t = b.t / 1000 + (nowMs() - this.curAt) / 1000; M.time = b.tm / 10;
    for (let i = 0; i < M.players.length && (i + 1) * PN <= b.P.length; i++) {
      const p = M.players[i], k = i * PN, wasAlive = p.alive;
      const bx = b.P[k] / 100, by = b.P[k + 1] / 100, ba = b.P[k + 2] / 1000;
      let x = bx, y = by, an = ba;
      if (a && (i + 1) * PN <= a.P.length && (a.P[k + 3] & 1) && (b.P[k + 3] & 1)) {
        const ax = a.P[k] / 100, ay = a.P[k + 1] / 100;
        if (Math.hypot(bx - ax, by - ay) < 5) {
          x = ax + (bx - ax) * f; y = ay + (by - ay) * f;
          let d = (ba - a.P[k + 2] / 1000) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU;
          an = a.P[k + 2] / 1000 + d * f;
        }
      }
      this.put(p, b.P.slice(k, k + PN), false);
      p.x = x; p.y = y; p.ang = an; p.cell = Math.floor(y) * W + Math.floor(x);
      void wasAlive;
    }
    M.powers = [];
    for (let j = 0; j + 4 < b.W.length; j += 5) if (KINDS[b.W[j + 3]]) M.powers.push({ id: b.W[j], x: b.W[j + 1] / 100, y: b.W[j + 2] / 100, kind: KINDS[b.W[j + 3]], life: b.W[j + 4] / 10 });
    return true;
  }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
