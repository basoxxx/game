// Biliardo Baso — the aim guide (pure geometry, no physics run): where the cue ball first touches a ball or
// a cushion along the aim, the ghost ball there, the object ball's direction and the cue ball's tangent line.
export function aimGuide(T, balls, cue, dx, dz, maxLen = 3) {
  const R = T.R;
  let best = maxLen, hit = null;
  for (const b of balls) {
    if (!b.on || b.id === cue.id) continue;
    const ox = cue.x - b.x, oz = cue.z - b.z;
    const bq = ox * dx + oz * dz, c = ox * ox + oz * oz - 4 * R * R;
    if (bq >= 0) continue;
    const disc = bq * bq - c; if (disc < 0) continue;
    const t = -bq - Math.sqrt(disc); if (t >= 0 && t < best) { best = t; hit = b; }
  }
  let rail = null;
  for (const q of T.segs) {
    const vn = dx * q.nx + dz * q.nz; if (vn >= 0) continue;
    const d0 = (cue.x - q.ax) * q.nx + (cue.z - q.az) * q.nz; if (d0 < R) continue;
    const t = (d0 - R) / -vn; if (t >= best) continue;
    const u = (cue.x + dx * t - q.ax) * q.tx + (cue.z + dz * t - q.az) * q.tz; if (u < 0 || u > q.len) continue;
    best = t; hit = null; rail = q;
  }
  const gx = cue.x + dx * best, gz = cue.z + dz * best;
  const out = { from: [cue.x, cue.z], to: [gx, gz], ghost: null, obj: null, cue: null, bounce: null, ball: hit?.id ?? null, dist: best };
  if (hit) {
    out.ghost = [gx, gz];
    let nx = hit.x - gx, nz = hit.z - gz; const d = Math.sqrt(nx * nx + nz * nz) || 1; nx /= d; nz /= d;
    const cut = dx * nx + dz * nz;
    const lo = 0.08 + 0.42 * cut;
    out.obj = [[hit.x, hit.z], [hit.x + nx * lo, hit.z + nz * lo]];
    let tx = dx - cut * nx, tz = dz - cut * nz; const tl = Math.sqrt(tx * tx + tz * tz);
    if (tl > 1e-3) { tx /= tl; tz /= tl; const lc = 0.06 + 0.3 * (1 - cut); out.cue = [[gx, gz], [gx + tx * lc, gz + tz * lc]]; }
  } else if (rail) {
    // one bounce, mirror reflection (the real one also depends on speed and spin)
    const vn = dx * rail.nx + dz * rail.nz, rx = dx - 2 * vn * rail.nx, rz = dz - 2 * vn * rail.nz;
    const sub = aimGuide(T, balls, { id: cue.id, x: gx, z: gz }, rx, rz, 0.45);
    out.bounce = [[gx, gz], sub.to];
    if (sub.ghost) out.ghost = sub.ghost;
  }
  return out;
}
