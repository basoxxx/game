// Assalto Baso — online matches over a started Room (src/net/room.js, fast channel). Host-authoritative:
//   guests send one input per sim tick (60 Hz), packed and sent ~30 Hz with the unacknowledged window
//   (InputRing: a lost packet loses nothing, presses are per-tick bits so edges survive); the host queues
//   them and consumes one per tick; snapshots (sim.snapshot(), ~1 kB) go down at 20 Hz with the last
//   consumed input of every player (ack) and the sim events go down reliably in batches.
//   The guest keeps a mirror sim from the same cfg: others are interpolated between the last two snapshots,
//   its own player is predicted (movement and weapon run locally on the mirror; on every snapshot the
//   acked state is taken and the pending inputs replayed, the visual error eases out).
//   Hitscan on the host is lag-compensated: the shooter's p.lag = (rtt + interpolation) in ticks.
// No DOM: src/assalto/game.js drives these; node tests drive them over a fake room.
//
// Host:  const H = new AsHost(room, sim, { order })    order[i] = room seat of player i (-1 = bot)
//        H.input(i) → input record for this tick (null = none: the sim idles that player)
//        H.event(e), H.update(dt) (sends), H.end(result)
// Guest: const G = new AsGuest(room, mirror, { me }); G.push(rec) once per local tick (predicts),
//        G.update(dt) → applies the newest snapshot + interpolation, G.takeEvents(), G.onEnd(r)
import { InputRing, InputAccept } from '../net/realtime.js';
import { blankInput, wrapA, HIST } from './sim.js';
import { Bot } from './bots.js';
import { navFor } from './nav.js';

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 20, SEND_HZ = 30;
const BITS = ['fire', 'ads', 'jump', 'crouch', 'sprint', 'walk', 'reload', 'use', 'nade', 'gad', 'gnext'];
// compact input: [mx, mz, yaw, pitch, bits, slot, next, buy, my, x] (my: drones' climb; x: the mode's extra action bits, see sim.js)
export function packInput(r) {
  let b = 0; BITS.forEach((k, j) => { if (r[k]) b |= 1 << j; });
  const a = [Math.round(r.mx * 100), Math.round(r.mz * 100), Math.round(r.yaw * 1000), Math.round(r.pitch * 1000), b, r.slot, r.next | 0];
  if (r.buy || r.my || r.x) { a.push(String(r.buy || '').slice(0, 12)); if (r.my || r.x) a.push(Math.round((r.my || 0) * 100)); if (r.x) a.push(r.x & 255); }
  return a;
}
export function unpackInput(a, out = blankInput()) {
  if (!Array.isArray(a)) return out;
  const c = (v, lo, hi) => Math.max(lo, Math.min(hi, +v || 0));
  out.mx = c(a[0] / 100, -1, 1); out.mz = c(a[1] / 100, -1, 1); out.yaw = wrapA((+a[2] || 0) / 1000); out.pitch = c(a[3] / 1000, -1.5, 1.5);
  const b = a[4] | 0; BITS.forEach((k, j) => { out[k] = !!(b & (1 << j)); });
  out.slot = Number.isInteger(a[5]) && a[5] >= -1 && a[5] <= 4 ? a[5] : -1; out.next = Math.sign(a[6] | 0); out.buy = typeof a[7] === 'string' ? a[7] : ''; out.my = a.length > 8 ? c(a[8] / 100, -1, 1) : 0;
  out.x = (a[9] | 0) & 255;
  return out;
}
// the events the guests need (cosmetic or HUD); the high-rate ones are rounded
const NET_EV = new Set(['shot', 'impact', 'hit', 'kill', 'spawn', 'step', 'land', 'jump', 'throw', 'bounce', 'boom', 'smoke', 'plant', 'defuse', 'bombboom', 'bombdrop', 'bombpick', 'round', 'roundEnd', 'go', 'over', 'half', 'buy', 'knife', 'clang', 'reload', 'reloaded', 'switch', 'empty', 'tgtdown', 'z', 'ent', 'drone', 'dshot', 'al', 'mel', 'br']);
const rnd = (e) => { const o = {}; for (const k in e) { const v = e[k]; o[k] = typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v; } return o; };

export class AsHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.S = sim; this.order = o.order || sim.players.map((_, i) => i);
    this.acc = new InputAccept(); this.q = sim.players.map(() => []); this.last = sim.players.map(() => null); this.ack = sim.players.map(() => 0);
    this.cons = sim.players.map(() => 0); this.evq = []; this.snapT = 0; this.gone = new Set(); this.sent = 0; this.rec = sim.players.map(() => blankInput());
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const i = this.idx(seat); if (i > 0) this.away(i, true); }),
      room.on('back', (seat) => { const i = this.idx(seat); if (i > 0) { this.away(i, false); this.acc.last[seat] = 0; this.q[i].length = 0; } }),
    ];
  }
  idx(seat) { return this.order.indexOf(seat); }
  // a guest who leaves is played by a bot until they come back
  away(i, on) {
    const S = this.S, p = S.players[i]; if (!p) return;
    if (on) { this.gone.add(i); p.bot = true; p.human = false; if (!S.nav) S.nav = navFor(S.map, S.world); p.brain = p.brain || new Bot(S, p); }
    else { this.gone.delete(i); p.bot = false; p.human = true; }
    this.onAway?.(i, on);
  }
  msg(k, d, seat) {
    const i = this.idx(seat); if (i <= 0 || !d) return;
    if (k === 'in') {
      const list = this.acc.take(seat, d);
      const Q = this.q[i];
      for (const a of list) Q.push(a);
      // far behind (a stall): fold the extra inputs, keeping their presses
      while (Q.length > 8) { const a = Q.shift(), b = Q[0]; if (Array.isArray(a) && Array.isArray(b)) { b[4] |= a[4] & (4 | 64 | 256); if (a[5] >= 0 && b[5] < 0) b[5] = a[5]; if (a[7] && !b[7]) b[7] = a[7]; if (a[8]) { while (b.length < 8) b.push(b.length === 7 ? '' : 0); b[8] = (b[8] | 0) | a[8]; } } this.cons[i]++; }
      if (this.gone.has(i)) this.away(i, false);
    } else if (k === 'hi') { this.acc.last[seat] = 0; this.room.sendTo?.(seat, 'w', this.snapshot()); }
  }
  // the record of remote player i for this tick (one queued input; when none arrived, the last one held
  // with its presses cleared)
  input(i) {
    if (this.gone.has(i)) return null;
    const Q = this.q[i], r = this.rec[i];
    if (Q.length) { unpackInput(Q.shift(), r); this.cons[i]++; this.last[i] = r; }
    else if (this.last[i]) { r.jump = r.reload = r.nade = false; r.slot = -1; r.next = 0; r.buy = ''; }
    else return null;
    // lag compensation: what the guest saw is ~rtt + one snapshot interval old
    const p = this.S.players[i], rtt = this.room.rtt?.[this.order[i]] || 0;
    p.lag = Math.min(HIST - 2, Math.round((rtt + 1000 / SNAP_HZ + 16) / (1000 / 60)));
    return r;
  }
  event(e) { if (NET_EV.has(e.k)) this.evq.push(rnd(e)); }
  snapshot() {
    const s = this.S.snapshot(); s.ts = Math.round(nowMs());
    s.a = this.order.map((seat) => (seat > 0 ? this.acc.ack(seat) - this.q[this.order.indexOf(seat)].length : 0));
    return s;
  }
  update(dt) {
    this.snapT += dt;
    const N = this.S.def.net;   // a mode may send per guest (interest management: royale/net.js)
    if (this.evq.length) { if (N?.events) N.events(this, this.evq); else this.room.send('ev', this.evq); this.evq = []; }
    if (this.snapT < 1 / SNAP_HZ) return false;
    this.snapT = Math.min(this.snapT - 1 / SNAP_HZ, 1 / SNAP_HZ);
    if (N?.send) N.send(this); else this.room.sendFast('w', this.snapshot());
    this.sent++;
    return true;
  }
  end(r) { if (this.evq.length) { this.room.send('ev', this.evq); this.evq = []; } this.room.send('end', r); }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}

// local-only events on the guest: its own player's are predicted on the mirror, the host's copies are dropped
const OWN = new Set(['shot', 'impact', 'empty', 'reload', 'reloaded', 'switch', 'knife', 'clang', 'jump', 'step', 'land', 'throw']);   // (drone events are host-only, shown to everybody)
export class AsGuest {
  constructor(room, mirror, o = {}) {
    this.room = room; this.M = mirror; this.me = o.me ?? 1; mirror.mirror = true; mirror.netMe = this.me;
    this.ring = new InputRing(120); this.prev = null; this.cur = null; this.curAt = 0; this.gap = 1000 / SNAP_HZ; this.evq = []; this.sendT = 1; this.got = 0; this.fresh = false;
    this.err = { x: 0, y: 0, z: 0 }; this.tmp = blankInput();
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', {});
  }
  msg(k, d) {
    if (k === 'w' && d && Array.isArray(d.P)) {
      if (this.cur && d.n < this.cur.n) return; // late packet
      const t = nowMs(); if (this.cur) this.gap = this.gap * 0.8 + Math.min(250, t - this.curAt) * 0.2;
      this.prev = this.cur; this.cur = d; this.curAt = t; this.got++; this.fresh = true;
    } else if (k === 'ev' && Array.isArray(d)) { for (const e of d) if (!(OWN.has(e.k) && e.p === this.me && !e.veh)) this.evq.push(e); }
    else if (k === 'end') this.onEnd?.(d);
  }
  get ready() { return !!this.cur; }
  // one local tick: queue the input, predict it on the mirror, send the window now and then
  push(rec, dt = 1 / 60) {
    const a = packInput(rec);
    this.ring.push(a);
    this.predict(unpackInput(a, this.tmp), true);
    this.sendT += dt;
    if (this.sendT >= 1 / SEND_HZ) { this.sendT = Math.min(this.sendT - 1 / SEND_HZ, 1 / SEND_HZ); this.room.sendFast('in', this.ring.packet(12)); }
  }
  // the local player's tick on the mirror (no damage there: the host decides hits)
  predict(inp, live) {
    const M = this.M, p = M.players[this.me];
    if (!p.alive) { p.yaw = inp.yaw; p.pitch = inp.pitch; return; }
    const n = M.ev.length;
    const pressed = (bit, v) => { const was = p.prev & bit; if (v) p.prev |= bit; else p.prev &= ~bit; return v && !was; };
    const jumpP = pressed(1, inp.jump), reloadP = pressed(2, inp.reload), nadeP = pressed(4, inp.nade), fireP = pressed(8, inp.fire);
    p.yaw = inp.yaw; p.pitch = Math.max(-1.45, Math.min(1.45, inp.pitch));
    M.drones?.predict(p, inp);
    const frozen = M.frozen(p);
    if (p.ride && M.ents) inp = M.ents.predictRide(p, inp);   // a seat; the vehicle it drives is predicted too
    else M.move(p, frozen ? 0 : inp.mx, frozen ? 0 : inp.mz, inp, jumpP && !frozen);
    if (!live) { M.ev.length = n; return; }
    if (inp.slot >= 0 && inp.slot !== p.cur) M.select(p, inp.slot);
    if (inp.next) M.cycle(p, inp.next > 0 ? 1 : -1);
    const nades = M.nades.length;
    M.weapon(p, inp, fireP, reloadP, nadeP, frozen);
    M.nades.length = Math.min(M.nades.length, nades + 1);
  }
  // the newest snapshot into the mirror: others eased from the previous one, the local player re-predicted
  update() {
    if (!this.cur) return false;
    const M = this.M, me = this.me, b = this.cur, a = this.prev, p = M.players[me];
    if (this.fresh) {
      this.fresh = false;
      const ox = p.x, oy = p.y, oz = p.z, wasAlive = p.alive, prevBits = p.prev, veh = M.ents?.preSnap(me), dr0 = M.drones?.own(me);
      M.applySnapshot(b, me);
      // replay the inputs the host has not consumed yet (movement only)
      const ack = b.a?.[me] | 0, at = this.ring.buf.find((x) => x.seq === ack);
      this.ring.ack(ack);
      // the jump edge as the host saw it at the acked input
      p.prev = (prevBits & ~1) | (at && at.input[4] & 4 ? 1 : 0);
      if (p.alive) for (const x of this.ring.pending()) this.predict(unpackInput(x, this.tmp), false);
      p.prev = prevBits;
      M.ents?.postSnap(me, veh);
      if (M.drones) M.drones.settle(me, dr0);
      if (wasAlive && p.alive) {
        const ex = ox - p.x, ey = oy - p.y, ez = oz - p.z;
        if (Math.hypot(ex, ey, ez) < 2) { this.err.x += ex; this.err.y += ey; this.err.z += ez; } else this.err.x = this.err.y = this.err.z = 0;
      } else this.err.x = this.err.y = this.err.z = 0;
      this.base = b.P.map((r) => (Array.isArray(r) ? r[0].slice(0, 9) : null));
    }
    // others: between the previous and the newest snapshot
    if (a && this.base) {
      const f = Math.min(1, (nowMs() - this.curAt) / Math.max(30, this.gap));
      M.players.forEach((q, i) => {
        if (i === me || !a.P[i] || !b.P[i]) return;
        const A = a.P[i][0], B = b.P[i][0];
        if (Math.hypot(A[0] - B[0], A[2] - B[2]) > 3) return;
        q.x = A[0] + (B[0] - A[0]) * f; q.y = A[1] + (B[1] - A[1]) * f; q.z = A[2] + (B[2] - A[2]) * f;
        q.yaw = A[6] + wrapA(B[6] - A[6]) * f; q.pitch = A[7] + (B[7] - A[7]) * f;
      });
    }
    return true;
  }
  // the visual offset of the local player after a correction, easing to zero
  ease(dt) { const k = Math.exp(-dt * 12); this.err.x *= k; this.err.y *= k; this.err.z *= k; return this.err; }
  takeEvents() { const out = this.evq; this.evq = []; return out; }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
