// Cingoli — online battles over a started Room (src/net/room.js, fast channel). Host-authoritative, the same
// pattern as src/botti/online.js: guests send their input record up (~30 Hz, fire / mine presses as counters so a
// quick click between two packets is never lost), the host runs the only real CingoliSim and sends compact
// snapshots down (~15 Hz, netSnap below: positions in hundredths, the 24x14 cells as a string) plus the sim
// events (reliable, batched). No DOM: src/cingoli/game.js drives these; node tests can use a fake room.
//
// Host:  const H = new CgHost(room, sim, { order })   order[i] = room seat of tank i (-1 = CPU)
//        H.input(i, out)   the record of a remote player for this tick; disconnected → autopilot (CPU)
//        H.event(e)        sim events, batched; H.update(dt) sends; H.end(r) shares the results
// Guest: const G = new CgGuest(room, mirror, { me })  mirror = a CingoliSim built from the same cfg, never stepped
//        G.sendInput(rec, aid, dt), G.update() → interpolated world in the mirror, G.takeEvents(), onEnd(r)
import { blankInput } from './sim.js';
import { PICK_IDS, angDiff } from './meta.js';

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
export const SNAP_HZ = 15, INPUT_HZ = 30;
const q = (v) => Math.round((v || 0) * 100);
const TK = 14; // numbers per tank in a snapshot

// ---- compact world state (what the guests need to draw and to run the HUD)
export function netSnap(sim) {
  const T = [];
  for (const t of sim.tanks) T.push(q(t.x), q(t.y), q(t.h), q(t.t), t.alive ? 1 : 0, t.hp, q(t.shield), q(t.tri), q(t.speedT), q(t.rimb), t.mines, t.kills, t.deaths, q(t.inv));
  const S = []; for (const s of sim.shells) if (!s.dead) S.push(s.id, s.owner, q(s.x), q(s.y), q(s.vx), q(s.vy), s.nb, s.rocket ? 1 : 0);
  const M = []; for (const m of sim.mines) M.push(m.id, m.owner, q(m.x), q(m.y), q(m.age), q(Math.min(m.fuse, 999)));
  const K = []; for (const p of sim.picks) K.push(p.id, q(p.x), q(p.y), PICK_IDS.indexOf(p.type), q(p.t));
  return { n: sim.tick, st: sim.state, sT: q(sim.stateT), rd: sim.round, w: sim.wins.slice(), win: sim.winner, tm: q(sim.time), rT: q(sim.roundT), c: Array.from(sim.cells).join(''), T, S, M, K };
}
export function applyNetSnap(sim, s) {
  sim.tick = s.n; sim.state = s.st; sim.stateT = s.sT / 100; sim.round = s.rd; sim.wins = s.w.slice(); sim.winner = s.win; sim.time = s.tm / 100; sim.roundT = s.rT / 100;
  if (typeof s.c === 'string' && s.c.length === sim.cells.length) for (let i = 0; i < s.c.length; i++) sim.cells[i] = s.c.charCodeAt(i) - 48;
  sim.tanks.forEach((t, i) => {
    const k = i * TK; if (k + TK > s.T.length) return;
    const T = s.T;
    t.x = T[k] / 100; t.y = T[k + 1] / 100; t.h = T[k + 2] / 100; t.t = T[k + 3] / 100; t.alive = !!T[k + 4]; t.hp = T[k + 5];
    t.shield = T[k + 6] / 100; t.tri = T[k + 7] / 100; t.speedT = T[k + 8] / 100; t.rimb = T[k + 9] / 100; t.mines = T[k + 10]; t.kills = T[k + 11]; t.deaths = T[k + 12]; t.inv = T[k + 13] / 100;
  });
  sim.shells = []; for (let j = 0; j + 7 < s.S.length; j += 8) { const S = s.S; sim.shells.push({ id: S[j], owner: S[j + 1], x: S[j + 2] / 100, y: S[j + 3] / 100, vx: S[j + 4] / 100, vy: S[j + 5] / 100, nb: S[j + 6], rocket: !!S[j + 7], age: 0, b: 1 }); }
  sim.mines = []; for (let j = 0; j + 5 < s.M.length; j += 6) { const M = s.M; sim.mines.push({ id: M[j], owner: M[j + 1], x: M[j + 2] / 100, y: M[j + 3] / 100, age: M[j + 4] / 100, fuse: M[j + 5] / 100 }); }
  sim.picks = []; for (let j = 0; j + 4 < s.K.length; j += 5) { const K = s.K; sim.picks.push({ id: K[j], x: K[j + 1] / 100, y: K[j + 2] / 100, type: PICK_IDS[K[j + 3]] || PICK_IDS[0], t: K[j + 4] / 100 }); }
}

export class CgHost {
  constructor(room, sim, o = {}) {
    this.room = room; this.sim = sim; this.order = o.order || sim.tanks.map((_, i) => i);
    const n = this.order.length;
    this.cur = Array.from({ length: n }, () => blankInput()); this.held = Array.from({ length: n }, () => false);
    this.seen = Array.from({ length: n }, () => ({ f: -1, m: -1 })); this.pulse = Array.from({ length: n }, () => ({ f: 0, m: 0, hm: false }));
    this.evq = []; this.snapT = 0; this.gone = new Set(); this.sent = 0;
    this.offs = [
      room.on('msg', (k, d, seat) => this.msg(k, d, seat)),
      room.on('left', (seat) => { const i = this.idx(seat); if (i > 0) { this.gone.add(i); this.sim.autopilot(i, true); this.onAway?.(i, true); } }),
      room.on('back', (seat) => { const i = this.idx(seat); if (i > 0) this.revive(i); }),
    ];
  }
  idx(seat) { return this.order.indexOf(seat); }
  revive(i) { this.gone.delete(i); this.sim.autopilot(i, false); this.seen[i] = { f: -1, m: -1 }; this.onAway?.(i, false); }
  msg(k, d, seat) {
    const i = this.idx(seat); if (i <= 0 || !d) return;
    if (k === 'in' && Array.isArray(d.i)) {
      const [mx, my, ax, ay, tr, fh, f, m, aid] = d.i, c = this.cur[i], s = this.seen[i], P = this.pulse[i];
      const cl = (v) => Math.max(-1, Math.min(1, (v | 0) / 100));
      c.mx = cl(mx); c.my = cl(my); c.ax = cl(ax); c.ay = cl(ay); c.tr = Math.max(-1, Math.min(1, tr | 0)); this.held[i] = !!fh;
      if (s.f < 0) s.f = f | 0; else if ((f | 0) > s.f) { P.f += Math.min(3, (f | 0) - s.f); s.f = f | 0; }
      if (s.m < 0) s.m = m | 0; else if ((m | 0) > s.m) { P.m += Math.min(3, (m | 0) - s.m); s.m = m | 0; }
      const t = this.sim.tanks[i]; if (t && (aid === 0 || aid === 1 || aid === 2)) t.aid = aid;
      if (this.gone.has(i)) this.revive(i);
    } else if (k === 'hi') { this.seen[i] = { f: -1, m: -1 }; this.room.sendTo?.(seat, 'w', this.snapshot()); }
  }
  // fire: held, or a counted press not seen held; mine: a press is held for one tick then released (the sim wants an edge)
  input(i, out = blankInput()) {
    const c = this.cur[i], P = this.pulse[i];
    out.mx = c.mx; out.my = c.my; out.ax = c.ax; out.ay = c.ay; out.tr = c.tr;
    out.fire = this.held[i]; if (P.f > 0) { P.f--; out.fire = true; }
    if (P.hm) { out.mine = false; P.hm = false; } else if (P.m > 0) { P.m--; out.mine = true; P.hm = true; } else out.mine = false;
    return out;
  }
  event(e) {
    const r = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
    this.evq.push({ ...e, x: r(e.x), y: r(e.y), a: r(e.a), vx: r(e.vx), vy: r(e.vy) });
    if (this.evq.length > 300) this.evq.splice(0, this.evq.length - 300);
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

export class CgGuest {
  constructor(room, mirror, o = {}) {
    this.room = room; this.M = mirror; this.me = o.me ?? 1;
    this.prev = null; this.cur = null; this.curAt = 0; this.gap = 1000 / SNAP_HZ; this.evq = []; this.inT = 1; this.nf = 0; this.nm = 0; this.pf = false; this.pm = false; this.got = 0;
    this.offs = [room.on('msg', (k, d) => this.msg(k, d))];
    room.send('hi', {});
  }
  msg(k, d) {
    if (k === 'w' && d && typeof d.c === 'string' && Array.isArray(d.T)) {
      if (this.cur && d.n < this.cur.n) return; // late packet
      const t = nowMs(); if (this.cur) this.gap = this.gap * 0.8 + Math.min(250, t - this.curAt) * 0.2;
      this.prev = this.cur; this.cur = d; this.curAt = t; this.got++;
    } else if (k === 'ev' && Array.isArray(d)) { for (const e of d) if (e && typeof e.t === 'string') this.evq.push(e); }
    else if (k === 'end' && d) this.onEnd?.(d);
  }
  get ready() { return !!this.cur; }
  sendInput(rec, aid, dt) {
    if (rec.fire && !this.pf) this.nf++; this.pf = !!rec.fire;
    if (rec.mine && !this.pm) this.nm++; this.pm = !!rec.mine;
    this.inT += dt;
    if (this.inT < 1 / INPUT_HZ) return false;
    this.inT = Math.min(this.inT - 1 / INPUT_HZ, 1 / INPUT_HZ);
    this.room.sendFast('in', { i: [q(rec.mx), q(rec.my), q(rec.ax), q(rec.ay), Math.sign(rec.tr || 0), rec.fire ? 1 : 0, this.nf, this.nm, aid | 0] });
    return true;
  }
  // the newest snapshot into the mirror, tanks and shells eased from the previous one
  update() {
    if (!this.cur) return false;
    const M = this.M, a = this.prev, b = this.cur;
    applyNetSnap(M, b);
    if (a && a.rd === b.rd) {
      const f = Math.min(1, (nowMs() - this.curAt) / Math.max(30, this.gap));
      const L = (x0, x1) => x0 + (x1 - x0) * f, LA = (x0, x1) => x0 + angDiff(x0, x1) * f;
      M.tanks.forEach((t, i) => {
        const k = i * TK; if (k + TK > a.T.length || !a.T[k + 4] || !b.T[k + 4]) return;
        if (Math.hypot(a.T[k] - b.T[k], a.T[k + 1] - b.T[k + 1]) > 150) return;
        t.x = L(a.T[k], b.T[k]) / 100; t.y = L(a.T[k + 1], b.T[k + 1]) / 100; t.h = LA(a.T[k + 2] / 100, b.T[k + 2] / 100); t.t = LA(a.T[k + 3] / 100, b.T[k + 3] / 100);
      });
      const sa = new Map(); for (let j = 0; j + 7 < a.S.length; j += 8) sa.set(a.S[j], j);
      let k = 0;
      for (let j = 0; j + 7 < b.S.length; j += 8, k++) { const ja = sa.get(b.S[j]), s = M.shells[k]; if (ja != null && s && a.S[ja + 6] === b.S[j + 6]) { s.x = L(a.S[ja + 2], b.S[j + 2]) / 100; s.y = L(a.S[ja + 3], b.S[j + 3]) / 100; } }
    }
    return true;
  }
  takeEvents() { const out = this.evq; this.evq = []; return out; }
  dispose() { for (const f of this.offs) f(); this.offs = []; }
}
