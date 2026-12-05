// Raffica — wire format of the online co-op (src/raffica/online.js moves it over src/net). Pure functions,
// no transport (node tests use them):
//   packInput(rec) → [mx, my, ax, ay, bits, pick]   (ints, ~20 bytes as JSON)
//   viewState(sim) → a light picture of the world (kept for tools; the game sends worldSnap)
//   worldSnap(sim, acks) → the compact snapshot the host sends ~15 times a second over the fast channel:
//     positions in tenths of a unit, enemies as flat records, the input ack of every player
//   applyWorld(mirror, a, b, f, { skip }) → writes the state interpolated between snapshots a and b (f in
//     0..1) into a guest's mirror RafficaSim, so the normal view and HUD draw it unchanged
//   netEvent(e, sim) → the reliable copy of a sim event for the guests (null for the ones they make up)
import { WEAPON_IDS, ENEMIES, ENEMY_IDS } from './meta.js';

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

// ───────── the online snapshot
const TAU = Math.PI * 2;
const t10 = (v) => Math.round((v || 0) * 10);
const wcode = (w) => (w ? WEAPON_IDS.indexOf(w.id) * 4 + w.lv : -1);
export const PSTRIDE = 18, ESTRIDE = 9;
// player flags
const F = { alive: 1, down: 2, laser: 4, shield: 8, hurt: 16, dash: 32, firing: 64, picked: 128, bot: 256 };

export function worldSnap(S, acks = []) {
  const E = [];
  for (const e of S.E) {
    if (!e.alive) continue;
    const face = Math.round((((e.face % TAU) + TAU) % TAU) * 20);
    const fl = (e.elite ? 1 : 0) | ((e.mod & 3) << 1) | (e.slowT > 0 ? 8 : 0) | (e.burnT > 0 ? 16 : 0) | (e.flash > 0 ? 32 : 0) | (e.fuse > 0 ? 64 : 0);
    E.push(e.i, e.id & 1023, e.type, t10(e.x), t10(e.y), face, e.st | 0, fl, Math.round(Math.max(0, e.spawnT) * 20));
  }
  const P = [];
  for (const p of S.players) {
    const fl = (p.alive ? F.alive : 0) | (p.down ? F.down : 0) | (p.laserOn ? F.laser : 0) | (p.shield ? F.shield : 0) | (p.hurtT > 0 ? F.hurt : 0) | (p.dashT > 0 ? F.dash : 0) | (p.firing ? F.firing : 0) | (p.picked ? F.picked : 0) | (p.bot ? F.bot : 0);
    P.push(t10(p.x), t10(p.y), t10(p.vx), t10(p.vy), q(p.aimX), q(p.aimY), Math.ceil(Math.max(0, p.hp)), p.maxHp, fl, t10(p.dashCd), t10(p.gadgetCd), t10(p.laserLen), q(p.heat), t10(p.reviveP), t10(p.bubbleT), wcode(p.weapons[0]), wcode(p.weapons[1]), p.slot);
  }
  const pu = S.pu, U = []; for (let i = 0; i < pu.n; i++) U.push(pu.k[i], pu.v[i], t10(pu.x[i]), t10(pu.y[i]), pu.life[i] < 4 ? 1 : 0);
  const eb = S.eb, EB = []; for (let i = 0; i < eb.n; i++) EB.push(eb.kind[i], t10(eb.x[i]), t10(eb.y[i]), t10(eb.vx[i]), t10(eb.vy[i]));
  const BM = []; S.beams.forEach((b, k) => { if (b.on) BM.push(k, b.kind, t10(b.x), t10(b.y), q(b.ang), t10(b.len), q(b.w), q(b.t), q(b.warn)); });
  const Bo = S.boss;
  const boss = Bo ? [Bo.id, t10(Bo.x), t10(Bo.y), Math.ceil(Math.max(0, Bo.hp)), Bo.maxHp, Bo.phase, q(Bo.ang), t10(Bo.r), (Bo.vis ? 1 : 0) | (Bo.shielded ? 2 : 0) | (Bo.inv > 0 ? 4 : 0) | (Bo.flash > 0 ? 8 : 0), ...(Bo.decoys || []).flatMap((d) => [d.on ? 1 : 0, t10(d.x), t10(d.y), d.flash > 0 ? 1 : 0])] : null;
  return {
    t: Math.round(S.t * 1000), st: S.state, w: S.wave, sc: Math.round(S.score), cb: S.combo, ct: t10(S.comboT), xp: t10(S.xp), xn: S.xpNext, lv: S.level, k: S.kills, cl: S.cleared,
    air: S.airSt || 0, sl: S.slowT > 0 ? 1 : 0, ack: acks, P, E, U, EB, BM, B: boss,
    TU: S.turrets.flatMap((T) => [t10(T.x), t10(T.y), q(T.ang), t10(T.t)]), MI: S.mines.flatMap((M) => [t10(M.x), t10(M.y)]),
    BR: S.barrels.map((b) => (b.alive ? 1 : 0) | (b.fuse > 0 ? 2 : 0)),
  };
}

const lerp = (a, b, f) => a + (b - a) * f;
const lerpA = (a, b, f) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * f; };
const slotA = new Int32Array(256).fill(-1);
function setWeapons(p, c0, c1) {
  const key = c0 * 64 + c1;
  if (p._wk === key) return;
  p._wk = key;
  const dec = (c) => (c < 0 ? null : { id: WEAPON_IDS[c >> 2] || 'chiodi', lv: c & 3 || 1 });
  p.weapons = [dec(c0) || { id: 'chiodi', lv: 1 }, dec(c1)];
}
// mirror = a RafficaSim built with the same options as the host's, never stepped
export function applyWorld(M, a, b, f = 1, o = {}) {
  if (!a) a = b;
  if (a.t > b.t) a = b;
  const skip = o.skip ?? -1;
  M.t = lerp(a.t, b.t, f) / 1000;
  M.state = b.st; M.wave = b.w; M.score = b.sc; M.combo = b.cb; M.comboT = b.ct / 10; M.xp = b.xp / 10; M.xpNext = b.xn; M.level = b.lv; M.kills = b.k; M.cleared = b.cl;
  M.airSt = b.air; M.slowT = b.sl ? 1 : 0;
  // players
  M.players.forEach((p, i) => {
    const j = i * PSTRIDE, A = a.P, Bp = b.P;
    if (j >= Bp.length) return;
    if (i !== skip) {
      p.x = lerp(A[j], Bp[j], f) / 10; p.y = lerp(A[j + 1], Bp[j + 1], f) / 10;
      p.vx = Bp[j + 2] / 10; p.vy = Bp[j + 3] / 10;
      const aa = Math.atan2(A[j + 5], A[j + 4]), ab = Math.atan2(Bp[j + 5], Bp[j + 4]), an = lerpA(aa, ab, f);
      p.aimX = Math.cos(an); p.aimY = Math.sin(an);
    }
    const fl = Bp[j + 8];
    p.hp = Bp[j + 6]; p.maxHp = Bp[j + 7];
    p.alive = fl & F.alive ? 1 : 0; p.down = fl & F.down ? 1 : 0; p.laserOn = fl & F.laser ? 1 : 0; p.shield = fl & F.shield ? 1 : 0;
    p.hurtT = fl & F.hurt ? 0.4 : 0; if (i !== skip) p.dashT = fl & F.dash ? 0.1 : 0;
    p.firing = fl & F.firing ? 1 : 0; p.picked = fl & F.picked ? 1 : 0; p.bot = !!(fl & F.bot);
    p.dashCd = Bp[j + 9] / 10; p.gadgetCd = Bp[j + 10] / 10; p.laserLen = Bp[j + 11] / 10; p.heat = Bp[j + 12] / 100; p.reviveP = Bp[j + 13] / 10; p.bubbleT = Bp[j + 14] / 10;
    setWeapons(p, Bp[j + 15], Bp[j + 16]); p.slot = Bp[j + 17] && p.weapons[1] ? 1 : 0;
  });
  // enemies: matched by pool slot + id, interpolated when both snapshots have them
  slotA.fill(-1);
  for (let j = 0; j < a.E.length; j += ESTRIDE) slotA[a.E[j]] = j;
  for (const e of M.E) e.alive = false;
  let ne = 0;
  for (let j = 0; j < b.E.length; j += ESTRIDE) {
    const L = b.E, e = M.E[L[j]]; if (!e) continue;
    const ja = slotA[L[j]], same = ja >= 0 && a.E[ja + 1] === L[j + 1] && a !== b;
    const type = L[j + 2], fl = L[j + 7], T = ENEMIES[ENEMY_IDS[type]];
    if (e.id !== L[j + 1] || !e.alive) { e.knockX = e.knockY = 0; }
    e.alive = true; ne++;
    e.id = L[j + 1]; e.type = type;
    e.x = (same ? lerp(a.E[ja + 3], L[j + 3], f) : L[j + 3]) / 10; e.y = (same ? lerp(a.E[ja + 4], L[j + 4], f) : L[j + 4]) / 10;
    e.face = same ? lerpA(a.E[ja + 5] / 20, L[j + 5] / 20, f) : L[j + 5] / 20;
    e.st = L[j + 6]; e.elite = fl & 1; e.mod = (fl >> 1) & 3; e.scale = e.elite ? 1.6 : 1; e.r = (T?.r || 0.5) * e.scale;
    e.slowT = fl & 8 ? 1 : 0; e.burnT = fl & 16 ? 1 : 0; e.flash = fl & 32 ? 0.05 : 0; e.fuse = fl & 64 ? 0.3 : 0;
    e.spawnT = (same ? lerp(a.E[ja + 8], L[j + 8], f) : L[j + 8]) / 20;
    e.hp = e.maxHp = 1;
  }
  M.ne = ne;
  // pickups (from the newer snapshot)
  const U = b.U, pu = M.pu; pu.n = 0;
  for (let j = 0; j < U.length && pu.n < pu.x.length; j += 5) { const i = pu.n++; pu.k[i] = U[j]; pu.v[i] = U[j + 1]; pu.x[i] = U[j + 2] / 10; pu.y[i] = U[j + 3] / 10; pu.life[i] = U[j + 4] ? 2 : 10; }
  // enemy bullets fly straight: the older snapshot moved forward
  const dt = Math.max(0, (M.t * 1000 - a.t) / 1000), EB = a.EB, eb = M.eb; eb.n = 0;
  for (let j = 0; j < EB.length && eb.n < eb.x.length; j += 5) { const i = eb.n++; eb.kind[i] = EB[j]; eb.vx[i] = EB[j + 3] / 10; eb.vy[i] = EB[j + 4] / 10; eb.x[i] = EB[j + 1] / 10 + eb.vx[i] * dt; eb.y[i] = EB[j + 2] / 10 + eb.vy[i] * dt; eb.r[i] = 0.31; }
  // beams
  for (const bm of M.beams) bm.on = 0;
  for (let j = 0; j < b.BM.length; j += 9) { const L = b.BM, bm = M.beams[L[j]]; if (!bm) continue; Object.assign(bm, { on: 1, kind: L[j + 1], x: L[j + 2] / 10, y: L[j + 3] / 10, ang: L[j + 4] / 100, len: L[j + 5] / 10, w: L[j + 6] / 100, t: L[j + 7] / 100, warn: L[j + 8] / 100 }); }
  // boss
  if (b.B) {
    const L = b.B, A = a.B && a.B[0] === L[0] ? a.B : L, Bo = M.boss && M.boss.id === L[0] ? M.boss : (M.boss = { id: L[0], decoys: [] });
    Bo.x = lerp(A[1], L[1], f) / 10; Bo.y = lerp(A[2], L[2], f) / 10; Bo.hp = L[3]; Bo.maxHp = L[4]; Bo.phase = L[5]; Bo.ang = lerpA(A[6] / 100, L[6] / 100, f); Bo.r = L[7] / 10;
    Bo.vis = L[8] & 1; Bo.shielded = L[8] & 2 ? 1 : 0; Bo.inv = L[8] & 4 ? 1 : 0; Bo.flash = L[8] & 8 ? 0.05 : 0;
    const nd = (L.length - 9) / 4;
    while (Bo.decoys.length < nd) Bo.decoys.push({ on: 0, x: 0, y: 0, hp: 1, flash: 0 });
    for (let k = 0; k < nd; k++) { const d = Bo.decoys[k], o2 = 9 + k * 4; d.on = L[o2]; d.x = L[o2 + 1] / 10; d.y = L[o2 + 2] / 10; d.flash = L[o2 + 3] ? 0.05 : 0; }
  } else M.boss = null;
  // gadgets and barrels
  M.turrets.length = 0; for (let j = 0; j < b.TU.length; j += 4) M.turrets.push({ x: b.TU[j] / 10, y: b.TU[j + 1] / 10, ang: b.TU[j + 2] / 100, t: b.TU[j + 3] / 10 });
  M.mines.length = 0; for (let j = 0; j < b.MI.length; j += 2) M.mines.push({ x: b.MI[j] / 10, y: b.MI[j + 1] / 10, t: 1 });
  b.BR.forEach((v, k) => { const br = M.barrels[k]; if (br) { br.alive = !!(v & 1); br.fuse = v & 2 ? 0.1 : 0; } });
  M.rehash();
  return M;
}
// own player's authoritative record in a snapshot: { x, y, vx, vy, alive, down, dashCd }
export function snapPlayer(s, i) {
  const j = i * PSTRIDE, P = s.P; if (j >= P.length) return null;
  return { x: P[j] / 10, y: P[j + 1] / 10, vx: P[j + 2] / 10, vy: P[j + 3] / 10, alive: !!(P[j + 8] & F.alive), down: !!(P[j + 8] & F.down), dash: !!(P[j + 8] & F.dash), dashCd: P[j + 9] / 10 };
}

// ───────── events: the ones the guests need from the host (the rest they make up: shots, hits, sparks)
const SKIP = new Set(['shot', 'hit', 'spark', 'ricochet', 'espark', 'pop', 'xp', 'eshot', 'bshot', 'fuse']);
const r2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
export function netEvent(e, S) {
  if (SKIP.has(e.k)) return null;
  if (e.k === 'block' && !e.boss) return null;
  const o = {};
  for (const k in e) { const v = e[k]; o[k] = Array.isArray(v) ? v.map(r2) : r2(v); }
  if (e.k === 'levelup') { o.offers = S.players.map((p) => p.offer.slice()); o.rr = S.players.map((p) => p.rerolls); }
  if (e.k === 'reroll') { o.offer = S.players[e.p]?.offer.slice() || []; o.rr = S.players[e.p]?.rerolls || 0; }
  return o;
}
