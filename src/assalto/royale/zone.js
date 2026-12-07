// Assalto Baso — Ultimo in Piedi (battle royale): the shrinking zone. Pure JS, deterministic (S.rng), no DOM.
// The zone is a circle that shrinks in phases: during a phase's wait the next circle is announced (map, minimap),
// then the circle slides and shrinks to it. Outside it a player loses health every half second, more each phase,
// armour does not help. The last circle has radius 0: every match ends.
//   S.br.zone = { ph, st: 'idle'|'wait'|'shrink'|'end', t, x, z, r, ax, az, ar, nx, nz, nr, dps }
// Times are in zone seconds: the mode scales them by S.br.k (tests and the accelerated match run faster).

export const ZONE_PHASES = [
  { wait: 70, shrink: 60, r: 300, dps: 1 },
  { wait: 55, shrink: 45, r: 175, dps: 2 },
  { wait: 45, shrink: 40, r: 100, dps: 4 },
  { wait: 35, shrink: 30, r: 55, dps: 7 },
  { wait: 25, shrink: 25, r: 26, dps: 11 },
  { wait: 15, shrink: 20, r: 9, dps: 16 },
  { wait: 10, shrink: 15, r: 0, dps: 25 },
];
// the damage tick: every DMG_EVERY sim ticks, dps * DMG_EVERY / 60 (times the zone speed)
export const DMG_EVERY = 30;

export function zoneInit(S, x, z, r) {
  return { ph: -1, st: 'idle', t: 0, x, z, r, ax: x, az: z, ar: r, nx: x, nz: z, nr: r, dps: 0 };
}
// a centre for the next circle: inside the current one so that the new circle fits, on dry land
function pickCentre(S, Z, nr) {
  const W = S.world, M = S.map, room = Math.max(0, Z.r - nr) * 0.92;
  let best = null, bs = -1e9;
  for (let k = 0; k < 24; k++) {
    const a = S.rng() * Math.PI * 2, d = Math.sqrt(S.rng()) * room;
    const x = Z.x + Math.cos(a) * d, z = Z.z + Math.sin(a) * d;
    if (x < 30 || z < 30 || x > M.W - 30 || z > M.D - 30) continue;
    const g = W.ground(x, z);
    // prefer land well above the sea, then circles that keep more land inside
    let sc = g > 0.8 ? 10 : g > 0 ? 0 : -20;
    if (nr > 30) for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (W.ground(x + ox * nr * 0.7, z + oz * nr * 0.7) > 0.3) sc += 2;
    sc += S.rng();
    if (sc > bs) { bs = sc; best = [x, z]; }
  }
  return best || [Z.x, Z.z];
}
function announce(S, Z) {
  const P = ZONE_PHASES[Z.ph];
  Z.ax = Z.x; Z.az = Z.z; Z.ar = Z.r;
  const [nx, nz] = P.r > 0 ? pickCentre(S, Z, P.r) : [Z.x, Z.z];
  Z.nx = nx; Z.nz = nz; Z.nr = P.r; Z.st = 'wait'; Z.t = P.wait; Z.dps = P.dps;
  S.ev.push({ k: 'br', t: 'zone', ph: Z.ph, x: Math.round(nx), z: Math.round(nz), r: P.r });
}
export function zoneStart(S, Z) { Z.ph = 0; announce(S, Z); }
// dt in zone seconds
export function zoneTick(S, Z, dt) {
  if (Z.st === 'idle' || Z.st === 'end') return;
  Z.t -= dt;
  if (Z.st === 'wait') {
    if (Z.t <= 0) { Z.st = 'shrink'; Z.t += ZONE_PHASES[Z.ph].shrink; S.ev.push({ k: 'br', t: 'shrink', ph: Z.ph }); }
    return;
  }
  const P = ZONE_PHASES[Z.ph], f = Math.min(1, Math.max(0, 1 - Z.t / P.shrink));
  Z.x = Z.ax + (Z.nx - Z.ax) * f; Z.z = Z.az + (Z.nz - Z.az) * f; Z.r = Z.ar + (Z.nr - Z.ar) * f;
  if (Z.t <= 0) {
    Z.x = Z.nx; Z.z = Z.nz; Z.r = Z.nr;
    if (Z.ph + 1 < ZONE_PHASES.length) { Z.ph++; announce(S, Z); }
    else { Z.st = 'end'; Z.t = 0; Z.dps = ZONE_PHASES[Z.ph].dps; }
  }
}
export const outside = (Z, x, z) => Z.st !== 'idle' && Math.hypot(x - Z.x, z - Z.z) > Z.r;
// total zone time from the first announcement to the closed circle (zone seconds)
export const ZONE_TOTAL = ZONE_PHASES.reduce((s, P) => s + P.wait + P.shrink, 0);
