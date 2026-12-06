// Raffica — online co-op over a started Room (src/net/room.js, with the fast channel). No DOM: the game
// (src/raffica/game.js) drives these, and node tests drive them over a fake transport.
//
// Host (runs the only real RafficaSim):
//   const N = new NetHost(room, sim, { order })   order[i] = room seat of player i (order[0] = 0, the host)
//   N.remote(i)              player i plays on another device
//   N.input(i, sim, out)     its input record for this tick: the guest's inputs in order (each one lasts two
//                            ticks = 1/30 s, as sent), the autopilot while it is disconnected
//   N.away(i)                disconnected (the autopilot plays and picks its cards)
//   N.event(e)               a sim event (the reliable copy goes out with the next snapshot)
//   N.update(dt)             ~15 Hz: compact snapshot over the fast channel + the batched events (reliable);
//                            a level-up waits for every pick at most CHOOSE_MAX s, then picks for the late ones
//   N.end(result)            the shared results
//   callbacks: onPick(i, k), onAway(i, away)
// Guest (a mirror RafficaSim built from the same cfg, never stepped):
//   const G = new NetGuest(room, mirror, { me })
//   G.sendInput(rec, dt)     ~30 Hz over the fast channel (the unacknowledged window, see InputRing)
//   G.update(dt, rec)        interpolates the world ~100 ms in the past into the mirror, predicts the own
//                            robot's movement with a soft correction, moves the cosmetic bullets
//   G.takeEvents()           host events now due (kill, boom, wave, levelup, pick…) for view, sound and HUD
//   G.pick(k)                level-up choice (or 9 = reroll)
//   callbacks: onSync(d), onEnd(result), onShot(e) (cosmetic muzzle events for the view)
// Messages: guest → host 'in' (fast), 'tp' (fast, clock), 'pick', 'hi'; host → guest 'w' (fast snapshot),
// 'tq' (fast, clock), 'ev' (events), 'sync' (cards / offers after a (re)join), 'end'.
import { InputRing, InputAccept, SnapshotBuffer, ClockSync } from '../net/realtime.js';
import { packInput, unpackInput, worldSnap, applyWorld, snapPlayer, netEvent } from './net.js';
import { autopilot, pickCard } from './ai.js';
import { WEAPONS } from './meta.js';
import { PR } from './sim.js';

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 15, INPUT_HZ = 30, DELAY = 100, CHOOSE_MAX = 15;

export class NetHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.sim = sim; this.now = o.now || nowMs;
    this.order = o.order || sim.players.map((_, i) => i);
    this.acc = new InputAccept();
    const n = sim.players.length;
    this.q = Array.from({ length: n }, () => []); this.cur = Array.from({ length: n }, () => ({ mx: 0, my: 0, ax: 0, ay: 0 }));
    this.hold = new Array(n).fill(0); this.applied = new Array(n).fill(0);
    this.gone = new Set(); this.evq = []; this.snapT = 0; this.sent = 0; this.chooseT = 0;
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.add(i); this.q[i].length = 0; this.onAway?.(i, true); } }),
      room.on('back', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.delete(i); this.onAway?.(i, false); this.sync(seat); } }),
    ];
    // seats that are not here at the start play on autopilot from the first tick
    for (let i = 1; i < n; i++) { const s = room.seats?.find((x) => x.seat === this.order[i]); if (!s || !s.connected) this.gone.add(i); }
  }
  idx(seat) { return this.order.indexOf(seat); }
  remote(i) { return i > 0; }
  away(i) { return this.gone.has(i); }
  msg(k, d, seat) {
    const i = this.idx(seat); if (i <= 0) return;
    if (k === 'in') {
      const list = this.acc.take(seat, d); if (!list.length) return;
      const top = d.from + d.list.length - 1, Q = this.q[i];
      list.forEach((a, j) => { if (Array.isArray(a)) Q.push({ seq: top - list.length + 1 + j, a }); });
      // a burst after a stall: keep the latency short, but no dash / gadget / swap press is lost
      while (Q.length > 6) { const x = Q.shift(); Q[0].a = Q[0].a.slice(); Q[0].a[4] |= x.a[4] & 14; }
      if (this.gone.has(i)) { this.gone.delete(i); this.onAway?.(i, false); }
    } else if (k === 'tp') this.room.sendFastTo(seat, 'tq', { a: d?.a, h: this.now() });
    else if (k === 'pick') { const kk = d?.k | 0; if ((kk >= 0 && kk < 4) || kk === 9) this.onPick?.(i, kk); }
    else if (k === 'hi') { this.acc.last[seat] = 0; this.applied[i] = 0; this.q[i].length = 0; this.sync(seat); } // a fresh page: input numbers restart
  }
  input(i, S, out) {
    if (this.gone.has(i)) { autopilot(S, i, out); return out; }
    const Q = this.q[i];
    if (this.hold[i] <= 0 && Q.length) {
      const x = Q.shift();
      unpackInput(x.a, this.cur[i]);
      this.applied[i] = x.seq; this.hold[i] = 2;
    }
    this.hold[i]--;
    Object.assign(out, this.cur[i]); out.pick = -1;
    return out;
  }
  event(e) { if (e.k === 'levelup') this.chooseT = 0; const o = netEvent(e, this.sim); if (o) { o.t = Math.round(this.now()); this.evq.push(o); } }
  snapshot() { return worldSnap(this.sim, this.applied.map((s, i) => (i ? s : 0))); }
  update(dt) {
    const S = this.sim;
    if (S.state === 'choose') {
      this.chooseT += dt;
      if (this.chooseT > CHOOSE_MAX) S.players.forEach((p, i) => { if (!p.picked && p.offer.length) this.onPick?.(i, pickCard(p.offer)); });
    } else this.chooseT = 0;
    this.snapT += dt;
    if (this.snapT < 1 / SNAP_HZ) return false;
    this.snapT = Math.min(this.snapT - 1 / SNAP_HZ, 1 / SNAP_HZ);
    this.flush();
    const s = this.snapshot(); s.h = Math.round(this.now());
    this.room.sendFast('w', s); this.sent++;
    return true;
  }
  flush() { if (this.evq.length) { this.room.send('ev', this.evq); this.evq = []; } }
  // everything a guest cannot rebuild from snapshots: cards, offers, the level-up state
  sync(seat) {
    const S = this.sim;
    const d = { level: S.level, state: S.state, players: S.players.map((p) => ({ cards: { ...p.cards }, offer: p.offer.slice(), picked: p.picked ? 1 : 0, rr: p.rerolls })) };
    if (seat == null) this.room.send('sync', d); else this.room.sendTo(seat, 'sync', d);
  }
  end(r) { this.flush(); this.room.send('end', r); }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}

export class NetGuest {
  constructor(room, mirror, o = {}) {
    this.room = room; this.M = mirror; this.me = o.me ?? 1; this.now = o.now || nowMs; this.delay = o.delay ?? DELAY;
    this.ring = new InputRing(64); this.buf = new SnapshotBuffer(40); this.clock = new ClockSync(this.now);
    this.inT = 1; this.pingT = 9; this.pings = 0; this.evq = []; this.pp = null; this.got = 0; this.lastRt = 0;
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', {});
  }
  msg(k, d) {
    if (k === 'w') { if (d && typeof d.h === 'number') { this.buf.push(d.h, d); this.got++; } }
    else if (k === 'tq') { if (typeof d?.a === 'number') { this.clock.sample(d.a, d.h); this.pings++; } }
    else if (k === 'ev') { if (Array.isArray(d)) for (const e of d) this.evq.push(e); }
    else if (k === 'sync') this.onSync?.(d);
    else if (k === 'end') this.onEnd?.(d);
  }
  get ready() { return !!this.buf.latest; }
  renderTime() {
    if (this.pings) return this.clock.now() - this.delay;
    return (this.buf.latest?.t ?? 0) - this.delay;
  }
  sendInput(rec, dt) {
    this.pingT += dt;
    if (this.pingT >= (this.pings < 4 ? 0.2 : 1)) { this.pingT = 0; this.room.sendFast('tp', { a: this.now() }); }
    this.inT += dt;
    if (this.inT < 1 / INPUT_HZ) return false;
    this.inT = Math.min(this.inT - 1 / INPUT_HZ, 1 / INPUT_HZ);
    this.ring.push(packInput(rec));
    this.room.sendFast('in', this.ring.packet(8));
    return true;
  }
  pick(k) { this.room.send('pick', { k }); }
  // world → mirror, own robot predicted
  update(dt, rec) {
    const L = this.buf.latest; if (!L) return false;
    let rt = this.renderTime();
    if (rt < this.lastRt) rt = this.lastRt; // never back in time (clock corrections)
    this.lastRt = rt;
    let pair = null;
    this.buf.sample(rt, (a, b, f) => { pair = [a, b, f]; return b; });
    if (!pair) { const L0 = this.buf.list, s = rt <= L0[0].t ? L0[0].snap : L.snap; pair = [s, s, 1]; }
    applyWorld(this.M, pair[0], pair[1], pair[2], { skip: this.me });
    this.ring.ack(L.snap.ack?.[this.me] || 0);
    this.predict(dt, rec, L.snap);
    this.cosmetic(dt);
    return true;
  }
  // own movement: local integration (same model as the sim), pulled softly towards the host's position
  // with the not yet acknowledged inputs replayed on top
  predict(dt, rec, snap) {
    const M = this.M, p = M.players[this.me], sp0 = snapPlayer(snap, this.me);
    if (!p || !sp0) return;
    if (!sp0.alive || sp0.down || !this.pp) { this.pp = { x: sp0.x, y: sp0.y, vx: sp0.vx, vy: sp0.vy, dashT: 0, dx: 0, dy: 0, prevDash: false, grace: 0 }; }
    const P = this.pp;
    if (!sp0.alive || sp0.down) { this.write(p, P, sp0); return; }
    const moving = M.state !== 'choose' && M.state !== 'won' && M.state !== 'lost';
    const spd = (p.s?.spd || 7.2) * (p.laserOn ? 0.72 : 1);
    const move = (o, r, h, dash) => {
      let mx = r.mx || 0, my = r.my || 0; const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
      if (dash && o.dashT > 0) { o.dashT -= h; o.vx = o.dx * 24; o.vy = o.dy * 24; }
      else { const k = Math.min(1, h * 16); o.vx += (mx * spd - o.vx) * k; o.vy += (my * spd - o.vy) * k; }
      o.x += o.vx * h; o.y += o.vy * h; M.collide(o, PR);
    };
    if (moving && rec) {
      const de = rec.dash && !P.prevDash;
      if (de && sp0.dashCd <= 0.05 && M.state !== 'intro' && P.dashT <= 0) {
        let dx = rec.mx, dy = rec.my; if (Math.hypot(dx, dy) < 0.2) { dx = p.aimX; dy = p.aimY; }
        const l = Math.hypot(dx, dy) || 1; P.dx = dx / l; P.dy = dy / l; P.dashT = 0.17; P.grace = 0.45; p.dashT = 0.17;
      }
      P.prevDash = !!rec.dash;
      move(P, rec, dt, true);
      if (P.dashT <= 0) p.dashT = 0;
    }
    // where the host will have us once it has applied what we sent
    const T = { x: sp0.x, y: sp0.y, vx: sp0.vx, vy: sp0.vy, dashT: 0 };
    if (moving) { const tmp = {}; for (const a of this.ring.pending()) { unpackInput(a, tmp); move(T, tmp, 1 / 60, false); move(T, tmp, 1 / 60, false); } }
    const ex = T.x - P.x, ey = T.y - P.y, err = Math.hypot(ex, ey);
    if (P.grace > 0) P.grace -= dt;
    if (err > 3.5) { P.x = T.x; P.y = T.y; P.vx = T.vx; P.vy = T.vy; }
    else if (P.grace <= 0 || err > 2) { const k = Math.min(1, dt * (err > 1 ? 8 : 4)); P.x += ex * k; P.y += ey * k; }
    this.err = err;
    this.write(p, P, sp0);
    if (rec) { const al = Math.hypot(rec.ax, rec.ay); if (al > 0.15) { p.aimX = rec.ax / al; p.aimY = rec.ay / al; } }
  }
  write(p, P) { p.x = P.x; p.y = P.y; p.vx = P.vx; p.vy = P.vy; }
  // player bullets on the guest are cosmetic: they fly from every firing robot and vanish on what they hit
  cosmetic(dt) {
    const M = this.M, pb = M.pb, live = M.state === 'play' || M.state === 'boss';
    M.players.forEach((p, i) => {
      const w = M.weapon(p), W = WEAPONS[w.id];
      if (!live || !p.alive || p.down || !p.firing || w.id === 'laser' || w.id === 'arco') { p._cf = Math.max(0, (p._cf || 0) - dt); return; }
      p._cf = (p._cf || 0) - dt;
      let guard = 0;
      while (p._cf <= 0 && guard++ < 3) {
        const lv = w.lv - 1, rate = (W.rate?.[lv] || 3) * (p.s?.rate || 1);
        p._cf += 1 / rate;
        this.shot(p, i, w.id, lv);
      }
    });
    for (let i = 0; i < pb.n; i++) {
      if (pb.kind[i] === 4) {
        const t = M.nearestEnemy(pb.x[i], pb.y[i], 12);
        if (t >= 0) { const e = M.E[t], a = Math.atan2(pb.vy[i], pb.vx[i]), want = Math.atan2(e.y - pb.y[i], e.x - pb.x[i]); let d = want - a; d = Math.atan2(Math.sin(d), Math.cos(d)); const na = a + Math.max(-7 * dt, Math.min(7 * dt, d)), sp = Math.min(Math.hypot(pb.vx[i], pb.vy[i]) + 20 * dt, 22); pb.vx[i] = Math.cos(na) * sp; pb.vy[i] = Math.sin(na) * sp; }
      }
      pb.x[i] += pb.vx[i] * dt; pb.y[i] += pb.vy[i] * dt; pb.life[i] -= dt;
      let dead = pb.life[i] <= 0;
      if (!dead && M.solidAt(pb.x[i], pb.y[i], pb.r[i] * 0.5)) { dead = true; this.onShot?.({ k: 'spark', x: pb.x[i], y: pb.y[i], kind: pb.kind[i] }); }
      if (!dead) {
        const n = M.near(pb.x[i], pb.y[i], 2.2);
        for (let j = 0; j < n; j++) {
          const e = M.E[M.nb[j]]; if (!e.alive || e.spawnT > 0 || pb.last[i] === e.i) continue;
          const dx = e.x - pb.x[i], dy = e.y - pb.y[i], rr = e.r + pb.r[i];
          if (dx * dx + dy * dy > rr * rr) continue;
          this.onShot?.({ k: 'hit', x: pb.x[i], y: pb.y[i], kind: pb.kind[i], a: Math.atan2(pb.vy[i], pb.vx[i]) });
          pb.last[i] = e.i;
          if (pb.kind[i] !== 3 && pb.pierce[i]-- <= 0) { dead = true; break; }
        }
        const Bo = M.boss;
        if (!dead && Bo && Bo.hp > 0 && Bo.vis && (Bo.x - pb.x[i]) ** 2 + (Bo.y - pb.y[i]) ** 2 < (Bo.r + pb.r[i]) ** 2) { dead = true; this.onShot?.({ k: 'hit', x: pb.x[i], y: pb.y[i], kind: pb.kind[i], a: 0, boss: 1 }); }
      }
      if (dead) { M.removePB(i); i--; }
    }
  }
  shot(p, i, id, lv) {
    const M = this.M, W = WEAPONS[id], s = p.s || {}, ax = p.aimX, ay = p.aimY, ang = Math.atan2(ay, ax), sz = s.size || 1, bs = s.bspd || 1, multi = s.multi || 0;
    const mx = p.x + ax * 0.55, my = p.y + ay * 0.55, R = Math.random;
    this.onShot?.({ k: 'shot', x: mx, y: my, p: i, w: id, a: ang });
    const add = (x, y, a, sp, kind, pierce) => M.addPB(x, y, a, sp, W.life * bs, 0, W.r * sz, kind, i, pierce, 0);
    if (id === 'chiodi') { const n = W.streams[lv] + multi; for (let k = 0; k < n; k++) { const o = (k - (n - 1) / 2) * 0.28; add(mx - ay * o, my + ax * o, ang + (R() - 0.5) * W.spread * 2, W.spd * bs, 0, s.pierce || 0); } }
    else if (id === 'spargi') { const n = W.pellets[lv] + multi * 2; for (let k = 0; k < n; k++) add(mx, my, ang + ((k / (n - 1)) - 0.5) * W.cone + (R() - 0.5) * 0.06, W.spd * bs * (0.85 + R() * 0.3), 1, s.pierce || 0); }
    else if (id === 'bulloni') { for (let k = 0; k <= multi; k++) add(mx, my, ang + (k - multi / 2) * 0.18, W.spd * bs, 2, 0); }
    else if (id === 'sega') { for (let k = 0; k <= multi; k++) add(mx, my, ang + (k - multi / 2) * 0.22, W.spd * bs, 3, 99); }
    else if (id === 'droni') { for (let k = 0; k <= multi; k++) add(mx, my, ang + (R() < 0.5 ? 1 : -1) * (0.7 + R() * 0.6), W.spd * bs, 4, s.pierce || 0); }
  }
  // the turret's shots come as events: a cosmetic bullet too
  turretShot(e) { this.M.addPB(e.x + Math.cos(e.a) * 0.6, e.y + Math.sin(e.a) * 0.6, e.a, 28, 0.6, 0, 0.2, 0, 0, 0, 0); }
  takeEvents() {
    const rt = this.lastRt, out = [];
    while (this.evq.length && this.evq[0].t <= rt) out.push(this.evq.shift());
    // a long stall (or a clock jump): never sit on a pile of old events
    if (this.evq.length > 400) out.push(...this.evq.splice(0, this.evq.length - 200));
    return out;
  }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
