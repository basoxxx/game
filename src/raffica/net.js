// Raffica — wire format for the online co-op that src/net will carry (phase 2). No transport here: the
// host runs RafficaSim, clients send their input record at ~30 Hz, the host sends a light view of the
// world at ~15 Hz plus the full snapshot() on join / resync. All pure functions (node tests use them).
//   packInput(rec) → [mx, my, ax, ay, bits, pick]   (ints, ~20 bytes as JSON)
//   viewState(sim) → what a client needs to draw: players, enemies, bullets, pickups, boss, beams
const B = { fire: 1, dash: 2, gadget: 4, swap: 8, auto: 16, assist: 32 };
const q = (v) => Math.round((v || 0) * 100);

export function packInput(r) {
  let bits = 0; for (const k in B) if (r[k]) bits |= B[k];
  return [q(r.mx), q(r.my), q(r.ax), q(r.ay), bits, r.pick ?? -1];
}
export function unpackInput(a, out = {}) {
  out.mx = a[0] / 100; out.my = a[1] / 100; out.ax = a[2] / 100; out.ay = a[3] / 100;
  for (const k in B) out[k] = !!(a[4] & B[k]);
  out.pick = a[5]; return out;
}
// a compact, quantised picture of the world for remote clients (cosmetic bullets come from events)
export function viewState(S) {
  const E = [];
  for (const e of S.E) if (e.alive) E.push(e.i, e.type, q(e.x), q(e.y), q(e.face), Math.round((e.hp / e.maxHp) * 255), e.st, e.elite ? e.mod + 1 : 0, Math.round(e.spawnT * 100));
  const P = S.pu, U = []; for (let i = 0; i < P.n; i++) U.push(P.k[i], P.v[i], q(P.x[i]), q(P.y[i]));
  const eb = S.eb, EB = []; for (let i = 0; i < eb.n; i++) EB.push(eb.kind[i], q(eb.x[i]), q(eb.y[i]), q(eb.vx[i]), q(eb.vy[i]));
  return {
    t: S.tick, st: S.state, w: S.wave, sc: Math.round(S.score), cb: S.combo, xp: Math.round(S.xp), lv: S.level,
    p: S.players.map((p) => [q(p.x), q(p.y), q(p.aimX), q(p.aimY), Math.round(p.hp), p.maxHp, (p.alive ? 1 : 0) | (p.down ? 2 : 0) | (p.laserOn ? 4 : 0) | (p.shield ? 8 : 0), q(p.dashCd), q(p.gadgetCd), p.weapons.map((w) => (w ? `${w.id}:${w.lv}` : '')).join(','), p.slot]),
    E, U, EB, B: S.boss ? [S.boss.id, q(S.boss.x), q(S.boss.y), Math.round(S.boss.hp), S.boss.maxHp, S.boss.phase] : null,
    bm: S.beams.flatMap((b) => (b.on ? [b.kind, q(b.x), q(b.y), q(b.ang), q(b.len), q(b.t), q(b.warn)] : [])),
  };
}
