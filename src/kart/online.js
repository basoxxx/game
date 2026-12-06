// Kart Baso — online races over a started Room (src/net/room.js, fast channel). Host-authoritative:
//   · the host runs the only real Sim; every guest's kart is a human kart in it, driven by the inputs the
//     guest sends (numbered, one per 60 Hz tick, resent until acknowledged: src/net/realtime.js InputRing);
//   · the host sends snapshots (~20 Hz: every kart's full physics state, projectiles, oil, boxes, coins,
//     plus the last input it applied for each guest) and batches the sim events (reliable);
//   · a guest keeps a mirror Sim built from the same field and seed, never stepped as a whole: the other
//     karts are eased between the last two snapshots, while its OWN kart is predicted locally every tick
//     (Sim.predictKart: physics only, no items / hits / pickups) and reconciled on each snapshot (reset to
//     the host's state, then the inputs the host has not applied yet are replayed), so steering is immediate.
//     Items, hits, balloons, laps and the finish order only ever come from the host.
//   · the results the host computes are shared as they are ('end'), so both sides show the same order.
// No DOM: src/kart/game.js drives these; node tests can drive them over a fake room.
//
// Host:  const H = new KtHost(room, sim, { order, karts, id })   id: race id (the seed) shared by both sides   order[h] = room seat of human h (0 = host), karts[h] = its kart index
//        H.input(h, k.input) before sim.step for each remote human; H.event(e) for each sim event;
//        H.update(dt) sends; H.end(res) shares the results; H.setAuto(h, on) (pause → autopilot)
// Guest: const G = new KtGuest(room, sim, { me, kart })
//        G.tick(rec, dt) once per fixed step (own input: sent + predicted), G.update() per frame,
//        G.takeEvents(), G.onEnd = (res) => …
import { ITEM_IDS } from './data.js';
import { InputRing, InputAccept, lerp, lerpAngle } from '../net/realtime.js';

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 20, INPUT_HZ = 30, STEP = 1 / 60;
// kart state carried by a snapshot (enough to resume the physics exactly)
const KF = ['x', 'y', 'z', 'h', 'vx', 'vz', 'vy', 'fwd', 'air', 'airT', 'vyG', 'gy', 'drift', 'dCharge', 'dTier', 'hopT', 'trick', 'trickT', 'rampAir', 'lastRamp',
  'boostT', 'spinT', 'spinDir', 'tumbleT', 'invT', 'shieldT', 'mokaT', 'magT', 'respawnT', 'padT', 'mudT', 'ice', 'slipT', 'slip', 'stallT', 'ni', 'lastP', 'dist',
  'maxLap', 'lap', 'lapStart', 'finished', 'finishT', 'place', 'coins', 'coinsGot', 'hits', 'balloons', 'out', 'outT', 'roul', 'uses', 'wrongT', 'steerVis', 'prevDrift', 'prevItem', 'auto', 'estimated'];
const NK = KF.length;
const BOOL = new Set(['air', 'trick', 'rampAir', 'ice', 'slip', 'finished', 'out', 'auto', 'estimated']);
const IX = { x: 0, y: 1, z: 2, h: 3 };
const enc = (v) => (v === true ? 1 : v === false || v == null ? 0 : Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0);
const STATES = ['count', 'race', 'done'];
const PTYPES = ['ricciolo', 'bomba', 'olio'];
// events the guest makes itself for its own predicted kart (the host's copies are dropped)
const PRED = new Set(['hop', 'drift', 'tier', 'land', 'jump', 'trick', 'wall', 'splash', 'got', 'respawned']);
export const predicted = (e) => PRED.has(e.t) || (e.t === 'boost' && (e.tier || e.trick || e.pad));

// inputs on the wire: [steer in hundredths, bits thr|brk|drift|item|back|fwdAim]
export function packInput(r) { return [Math.round((r.steer || 0) * 100), (r.thr ? 1 : 0) | (r.brk ? 2 : 0) | (r.drift ? 4 : 0) | (r.item ? 8 : 0) | (r.back ? 16 : 0) | (r.fwdAim ? 32 : 0)]; }
export function unpackInput(a, out) {
  const b = a[1] | 0;
  out.steer = Math.max(-1, Math.min(1, (a[0] | 0) / 100)); out.thr = b & 1 ? 1 : 0; out.brk = b & 2 ? 1 : 0; out.drift = b & 4 ? 1 : 0; out.item = b & 8 ? 1 : 0; out.back = b & 16 ? 1 : 0; out.fwdAim = b & 32 ? 1 : 0;
  return out;
}

export function snapshot(sim) {
  const K = []; const I = []; const U = []; const L = [];
  for (const k of sim.karts) { for (const f of KF) K.push(enc(k[f])); I.push(k.item ? ITEM_IDS.indexOf(k.item) : -1); U.push(k.surf || 'road'); L.push(k.lapTimes.map(enc)); }
  const P = []; for (const p of sim.proj) P.push(p.id | 0, PTYPES.indexOf(p.type), enc(p.x), enc(p.y), enc(p.z), enc(p.h || 0), enc(p.life));
  const O = []; for (const o of sim.oils) O.push(enc(o.x), enc(o.y), enc(o.z), enc(o.r), enc(o.age), o.owner | 0);
  return { s: STATES.indexOf(sim.state), t: enc(sim.t), c: enc(sim.countT), e: enc(sim.endT || 0), K, I, U, L, P, O, B: sim.F.boxes.map((b) => Math.max(0, Math.round(b.t * 20))), C: sim.F.coins.map((c) => Math.max(0, Math.round(c.t * 4))) };
}
function applyKart(k, S, i) {
  const o = i * NK, K = S.K;
  for (let j = 0; j < NK; j++) { const f = KF[j], v = K[o + j]; k[f] = BOOL.has(f) ? !!v : v; }
  const it = S.I[i]; k.item = it >= 0 ? ITEM_IDS[it] : null; k.surf = S.U[i] || 'road';
  if (S.L?.[i]) k.lapTimes = S.L[i].slice();
}

// ───────── host
export class KtHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.sim = sim; this.order = o.order || [0]; this.karts = o.karts || [];
    this.acc = new InputAccept(); this.q = this.order.map(() => []); this.ack = this.order.map(() => 0);
    this.gone = new Set(); this.paused = new Set(); this.evq = []; this.snapT = 1; this.n = 0; this.sent = 0; this.id = o.id | 0;
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const h = this.order.indexOf(seat); if (h > 0) { this.gone.add(h); this.syncAuto(h); this.onAway?.(h, true); } }),
      room.on('back', (seat) => { const h = this.order.indexOf(seat); if (h > 0) { this.gone.delete(h); this.reset(h, seat); this.syncAuto(h); this.onAway?.(h, false); } }),
    ];
  }
  kart(h) { return this.sim.karts[this.karts[h]]; }
  reset(h, seat) { this.acc.last[seat] = 0; this.q[h] = []; this.ack[h] = 0; }
  // a human kart is driven by the CPU while its player is away or paused (and once over the line)
  syncAuto(h) { const k = this.kart(h); if (!k || k.finished || k.out) return; k.auto = this.gone.has(h) || this.paused.has(h); }
  setAuto(h, on) { if (on) this.paused.add(h); else this.paused.delete(h); this.syncAuto(h); }
  msg(k, d, seat) {
    const h = this.order.indexOf(seat); if (h <= 0 || !d || (d.id | 0) !== this.id) return; // an earlier race's packets are ignored
    if (k === 'in' && Array.isArray(d.list)) {
      const start = Math.max(this.acc.ack(seat) + 1, d.from | 0);
      const fresh = this.acc.take(seat, d);
      fresh.forEach((inp, j) => { if (Array.isArray(inp)) this.q[h].push({ s: start + j, i: inp }); });
      if (this.gone.has(h)) { this.gone.delete(h); this.syncAuto(h); this.onAway?.(h, false); }
    } else if (k === 'hi') { this.reset(h, seat); }
    else if (k === 'ap') { this.setAuto(h, !!d.on); }
  }
  // the next input of remote human h for this tick (one per tick, in order; a backlog is squeezed, keeping presses)
  input(h, out) {
    const q = this.q[h];
    while (q.length > 4) { const a = q.shift(); q[0].i = [q[0].i[0], (q[0].i[1] | 0) | ((a.i[1] | 0) & 12)]; }
    if (q.length) { const x = q.shift(); unpackInput(x.i, out); this.ack[h] = x.s; }
    return out;
  }
  event(e) { this.evq.push(e); }
  snapshot() {
    const s = snapshot(this.sim); s.n = ++this.n; s.id = this.id; s.A = this.order.map((_, h) => this.ack[h]);
    return s;
  }
  flush() { if (this.evq.length) { this.room.send('ev', { id: this.id, l: this.evq }); this.evq = []; } }
  update(dt) {
    this.snapT += dt; this.flush();
    if (this.snapT < 1 / SNAP_HZ) return false;
    this.snapT = Math.min(this.snapT - 1 / SNAP_HZ, 1 / SNAP_HZ);
    this.room.sendFast('w', this.snapshot()); this.sent++;
    return true;
  }
  end(res) { this.flush(); this.room.sendFast('w', this.snapshot()); this.room.send('end', { id: this.id, r: res }); }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}

// ───────── guest
export class KtGuest {
  constructor(room, sim, o = {}) {
    this.room = room; this.S = sim; this.me = o.me ?? 1; this.ki = o.kart ?? 0; this.id = o.id | 0; // race id: packets of an earlier race are ignored
    sim.mirror = true;
    this.ring = new InputRing(180); this.inT = 1; this.evq = []; this.got = 0;
    this.prev = null; this.cur = null; this.curAt = 0; this.gap = 1000 / SNAP_HZ; this.fresh = false;
    this.predicting = false; this.paused = false; this.err = 0;
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', { id: this.id });
  }
  get ready() { return !!this.cur; }
  msg(k, d) {
    if (!d || (d.id | 0) !== this.id) return;
    if (k === 'w' && Array.isArray(d.K)) {
      if (this.cur && d.n <= this.cur.n) return; // late or duplicate
      const t = nowMs(); if (this.cur) this.gap = this.gap * 0.8 + Math.max(16, Math.min(250, t - this.curAt)) * 0.2;
      this.prev = this.cur; this.cur = d; this.curAt = t; this.got++; this.fresh = true;
    } else if (k === 'ev' && Array.isArray(d.l)) { for (const e of d.l) this.evq.push(e); }
    else if (k === 'end' && d.r) this.onEnd?.(d.r);
  }
  setPaused(on) { this.paused = !!on; this.room.send('ap', { on: this.paused, id: this.id }); }
  canPredict() { const k = this.S.karts[this.ki]; return !!k && this.S.state === 'race' && !k.finished && !k.out && !k.auto && !this.paused && k.respawnT <= 0; }
  // one fixed step: the own input goes out (numbered) and moves the own kart at once
  tick(rec, dt = STEP) {
    const S = this.S, k = S.karts[this.ki];
    const pk = packInput(this.paused ? {} : rec);
    this.ring.push(pk);
    this.inT += dt;
    if (this.inT >= 1 / INPUT_HZ) { this.inT = Math.min(this.inT - 1 / INPUT_HZ, 1 / INPUT_HZ); this.room.sendFast('in', { ...this.ring.packet(16), id: this.id }); }
    if (!this.cur) return;
    if (S.state === 'count') {
      S.countT = Math.max(0, S.countT - dt);
      if (k) { if (rec.thr && !this.paused) { if (k.thrAt < 0) k.thrAt = S.countT; } else k.thrAt = -1; }
    } else if (S.state !== 'done') S.t += dt;
    this.predicting = this.canPredict();
    if (this.predicting) { unpackInput(pk, k.input); S.predictKart(k, dt); }
  }
  // newest snapshot into the mirror (own kart reconciled), others eased between the last two
  update() {
    if (!this.cur) return false;
    const S = this.S, b = this.cur, a = this.prev;
    if (this.fresh) { this.fresh = false; this.apply(b); }
    const f = Math.min(1, (nowMs() - this.curAt) / Math.max(30, this.gap));
    if (a && a.s === b.s) {
      S.karts.forEach((k, i) => {
        if (i === this.ki && this.predicting) return;
        const oa = i * NK, ob = i * NK;
        const ax = a.K[oa + IX.x], az = a.K[oa + IX.z], bx = b.K[ob + IX.x], bz = b.K[ob + IX.z];
        if (Math.hypot(ax - bx, az - bz) > 12) return; // respawned: no easing
        k.x = lerp(ax, bx, f); k.y = lerp(a.K[oa + IX.y], b.K[ob + IX.y], f); k.z = lerp(az, bz, f); k.h = lerpAngle(a.K[oa + IX.h], b.K[ob + IX.h], f);
      });
      if (S.proj.length && a.P.length) {
        const pa = new Map(); for (let j = 0; j < a.P.length; j += 7) pa.set(a.P[j], j);
        for (const p of S.proj) { const j = pa.get(p.id); if (j == null) continue; const q = p._b; p.x = lerp(a.P[j + 2], q[0], f); p.y = lerp(a.P[j + 3], q[1], f); p.z = lerp(a.P[j + 4], q[2], f); p.h = lerpAngle(a.P[j + 5], q[3], f); }
      }
    }
    return true;
  }
  apply(snap) {
    const S = this.S;
    S.state = STATES[snap.s] || 'race'; S.t = snap.t; S.countT = snap.c; S.endT = snap.e;
    const me = S.karts[this.ki];
    const keep = me ? { x: me.x, y: me.y, z: me.z, h: me.h, thrAt: me.thrAt, prevItem: me.prevItem, prevDrift: me.prevDrift } : null;
    S.karts.forEach((k, i) => applyKart(k, snap, i));
    if (me) me.thrAt = keep.thrAt;
    // own kart: the host's state after the last input it applied, then the inputs still on their way
    const ack = snap.A?.[this.me] | 0;
    this.ring.ack(ack);
    if (me && this.predicting && this.canPredict()) {
      const n0 = S.events.length;
      for (const pk of this.ring.pending()) { unpackInput(pk, me.input); S.predictKart(me, STEP); }
      S.events.length = n0; // replayed steps: their effects were already shown
      const err = Math.hypot(me.x - keep.x, me.z - keep.z); this.err = err;
      if (err < 4) { // small corrections are eased in over a few snapshots instead of a jump
        const w = 0.35;
        me.x = keep.x + (me.x - keep.x) * w; me.y = keep.y + (me.y - keep.y) * w; me.z = keep.z + (me.z - keep.z) * w; me.h = lerpAngle(keep.h, me.h, w);
      }
    }
    // the world
    S.F.boxes.forEach((bx, i) => { bx.t = (snap.B[i] || 0) / 20; });
    S.F.coins.forEach((c, i) => { c.t = (snap.C[i] || 0) / 4; });
    S.updateWorld(0);
    const P = snap.P, list = [];
    const old = new Map(S.proj.map((p) => [p.id, p]));
    for (let j = 0; j < P.length; j += 7) { const p = old.get(P[j]) || { id: P[j] }; p.type = PTYPES[P[j + 1]] || 'bomba'; p.x = P[j + 2]; p.y = P[j + 3]; p.z = P[j + 4]; p.h = P[j + 5]; p.life = P[j + 6]; p._b = [P[j + 2], P[j + 3], P[j + 4], P[j + 5]]; list.push(p); }
    S.proj = list;
    const O = snap.O; S.oils = []; for (let j = 0; j < O.length; j += 6) S.oils.push({ x: O[j], y: O[j + 1], z: O[j + 2], r: O[j + 3], age: O[j + 4], owner: O[j + 5] });
    S.order = S.karts.slice().sort((x, y) => x.place - y.place || x.i - y.i);
  }
  // host events (the own kart's purely physical ones are made locally while predicting)
  takeEvents() {
    const out = this.evq; this.evq = [];
    return this.predicting ? out.filter((e) => !(e.k === this.ki && predicted(e))) : out;
  }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
