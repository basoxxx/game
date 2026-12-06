// Biliardo Baso — the CPU player: geometric candidates (ghost-ball aims at every legal ball into every pocket,
// kicks off the cushions, safeties) at a few speeds and spins, each one played to rest with the real physics
// and judged with the real rules (keep the turn, leave an easy next shot, never hand over ball in hand).
// Three levels: how many candidates it tries, how much it cares about position, how steady its arm is.
// think() is a generator so the game can spread the search over frames; cpuMove() runs it to the end.
import { playShot, targets, tableOf, cueOf, canPlace, ballOf, onTable, rng, defaultSpot } from './rules.js';
import { VMAX } from './physics.js';

export const LEVELS = [
  { id: 0, name: 'Principiante', sub: 'tira dritto e sbaglia spesso', noise: 1.7, vnoise: 0.16, speeds: [1.5], spins: [0], pos: 0, top: 3, kicks: false },
  { id: 1, name: 'Giocatore', sub: 'imbuca bene, pensa poco alla posizione', noise: 0.5, vnoise: 0.07, speeds: [1.25, 1.9], spins: [0, -0.5], pos: 0.5, top: 2, kicks: true },
  { id: 2, name: 'Campione', sub: 'mira fine, effetti e gioco di posizione', noise: 0.1, vnoise: 0.03, speeds: [1.15, 1.6, 2.4], spins: [0, -0.6, 0.5], pos: 1, top: 1, kicks: true },
];
const ROLL = 0.16; // ~ rolling deceleration (m/s²) for speed estimates

// is the straight path from (ax, az) to (bx, bz) free for a ball of radius R (ignoring the ids in skip)?
export function pathClear(m, ax, az, bx, bz, R, skip) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (L2 < 1e-12) return true;
  for (const b of m.balls) {
    if (!b.on || skip.includes(b.id)) continue;
    let u = ((b.x - ax) * dx + (b.z - az) * dz) / L2; u = u < 0 ? 0 : u > 1 ? 1 : u;
    const px = ax + dx * u - b.x, pz = az + dz * u - b.z;
    if (px * px + pz * pz < 4 * R * R * 0.98) return false;
  }
  return true;
}
// pocket aiming point: a little inside the mouth
export function pocketAim(T, p) {
  if (p.side) return { x: p.x, z: Math.sign(p.z) * (T.hz - 0.004) };
  return { x: Math.sign(p.x) * (T.hx - 0.02), z: Math.sign(p.z) * (T.hz - 0.02) };
}
// every straight pot the side to move has: { t, p, gx, gz, dx, dz, cut (cos), d1, d2 }
export function potLines(m, cx, cz) {
  const T = tableOf(m), R = T.R, out = [], cue = cueOf(m);
  if (!T.pool) return out;
  for (const id of targets(m)) {
    const b = ballOf(m, id); if (!b?.on) continue;
    T.pockets.forEach((p, pi) => {
      const P = pocketAim(T, p);
      let ox = P.x - b.x, oz = P.z - b.z; const d2 = Math.sqrt(ox * ox + oz * oz); if (d2 < 1e-6) return; ox /= d2; oz /= d2;
      // side pockets refuse shallow angles
      if (p.side && Math.abs(oz) < 0.35) return;
      const gx = b.x - ox * 2 * R, gz = b.z - oz * 2 * R;
      let dx = gx - cx, dz = gz - cz; const d1 = Math.sqrt(dx * dx + dz * dz); if (d1 < 1e-6) return; dx /= d1; dz /= d1;
      const cut = dx * ox + dz * oz; if (cut < 0.2) return;
      if (!pathClear(m, cx, cz, gx, gz, R, [cue, id])) return;
      if (!pathClear(m, b.x, b.z, P.x, P.z, R, [cue, id])) return;
      out.push({ t: id, p: pi, gx, gz, dx, dz, cut, d1, d2 });
    });
  }
  return out;
}
// how good the table is for whoever is to move (0..~3)
export function ease(m) {
  if (m.winner != null) return 0;
  if (m.hand) return 2.2;
  const c = ballOf(m, cueOf(m)); if (!c?.on) return 0;
  let s = 0;
  for (const l of potLines(m, c.x, c.z)) s = Math.max(s, l.cut * l.cut * (1.4 - Math.min(1, (l.d1 + l.d2) / 3)));
  return s * 2;
}
function value(m0, m1, L) {
  const me = m0.turn;
  if (m0.mode === 'bir') {
    const d = (m1.score[me] - m0.score[me]) - (m1.score[1 - me] - m0.score[1 - me]);
    return (m1.winner === me ? 500 : m1.winner === 1 - me ? -500 : 0) + d * 10;
  }
  if (m1.winner === me) return 10000;
  if (m1.winner != null) return -10000;
  if (m1.turn === me) return 1000 + 120 * L.pos * ease(m1) + (m1.last.pots.length - 1) * 30;
  if (m1.hand) return -700;
  return -150 - 150 * L.pos * ease(m1) + (m1.last.first != null ? 20 : 0);
}
const jitter = (s, L, r) => {
  const g = () => { let a = 0; for (let i = 0; i < 4; i++) a += r(); return (a - 2) * 1.73; };
  const ang = g() * L.noise * Math.PI / 180, c = Math.cos(ang), sn = Math.sin(ang);
  return { dx: s.dx * c - s.dz * sn, dz: s.dx * sn + s.dz * c, v: Math.max(0.2, Math.min(VMAX, s.v * (1 + g() * L.vnoise))), a: s.a, b: s.b };
};
const speedFor = (l) => { const vo = Math.sqrt(2 * ROLL * l.d2 * 1.6 + 0.09); return Math.sqrt(vo * vo / Math.max(0.25, l.cut * l.cut) + 2 * ROLL * l.d1); };

// candidate moves for the position (place = where the cue ball would go when in hand)
function candidates(m, L, r) {
  const T = tableOf(m), R = T.R, out = [];
  if (m.mode === 'p8' || m.mode === 'p9') {
    if (!m.broke) {
      const apex = m.balls.filter((b) => b.on && b.id).sort((a, b) => a.x - b.x)[0];
      for (const zo of [0, 0.12, -0.12]) {
        const place = m.hand ? [T.head - 0.12, zo] : null; const c = place ? { x: place[0], z: place[1] } : ballOf(m, 0);
        const dx = apex.x - c.x, dz = apex.z - c.z, d = Math.hypot(dx, dz);
        out.push({ place, shot: { dx: dx / d, dz: dz / d, v: 6.6, a: 0, b: -0.15 } });
      }
      return out;
    }
  }
  const places = [];
  if (m.hand) {
    // ball in hand: put it behind a straight-ish pot, at a comfortable distance
    for (const id of targets(m)) {
      const b = ballOf(m, id); if (!b?.on || !T.pool) continue;
      T.pockets.forEach((p) => {
        const P = pocketAim(T, p); let ox = P.x - b.x, oz = P.z - b.z; const d = Math.hypot(ox, oz); ox /= d; oz /= d;
        for (const [rot, dist] of [[0, 0.3], [0.35, 0.28], [-0.35, 0.28]]) {
          const c = Math.cos(rot), s = Math.sin(rot), ux = ox * c - oz * s, uz = ox * s + oz * c;
          const x = b.x - ox * 2 * R - ux * dist, z = b.z - oz * 2 * R - uz * dist;
          if (canPlace(m, x, z)) places.push([x, z]);
        }
      });
    }
    if (m.mode === 'bir') { const o = ballOf(m, 1 - m.turn); for (const [x, z] of [[T.head - 0.15, 0], [T.head - 0.3, 0.3], [T.head - 0.3, -0.3]]) if (canPlace(m, x, z)) places.push([x, z]); void o; }
    if (!places.length) places.push(defaultSpot(m));
    for (let i = places.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [places[i], places[j]] = [places[j], places[i]]; }
    places.length = Math.min(places.length, L.id === 2 ? 6 : 3);
  } else places.push(null);

  for (const place of places) {
    const c = place ? { x: place[0], z: place[1] } : ballOf(m, cueOf(m));
    if (m.mode === 'bir') {
      const o = ballOf(m, 1 - m.turn);
      let dx = o.x - c.x, dz = o.z - c.z; const d = Math.hypot(dx, dz); dx /= d; dz /= d;
      const fr = L.id === 0 ? [-0.5, 0, 0.5] : L.id === 1 ? [-0.7, -0.35, 0, 0.35, 0.7] : [-0.85, -0.6, -0.35, -0.15, 0, 0.15, 0.35, 0.6, 0.85];
      const sp = L.id === 0 ? [1.6, 2.6] : L.id === 1 ? [1.3, 2.2, 3.4] : [1.1, 1.8, 2.6, 3.6, 4.8];
      for (const f of fr) {
        const ax = o.x - dz * f * 2 * T.R, az = o.z + dx * f * 2 * T.R;
        let ux = ax - c.x, uz = az - c.z; const ud = Math.hypot(ux, uz); ux /= ud; uz /= ud;
        if (!pathClear(m, c.x, c.z, ax, az, T.R, [cueOf(m), 1 - m.turn])) continue;
        for (const v of sp) out.push({ place, shot: { dx: ux, dz: uz, v, a: 0, b: L.id === 2 ? (r() - 0.5) * 0.8 : 0 } });
      }
      if (L.kicks) for (const k of kickAims(T, c, o)) for (const v of [2.4, 3.6]) out.push({ place, shot: { ...k, v, a: 0, b: 0 } });
      continue;
    }
    const lines = potLines(m, c.x, c.z);
    for (const l of lines) {
      const base = speedFor(l);
      for (const k of L.speeds) for (const b of L.spins) out.push({ place, shot: { dx: l.dx, dz: l.dz, v: Math.min(VMAX * 0.92, base * k), a: 0, b }, line: l });
    }
    // safeties / just-hit-it shots: aim at each legal ball, thick and thin, slow
    for (const id of targets(m)) {
      const b = ballOf(m, id); if (!b?.on) continue;
      let dx = b.x - c.x, dz = b.z - c.z; const d = Math.hypot(dx, dz); dx /= d; dz /= d;
      for (const f of [0, 0.6, -0.6]) {
        const ax = b.x - dz * f * 2 * R, az = b.z + dx * f * 2 * R;
        if (!pathClear(m, c.x, c.z, ax, az, R, [cueOf(m), id])) continue;
        let ux = ax - c.x, uz = az - c.z; const ud = Math.hypot(ux, uz); ux /= ud; uz /= ud;
        out.push({ place, shot: { dx: ux, dz: uz, v: Math.min(3.2, 0.9 + d * 0.9), a: 0, b: 0 } });
      }
      if (L.kicks && !lines.length) for (const k of kickAims(T, c, b)) out.push({ place, shot: { ...k, v: 3, a: 0, b: 0 } });
    }
  }
  if (!out.length) {
    // nothing sensible: a medium shot at the first legal ball's centre (or anywhere)
    const c = places[0] ? { x: places[0][0], z: places[0][1] } : ballOf(m, cueOf(m));
    const b = ballOf(m, targets(m)[0]) || { x: 0, z: 0 };
    let dx = b.x - c.x, dz = b.z - c.z; const d = Math.hypot(dx, dz) || 1;
    out.push({ place: places[0], shot: { dx: dx / d, dz: dz / d, v: 2.5, a: 0, b: 0 } });
  }
  return out;
}
// one-cushion kicks: aim at the mirror image of the target in each rail
export function kickAims(T, c, b) {
  const R = T.R, out = [];
  for (const [ax, val] of [['x', T.hx - R], ['x', -T.hx + R], ['z', T.hz - R], ['z', -T.hz + R]]) {
    const mx = ax === 'x' ? 2 * val - b.x : b.x, mz = ax === 'z' ? 2 * val - b.z : b.z;
    let dx = mx - c.x, dz = mz - c.z; const d = Math.hypot(dx, dz); if (d < 1e-6) continue;
    out.push({ dx: dx / d, dz: dz / d });
  }
  return out;
}

// the search, a few candidates per call of next(): returns { place, shot }
export function* think(m, level = 1, seed = 1) {
  const L = LEVELS[level] || LEVELS[1], r = rng(seed * 7919 + m.shotN * 31 + 5);
  const cands = candidates(m, L, r);
  const scored = [];
  let k = 0;
  for (const c of cands) {
    const move = c.place ? { place: c.place, shot: c.shot } : { shot: c.shot };
    let v;
    try { v = value(m, playShot(m, move, 9000), L); } catch { v = -1e6; }
    scored.push({ move, v: v + r() * 2 });
    if (++k % 6 === 0) yield k / cands.length;
  }
  scored.sort((a, b) => b.v - a.v);
  const pick = scored[Math.min(scored.length - 1, Math.floor(r() * L.top))] || scored[0];
  const shot = m.broke === false && m.mode !== 'bir' ? pick.move.shot : jitter(pick.move.shot, L, r);
  return { ...pick.move, shot, eval: pick.v };
}
export function cpuMove(m, level = 1, seed = 1) {
  const g = think(m, level, seed); let s;
  do s = g.next(); while (!s.done);
  return s.value;
}
export { onTable };
