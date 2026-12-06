// Botti — the CPU player (battle seats, the adventure autopilot used by tests and the cover). Pure: reads the sim,
// writes an input record. Every decision is checked against a danger map (when each cell will burn, chains
// included): a bomb is only dropped when a safe cell can be reached before it goes off.
import { W, H, FLAME_T, CHAIN_T, speedOf, DIFFS } from './meta.js';

const idx = (x, y) => y * W + x;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const INF = 1e9;
const near = (v) => Math.round(v - 0.5);

// blast cells of a bomb at (x, y) with range r: [cells], stops at walls and crates (crate cell included)
export function blastCells(S, x, y, r, out = []) {
  out.length = 0; out.push(idx(x, y));
  for (const [dx, dy] of DIRS) for (let s = 1; s <= r; s++) {
    const cx = x + dx * s, cy = y + dy * s; if (cx < 0 || cy < 0 || cx >= W || cy >= H) break;
    const c = S.cells[idx(cx, cy)]; if (c === 1) break;
    out.push(idx(cx, cy)); if (c !== 0) break;
    if (S.bombAt(cx, cy)) break;
  }
  return out;
}
// start[c] = seconds until cell c burns (0 = burning now, INF = safe), end[c] = when it stops burning
export function dangerMap(S, self = -1, extra = null) {
  const start = new Float32Array(W * H).fill(INF), end = new Float32Array(W * H).fill(-1);
  for (let i = 0; i < W * H; i++) if (S.fire[i] > 0) { start[i] = 0; end[i] = S.fire[i]; }
  const list = S.bombs.map((b) => ({ x: b.cx, y: b.cy, r: b.range, t: b.remote ? (b.owner === self ? 1.6 : 0.45) : Math.max(0, b.fuse) }));
  if (extra) list.push(extra);
  const cells = list.map((b) => blastCells(S, b.x, b.y, b.r, []));
  // chains: a bomb inside another blast goes off right after it
  for (let it = 0; it < list.length; it++) {
    let ch = false;
    list.forEach((b, k) => { for (const c of cells[k]) list.forEach((o, j) => { if (j !== k && idx(o.x, o.y) === c && o.t > b.t + CHAIN_T) { o.t = b.t + CHAIN_T; ch = true; } }); });
    if (!ch) break;
  }
  list.forEach((b, k) => { for (const c of cells[k]) { if (b.t < start[c]) start[c] = b.t; if (b.t + FLAME_T > end[c]) end[c] = b.t + FLAME_T; } });
  // the shrinking arena: the next blocks to fall are deadly from the moment they land, for good
  if (!S.adv && S.sdOrder && S.time > S.o.roundTime - 8) {
    const t0 = Math.max(0, S.o.roundTime - S.time) - Math.max(0, S.sdT);
    for (let k = 0; k < 60 && S.sdi + k < S.sdOrder.length; k++) { const c = S.sdOrder[S.sdi + k], t = Math.max(0, t0 + k * 0.26); if (t < start[c]) start[c] = t; end[c] = INF; }
  }
  return { start, end };
}
// cells next to enemies (adventure): never walk there, flee when standing there
function enemyBan(S) {
  const ban = new Uint8Array(W * H);
  if (!S.adv) return ban;
  const mark = (x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < H) { const i = idx(x, y); if (ban[i] < v) ban[i] = v; } };
  for (const e of S.enemies) {
    if (!e.alive) continue;
    const pts = [[near(e.x), near(e.y)], [e.tx ?? near(e.x), e.ty ?? near(e.y)]];
    const R = e.boss ? 2 : e.chase ? 2 : 1;
    for (const [x, y] of pts) for (let oy = -R; oy <= R; oy++) for (let ox = -R; ox <= R; ox++) {
      const m = Math.abs(ox) + Math.abs(oy); if (m > R) continue;
      // 2 = never step there (contact), 1 = do not stop there
      mark(x + ox, y + oy, m === 0 || (e.boss && m <= 1) ? 2 : 1);
    }
    if (e.boss) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) mark(near(e.x) + ox, near(e.y) + oy, 2);
    if (e.dashing) for (let s = 1; s <= 4; s++) mark(near(e.x) + e.dx * s, near(e.y) + e.dy * s, 2);
  }
  return ban;
}
// time-aware BFS from the player's cell: dist, arrival time and parent of every reachable cell
function search(S, p, D, ban, care, maxD = 40, from = -1) {
  const st = speedOf(p.speed), stepT = 1 / st;
  const s0 = from >= 0 ? from : idx(near(p.x), near(p.y));
  const prev = new Int16Array(W * H).fill(-1), time = new Float32Array(W * H).fill(INF), order = [s0];
  prev[s0] = s0; time[s0] = 0;
  for (let h = 0; h < order.length; h++) {
    const i = order[h], x = i % W, y = (i / W) | 0, t = time[i] + stepT;
    if (time[i] > maxD * stepT) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy, j = idx(nx, ny);
      if (prev[j] >= 0 || !S.walkable(nx, ny) || ban[j] >= 2) continue;
      // deadly if the cell burns while we cross it
      if (D.start[j] - care <= t + stepT * 0.6 && t - stepT * 0.6 <= D.end[j] + care) continue;
      prev[j] = i; time[j] = t; order.push(j);
    }
  }
  return { prev, time, order, s0 };
}
function pathTo(R, goal) { const out = []; let c = goal; while (c !== R.s0 && c >= 0) { out.push(c); c = R.prev[c]; } return out.reverse(); }
const safeCell = (D, ban, c) => D.start[c] >= INF && !ban[c];

// value of a bomb dropped at (x, y): crates it opens, rivals / enemies it threatens
function bombValue(S, p, x, y, D, diff) {
  if (p.used >= p.bombs) return 0;
  let v = 0;
  const L = blastCells(S, x, y, p.range, []);
  for (const c of L) {
    const cell = S.cells[c];
    if (cell === 2 && D.start[c] >= INF) v += S.adv ? 1 : 1;
    if (S.adv && S.door && S.door.shown && c === idx(S.door.x, S.door.y)) v -= 0.5;
  }
  if (!S.adv) for (const o of S.players) { if (o === p || !o.alive) continue; const oc = idx(near(o.x), near(o.y)); if (L.includes(oc)) v += 2.5 * diff.aggro + 0.5; }
  else for (const e of S.enemies) { if (!e.alive) continue; const ec = idx(near(e.x), near(e.y)), et = idx(e.tx ?? near(e.x), e.ty ?? near(e.y)); if (L.includes(ec) || L.includes(et)) v += e.boss ? 4 : 3; else { for (const [dx, dy] of DIRS) if (L.includes(idx(near(e.x) + dx, near(e.y) + dy))) { v += e.boss ? 2.5 : 0.8; break; } } }
  return v;
}

const cache = { n: -1, D: null, ban: null };
export function botThink(S, i, out) {
  const p = S.players[i];
  out.mx = out.my = 0; out.bomb = false; out.act = false;
  if (!p || !p.alive || S.state !== 'play') return out;
  const diff = S.adv ? DIFFS.difficile : (DIFFS[p.diff] || S.diff);
  const st = p.ai || (p.ai = { t: 0, path: [], goal: -1, bombHeld: false, actHeld: false, plantAt: -1, stuck: 0, lx: p.x, ly: p.y, wait: 0 });
  if (cache.n !== S.tickN || cache.S !== S) { cache.n = S.tickN; cache.S = S; cache.D = dangerMap(S, -1); cache.ban = enemyBan(S); }
  const D = p.remote ? dangerMap(S, i) : cache.D, ban = cache.ban;
  const cx = near(p.x), cy = near(p.y), cur = idx(cx, cy);
  st.t -= 1 / 60;
  // drop the bomb decided last plan (one tick press)
  if (st.bombHeld) { st.bombHeld = false; }
  else if (st.plantAt === cur) { st.plantAt = -1; out.bomb = true; st.bombHeld = true; }
  // the next step must still be fine; standing in danger replans now
  const nxt = st.path[0];
  const inDanger = !safeCell(D, ban, cur);
  if (nxt != null) {
    const nx = nxt % W, ny = (nxt / W) | 0;
    if (!S.walkable(nx, ny) || S.fire[nxt] > 0 || ban[nxt] >= 2 || (D.start[nxt] < 0.35 && D.end[nxt] > 0)) { st.path = []; st.t = 0; }
  }
  if (inDanger && !st.path.length) st.t = 0;
  // stuck detection (pushing into something for a while)
  if (Math.hypot(p.x - st.lx, p.y - st.ly) < 0.002 && st.path.length) { if (++st.stuck > 20) { st.path = []; st.t = 0; st.stuck = 0; } } else st.stuck = 0;
  st.lx = p.x; st.ly = p.y;
  if (st.t <= 0) { st.t = diff.think * (0.8 + S.ar() * 0.4); plan(S, p, st, D, ban, diff, cur); }
  // follow the path
  while (st.path.length) {
    const n = st.path[0], nx = n % W, ny = (n / W) | 0;
    const dx = nx + 0.5 - p.x, dy = ny + 0.5 - p.y;
    if (Math.abs(dx) + Math.abs(dy) < 0.1) { st.path.shift(); continue; }
    if (nx !== cx) out.mx = Math.sign(nx - cx); else if (ny !== cy) out.my = Math.sign(ny - cy);
    else { if (Math.abs(dx) > 0.05) out.mx = Math.sign(dx); else out.my = Math.sign(dy); }
    break;
  }
  // remote: blow our bombs when we are out of their way
  if (p.remote) {
    if (st.actHeld) st.actHeld = false;
    else {
      const mine = S.bombs.filter((b) => b.owner === i && b.remote);
      if (mine.length && mine[0].age > 0.5) {
        const L = []; for (const b of S.bombs) if (b.owner === i) L.push(...blastCells(S, b.cx, b.cy, b.range, []));
        const ahead = idx(near(p.x + out.mx * 0.2), near(p.y + out.my * 0.2));
        const meIn = L.includes(cur) || L.includes(ahead) || st.path.some((c) => L.includes(c)) || L.includes(st.plantAt);
        const hits = !S.adv ? S.players.some((o) => o !== p && o.alive && L.includes(idx(near(o.x), near(o.y)))) : S.enemies.some((e) => e.alive && L.includes(idx(near(e.x), near(e.y))));
        if (!meIn && (hits || mine[0].age > 1.6)) { out.act = true; st.actHeld = true; }
      }
    }
  }
  return out;
}

function plan(S, p, st, D, ban, diff, cur) {
  const care = diff.care;
  const R = search(S, p, D, ban, care * 0.5);
  const keep = st.path.length ? st.goal : -1;
  st.path = []; st.goal = -1;
  if ((S.tickN % 180) === 0 || st.seed == null) st.seed = (S.ar() * 1e9) | 0;
  const scores = st.scores || (st.scores = new Float32Array(W * H)); scores.fill(0);
  // 1. in danger: the closest safe cell
  if (!safeCell(D, ban, cur)) {
    let best = -1, bt = INF;
    if (D.start[cur] >= INF && S.adv) {
      // only an enemy close by: block it with a bomb if we can get away, else run where they are not
      if (p.used < p.bombs) { const esc = escapeAfterBomb(S, p, cur, ban, care); if (esc) { st.plantAt = cur; st.path = esc; st.goal = esc[esc.length - 1]; return; } }
      let bs = -INF;
      for (const c of R.order) {
        if (D.start[c] < INF || ban[c] >= 2) continue;
        let m = 9; for (const e of S.enemies) if (e.alive) m = Math.min(m, Math.abs(near(e.x) - (c % W)) + Math.abs(near(e.y) - ((c / W) | 0)));
        const sc = Math.min(m, 6) * 1.2 - R.time[c] * 1.5 + (ban[c] ? 0 : 2);
        if (sc > bs) { bs = sc; best = c; }
      }
      if (best >= 0 && best !== cur) { st.path = pathTo(R, best); st.goal = best; }
      return;
    }
    for (const c of R.order) if (safeCell(D, ban, c) && R.time[c] < bt) { bt = R.time[c]; best = c; }
    if (best < 0) { // nowhere fully safe: the reachable cell that burns latest
      let lt = -1; for (const c of R.order) { const v = D.start[c] - R.time[c]; if (v > lt) { lt = v; best = c; } }
    }
    if (best >= 0 && best !== cur) { st.path = pathTo(R, best); st.goal = best; }
    return;
  }
  // 2. the best spot: power-ups, a bomb spot (crates, rivals, enemies), the open door, rivals to hunt
  const items = S.items, door = S.adv && S.doorOpen && S.door ? idx(S.door.x, S.door.y) : -1;
  const rivals = S.adv ? [] : S.players.filter((o) => o !== p && o.alive).map((o) => idx(near(o.x), near(o.y)));
  let best = -1, bs = 0.05, bestBomb = 0;
  const late = !S.adv && S.sdOrder && S.time > S.o.roundTime - 18;
  for (const c of R.order) {
    if (!safeCell(D, ban, c)) continue;
    const d = R.time[c] * speedOf(p.speed);
    if (d > 16) continue;
    let v = 0;
    if (items[c]) v += (S.adv ? 4 : 5) * diff.items;
    if (c === door) v += 60;
    let bv = bombValue(S, p, c % W, (c / W) | 0, D, diff);
    if (bv > 0 && !escapeAfterBomb(S, p, c, ban, care)) bv = 0;
    v += bv;
    if (rivals.length && diff.aggro > 0) { let m = 99; for (const r of rivals) m = Math.min(m, Math.abs((r % W) - (c % W)) + Math.abs(((r / W) | 0) - ((c / W) | 0))); v += (diff.aggro * 0.6) / (1 + m); }
    if (S.adv && !S.doorOpen && !bv && S.enemies.some((e) => e.alive)) { // drift towards enemies (bosses especially)
      let m = 99; for (const e of S.enemies) if (e.alive) m = Math.min(m, Math.abs(near(e.x) - (c % W)) + Math.abs(near(e.y) - ((c / W) | 0)));
      v += 0.5 / (1 + m);
    }
    if (late) { const k = S.sdOrder.indexOf(c); v += 2.5 * (k < 0 ? 1 : k / S.sdOrder.length); }
    if (diff.wander) v += (((Math.imul(c + 7, 2654435761) ^ st.seed) >>> 0) % 1000) / 1000 * diff.wander;
    const sc = v / (1 + d * 0.22);
    scores[c] = sc;
    if (sc > bs) { bs = sc; best = c; bestBomb = bv; }
  }
  if (best < 0) return;
  // keep going to the previous goal unless the new one is clearly better (no dithering)
  if (keep >= 0 && keep !== best && keep !== cur && R.prev[keep] >= 0 && scores[keep] > bs * 0.7) { st.path = pathTo(R, keep); st.goal = keep; return; }
  if (best === cur) {
    if (bestBomb > 0 && p.used < p.bombs) {
      const esc = escapeAfterBomb(S, p, cur, ban, care);
      if (esc) { st.plantAt = cur; st.path = esc; st.goal = esc[esc.length - 1]; return; }
    }
    // nothing to do here (or no way out after a bomb): the next best spot
    let b2 = -1, s2 = 0.05; for (const c of R.order) if (c !== cur && scores[c] > s2) { s2 = scores[c]; b2 = c; }
    if (b2 >= 0) { st.path = pathTo(R, b2); st.goal = b2; }
    return;
  }
  st.path = pathTo(R, best); st.goal = best;
}
// a route to a safe cell if we drop a bomb here now (null = would be a suicide)
export function escapeAfterBomb(S, p, cur, ban, care = 0.3) {
  const x = cur % W, y = (cur / W) | 0;
  const D2 = dangerMap(S, p.remote ? p.i : -1, { x, y, r: p.range, t: p.remote ? 1.6 : S.fuse });
  const R = search(S, p, D2, ban, care, 40, cur);
  let best = -1, bt = INF;
  for (const c of R.order) if (c !== cur && safeCell(D2, ban, c) && R.time[c] < bt) { bt = R.time[c]; best = c; }
  if (best < 0 || bt > (p.remote ? 1.6 : S.fuse) - care) return null;
  return pathTo(R, best);
}
