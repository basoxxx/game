// Cometa — the pilots: pirates, wingmen, skirmish bots and the autopilot (CPU seats, tests, the cover).
// Pure and deterministic: no Math.random (the little variety comes from a hash of the tick and the ship),
// no writes to the simulation RNG. pilot() fills the same control record a human produces.
import { FOES, CAPS } from './meta.js';

const MAXS = 40;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const P = [0, 0, 0, 0, 0, 0, 0], L = [0, 0, 0], AV = [0, 0, 0];
const noise = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

function dist2(s, x, y, z) { return (s.x - x) ** 2 + (s.y - y) ** 2 + (s.z - z) ** 2; }
// nearest hostile fighter (optionally only those within r)
function nearestShip(S, s, r = 1e9, pred) {
  let best = -1, bd = r * r;
  for (const q of S.S) { if (!q.alive || q.team === s.team || (pred && !pred(q))) continue; const d = dist2(s, q.x, q.y, q.z); if (d < bd) { bd = d; best = q.i; } }
  return best;
}
// the structure a raider goes for (cargo, station)
function nearestCap(S, s, team) {
  let best = -1, bd = 1e12;
  for (const c of S.C) { if (!c.on || c.dead || c.team !== team) continue; const d = dist2(s, c.x, c.y, c.z); if (d < bd) { bd = d; best = 1000 + c.id * 64 + 63; } }
  return best;
}
// structures to take apart, in a sensible order: turrets near you, hangars, shield generators, then the hull
function capTarget(S, s) {
  let best = -1, bs = 1e12;
  for (const c of S.C) {
    if (!c.on || c.dead || c.team === s.team || !CAPS[c.kind].pts) continue;
    c.subs.forEach((u, k) => {
      if (!u.alive) return;
      const w = u.kind === 'torretta' ? 1 : u.kind === 'hangar' ? 1.25 : u.kind === 'scudo' ? 1.5 : 3;
      const d = Math.sqrt(dist2(s, u.x, u.y, u.z)) * w + (noise(s.id, k) * 60);
      if (d < bs) { bs = d; best = 1000 + c.id * 64 + k; }
    });
    if (!c.shieldsUp) { const h = c.hull[c.hull.length >> 1], d = Math.sqrt(dist2(s, h.x, h.y, h.z)) * 2.2; if (d < bs) { bs = d; best = 1000 + c.id * 64 + 63; } }
  }
  return best;
}
function chooseTarget(S, s) {
  const ty = S.type, foe = s.team === 1 && s.player < 0;
  if (ty === 'skirmish') {
    if (s.lastBy >= 0 && S.S[s.lastBy]?.alive && S.S[s.lastBy].team !== s.team && dist2(s, S.S[s.lastBy].x, S.S[s.lastBy].y, S.S[s.lastBy].z) < 600 * 600) return s.lastBy;
    return nearestShip(S, s);
  }
  if (foe) {
    // bombers and raiders go for the structures; the rest hunt the pilots (players first)
    if (FOES[s.kind]?.torpedo || (s.role < 0.35 && (ty === 'escort' || ty === 'intercept'))) { const c = nearestCap(S, s, 0); if (c >= 0) return c; }
    const pl = nearestShip(S, s, 900, (q) => q.player >= 0);
    if (pl >= 0 && s.role > 0.5) return pl;
    return nearestShip(S, s);
  }
  // friendly: bombers threatening the convoy / station first
  if (ty === 'escort' || ty === 'intercept') {
    let best = -1, bd = 1e12;
    for (const q of S.S) {
      if (!q.alive || q.team === s.team) continue;
      const tc = q.tgt >= 1000 ? S.C[(q.tgt - 1000) >> 6] : null;
      let d = Math.sqrt(dist2(s, q.x, q.y, q.z));
      if (FOES[q.kind]?.torpedo) d *= 0.45; else if (tc) d *= 0.7;
      if (d < bd) { bd = d; best = q.i; }
    }
    if (best >= 0) return best;
  }
  if (ty === 'boss' || ty === 'assault') {
    const near = nearestShip(S, s, s.player >= 0 ? 240 : 420, (q) => { const ax = q.x - s.x, ay = q.y - s.y, az = q.z - s.z, l = Math.hypot(ax, ay, az) || 1; return (ax * s.fx + ay * s.fy + az * s.fz) / l > 0.2; });
    if (near >= 0) return near;
    const c = capTarget(S, s); if (c >= 0) return c;
  }
  const n = nearestShip(S, s);
  if (n >= 0) return n;
  return capTarget(S, s);
}

// avoidance: rocks and capital hulls on the flight path (returns a push vector in AV)
function avoid(S, s) {
  AV[0] = AV[1] = AV[2] = 0;
  const look = 150 + s.spd * 0.8;
  const test = (a) => {
    const ax = a.x - s.x, ay = a.y - s.y, az = a.z - s.z, t = ax * s.fx + ay * s.fy + az * s.fz;
    if (t < -a.r || t > look + a.r) return;
    const px = ax - s.fx * t, py = ay - s.fy * t, pz = az - s.fz * t, d = Math.hypot(px, py, pz), need = a.r + s.st.r + 18;
    if (d > need) return;
    const k = (1 - Math.max(0, t) / (look + a.r)) * (1 - d / need) * 3 + 0.4;
    if (d < 0.01) { AV[0] += s.ux * k; AV[1] += s.uy * k; AV[2] += s.uz * k; return; }
    AV[0] -= (px / d) * k; AV[1] -= (py / d) * k; AV[2] -= (pz / d) * k;
  };
  for (const f of [40, 110, 180]) {
    if (f > look + 40) break;
    const L2 = S.rocks(s.x + s.fx * f, s.y + s.fy * f, s.z + s.fz * f);
    for (let k = 0; k < L2.length; k++) test(S.A[L2[k]]);
  }
  for (const c of S.C) { if (!c.on || c.dead || dist2(s, c.x, c.y, c.z) > (c.R + look) ** 2) continue; for (const h of c.hull) test(h); }
  return AV;
}

// fills c (control record) for ship s
export function pilot(S, s, c) {
  c.sx = 0; c.sy = 0; c.roll = 0; c.thr = 0; c.boost = false; c.fire = false; c.miss = false; c.dodge = 0; c.next = false; c.auto = false;
  const foe = s.team === 1 && s.player < 0, me = s.player >= 0;
  c.assist = me ? 1 : foe ? 0 : 0.6;
  if (s.aiT <= 0 || !S.valid(s.tgt)) { const t = chooseTarget(S, s); if (t !== s.tgt) { s.tgt = t; s.lockT = 0; } s.aiT = 0.7 + noise(s.id, S.tick) * 0.6; }
  let dx, dy, dz, d = 0, range = 0, capT = false;
  if (s.tgt >= 0) {
    S.lead(s.x, s.y, s.z, s.tgt, foe ? 250 : 340, L);
    dx = L[0] - s.x; dy = L[1] - s.y; dz = L[2] - s.z; d = Math.hypot(dx, dy, dz) || 1;
    S.tpos(s.tgt, P); range = Math.hypot(P[0] - s.x, P[1] - s.y, P[2] - s.z);
    capT = s.tgt >= 1000;
    // attack runs on structures: break off when too close and swing round
    if (capT && range < (FOES[s.kind]?.torpedo ? 200 : 90 + P[6] * 2)) s.aiB = 2.4;
  } else {
    // patrol: back towards the friendly structures or the centre
    const tx = S.home[0] * 0.3, ty = S.home[1], tz = S.home[2] * 0.3;
    dx = tx - s.x; dy = ty - s.y; dz = tz - s.z; d = Math.hypot(dx, dy, dz) || 1;
  }
  // stuck in a turning circle with a fighter: extend away at full boost, then come back head-on
  if (s.tgt >= 0 && s.tgt < MAXS && range < 260 && (dx * s.fx + dy * s.fy + dz * s.fz) / d < 0.5) { if ((s.aiS += 1 / 60) > 3.5 + noise(s.id, 7) * 2) { s.aiS = 0; s.aiB = -2.2; } } else s.aiS = Math.max(0, s.aiS - 1 / 30);
  if (s.aiB < 0) {
    s.aiB = Math.min(0, s.aiB + 1 / 60);
    dx = s.fx + s.ux * 0.15; dy = s.fy + s.uy * 0.15; dz = s.fz + s.uz * 0.15; d = Math.hypot(dx, dy, dz);
    c.boost = true;
  } else if (s.aiB > 0 && (s.aiB = Math.max(0, s.aiB - 1 / 60)) > 0) {
    // breaking away: climb out on a side, then come back for another pass
    const side = noise(s.id, (S.tick / 200) | 0) > 0.5 ? 1 : -1;
    const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
    dx = s.fx * 0.4 + rx * side + s.ux * 0.5; dy = s.fy * 0.4 + ry * side + s.uy * 0.5; dz = s.fz * 0.4 + rz * side + s.uz * 0.5; d = Math.hypot(dx, dy, dz);
  }
  dx /= d; dy /= d; dz /= d;
  // a fighter right behind me: jink
  let evading = false;
  const tail = nearestShip(S, s, 200, (q) => { const ax = s.x - q.x, ay = s.y - q.y, az = s.z - q.z, l = Math.hypot(ax, ay, az) || 1; return (ax * q.fx + ay * q.fy + az * q.fz) / l > 0.93 && (ax * s.fx + ay * s.fy + az * s.fz) / l > 0.3; });
  if (tail >= 0 && (foe ? s.kind === 'asso' || s.kind === 'intercettore' : true) && s.aiE <= 0 && noise(s.id, S.tick >> 5) < 0.04) s.aiE = 1.4;
  if (s.aiE > 0) {
    evading = true;
    const ph = S.t * 3 + s.id;
    const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
    dx += rx * Math.sin(ph) * 1.2 + s.ux * Math.cos(ph * 0.7) * 0.8; dy += ry * Math.sin(ph) * 1.2 + s.uy * Math.cos(ph * 0.7) * 0.8; dz += rz * Math.sin(ph) * 1.2 + s.uz * Math.cos(ph * 0.7) * 0.8;
  }
  // rocks and hulls ahead, the edge of the area
  avoid(S, s);
  dx += AV[0] * 1.6; dy += AV[1] * 1.6; dz += AV[2] * 1.6;
  const far = Math.hypot(s.x, s.y, s.z);
  if (far > 1250) { const k = (far - 1250) / 200; dx -= (s.x / far) * k; dy -= (s.y / far) * k; dz -= (s.z / far) * k; }
  const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  // to the local frame: right, up, forward
  const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
  const lx = dx * rx + dy * ry + dz * rz, ly = dx * s.ux + dy * s.uy + dz * s.uz, lz = dx * s.fx + dy * s.fy + dz * s.fz;
  const sk = foe ? 3.2 : 4;
  if (lz < 0) { c.sx = lx >= 0 ? 1 : -1; c.sy = clamp(ly * 2, -1, 1); }
  else { c.sx = clamp(lx * sk, -1, 1); c.sy = clamp(ly * sk, -1, 1); }
  // shoot when the lead point sits in front
  const extending = s.aiB < 0;
  if (s.tgt >= 0 && s.aiB <= 0 && !extending) {
    const ax = (L[0] - s.x) / d, ay = (L[1] - s.y) / d, az = (L[2] - s.z) / d, cos = ax * s.fx + ay * s.fy + az * s.fz;
    const maxR = foe ? 360 : capT ? 330 : 360;
    const burst = foe ? noise(s.id, (S.tick / 50) | 0) < 0.65 * S.D.foeAcc : true;
    if (cos > (foe ? 0.985 : 0.99) && d < maxR && burst && S.state === 'play') c.fire = true;
    // missiles: hold while lining up, release once locked
    if (s.maxMiss > 0 && (s.miss > 0 || S.twist === 'missili') && cos > 0.95 && d < 800 && (me || foe || s.miss > 1)) {
      const worth = s.tgt < MAXS ? (S.S[s.tgt].maxHp >= 60 || S.S[s.tgt].kind === 'intercettore' || me) : true;
      if (worth) c.miss = s.lockT < 0.92;
    }
    if (capT && range < 260) c.thr = -0.3;
    else if (!capT && s.tgt < MAXS && range < 70 && cos > 0.8) c.thr = -0.8;
    else if (!capT && !foe && range < 320 && lz < 0.6) c.thr = -1; // brake to tighten the turn (the pirates never learnt it)
    if (range > 520 && !capT) c.boost = true;
  } else if (s.tgt < 0 && d > 500) c.boost = true;
  if ((evading && s.boostE > 0.4) || extending) c.boost = true;
  // a missile is coming: roll at the last moment
  if (s.rollCd <= 0 && (me || s.kind === 'asso' || (!foe && noise(s.id, S.tick) < 0.3))) {
    for (const m of S.M) if (m.on && m.tgt === s.i && !m.kind && !m.dumb && dist2(s, m.x, m.y, m.z) < 70 * 70) { c.dodge = noise(s.id, S.tick) < 0.5 ? -1 : 1; break; }
  }
  return c;
}

// the autopilot for a human seat: writes an input record (CPU seats, tests, the cover)
export function autopilot(S, i, out) {
  const s = S.S[i], c = S._apc || (S._apc = {});
  if (!s.alive) { Object.assign(out, { sx: 0, sy: 0, roll: 0, thr: 0, boost: false, fire: false, miss: false, dodge: 0, next: false, assist: 0, auto: false }); return out; }
  pilot(S, s, c);
  Object.assign(out, c); out.ap = true;
  return out;
}
