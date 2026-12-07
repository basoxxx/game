// Assalto Baso — Ultimo in Piedi online: the mode's state in the snapshots, and interest management.
// With 16-24 players on a 1 km island a full snapshot is large, so the host sends each guest its own: the rows of
// the players within INTEREST metres of it (plus its duo partner; everyone when it is out and spectating), the
// dropped loot near it, and the zone / phases / places of everybody (small). Events go per guest too: the ones
// that happen near it, its own, and the global ones (eliminations for the feed, the zone, the end).
// The guest's mirror hides the players it was not told about (alive = false until they come back in range).
// Used by src/assalto/online.js through def.net.send / def.net.events (a generic hook: other modes can use it).
export const INTEREST = 300;
const GLOBAL = new Set(['kill', 'br', 'over', 'go', 'round', 'roundEnd', 'half']);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const ST = ['idle', 'wait', 'shrink', 'end'];

// the mode's part of the full snapshot (the host filters it per guest in send)
export function snap(S) {
  const B = S.br; if (!B) return null;
  const Z = B.zone, L = B.loot;
  const D = [];
  for (let i = L.n0; i < L.it.length; i++) { const it = L.it[i]; if (it) D.push(L.packDrop(it)); }
  return {
    z: [Z.ph, ST.indexOf(Z.st), r2(Z.t), r1(Z.x), r1(Z.z), r1(Z.r), r1(Z.ax), r1(Z.az), r1(Z.ar), r1(Z.nx), r1(Z.nz), r1(Z.nr), Z.dps],
    ph: S.players.map((p) => p.brPh | 0).join(''), pl: S.players.map((p) => p.brPlace | 0), md: S.players.map((p) => p.brMed | 0),
    A: S.players.map((p) => [p.brA.leggere, p.brA.medie, p.brA.cartucce, p.brA.precisione]),
    mk: S.players.map((p) => (p.brMark ? p.brMark : 0)), w: B.win, m: L.takenMask(), D, n: L.it.length,
  };
}
export function apply(S, d) {
  const B = S.br; if (!B || !d) return;
  const Z = B.zone, z = d.z;
  if (z) { [Z.ph, , Z.t, Z.x, Z.z, Z.r, Z.ax, Z.az, Z.ar, Z.nx, Z.nz, Z.nr, Z.dps] = z; Z.st = ST[z[1]] || 'idle'; }
  const me = S.netMe ?? -1;
  S.players.forEach((p, i) => {
    p.brPh = +(d.ph?.[i] ?? p.brPh);
    p.brPlace = d.pl?.[i] | 0; p.brMed = d.md?.[i] | 0;
    const a = d.A?.[i]; if (Array.isArray(a)) { p.brA.leggere = a[0]; p.brA.medie = a[1]; p.brA.cartucce = a[2]; p.brA.precisione = a[3]; }
    if (i !== me && d.mk) p.brMark = d.mk[i] || null;
  });
  for (const i of d.far || []) { const p = S.players[i]; if (p && i !== me) { p.alive = false; p.brFar = true; } }
  B.win = d.w ?? -1;
  if (d.m != null) B.loot.applyMask(d.m);
  if (d.D) { const c = d.c || [S.map.W / 2, S.map.D / 2, 1e9]; B.loot.applyDrops(d.D, c[0], c[1], c[2]); }
}
// who guest i is told about
function view(S, i) {
  const p = S.players[i];
  if (!p || !p.alive) return null;           // out: spectating anyone, the full picture
  return { x: p.x, z: p.z };
}
// the host: one snapshot per guest
export function send(H) {
  const S = H.S, s = H.snapshot(), M = s.M;
  let bytes = 0;
  H.order.forEach((seat, i) => {
    if (!(seat > 0) || H.gone.has(i)) return;
    const c = view(S, i);
    let out = s;
    if (c) {
      const far = [];
      const P = s.P.map((row, j) => {
        const q = S.players[j];
        if (j === i || (!S.ffa && q.team === S.players[i].team) || Math.hypot(q.x - c.x, q.z - c.z) < INTEREST) return row;
        far.push(j); return 0;
      });
      const D = M ? M.D.filter((a) => Math.hypot(a[2] - c.x, a[4] - c.z) < INTEREST) : null;
      // the ammo pools: only the guest's own
      const A = M ? M.A.map((a, j) => (j === i ? a : 0)) : null;
      out = { ...s, P, M: M && { ...M, D, A, far, c: [Math.round(c.x), Math.round(c.z), INTEREST] } };
    }
    const msg = out;
    if (H.room.sendFastTo) H.room.sendFastTo(seat, 'w', msg); else H.room.sendFast('w', msg);
    if (H.measure) bytes += JSON.stringify(msg).length;
  });
  if (H.measure) H.bytes = (H.bytes || 0) + bytes;
  return true;
}
// the host: this batch of events, per guest
export function events(H, list) {
  const S = H.S;
  H.order.forEach((seat, i) => {
    if (!(seat > 0) || H.gone.has(i)) return;
    const c = view(S, i);
    const out = !c ? list : list.filter((e) => {
      if (GLOBAL.has(e.k) || e.p === i || e.v === i) return true;
      let x = e.x, z = e.z;
      if (typeof x !== 'number') { const q = S.players[e.p]; if (!q) return true; x = q.x; z = q.z; }
      return Math.hypot(x - c.x, z - c.z) < INTEREST;
    });
    if (out.length) { if (H.room.sendTo) H.room.sendTo(seat, 'ev', out); else H.room.send('ev', out); }
  });
}
