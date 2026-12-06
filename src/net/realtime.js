// Baso Hub · real-time helpers for host-authoritative action games over a Room (src/net/room.js).
// Small and generic, no DOM: the game decides what an input and a snapshot are.
//
//   InputRing — client side: numbered inputs kept until the host acknowledges them (resend the unacked
//     window with every packet over the unreliable channel; replay them on top of a snapshot for prediction).
//       const ring = new InputRing(64); const seq = ring.push(input); room.sendFast('in', ring.packet());
//       host: const acc = new InputAccept(); acc.take(seat, packet) -> new inputs in order; snapshot carries acc.ack(seat)
//       client: ring.ack(snapshot.ack); ring.pending() -> inputs to re-apply
//   SnapshotBuffer — client side: snapshots stamped with host time; sample(renderTime, lerp) interpolates
//     between the two around renderTime (render ~100 ms in the past to hide jitter).
//       buf.push(hostT, snap); const s = buf.sample(clock.now() - 100, (a, b, f) => mix(a, b, f));
//   ClockSync — estimates host time from ping samples ({ hostT } echoed with the local send time).
//       clock.sample(sentAt, hostT, recvAt); clock.now() -> current host time
//   lerp(a, b, f), lerpAngle(a, b, f) helpers.

export class InputRing {
  constructor(size = 64) { this.size = size; this.buf = []; this.seq = 0; this.acked = 0; }
  push(input) { const seq = ++this.seq; this.buf.push({ seq, input }); if (this.buf.length > this.size) this.buf.shift(); return seq; }
  ack(seq) { if (!(seq > this.acked)) return; this.acked = seq; while (this.buf.length && this.buf[0].seq <= seq) this.buf.shift(); }
  pending() { return this.buf.map((x) => x.input); }
  // the unacknowledged window (most recent `max`), for a packet over an unreliable channel
  packet(max = 8) { const b = this.buf.slice(-max); return { from: b.length ? b[0].seq : this.seq + 1, list: b.map((x) => x.input) }; }
}
// host side: accepts packets from InputRing.packet() and returns only the inputs not seen yet, in order
export class InputAccept {
  constructor() { this.last = {}; }
  take(seat, p) {
    if (!p || !Array.isArray(p.list)) return [];
    const last = this.last[seat] || 0, out = [];
    p.list.forEach((inp, i) => { const seq = p.from + i; if (seq > last) out.push(inp); });
    const top = p.from + p.list.length - 1;
    if (top > last) this.last[seat] = top;
    return out;
  }
  ack(seat) { return this.last[seat] || 0; }
}

export class SnapshotBuffer {
  constructor(max = 32) { this.max = max; this.list = []; }
  push(t, snap) {
    const L = this.list;
    if (L.length && t <= L[L.length - 1].t) { if (t === L[L.length - 1].t) L[L.length - 1].snap = snap; return; } // late / duplicate
    L.push({ t, snap }); if (L.length > this.max) L.shift();
  }
  get latest() { return this.list[this.list.length - 1] || null; }
  clear() { this.list.length = 0; }
  // interpolated state at time t; before the first snapshot -> the first; after the last -> the last (no extrapolation)
  sample(t, lerpFn) {
    const L = this.list; if (!L.length) return null;
    if (t <= L[0].t) return L[0].snap;
    for (let i = L.length - 1; i > 0; i--) {
      const a = L[i - 1], b = L[i];
      if (t >= a.t && t <= b.t) { const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1; return lerpFn ? lerpFn(a.snap, b.snap, f) : f < 0.5 ? a.snap : b.snap; }
    }
    return L[L.length - 1].snap;
  }
}

export class ClockSync {
  constructor(now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) { this.local = now; this.offset = 0; this.rtt = 0; this.samples = []; }
  // sentAt / recvAt: local times of the ping and the pong; hostT: host time stamped in the pong
  sample(sentAt, hostT, recvAt = this.local()) {
    const rtt = Math.max(0, recvAt - sentAt), off = hostT + rtt / 2 - recvAt;
    this.samples.push({ rtt, off }); if (this.samples.length > 9) this.samples.shift();
    // the lowest-rtt samples are the most trustworthy
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
    this.offset = best.reduce((s, x) => s + x.off, 0) / best.length;
    this.rtt = best[0].rtt;
    return this.offset;
  }
  now() { return this.local() + this.offset; }
}

export const lerp = (a, b, f) => a + (b - a) * f;
export function lerpAngle(a, b, f) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * f; }
