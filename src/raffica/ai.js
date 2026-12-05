// Raffica — behaviour of the Guasti and the three bosses, plus the autopilot bot (tests, cover shots, CPU
// ally, a dropped online player). Pure functions of the simulation: deterministic, no DOM.
import { ENEMIES, ENEMY_IDS, BOSSES, CARD_IDS } from './meta.js';

const TAU = Math.PI * 2;
const PH = 0.38; // player hurt radius (sim.PHURT)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const FD = [0, 0];

function target(S, x, y) {
  let best = null, bd = 1e9;
  for (const p of S.players) { if (!p.alive || p.down) continue; const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}
// steer towards (tx, ty): flow field around walls when the arena has one
function seek(S, e, tx, ty, spd, dt, sign = 1) {
  let dx = tx - e.x, dy = ty - e.y; const d = Math.hypot(dx, dy) || 1;
  dx /= d; dy /= d;
  if (S.A.flow && sign > 0 && d > 2.5) { const fd = S.flowDir(e.x, e.y, FD); if (fd > 0 && (FD[0] || FD[1])) { dx = FD[0]; dy = FD[1]; } }
  e.vx = dx * spd * sign; e.vy = dy * spd * sign;
  e.x += e.vx * dt; e.y += e.vy * dt;
  return d;
}
function turnTo(e, a, rate, dt) { e.face += clamp(angDiff(e.face, a), -rate * dt, rate * dt); }
function lvlK(S) { return 1 + (S.o.lvl || 0) * 0.025 + Math.max(0, S.wave) * 0.01; }

export function updateEnemy(S, e, dt, slow) {
  if (e.flash > 0) e.flash -= dt;
  if (e.sawT > 0) e.sawT -= dt;
  if (e.spawnT > 0) { e.spawnT -= dt; return; }
  if (e.burnT > 0) { e.burnT -= dt; S.hurtEnemy(e, e.burn * dt, e.burnBy); if (!e.alive) return; }
  const type = ENEMY_IDS[e.type], T = ENEMIES[type];
  if (e.fuse > 0) {
    e.fuse -= dt;
    if (e.fuse <= 0) {
      if (e.st === 1) { S.explode(e.x, e.y, 2.5 * e.scale, 40, T.dmg * (e.elite ? 1.5 : 1), -1, 2); S.killEnemy(e, -1, true); }
      else S.killEnemy(e, e.hitBy);
      return;
    }
  }
  let k = slow; if (e.slowT > 0) { e.slowT -= dt; k *= 0.7; }
  const p = target(S, e.x, e.y);
  if (!p) { e.vx = e.vy = 0; return; }
  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1, toP = Math.atan2(dy, dx);
  const spd = e.spd * k, sd = dt;
  switch (type) {
    case 'rotella': {
      const w = Math.sin(S.t * 3 + e.id) * 0.35;
      seek(S, e, p.x - dy / d * w * 2, p.y + dx / d * w * 2, spd, sd);
      e.face = Math.atan2(e.vy, e.vx);
      break;
    }
    case 'sputa': {
      if (d > 9.5) seek(S, e, p.x, p.y, spd, sd);
      else if (d < 6) seek(S, e, p.x, p.y, spd * 0.9, sd, -1);
      else { const s = e.id & 1 ? 1 : -1; e.vx = (-dy / d) * s * spd * 0.6; e.vy = (dx / d) * s * spd * 0.6; e.x += e.vx * sd; e.y += e.vy * sd; }
      turnTo(e, toP, 6, dt);
      e.aT -= dt * k;
      e.st = e.aT < 0.55 ? 1 : 0;
      if (e.aT <= 0) {
        const sp = 7.2 * lvlK(S), dmg = T.dmg;
        if (e.elite) for (let j = -2; j <= 2; j++) S.addEB(e.x, e.y, toP + j * 0.2, sp, dmg, 0.34, 0);
        else S.addEB(e.x, e.y, toP, sp, dmg, 0.3, 0);
        S.emit('eshot', e.x, e.y, { t: e.type });
        e.aT = 2.2 + S.rng.next() * 0.9;
      }
      break;
    }
    case 'ariete': {
      if (e.st === 0) {
        seek(S, e, p.x, p.y, spd, sd); turnTo(e, toP, 4, dt);
        e.aT -= dt * k;
        if (e.aT <= 0 && d < 10.5 && S.ray(e.x, e.y, dx / d, dy / d, d) >= d - 0.5) {
          e.st = 1; e.stT = 0.85; e.face = toP;
          e.beam = S.addBeam(0, e.x, e.y, toP, Math.min(14, S.ray(e.x, e.y, dx / d, dy / d, 14)), 0.85, 0, 0, e.i, { w: e.r * 0.9 });
          S.emit('charge-warn', e.x, e.y, { a: toP });
        }
      } else if (e.st === 1) {
        e.stT -= dt * k;
        if (e.stT > 0.4) turnTo(e, toP, 3, dt);
        if (e.beam >= 0) { const b = S.beams[e.beam]; b.x = e.x; b.y = e.y; b.ang = e.face; b.len = Math.min(14, S.ray(e.x, e.y, Math.cos(e.face), Math.sin(e.face), 14)); }
        if (e.stT <= 0) { e.st = 2; e.stT = 0.7; if (e.beam >= 0) { S.beams[e.beam].on = 0; e.beam = -1; } S.emit('charge', e.x, e.y, { a: e.face }); }
      } else if (e.st === 2) {
        e.stT -= dt;
        const v = 17 * k; e.vx = Math.cos(e.face) * v; e.vy = Math.sin(e.face) * v; e.x += e.vx * sd; e.y += e.vy * sd;
        if (S.collide(e, e.r)) { e.st = 3; e.stT = 0.9; S.emit('slam', e.x, e.y, {}); }
        else if (e.stT <= 0) { e.st = 0; e.aT = 2 + S.rng.next(); }
      } else { e.stT -= dt; if (e.stT <= 0) { e.st = 0; e.aT = 1.6 + S.rng.next(); } }
      break;
    }
    case 'botto': {
      if (e.st === 0) {
        seek(S, e, p.x, p.y, spd, sd); e.face = Math.atan2(e.vy, e.vx);
        if (d < 1.8 + e.r) { e.st = 1; e.fuse = 0.55; S.emit('fuse', e.x, e.y, {}); }
      } else { e.x += (dx / d) * spd * 0.15 * sd; e.y += (dy / d) * spd * 0.15 * sd; }
      break;
    }
    case 'scudato': {
      turnTo(e, toP, 1.7 * k, dt);
      const v = spd * (Math.abs(angDiff(e.face, toP)) < 0.6 ? 1 : 0.4);
      seek(S, e, p.x, p.y, v, sd);
      break;
    }
    case 'nido': {
      e.vx = e.vy = 0;
      e.face += dt * 0.6;
      e.aT -= dt * k;
      if (e.aT <= 0) {
        e.aT = e.elite ? 2.4 : 3.4;
        if (e.kids < 6 && S.ne < 150) { const a = S.rng.next() * TAU; const c = S.spawnEnemy('rotella', e.x + Math.cos(a) * (e.r + 0.6), e.y + Math.sin(a) * (e.r + 0.6), false, null, 0.35); if (c) { c.parent = e.i; e.kids++; S.emit('hatch', e.x, e.y, {}); } }
      }
      break;
    }
    case 'saldatore': {
      // the most damaged ally nearby (never another welder)
      let ally = null, worst = 1.01, ad = 1e9;
      const n = S.near(e.x, e.y, 9);
      for (let j = 0; j < n; j++) { const q = S.E[S.nb[j]]; if (!q.alive || q === e || q.type === e.type || q.spawnT > 0) continue; const f = q.hp / q.maxHp, dd = (q.x - e.x) ** 2 + (q.y - e.y) ** 2; if (dd > 81) continue; if (f < worst - 0.02 || (f >= worst - 0.02 && f <= worst + 0.02 && dd < ad)) { worst = f; ad = dd; ally = q; } }
      e.link = ally ? ally.i : -1;
      if (d < 5) seek(S, e, p.x, p.y, spd * 1.1, sd, -1);
      else if (ally) { const ax = ally.x - e.x, ay = ally.y - e.y, al = Math.hypot(ax, ay) || 1; if (al > 2.5) seek(S, e, ally.x - (ax / al) * 2.2, ally.y - (ay / al) * 2.2, spd, sd); else { e.vx = e.vy = 0; } }
      else { const s = e.id & 1 ? 1 : -1; e.vx = (-dy / d) * s * spd * 0.7 + (d > 8 ? dx / d * spd * 0.5 : 0); e.vy = (dx / d) * s * spd * 0.7 + (d > 8 ? dy / d * spd * 0.5 : 0); e.x += e.vx * sd; e.y += e.vy * sd; }
      turnTo(e, toP, 4, dt);
      e.st = 0;
      if (ally && Math.hypot(ally.x - e.x, ally.y - e.y) < 4.8 && ally.hp < ally.maxHp) { ally.hp = Math.min(ally.maxHp, ally.hp + 15 * dt * k * (e.elite ? 2 : 1)); e.st = 1; }
      break;
    }
    case 'cecchino': {
      if (e.st === 0) {
        if (d < 9) seek(S, e, p.x, p.y, spd, sd, -1);
        else if (d > 13.5) seek(S, e, p.x, p.y, spd, sd);
        else { const s = e.id & 1 ? 1 : -1; e.vx = (-dy / d) * s * spd * 0.5; e.vy = (dx / d) * s * spd * 0.5; e.x += e.vx * sd; e.y += e.vy * sd; }
        turnTo(e, toP, 5, dt);
        e.aT -= dt * k;
        if (e.aT <= 0 && d < 19) {
          e.st = 1; e.stT = 1.3; e.face = toP;
          e.beam = S.addBeam(0, e.x, e.y, toP, 26, 1.3, 0.14, T.dmg * (e.elite ? 1.4 : 1), e.i, { instant: 1, w: 0.25 });
          S.emit('aim', e.x, e.y, { a: toP });
        }
      } else {
        e.stT -= dt * k; e.vx = e.vy = 0;
        if (e.stT > 0.45) turnTo(e, toP, 2.6, dt);
        if (e.beam >= 0) { const b = S.beams[e.beam]; if (b.t < b.warn) { b.x = e.x; b.y = e.y; b.ang = e.face; b.len = S.ray(e.x, e.y, Math.cos(e.face), Math.sin(e.face), 26); } }
        if (e.stT <= 0) { e.st = 0; e.aT = 3.4 + S.rng.next() * 1.2; }
      }
      break;
    }
  }
  // contact damage (Ariete only while charging, Botto only by exploding, Nido always)
  if (type !== 'botto' && (type !== 'ariete' || e.st === 2 || e.elite)) {
    for (const q of S.players) {
      if (!q.alive || q.down) continue;
      const rx = q.x - e.x, ry = q.y - e.y, rr = e.r + PH;
      if (rx * rx + ry * ry < rr * rr) {
        if (S.hurtPlayer(q, T.dmg * (e.elite ? 1.5 : 1), e.x, e.y, 0)) {
          if (q.s.thorns) S.hurtEnemy(e, q.s.thorns, q.i);
          const l = Math.hypot(rx, ry) || 1; e.knockX -= (rx / l) * 5; e.knockY -= (ry / l) * 5;
          if (type === 'ariete' && e.st === 2) { e.st = 3; e.stT = 0.6; }
        }
      }
    }
  }
}

// ---------------------------------------------------------------- bosses
export function startBoss(S, id) {
  const D = BOSSES[id];
  const hp = Math.round(D.hp * S.D.hp * S.coop * (id === 'custode' ? 1 : 1));
  const B = S.boss = { id, x: 0, y: id === 'alveare' ? -3 : -4, r: D.r, hp, maxHp: hp, phase: 0, t: 0, ang: 0, sp: 0, vis: 1, inv: 1.4, flash: 0, a1: 2.2, a2: 0.5, a3: 1.5, a4: 3, nestT: 0.5, telT: 4.2, telTo: 0, tx: 0, ty: 0, gridT: 2.5, fanT: 0, arms: [], decoys: [], shielded: 0 };
  if (id === 'custode') B.decoys = [{ on: 0, x: 0, y: 0, hp: 0, flash: 0 }, { on: 0, x: 0, y: 0, hp: 0, flash: 0 }];
  S.emit('boss', B.x, B.y, { id });
  return B;
}
export function bossHurt(S, B, dmg, by) {
  if (B.hp <= 0) return;
  if (B.inv > 0) { if (S.tick % 6 === 0) S.emit('block', B.x, B.y, { boss: 1 }); return; }
  if (B.id === 'alveare' && B.shielded) dmg *= 0.3;
  B.hp -= dmg; B.flash = 0.07;
  const f = B.hp / B.maxHp, ph = f < 0.33 ? 2 : f < 0.66 ? 1 : 0;
  if (B.hp <= 0) {
    B.hp = 0; S.bossKills++;
    S.score += Math.round(BOSSES[B.id].score * S.mult() * S.scoreMul);
    for (const k of B.arms) S.beams[k].on = 0; B.arms = [];
    for (const d of B.decoys) d.on = 0;
    for (const e of S.E) if (e.alive) { S.emit('kill', e.x, e.y, { t: e.type, elite: 0, by: -1, pts: 0, r: e.r, mult: 1 }); S.killEnemy(e, -1, true); }
    S.eb.n = 0;
    for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU; S.drop(0, B.x + Math.cos(a) * 1.5, B.y + Math.sin(a) * 1.5, 5); }
    S.drop(2, B.x, B.y + 1, 50);
    S.emit('boss-dead', B.x, B.y, { id: B.id, by });
    return;
  }
  if (ph > B.phase) {
    B.phase = ph; B.inv = 1.3;
    S.eb.n = 0; // a breather: the screen is cleared at every phase change
    for (const p of S.players) { const dx = p.x - B.x, dy = p.y - B.y, d = Math.hypot(dx, dy) || 1; if (d < 7) { p.vx += (dx / d) * 16; p.vy += (dy / d) * 16; } }
    S.emit('phase', B.x, B.y, { id: B.id, phase: ph });
  }
}
function ring(S, B, n, sp, off, gap = 0, kind = 1) {
  for (let j = 0; j < n; j++) { if (gap && ((j + Math.floor(off * 7)) % n) < gap) continue; const a = off + (j / n) * TAU; S.addEB(B.x + Math.cos(a) * B.r, B.y + Math.sin(a) * B.r, a, sp, 14, 0.34, kind); }
}
function fan(S, x, y, a, n, spread, sp, dmg = 14, kind = 2) { for (let j = 0; j < n; j++) S.addEB(x, y, a + (n > 1 ? (j / (n - 1) - 0.5) * spread : 0), sp, dmg, 0.28, kind); }

export function updateBoss(S, B, dt, slow) {
  if (B.hp <= 0) { S.boss = null; return; }
  const k = slow;
  B.t += dt; if (B.inv > 0) B.inv -= dt; if (B.flash > 0) B.flash -= dt;
  for (const d of B.decoys) if (d.flash > 0) d.flash -= dt;
  const p = target(S, B.x, B.y);
  const toP = p ? Math.atan2(p.y - B.y, p.x - B.x) : 0;
  const ph = B.phase, kd = dt * k;
  if (B.id === 'trebbia') {
    const n = [2, 3, 3][ph], spd = [0.7, 0.85, -0.92][ph], len = [6.2, 6.8, 7.2][ph];
    if (B.arms.length !== n) { for (const q of B.arms) S.beams[q].on = 0; B.arms = []; for (let j = 0; j < n; j++) { const q = S.addBeam(1, B.x, B.y, 0, len, ph ? 0.8 : 1.6, 0, 16, -1, { w: 0.42 }); if (q >= 0) B.arms.push(q); } }
    B.ang += spd * kd;
    B.arms.forEach((q, j) => { const b = S.beams[q], a = B.ang + (j / n) * TAU; b.x = B.x + Math.cos(a) * B.r * 0.7; b.y = B.y + Math.sin(a) * B.r * 0.7; b.ang = a; b.len = len; });
    for (const q of B.arms) { const b = S.beams[q]; if (b.t < b.warn) continue; const dx = Math.cos(b.ang), dy = Math.sin(b.ang); for (const pl of S.players) if (pl.alive && !pl.down && S.segD2(pl.x, pl.y, b.x, b.y, dx, dy, b.len) < (PH + b.w) ** 2) S.hurtPlayer(pl, b.dmg, B.x, B.y, 6); }
    // movement
    let tx, ty;
    if (ph < 2) { tx = Math.cos(B.t * 0.3) * 3.5; ty = -1 + Math.sin(B.t * 0.3) * 2.5; } else if (p) { const d = Math.hypot(p.x - B.x, p.y - B.y); tx = d > 9 ? p.x : B.x; ty = d > 9 ? p.y : B.y; } else { tx = B.x; ty = B.y; }
    const mx = tx - B.x, my = ty - B.y, ml = Math.hypot(mx, my); if (ml > 0.1) { const v = (ph < 2 ? 1.5 : 1.1) * k; B.x += (mx / ml) * Math.min(ml, v * dt); B.y += (my / ml) * Math.min(ml, v * dt); }
    B.a1 -= kd; if (B.a1 <= 0) { B.a1 = [3.2, 2.8, 2.5][ph]; ring(S, B, 14 + ph * 4, 5.4, B.t * 0.7); S.emit('bshot', B.x, B.y, {}); }
    if (ph >= 1) { B.a2 -= kd; if (B.a2 <= 0) { B.a2 = 0.12; B.sp += 0.33; for (let j = 0; j < 2; j++) S.addEB(B.x, B.y, B.sp + j * Math.PI, 5.8, 12, 0.3, 1); } }
    if (ph >= 2 && p) { B.a3 -= kd; if (B.a3 <= 0) { B.a3 = 1.9; fan(S, B.x, B.y, toP, 5, 0.6, 8); S.emit('bshot', B.x, B.y, {}); } }
  } else if (B.id === 'alveare') {
    // nests: armour while any is standing
    let nests = 0; for (const e of S.E) if (e.alive && ENEMY_IDS[e.type] === 'nido') nests++;
    B.shielded = nests > 0 ? 1 : 0;
    const want = [2, 3, 2][ph];
    B.nestT -= kd;
    if (B.nestT <= 0) { B.nestT = [11, 9, 13][ph]; if (nests < want) { const s = S.rng.next() < 0.5 ? -1 : 1; const e = S.spawnEnemy('nido', s * S.rng.range(5, 8), S.rng.range(-3, 4), false, null, 1); if (e) S.emit('nest', e.x, e.y, {}); } }
    if (ph === 2 && p) { const mx = p.x - B.x, my = p.y - B.y, ml = Math.hypot(mx, my), bd = Math.hypot(B.x, B.y); if (ml > 8 && bd < 6) { B.x += (mx / ml) * 0.6 * kd; B.y += (my / ml) * 0.6 * kd; } }
    B.ang += 0.4 * kd;
    B.a1 -= kd; if (B.a1 <= 0) { B.a1 = [2.8, 2.7, 3.2][ph]; ring(S, B, 18, 4.8, B.t * 1.3, 4); S.emit('bshot', B.x, B.y, {}); }
    if (ph >= 1) {
      B.a2 -= kd; if (B.a2 <= 0) { B.a2 = 0.18; B.sp += 0.29; for (let j = 0; j < 3; j++) S.addEB(B.x, B.y, B.sp + (j * TAU) / 3, 5, 11, 0.3, 1); }
      B.a4 -= kd; if (B.a4 <= 0) { B.a4 = 8; for (let j = 0; j < ph; j++) S.spawnEnemy('botto', B.x + (j ? 2 : -2), B.y + 1.5, false, null, 0.6); }
    }
    if (ph >= 2) {
      B.a3 -= kd;
      if (B.a3 <= 0) {
        B.a3 = 5.4;
        // a sweeping wall of needles with one gap
        const R = S.A.round || 13, gap = S.rng.range(-8, 8);
        for (let x = -R + 0.8; x < R; x += 1.15) { if (Math.abs(x - gap) < 2.1) continue; const y0 = -Math.sqrt(Math.max(0, R * R - x * x)) + 0.6; S.addEB(x, y0, Math.PI / 2, 4.6, 14, 0.3, 2); }
        S.emit('wall', 0, -R, { gap });
      }
      if (p) { B.fanT -= kd; if (B.fanT <= 0) { B.fanT = 2.7; fan(S, B.x, B.y, toP, 5, 0.5, 7); } }
    }
  } else if (B.id === 'custode') {
    const R = S.A.round || 13, interval = [4.6, 3.8, 3][ph];
    B.telT -= kd;
    if (!B.telTo && B.telT <= 0.9) {
      // pick a spot away from the players
      let best = null, bs = -1;
      for (let j = 0; j < 6; j++) { const a = S.rng.next() * TAU, r = S.rng.range(3, 8), x = Math.cos(a) * r, y = Math.sin(a) * r; let m = 99; for (const q of S.players) if (q.alive) m = Math.min(m, Math.hypot(q.x - x, q.y - y)); if (m > bs) { bs = m; best = [x, y]; } }
      B.tx = best[0]; B.ty = best[1]; B.telTo = 1; S.emit('tele-warn', B.tx, B.ty, {});
    }
    if (B.telT <= 0) {
      B.x = B.tx; B.y = B.ty; B.telT = interval; B.telTo = 0; B.fanT = 0.55;
      S.emit('tele', B.x, B.y, {});
      if (ph >= 1) { const a0 = Math.atan2(B.y, B.x), r0 = Math.hypot(B.x, B.y) || 4; B.decoys.forEach((d, j) => { const a = a0 + (j ? 2.09 : -2.09); d.on = 1; d.x = Math.cos(a) * r0; d.y = Math.sin(a) * r0; d.hp = 150 * S.coop; S.emit('tele', d.x, d.y, { decoy: 1 }); }); }
    }
    if (B.fanT > 0) { B.fanT -= kd; if (B.fanT <= 0 && p) { fan(S, B.x, B.y, toP, 7, 0.9, 7.5, 14, 1); for (const d of B.decoys) if (d.on) { const a = Math.atan2(p.y - d.y, p.x - d.x); fan(S, d.x, d.y, a, 5, 0.7, 6.5, 10, 2); } S.emit('bshot', B.x, B.y, {}); } }
    B.gridT -= kd;
    if (B.gridT <= 0) {
      B.gridT = [5.5, 4.6, 3.8][ph];
      const vert = ph === 2 ? (Math.floor(B.t) & 1) === 0 : S.rng.next() < 0.5, off = S.rng.range(-2.5, 2.5), gap = ph === 2 ? 4.2 : 5;
      for (let c = -R + 1 + ((off + R) % gap); c < R - 0.5; c += gap) {
        const h = Math.sqrt(Math.max(0, R * R - c * c)) - 0.2; if (h < 1) continue;
        if (vert) S.addBeam(2, c, -h, Math.PI / 2, h * 2, 1.15, 0.5, 24, -1, { w: 0.35 }); else S.addBeam(2, -h, c, 0, h * 2, 1.15, 0.5, 24, -1, { w: 0.35 });
      }
      S.emit('grid', 0, 0, { vert });
    }
    if (ph >= 2) { B.a2 -= kd; if (B.a2 <= 0) { B.a2 = 0.17; B.sp += 0.41; for (let j = 0; j < 2; j++) S.addEB(B.x, B.y, B.sp + j * Math.PI, 5.2, 11, 0.3, 1); } }
    B.ang += kd * 1.5;
  }
  // body contact
  for (const q of S.players) if (q.alive && !q.down && Math.hypot(q.x - B.x, q.y - B.y) < B.r + PH) S.hurtPlayer(q, 20, B.x, B.y, 6);
}

// ---------------------------------------------------------------- autopilot: an input record for player i
const PRIO = ['danno', 'cadenza', 'vita', 'perfora', 'critico', 'scudo', 'rigenera', 'multi', 'passo', 'vampiro', 'magnete', 'veloci', 'grosso', 'esplosivi', 'fuoco', 'gelo', 'rimbalzo', 'dash', 'gadget', 'fortuna', 'spine', 'furia', 'combo', 'scatto'];
export function pickCard(offer) { let best = 0, bs = 99; offer.forEach((c, j) => { const s = PRIO.indexOf(c); const v = s < 0 ? CARD_IDS.length : s; if (v < bs) { bs = v; best = j; } }); return best; }

export function autopilot(S, i, out = {}) {
  const p = S.players[i];
  out.mx = 0; out.my = 0; out.ax = 0; out.ay = 0; out.fire = false; out.dash = false; out.gadget = false; out.swap = false; out.pick = -1;
  if (S.state === 'choose') { if (!p.picked) out.pick = pickCard(p.offer); return out; }
  if (!p.alive || p.down) return out;
  let fx = 0, fy = 0, danger = 0, near = 0, nd = 1e9, ne = null;
  const B = S.boss;
  for (const e of S.E) {
    if (!e.alive) continue;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 0.01, type = ENEMY_IDS[e.type];
    if (e.spawnT > 0) { if (d < 2.2) { fx += (dx / d) * 1.5; fy += (dy / d) * 1.5; } continue; }
    if (d < nd) { nd = d; ne = e; }
    if (d < 6) near++;
    const R = (type === 'botto' ? 4.6 : type === 'ariete' ? 4 : type === 'nido' ? 3 : 3.3) + e.r;
    if (d < R) { const w = (R - d) / R; fx += (dx / d) * w * 3.2; fy += (dy / d) * w * 3.2; danger += w; }
  }
  // telegraphed lines and live beams
  for (const b of S.beams) {
    if (!b.on) continue;
    const dx = Math.cos(b.ang), dy = Math.sin(b.ang);
    let t = (p.x - b.x) * dx + (p.y - b.y) * dy; t = clamp(t, 0, b.len);
    const cx = b.x + dx * t, cy = b.y + dy * t, ex = p.x - cx, ey = p.y - cy, d = Math.hypot(ex, ey) || 0.01;
    const R = b.kind === 1 ? 2.6 : 2.2;
    if (d < R) { let nx = ex / d, ny = ey / d; if (d < 0.02) { nx = -dy; ny = dx; } const w = (R - d) / R * (b.kind === 1 ? 4 : 5); fx += nx * w; fy += ny * w; danger += w * 0.5; }
  }
  // incoming bullets
  let threat = 0;
  const P = S.eb;
  for (let j = 0; j < P.n; j++) {
    const rx = P.x[j] - p.x, ry = P.y[j] - p.y; if (rx * rx + ry * ry > 36) continue;
    const vx = P.vx[j], vy = P.vy[j], vv = vx * vx + vy * vy || 1, t = -(rx * vx + ry * vy) / vv;
    if (t < 0 || t > 1.2) continue;
    const cx = rx + vx * t, cy = ry + vy * t, cd = Math.hypot(cx, cy);
    if (cd < 1.4) { const w = (1.4 - cd) * (1.3 - t) * 3; let nx = -cx, ny = -cy; const l = Math.hypot(nx, ny); if (l < 0.05) { nx = -vy; ny = vx; } const L = Math.hypot(nx, ny) || 1; fx += (nx / L) * w; fy += (ny / L) * w; danger += w * 0.3; if (t < 0.25 && cd < 0.75) threat++; }
  }
  // boss: keep a respectful distance
  if (B && B.hp > 0) {
    const dx = p.x - B.x, dy = p.y - B.y, d = Math.hypot(dx, dy) || 0.01, R = B.r + (B.id === 'trebbia' ? 7.4 : 6);
    if (d < R) { fx += (dx / d) * (R - d) / R * 4; fy += (dy / d) * (R - d) / R * 4; }
    else if (d > R + 4) { fx -= (dx / d) * 0.5; fy -= (dy / d) * 0.5; }
    if (B.telTo) { const ex = p.x - B.tx, ey = p.y - B.ty, ed = Math.hypot(ex, ey) || 0.01; if (ed < 4) { fx += (ex / ed) * 2; fy += (ey / ed) * 2; } }
  }
  // hazards
  const A = S.A;
  for (const v of A.vents) { const st = S.hz(v.period, v.phase, 1.6, 1.6); if (!st) continue; const dx = p.x - v.x, dy = p.y - v.y, d = Math.hypot(dx, dy) || 0.01, R = v.r + 1.6; if (d < R) { fx += (dx / d) * 4; fy += (dy / d) * 4; } }
  for (const c of A.crushers) { const st = S.hz(c.period, c.phase, 1.6, 0.4); if (!st) continue; const dx = p.x - c.x, dy = p.y - c.y; if (Math.abs(dx) < c.hw + 1 && Math.abs(dy) < c.hh + 1) { if (Math.abs(dx) / c.hw > Math.abs(dy) / c.hh) fx += Math.sign(dx || 1) * 4; else fy += Math.sign(dy || 1) * 4; } }
  for (const q of A.pits) { const dx = p.x - q.x, dy = p.y - q.y, ox = Math.abs(dx) - q.hw, oy = Math.abs(dy) - q.hh; if (ox < 2 && oy < 2) { if (ox > oy) fx += Math.sign(dx || 1) * 4 * (2 - ox); else fy += Math.sign(dy || 1) * 4 * (2 - oy); } }
  if (A.airlock && S.airSt) fx -= A.airlock.dx * 2;
  if (A.laser) { const L = A.laser, a = S.t * L.spd * S.speedK; for (const s of [1, -1]) { const dx = Math.cos(a) * s, dy = Math.sin(a) * s; let t = clamp((p.x - L.x) * dx + (p.y - L.y) * dy, 0, L.len); const ex = p.x - (L.x + dx * t), ey = p.y - (L.y + dy * t), d = Math.hypot(ex, ey) || 0.01; if (d < 2.4) { fx += (ex / d) * 2.5 * (2.4 - d); fy += (ey / d) * 2.5 * (2.4 - d); } } const cd = Math.hypot(p.x - L.x, p.y - L.y); if (cd < L.len + 1.5) { fx += (p.x - L.x) / (cd || 1) * 0.8; fy += (p.y - L.y) / (cd || 1) * 0.8; } }
  // kite: approach far enemies, keep the near ones at arm's length
  if (ne) { const dx = ne.x - p.x, dy = ne.y - p.y; if (nd > 9) { fx += (dx / nd) * 0.7; fy += (dy / nd) * 0.7; } }
  // pickups when it is calm
  const U = S.pu; let pk = -1, pd = 1e9;
  for (let j = 0; j < U.n; j++) { const d = (U.x[j] - p.x) ** 2 + (U.y[j] - p.y) ** 2, w = U.k[j] === 1 ? 0.25 : U.k[j] === 2 && p.hp < p.maxHp * 0.6 ? 0.2 : 1; if (d * w < pd) { pd = d * w; pk = j; } }
  if (pk >= 0 && danger < 1.5) { const dx = U.x[pk] - p.x, dy = U.y[pk] - p.y, d = Math.hypot(dx, dy) || 1; if (d < 14) { const w = U.k[pk] === 1 ? 1.6 : 0.9; fx += (dx / d) * w; fy += (dy / d) * w; } }
  // downed teammates
  for (const q of S.players) if (q !== p && q.alive && q.down) { const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1; fx += (dx / d) * 3; fy += (dy / d) * 3; }
  // stay off the walls and corners
  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (S.solidAt(p.x + ox * 1.5, p.y + oy * 1.5, 0.2)) { fx -= ox * 1.2; fy -= oy * 1.2; }
  fx -= p.x * 0.035; fy -= p.y * 0.035;
  const fl = Math.hypot(fx, fy);
  if (fl > 0.12) { out.mx = fx / fl; out.my = fy / fl; }
  // aim: boss, then welders / snipers, then the nearest
  let tx = 0, ty = 0, has = false, best = 1e9;
  for (const e of S.E) {
    if (!e.alive || e.spawnT > 0) continue;
    const type = ENEMY_IDS[e.type]; let d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d > 17) continue;
    if (type === 'saldatore' || type === 'cecchino') d -= 4; if (type === 'botto') d -= 2; if (type === 'nido') d += 2;
    if (d < best) { best = d; tx = e.x; ty = e.y; has = true; }
  }
  if (B && B.hp > 0 && B.vis && B.inv <= 0) { const d = Math.hypot(B.x - p.x, B.y - p.y) - B.r - (B.shielded ? 6 : 2); if (d < best) { best = d; tx = B.x; ty = B.y; has = true; } }
  if (has) { const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy) || 1; out.ax = dx / l; out.ay = dy / l; out.fire = true; }
  // dash out of trouble, gadget in a crowd
  if (p.dashCd <= 0 && (threat > 0 || danger > 2.4) && !p.prevDash) out.dash = true;
  if (p.gadgetCd <= 0 && !p.prevGadget && (near >= 5 || (B && B.hp > 0) || (p.gadget === 'bolla' && threat > 0))) out.gadget = true;
  return out;
}
