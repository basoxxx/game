// Voragine — online cities over a started Room (src/net/room.js, fast channel). The city, the traffic and the names
// come from the shared seed, so only what changes travels:
//   guest → host  'in' (~25 Hz, unreliable) [x, z, vx, vz, n]: where its hole is; n = how many times it was placed, so
//                 a position sent before a respawn is ignored. 'hi' (reliable): "I am here, tell me everything"
//   host → guests 'w' (~15 Hz, unreliable): clock, countdown, traffic clock and, per hole, place / points / flags / power-up
//                 'op' (~20 Hz, reliable and in order): e bite · g grown back · s hole swallowed · r respawn · p power-up · t taken
//                 'full' (answer to 'hi', also after a reconnection): what is gone, the power-ups, the holes
//                 'end': why the match ended and the final points
// The host decides every bite with the guests' positions; a guest shows its own bites at once (game.js checkBites puts
// back the rare one the host did not confirm). No DOM and no three.js here: g is the VoragineGame (or a fake in tests).
const nowMs = () => performance.now();
export const SNAP_HZ = 15, OP_HZ = 20, INPUT_HZ = 25;
const POW = ['magnet', 'speed', 'size'];
const q = (v, k = 100) => Math.round((v || 0) * k);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

export class VgHost {
  constructor(room, g, o) {
    this.room = room; this.g = g; this.order = o.order; this.seq = 0; this.snapT = 0; this.opT = 0; this.ops = [];
    this.hello = new Set([0]); this.gone = new Set(); this.t0 = nowMs();
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => this.away(seat, true)),
      room.on('back', (seat) => this.away(seat, false)),
    ];
    for (const s of room.seats || []) if (s.seat && !s.connected) this.away(s.seat, true);
  }
  away(seat, on) {
    const i = this.order.indexOf(seat); if (i <= 0 || this.gone.has(i) === on) return;
    if (on) this.gone.add(i); else this.gone.delete(i);
    this.onAway?.(i, on); if (!this.onAway) (this.early ||= []).push([i, on]);
  }
  // every guest still connected has its city on screen (or 10 s went by)
  ready() {
    if (this.early && this.onAway) { for (const [i, on] of this.early) this.onAway(i, on); this.early = null; }
    return this.go ||= nowMs() - this.t0 > 10000 || this.order.every((_, i) => this.hello.has(i) || this.gone.has(i));
  }
  msg(k, d, seat) {
    const i = this.order.indexOf(seat), h = this.g.h[i]; if (i <= 0 || !h) return;
    if (k === 'in') {
      if (!Array.isArray(d) || !d.slice(0, 5).every(num) || d[4] !== h.spawnN) return;
      h.net = { x: d[0] / 100, z: d[1] / 100, vx: d[2] / 100, vz: d[3] / 100, at: nowMs() };
    } else if (k === 'hi') { this.hello.add(i); this.away(seat, false); this.flush(); this.room.sendTo(seat, 'full', this.full()); }
  }
  op(...a) { this.ops.push(a); }
  flush() { if (this.ops.length) { this.room.send('op', this.ops); this.ops = []; } }
  full() {
    const g = this.g, gone = [];
    for (const ob of g.objs) if (ob.st === 1 || ob.st === 2 || ob.st === 4) gone.push(ob.id);
    return { gone, P: g.powers.map((p) => [p.id, POW.indexOf(p.type), q(p.x), q(p.z)]), H: g.h.map((h) => [q(h.x), q(h.z), h.spawnN, h.alive ? 1 : 0, h.out ? 1 : 0]), w: this.snap() };
  }
  snap() {
    const g = this.g;
    return { n: ++this.seq, t: q(g.time, 1000), c: q(g.count, 1000), m: q(g.moveT, 1000), H: g.h.map((h) => [q(h.x), q(h.z), q(h.vx), q(h.vz), q(h.pts, 10), (h.alive ? 1 : 0) | (h.out ? 2 : 0) | (h.shield > 0 ? 4 : 0), h.pw ? POW.indexOf(h.pw.type) : -1, h.pw ? q(h.pw.t, 10) : 0]) };
  }
  update(dt) {
    this.opT += dt; if (this.opT >= 1 / OP_HZ) { this.opT = 0; this.flush(); }
    this.snapT += dt; if (this.snapT >= 1 / SNAP_HZ) { this.snapT = 0; this.room.sendFast('w', this.snap()); }
  }
  end(d) { this.flush(); this.room.send('end', d); }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}

export class VgGuest {
  constructor(room, g, o) {
    this.room = room; this.g = g; this.me = o.me; this.cur = null; this.at = 0; this.isFull = false; this.queue = []; this.inT = 0; this.hiT = 0;
    this.offs = [room.on('msg', (k, d) => this.msg(k, d)), room.on('welcome', () => { this.isFull = false; this.hi(); })];
    this.hi();
  }
  hi() { this.hiT = nowMs(); this.room.send('hi', 0); }
  // the host's countdown is running (it stands still at 3 while somebody is still loading): follow it
  ready() {
    if (!this.isFull || !this.cur || this.cur.c >= 2990) return false;
    this.g.count = Math.min(this.g.count, Math.max(0.001, this.cur.c / 1000 - (nowMs() - this.at) / 1000));
    return true;
  }
  msg(k, d) {
    if (!d || this.over) return;
    if (k === 'w') this.snap(d);
    else if (k === 'op') { if (!Array.isArray(d)) return; if (this.isFull) this.ops(d); else this.queue.push(d); }
    else if (k === 'full') this.full(d);
    else if (k === 'end' && Array.isArray(d.R)) { this.over = true; this.onEnd?.(d); }
  }
  snap(d) {
    if (!Array.isArray(d.H) || (this.cur && d.n <= this.cur.n)) return; // late packet
    this.cur = d; this.at = nowMs();
    const g = this.g;
    d.H.forEach((r, i) => {
      const h = g.h[i]; if (!h) return;
      h.pts = r[4] / 10; h.shield = r[5] & 4 ? Math.max(h.shield || 0, 0.2) : 0;
      if (i !== this.me && h.alive && r[5] & 1) h.net = { x: r[0] / 100, z: r[1] / 100, vx: r[2] / 100, vz: r[3] / 100, at: this.at };
      if (r[6] < 0) h.pw = null; else if (h.pw?.type === POW[r[6]]) h.pw.t = r[7] / 10;
    });
  }
  full(d) {
    const g = this.g, gone = new Set(d.gone);
    for (const ob of g.objs) { const out = ob.st !== 0 && ob.st !== 3; if (gone.has(ob.id)) { ob.pred = 0; if (!out) { ob.st = 2; g.setMatrix(ob); } } else if (out) g.restore(ob, false); }
    for (let i = g.powers.length - 1; i >= 0; i--) g.dropPower(i, null);
    for (const p of d.P) g.addPower(p[0], POW[p[1]], p[2] / 100, p[3] / 100);
    d.H.forEach((r, i) => {
      const h = g.h[i]; if (!h) return;
      const moved = h.spawnN !== r[2];
      if (r[3] && (!h.alive || moved)) g.placeHole(h, r[0] / 100, r[1] / 100);
      else if (!r[3] && h.alive) { h.alive = false; h.g.visible = false; }
      h.spawnN = r[2]; h.out = !!r[4];
    });
    this.isFull = true; this.snap(d.w);
    for (const o of this.queue) this.ops(o); this.queue = [];
  }
  ops(list) {
    const g = this.g;
    for (const [k, a, b, c, e] of list) {
      if (k === 'e') { const ob = g.objs[a], h = g.h[b]; if (!ob || !h) continue; if (ob.st === 0 || ob.st === 3) g.swallow(h, ob); ob.pred = 0; }
      else if (k === 'g') { if (g.objs[a]) g.restore(g.objs[a]); }
      else if (k === 's') { if (g.h[a] && g.h[b]?.alive) g.swallowHole(g.h[a], g.h[b]); }
      else if (k === 'r') { const h = g.h[a]; if (h) { g.placeHole(h, b / 100, c / 100); h.spawnN = e; } }
      else if (k === 'p') g.addPower(a, POW[b], c / 100, e / 100);
      else if (k === 't') { const i = g.powers.findIndex((p) => p.id === a); if (i >= 0) g.dropPower(i, g.h[b] || null); }
    }
  }
  // the host's clocks, eased so that nothing jumps
  pull(dt) {
    const c = this.cur, g = this.g; if (!c) return;
    const age = Math.min(1, (nowMs() - this.at) / 1000), t = c.t / 1000 - age, m = c.m / 1000 + age;
    g.time = Math.abs(g.time - t) > 0.4 ? t : g.time + (t - g.time) * Math.min(1, dt * 3);
    g.moveT = Math.abs(g.moveT - m) > 0.6 ? m : g.moveT + (m - g.moveT) * Math.min(1, dt * 3);
  }
  update(dt) {
    if (!this.isFull && nowMs() - this.hiT > 2500) this.hi(); // the answer got lost
    this.inT += dt; if (this.inT < 1 / INPUT_HZ) return; this.inT = 0;
    const h = this.g.me; if (h.alive && this.isFull) this.room.sendFast('in', [q(h.x), q(h.z), q(h.vx), q(h.vz), h.spawnN]);
  }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
