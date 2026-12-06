// Cingoli — rooms: 18 drawn layouts (walls, crates, symmetric), 40 campaign rooms (layout + roster +
// flips), 8 battle arenas and the daily room generator. Pure data, no DOM.
// Cell codes: 0 floor, 1 wall, 2 crate.
import { W, H, ARCH, PICK_IDS, rng, hashStr } from './meta.js';

// ---- layouts: ops are ['w'|'c', x, y, w, h]; sym mirrors them across the vertical (x) and/or horizontal (y) axis
const L = (name, sym, ops) => ({ name, sym, ops });
export const LAYOUTS = [
  L('Prato', 'xy', [['w', 5, 3, 2, 2], ['w', 9, 5, 1, 2], ['c', 8, 1, 1, 1], ['c', 3, 6, 1, 2]]),
  L('Pilastri', 'xy', [['w', 4, 3, 1, 1], ['w', 8, 3, 1, 1], ['w', 4, 6, 1, 1], ['w', 8, 6, 1, 1], ['c', 6, 4, 1, 2]]),
  L('Croce', 'xy', [['w', 11, 1, 1, 4], ['w', 1, 6, 3, 1], ['c', 8, 3, 2, 1], ['c', 5, 4, 1, 2]]),
  L('Corridoi', 'x', [['w', 5, 1, 1, 9], ['w', 9, 4, 1, 9], ['c', 7, 6, 1, 2]]),
  L('Fortino', 'xy', [['w', 8, 4, 3, 1], ['w', 8, 4, 1, 3], ['c', 11, 6, 1, 1], ['c', 4, 3, 2, 1]]),
  L('Cassoni', 'xy', [['c', 3, 2, 3, 1], ['c', 3, 4, 1, 3], ['c', 7, 3, 2, 2], ['c', 9, 6, 2, 1], ['w', 11, 1, 1, 2], ['w', 6, 6, 1, 1]]),
  L('Isole', 'xy', [['w', 4, 3, 3, 2], ['w', 9, 2, 2, 1], ['w', 11, 6, 2, 2], ['c', 8, 5, 1, 1]]),
  L('Zigzag', 'xy', [['w', 3, 2, 2, 1], ['w', 5, 3, 2, 1], ['w', 7, 4, 2, 1], ['w', 9, 5, 2, 1], ['c', 3, 5, 1, 2]]),
  L('Camere', 'xy', [['w', 11, 1, 2, 4], ['w', 5, 3, 1, 3], ['c', 8, 2, 1, 2], ['c', 2, 5, 1, 1]]),
  L('Anello', 'xy', [['w', 7, 3, 4, 1], ['w', 7, 3, 1, 3], ['c', 11, 6, 1, 1], ['c', 3, 3, 2, 1]]),
  L('Cecchini', 'xy', [['w', 2, 3, 7, 1], ['w', 11, 5, 1, 2], ['c', 5, 5, 1, 1], ['c', 9, 1, 1, 1]]),
  L('Diamante', 'xy', [['w', 9, 2, 3, 1], ['w', 7, 3, 2, 1], ['w', 5, 4, 2, 1], ['w', 3, 5, 2, 1], ['c', 11, 6, 1, 1]]),
  // Poligono II layouts (12-17)
  L('Spirale', 'xy', [['w', 3, 2, 7, 1], ['w', 3, 3, 1, 3], ['w', 6, 4, 4, 1], ['c', 9, 6, 1, 1]]),
  L('Bunker', 'xy', [['w', 10, 3, 2, 2], ['w', 4, 4, 1, 3], ['c', 7, 2, 2, 1], ['c', 7, 5, 1, 2]]),
  L('Scacchiera', 'xy', [['c', 3, 2, 1, 1], ['c', 5, 2, 1, 1], ['c', 7, 2, 1, 1], ['c', 9, 2, 1, 1], ['c', 4, 4, 1, 1], ['c', 6, 4, 1, 1], ['c', 8, 4, 1, 1], ['c', 10, 4, 1, 1], ['w', 11, 6, 1, 1], ['w', 5, 6, 1, 1]]),
  L('Ponti', 'xy', [['w', 1, 4, 5, 1], ['w', 8, 4, 4, 1], ['c', 6, 4, 2, 1], ['w', 3, 2, 1, 1], ['w', 9, 2, 1, 1]]),
  L('Colonne', 'xy', [['w', 3, 3, 1, 1], ['w', 6, 2, 1, 1], ['w', 9, 3, 1, 1], ['w', 4, 5, 1, 1], ['w', 7, 6, 1, 1], ['w', 10, 5, 1, 2], ['c', 5, 3, 1, 1], ['c', 8, 4, 1, 1]]),
  L('Scale', 'x', [['w', 3, 2, 1, 2], ['w', 5, 4, 1, 2], ['w', 7, 6, 1, 2], ['c', 9, 8, 1, 2], ['w', 3, 9, 2, 1], ['c', 10, 2, 2, 1]]),
];
// battle arenas (4 corners spawn): layout index + display name
export const ARENAS = [
  { id: 'cortile', name: 'Cortile', layout: 1 },
  { id: 'croce', name: 'Croce', layout: 2 },
  { id: 'cassoni', name: 'Cassoni', layout: 5 },
  { id: 'anello', name: 'Anello', layout: 9 },
  { id: 'fortino', name: 'Fortino', layout: 4 },
  { id: 'isole', name: 'Isole', layout: 6 },
  { id: 'scacchiera', name: 'Scacchiera', layout: 14 },
  { id: 'bunker', name: 'Bunker', layout: 13 },
];

const idx = (x, y) => y * W + x;
export function drawLayout(lay, flipX = false, flipY = false) {
  const cells = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x === 0 || y === 0 || x === W - 1 || y === H - 1) cells[idx(x, y)] = 1;
  const paint = (code, x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i > 0 && j > 0 && i < W - 1 && j < H - 1) cells[idx(i, j)] = code; };
  for (const [k, x, y, w, h] of lay.ops) {
    const code = k === 'w' ? 1 : 2;
    paint(code, x, y, w, h);
    if (lay.sym.includes('x')) paint(code, W - x - w, y, w, h);
    if (lay.sym.includes('y')) paint(code, x, H - y - h, w, h);
    if (lay.sym === 'xy') paint(code, W - x - w, H - y - h, w, h);
  }
  if (flipX || flipY) {
    const o = cells.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) cells[idx(x, y)] = o[idx(flipX ? W - 1 - x : x, flipY ? H - 1 - y : y)];
  }
  return cells;
}
export const solidAt = (cells, cx, cy) => cx < 0 || cy < 0 || cx >= W || cy >= H || cells[idx(cx, cy)] !== 0;

export function nearestFree(cells, x, y, used = []) {
  for (let r = 0; r < 8; r++) {
    let best = null, bd = 1e9;
    for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) {
      if (i < 1 || j < 1 || i >= W - 1 || j >= H - 1 || cells[idx(i, j)] !== 0) continue;
      if (used.some((u) => u[0] === i && u[1] === j)) continue;
      const d = (i - x) ** 2 + (j - y) ** 2; if (d < bd) { bd = d; best = [i, j]; }
    }
    if (best) return best;
  }
  return [1, 1];
}
// BFS reachability from a cell; crates count as passable (they can be shot away)
export function reach(cells, sx, sy) {
  const seen = new Uint8Array(W * H), q = [[sx, sy]]; seen[idx(sx, sy)] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[idx(nx, ny)] || cells[idx(nx, ny)] === 1) continue;
      seen[idx(nx, ny)] = 1; q.push([nx, ny]);
    }
  }
  return seen;
}

const ENEMY_SPOTS = [[21, 3], [21, 10], [17, 6], [12, 2], [12, 11], [17, 2], [17, 11], [14, 6], [20, 6], [9, 2], [9, 11], [15, 4]];
const PLAYER_SPOT = [2, 6];

// ---- campaign: 40 rooms (31-40 = Poligono II). roster letters = ARCH ids, a trailing + marks an elite (one more hit, faster reload)
export const CAMPAIGN = [
  [0, 'S', 0], [1, 'SS', 2], [2, 'P', 0], [6, 'SP', 3], [3, 'PP', 0],
  [5, 'C', 2], [4, 'SC', 0], [7, 'PC', 2], [9, 'M', 0], [8, 'M+S', 2],
  [10, 'CC', 2], [1, 'PM', 4], [11, 'MM', 0], [0, 'V', 2], [2, 'VS', 0],
  [6, 'VP', 3], [3, 'VC', 0], [5, 'RS', 3], [4, 'R', 0], [9, 'RV', 2],
  [7, 'CMP', 2], [8, 'VVS', 3], [10, 'RC', 0], [1, 'VMP', 4], [11, 'RR', 2],
  [3, 'CVM', 0], [2, 'RPC', 3], [0, 'VVR', 2], [5, 'RCM', 4], [4, 'R+C+V+', 0],
  // Poligono II
  [12, 'VPC', 2], [13, 'RMS', 3], [14, 'CCR', 2], [15, 'VPMS', 3], [16, 'R+VC', 2],
  [17, 'MMVR', 0], [15, 'R+C+V', 2], [14, 'VVR+C', 3], [16, 'R+R+CV+', 2], [13, 'R+C+V+M+', 4],
];
export const ROOM_COUNT = CAMPAIGN.length;
const parseRoster = (s) => { const out = []; for (let i = 0; i < s.length; i++) { if (s[i] === '+') continue; out.push({ a: s[i], elite: s[i + 1] === '+' }); } return out; };

function addCrates(cells, r, n, keep) {
  let tries = 0;
  while (n > 0 && tries++ < 200) {
    const x = 3 + Math.floor(r() * (W - 6)), y = 2 + Math.floor(r() * (H - 4));
    if (cells[idx(x, y)] !== 0 || keep.some((k) => Math.abs(k[0] - x) < 2 && Math.abs(k[1] - y) < 2)) continue;
    cells[idx(x, y)] = 2; n--;
  }
}

function compose({ lay, cells, roster, seed, crates, nPicks, name, flipX, flipY, level }) {
  const r = rng(seed);
  const tx = (p) => [flipX ? W - 1 - p[0] : p[0], flipY ? H - 1 - p[1] : p[1]];
  const player = nearestFree(cells, ...tx(PLAYER_SPOT));
  const used = [player];
  const spots = ENEMY_SPOTS.map(tx);
  const order = spots.map((p, i) => [r(), p]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const enemies = [];
  for (const e of roster) {
    let spot = order.find((p) => Math.hypot(p[0] - player[0], p[1] - player[1]) >= 9 && !used.some((u) => Math.hypot(u[0] - p[0], u[1] - p[1]) < 4.5));
    if (!spot) spot = order.find((p) => Math.hypot(p[0] - player[0], p[1] - player[1]) >= 9 && !used.some((u) => u[0] === p[0] && u[1] === p[1])) || order[0];
    const c = nearestFree(cells, spot[0], spot[1], used); used.push(c);
    enemies.push({ a: e.a, elite: !!e.elite, x: c[0] + 0.5, y: c[1] + 0.5 });
  }
  addCrates(cells, r, crates, used);
  const picks = [];
  const pspots = [[11, 6], [12, 7], [6, 2], [17, 11], [6, 11], [17, 2]].map(tx);
  for (let i = 0; i < nPicks; i++) {
    const c = nearestFree(cells, pspots[i][0], pspots[i][1], used); used.push(c);
    picks.push({ x: c[0] + 0.5, y: c[1] + 0.5, type: PICK_IDS[Math.floor(r() * PICK_IDS.length)] });
  }
  const par = Math.round(16 + enemies.reduce((s, e) => s + 11 + (e.elite ? 8 : 0) + (e.a === 'R' ? 3 : 0), 0));
  return { name, level, lay: lay.name, cells, player: [player[0] + 0.5, player[1] + 0.5], enemies, picks, par, seed };
}

const roomCache = new Map();
export function campaignRoom(n) {
  n = Math.max(1, Math.min(ROOM_COUNT, n | 0));
  if (roomCache.has(n)) { const c = roomCache.get(n); return { ...c, cells: c.cells.slice() }; }
  const [li, ros, crates] = CAMPAIGN[n - 1], lay = LAYOUTS[li];
  const r = rng(hashStr('cingoli-room-' + n));
  const flipX = n % 3 === 1 && n > 3 ? r() < 0.5 : false, flipY = r() < 0.5;
  const cells = drawLayout(lay, flipX, flipY);
  const room = compose({ lay, cells, roster: parseRoster(ros), seed: hashStr('cingoli-fill-' + n), crates, nPicks: n < 3 ? 0 : n < 12 ? 1 : 2, name: `Stanza ${n} · ${lay.name}`, flipX, flipY, level: n });
  roomCache.set(n, { ...room, cells: room.cells.slice() });
  return room;
}

// ---- battle arena: four corner spawns, symmetric, crates and pickup spots
export function battleArena(i) {
  const A = ARENAS[((i % ARENAS.length) + ARENAS.length) % ARENAS.length], lay = LAYOUTS[A.layout];
  const cells = drawLayout(lay);
  const spawns = [[2, 2], [21, 11], [21, 2], [2, 11]].map((p) => { const c = nearestFree(cells, p[0], p[1]); return [c[0] + 0.5, c[1] + 0.5]; });
  const spots = [[12, 7], [11, 6], [6, 6], [17, 7], [6, 3], [17, 10], [6, 10], [17, 3]].map((p) => { const c = nearestFree(cells, p[0], p[1]); return [c[0] + 0.5, c[1] + 0.5]; });
  return { name: A.name, id: A.id, lay: lay.name, cells, spawns, spots, level: 0 };
}

// ---- daily room generated from the date spec (layout, flips, roster and crates all from the seed)
export function dailyRoom(spec) {
  const r = rng(spec.seed ^ 0x9e3779b9);
  const lay = LAYOUTS[spec.layout % LAYOUTS.length];
  const flipX = r() < 0.5, flipY = r() < 0.5;
  const cells = drawLayout(lay, flipX, flipY);
  const pool = ['S', 'P', 'C', 'M', 'V', 'R'], roster = [];
  const n = spec.foes + (spec.twist.extra || 0);
  for (let i = 0; i < n; i++) roster.push({ a: pool[Math.floor(r() * pool.length)], elite: i === 0 && r() < 0.5 });
  if (!roster.some((e) => e.a === 'V' || e.a === 'P')) roster[roster.length - 1].a = 'P';
  const room = compose({ lay, cells, roster, seed: spec.seed ^ 0x1234567, crates: 3 + Math.floor(r() * 4), nPicks: 2, name: `Sfida · ${lay.name}`, flipX, flipY, level: 15 });
  room.daily = spec.key; room.twist = spec.twist;
  return room;
}

export const rosterSummary = (n) => { const m = {}; for (const e of campaignRoom(n).enemies) m[e.a] = (m[e.a] || 0) + 1; return Object.entries(m).map(([a, k]) => `${k > 1 ? k + '× ' : ''}${ARCH[a].name}`).join(' · '); };
export function asciiRoom(room) {
  const g = [];
  for (let y = 0; y < H; y++) { let s = ''; for (let x = 0; x < W; x++) { const c = room.cells[idx(x, y)]; s += c === 1 ? '#' : c === 2 ? 'c' : '.'; } g.push(s.split('')); }
  const put = (p, ch) => { g[Math.floor(p[1])][Math.floor(p[0])] = ch; };
  if (room.player) put(room.player, '@');
  for (const e of room.enemies || []) put([e.x, e.y], e.a);
  for (const p of room.picks || []) put([p.x, p.y], '*');
  for (const s of room.spawns || []) put(s, '@');
  return g.map((r) => r.join('')).join('\n');
}
