// Cingoli — tank AI. One routine drives every non-human tank: the six campaign archetypes (S torretta,
// P pattuglia, C cecchino, M posamine, V scheggia, R razzo) and the duellante D used for CPU seats and the
// test bot. It writes the same input record a human would: { mx, my, ax, ay, fire, mine }.
// Deterministic: only reads the sim and draws from sim.rand. The heavy work (target choice, ricochet
// search, path field) runs every ~0.2 s; dodging runs every few ticks.
import { W, H, TICK, angDiff } from './meta.js';

const TAU = Math.PI * 2;
const idx = (x, y) => y * W + x;
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const dist = new Int16Array(W * H), queue = new Int16Array(W * H);

// BFS distance field from a goal cell. Walls always block, crates only when !allowCrate, armed mines block nearby cells.
function field(sim, gx, gy, allowCrate, mines) {
  dist.fill(-1);
  const blocked = (x, y) => {
    const c = sim.cells[idx(x, y)];
    if (c === 1 || (c === 2 && !allowCrate)) return true;
    for (const m of mines) if ((m.x - x - 0.5) ** 2 + (m.y - y - 0.5) ** 2 < 1.3) return true;
    return false;
  };
  let h = 0, tl = 0; queue[tl++] = idx(gx, gy); dist[idx(gx, gy)] = 0;
  while (h < tl) {
    const c = queue[h++], cx = c % W, cy = (c / W) | 0, d = dist[c];
    for (let k = 0; k < 8; k++) {
      const nx = cx + NB[k][0], ny = cy + NB[k][1];
      if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1 || dist[idx(nx, ny)] >= 0 || blocked(nx, ny)) continue;
      if (k >= 4 && (sim.cells[idx(cx + NB[k][0], cy)] !== 0 || sim.cells[idx(cx, cy + NB[k][1])] !== 0)) continue;
      dist[idx(nx, ny)] = d + 1; queue[tl++] = idx(nx, ny);
    }
  }
}
// next step toward the field's goal from (x,y): returns [px,py] or null
function nextStep(sim, x, y) {
  const cx = Math.floor(x), cy = Math.floor(y), here = dist[idx(cx, cy)];
  if (here === 0) return null;
  let best = null, bd = here < 0 ? 1e9 : here;
  for (let k = 0; k < 8; k++) {
    const nx = cx + NB[k][0], ny = cy + NB[k][1];
    if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
    const d = dist[idx(nx, ny)]; if (d < 0 || d >= bd) continue;
    if (k >= 4 && (sim.cells[idx(cx + NB[k][0], cy)] !== 0 || sim.cells[idx(cx, cy + NB[k][1])] !== 0)) continue;
    bd = d; best = [nx + 0.5, ny + 0.5];
  }
  return best;
}
// a tank-wide straight corridor between two points
function clearPath(sim, x1, y1, x2, y2, r = 0.38) {
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1, px = (-dy / d) * r, py = (dx / d) * r;
  return sim.los(x1, y1, x2, y2) && sim.los(x1 + px, y1 + py, x2 + px, y2 + py) && sim.los(x1 - px, y1 - py, x2 - px, y2 - py);
}
const bounceOf = (sim, t) => (t.pi >= 0 && !t.bot ? 1 : t.P.bounce) + (t.rimb > 0 ? 2 : 0) + (sim.twist?.bounce || 0);
const foe = (t, o) => o.alive && o.team !== t.team;

// pick a random reachable cell between dmin and dmax steps from the tank
function wander(sim, t, dmin, dmax) {
  field(sim, Math.floor(t.x), Math.floor(t.y), false, sim.mines);
  const cand = [];
  for (let i = 0; i < W * H; i++) { const d = dist[i]; if (d >= dmin && d <= dmax) cand.push(i); }
  if (!cand.length) return null;
  const c = cand[Math.floor(sim.rand() * cand.length)];
  return { x: (c % W) + 0.5, y: ((c / W) | 0) + 0.5 };
}

export function aiThink(sim, t, rec) {
  const P = t.P, ai = t.ai, dt = TICK;
  rec.mx = rec.my = rec.ax = rec.ay = rec.tr = 0; rec.fire = false; rec.mine = false;
  if (ai.thinkT === undefined) { ai.thinkT = (t.id % 7) * 0.03; ai.shotT = 0; ai.tele = 0; ai.scan = t.t; ai.errOff = 0; ai.stuckT = 0; ai.px = t.x; ai.py = t.y; ai.mineT = 1 + sim.rand() * 3; ai.side = sim.rand() < 0.5 ? 1 : -1; ai.sideT = 1; ai.pause = 0; ai.dodgeT = 0; ai.shotA = null; }
  ai.thinkT -= dt;
  if (ai.thinkT <= 0) { ai.thinkT = 0.2; think(sim, t, ai, P); }
  // ---- dodge incoming shells (every 3 ticks)
  if ((P.dodge > 0 || sim.shells.length) && sim.tick % 3 === t.id % 3) {
    let best = null, bt = 0.7;
    for (const s of sim.shells) {
      if (s.dead || (s.team === t.team && (s.nb === 0 || s.owner !== t.id))) continue;
      const v2 = s.vx * s.vx + s.vy * s.vy, rx = t.x - s.x, ry = t.y - s.y, tca = (rx * s.vx + ry * s.vy) / v2;
      if (tca <= 0 || tca > bt) continue;
      const mx = rx - s.vx * tca, my = ry - s.vy * tca, d = Math.hypot(mx, my);
      if (d > 0.85 || (s.owner !== t.id && ((s.id * 2654435761) >>> 0) / 4294967296 > P.dodge)) continue;
      const sp = Math.sqrt(v2); let px = -s.vy / sp, py = s.vx / sp;
      if (mx * px + my * py < 0) { px = -px; py = -py; }
      // do not dodge into a wall
      if (sim.solid(t.x + px * 0.9, t.y + py * 0.9)) { px = -px; py = -py; }
      best = [px, py]; bt = tca;
    }
    if (best) { ai.dodge = best; ai.dodgeT = 0.28; }
  }
  if (ai.dodgeT > 0) { ai.dodgeT -= dt; rec.mx = ai.dodge[0]; rec.my = ai.dodge[1]; }
  else if (ai.mv && P.speed > 0 && ai.pause <= 0) { rec.mx = ai.mv[0]; rec.my = ai.mv[1]; }
  if (ai.pause > 0) ai.pause -= dt;
  // never drive onto a mine (ours included)
  if (rec.mx || rec.my) for (const m of sim.mines) {
    const dx = m.x - t.x, dy = m.y - t.y, d = Math.hypot(dx, dy);
    if (d < 1.15 && d > 0.2 && (dx * rec.mx + dy * rec.my) / d > 0.2 && (m.age > 0.5)) { rec.mx = rec.my = 0; break; }
  }
  // ---- aim and fire
  if (ai.shotA != null) {
    const aim = ai.shotA + ai.errOff;
    rec.ax = Math.cos(aim); rec.ay = Math.sin(aim);
    ai.shotT += dt;
    const aligned = Math.abs(angDiff(t.t, aim)) < 0.055;
    ai.tele = aligned ? ai.tele + dt : Math.max(0, ai.tele - dt * 2);
    if (aligned && ai.shotT >= P.react && (!P.tele || ai.tele >= P.tele) && t.cd <= 0 && sim.state === 'play') {
      // last safety check on the real turret angle: never fire into yourself or a team mate
      let safe = true;
      for (const off of t.tri > 0 ? [0, -0.2, 0.2] : [0]) { const r = sim.trace(t, t.x, t.y, t.t + off, bounceOf(sim, t), 36, 0.9); if (r.kind === 'self' || (r.kind === 'tank' && r.t.team === t.team)) { safe = false; break; } }
      if (safe) { rec.fire = true; ai.tele = 0; ai.shotT = P.react * 0.4; ai.errOff = (sim.rand() - 0.5) * 2 * P.err; }
    }
  } else {
    ai.tele = 0; ai.shotT = 0;
    if (P.speed === 0 || !ai.mv) { ai.scan += dt * 0.9 * (ai.side || 1); rec.ax = Math.cos(ai.scan); rec.ay = Math.sin(ai.scan); }
    else { rec.ax = ai.mv[0]; rec.ay = ai.mv[1]; }
  }
  // ---- mines
  if (P.mine > 0) {
    ai.mineT -= dt;
    if (ai.mineT <= 0 && t.mineCd <= 0 && (t.pi >= 0 || t.mines > 0)) { rec.mine = true; ai.mineT = P.mine * (0.7 + sim.rand() * 0.6); }
  }
  // stuck detection
  ai.stuckT += dt;
  if (ai.stuckT > 1.2) { if (ai.mv && Math.hypot(t.x - ai.px, t.y - ai.py) < 0.25 && P.speed > 0) { ai.goal = null; ai.thinkT = 0; ai.stuck = true; } ai.px = t.x; ai.py = t.y; ai.stuckT = 0; }
}

function think(sim, t, ai, P) {
  let tg = null, bd = 1e9;
  for (const o of sim.tanks) { if (!foe(t, o)) continue; const d = Math.hypot(o.x - t.x, o.y - t.y); if (d < bd) { bd = d; tg = o; } }
  if (!tg) { ai.shotA = null; ai.mv = null; return; }
  ai.tg = tg.id; ai.dist = bd;
  const los = sim.los(t.x, t.y, tg.x, tg.y);
  ai.los = los;
  const B = bounceOf(sim, t), speedS = P.shell * (sim.twist?.shellMul || 1);
  // ---- shot selection
  let a = null, breach = false;
  const ok = (r) => r.kind === 'tank' && r.t.team !== t.team;
  if (los) {
    // lead a moving target
    const tv = Math.hypot(tg.vx, tg.vy);
    if (tv > 0.5 && P.dodge >= 0.1) {
      const lt = (bd / speedS) * 0.75;
      const la = Math.atan2(tg.y + tg.vy * lt - t.y, tg.x + tg.vx * lt - t.x);
      if (ok(sim.trace(t, t.x, t.y, la, B, 30))) a = la;
    }
    if (a == null) { const da = Math.atan2(tg.y - t.y, tg.x - t.x); if (ok(sim.trace(t, t.x, t.y, da, B, 30))) a = da; }
  }
  if (a == null && B > 0 && (P.tele || t.bot || P.speed === 0 || ai.stuck)) {
    // ricochet search: the shortest bank shot that reaches an enemy and never touches us
    ai.bankT = (ai.bankT || 0) - 0.2;
    if (ai.bankT <= 0) {
      ai.bankT = P.tele ? 0.2 : 0.6;
      let bl = 1e9, ba = null; const ang0 = sim.rand() * 0.04;
      for (let i = 0; i < 120; i++) {
        const ang = ang0 + (i / 120) * TAU, r = sim.trace(t, t.x, t.y, ang, B, 30);
        if (ok(r) && r.nb > 0 && r.len < bl) { bl = r.len; ba = ang; }
      }
      ai.bank = ba;
    } else if (ai.bank != null && !ok(sim.trace(t, t.x, t.y, ai.bank, B, 30))) ai.bank = null;
    if (ai.bank != null) a = ai.bank;
  }
  // crate in the way of a hunter: shoot it away
  if (a == null && (P.speed > 2 || t.bot) && ai.breachCrate) {
    const bc = ai.breachCrate, ba = Math.atan2(bc[1] - t.y, bc[0] - t.x), r = sim.trace(t, t.x, t.y, ba, 0, 3);
    if (r.kind === 'crate') { a = ba; breach = true; }
  }
  if (a != null) {
    if (ai.shotA == null || Math.abs(angDiff(ai.shotA, a)) > 0.5) { ai.shotT = 0; ai.errOff = (sim.rand() - 0.5) * 2 * P.err; }
    ai.shotA = a;
  } else ai.shotA = null;
  ai.breach = breach;
  // ---- movement
  ai.mv = null;
  if (P.speed <= 0) return;
  const key = t.arche;
  if (ai.stuck) { ai.stuck = false; ai.goal = null; }
  const mines = sim.mines;
  const toward = (gx, gy) => {
    ai.breachCrate = null;
    if (clearPath(sim, t.x, t.y, gx, gy) && !mines.some((m) => distSeg(m, t.x, t.y, gx, gy) < 0.9)) { const d = Math.hypot(gx - t.x, gy - t.y) || 1; ai.mv = d < 0.15 ? null : [(gx - t.x) / d, (gy - t.y) / d]; return true; }
    field(sim, Math.floor(gx), Math.floor(gy), false, mines);
    let step = dist[idx(Math.floor(t.x), Math.floor(t.y))] >= 0 ? nextStep(sim, t.x, t.y) : null;
    if (!step && (P.speed > 2 || t.bot)) {
      field(sim, Math.floor(gx), Math.floor(gy), true, mines);
      step = nextStep(sim, t.x, t.y);
      if (step && sim.cellAt(step[0], step[1]) === 2) ai.breachCrate = step;
    }
    if (!step) return false;
    const d = Math.hypot(step[0] - t.x, step[1] - t.y) || 1; ai.mv = [(step[0] - t.x) / d, (step[1] - t.y) / d]; return true;
  };
  const goalReached = () => ai.goal && Math.hypot(ai.goal.x - t.x, ai.goal.y - t.y) < 0.55;
  if (key === 'P' || key === 'M' || key === 'C') {
    // patrol / wander: walk between random waypoints; a patrol stops to fight when it sees you close
    if (key === 'P' && los && bd < 6.5) { ai.pause = 0.25; ai.mv = null; return; }
    if (key === 'C' && (a != null || los)) return; // snipers hold still while they have a shot
    if (!ai.goal || goalReached()) { ai.goal = wander(sim, t, 3, key === 'M' ? 16 : key === 'C' ? 7 : 9); if (key !== 'M') ai.pause = 0.4 + sim.rand() * 0.8; }
    if (ai.goal) toward(ai.goal.x, ai.goal.y);
  } else if (key === 'V') {
    if (los && bd < 5.5) { ai.sideT -= 0.2; if (ai.sideT <= 0) { ai.side = -ai.side; ai.sideT = 0.8 + sim.rand() * 1.2; } const d = bd || 1, px = (-(tg.y - t.y) / d) * ai.side, py = ((tg.x - t.x) / d) * ai.side; if (!sim.solid(t.x + px * 0.8, t.y + py * 0.8)) ai.mv = [px, py]; else ai.side = -ai.side; }
    else toward(tg.x, tg.y);
  } else if (key === 'R') {
    if (los && bd < 9.5 && bd > 3.5) { ai.mv = null; } else if (los && bd <= 3.5) { const d = bd || 1; if (!sim.solid(t.x - ((tg.x - t.x) / d) * 0.8, t.y - ((tg.y - t.y) / d) * 0.8)) ai.mv = [-(tg.x - t.x) / d, -(tg.y - t.y) / d]; } else toward(tg.x, tg.y);
  } else { // D: duellante / test bot
    // grab a pickup that is close (or when nothing to shoot at), keep a fighting distance otherwise
    let pk = null, pd = 1e9;
    for (const p of sim.picks) { const d = Math.hypot(p.x - t.x, p.y - t.y); if (d < pd) { pd = d; pk = p; } }
    if (pk && (pd < 5.5 || !los) && (t.bot || P.pickups) && pd < 14) { if (toward(pk.x, pk.y)) return; }
    if (los && a != null) {
      ai.sideT -= 0.2;
      if (ai.sideT <= 0) { ai.side = -ai.side; ai.sideT = 0.6 + sim.rand() * 1.0; }
      const d = bd || 1, ux = (tg.x - t.x) / d, uy = (tg.y - t.y) / d;
      let mx = -uy * ai.side, my = ux * ai.side;
      if (bd > 8) { mx += ux * 0.9; my += uy * 0.9; } else if (bd < 3.2) { mx -= ux * 1.2; my -= uy * 1.2; }
      const l = Math.hypot(mx, my) || 1; mx /= l; my /= l;
      if (sim.solid(t.x + mx * 0.8, t.y + my * 0.8)) { ai.side = -ai.side; ai.mv = [ux * 0.6, uy * 0.6]; } else ai.mv = [mx, my];
    } else toward(tg.x, tg.y);
  }
}
function distSeg(m, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
  const k = Math.max(0, Math.min(1, ((m.x - x1) * dx + (m.y - y1) * dy) / l2));
  return Math.hypot(m.x - (x1 + dx * k), m.y - (y1 + dy * k));
}
