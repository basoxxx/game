// Botti — arenas and adventure levels, all generated deterministically from ids and seeds (no DOM, no three).
//   battleArena(id, seed, n)  → { name, cells, hidden, spawns }
//   adventureLevel(n)         → { n, world, name, cells, hidden, spawn, door, enemies, boss, par }   n = 1..24
//   dailyLevel(spec)          → same shape as an adventure level
// cells: 0 floor, 1 solid wall, 2 crate. hidden: power-up id under each crate (0 = none).
import { W, H, rng, ITEMS, ITEM_IDS, WORLDS, ENEMIES, ARENAS, LEVELS } from './meta.js';

export const SPAWNS = [[1, 1], [W - 2, H - 2], [W - 2, 1], [1, H - 2]];
const idx = (x, y) => y * W + x;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function base(pillars = true) {
  const c = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) c[idx(x, y)] = 1;
    else if (pillars && x % 2 === 0 && y % 2 === 0) c[idx(x, y)] = 1;
  }
  return c;
}
// every non-wall cell reachable from (sx, sy) when crates are ignored (they can be blown up)
export function connected(cells, sx = 1, sy = 1) {
  const seen = new Uint8Array(W * H), q = [idx(sx, sy)]; seen[q[0]] = 1;
  while (q.length) { const i = q.pop(), x = i % W, y = (i / W) | 0; for (const [dx, dy] of N4) { const j = idx(x + dx, y + dy); if (!seen[j] && cells[j] !== 1) { seen[j] = 1; q.push(j); } } }
  for (let i = 0; i < W * H; i++) if (cells[i] !== 1 && !seen[i]) return false;
  return true;
}
// add walls one at a time, keeping the arena connected
function addWalls(cells, list, keep = []) {
  for (const [x, y] of list) {
    if (x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1) continue;
    const i = idx(x, y); if (cells[i] === 1 || keep.some(([kx, ky]) => Math.abs(kx - x) + Math.abs(ky - y) <= 1)) continue;
    cells[i] = 1; if (!connected(cells)) cells[i] = 0;
  }
}
function pickItem(r) {
  let tot = 0; for (const k of ITEM_IDS) tot += ITEMS[k].w;
  let v = r() * tot; for (const k of ITEM_IDS) { v -= ITEMS[k].w; if (v < 0) return k; }
  return 1;
}
// L-shaped safe pocket around a spawn
function safeCells(sx, sy) {
  const dx = sx < W / 2 ? 1 : -1, dy = sy < H / 2 ? 1 : -1;
  return [[sx, sy], [sx + dx, sy], [sx, sy + dy]];
}
function fillCrates(cells, r, p, safe) {
  const isSafe = new Uint8Array(W * H); for (const [x, y] of safe) isSafe[idx(x, y)] = 1;
  for (let i = 0; i < W * H; i++) if (cells[i] === 0 && !isSafe[i] && r() < p) cells[i] = 2;
}

// ───────── battle arenas
export function battleArena(id, seed = 1, n = 4) {
  const A = ARENAS.find((a) => a.id === id) || ARENAS[0], r = rng(seed * 7919 + 13);
  const cells = base(A.id !== 'aperta');
  const safe = SPAWNS.slice(0, 4).flatMap(([x, y]) => safeCells(x, y));
  let crate = 0.72, itemP = 0.36;
  if (A.id === 'giardino') { crate = 0.86; itemP = 0.45; }
  if (A.id === 'croce') {
    const L = []; for (const x of [2, 3, 4, 5, 9, 10, 11, 12]) L.push([x, 6]); for (const y of [2, 3, 4, 8, 9, 10]) L.push([7, y]);
    addWalls(cells, L, safe); crate = 0.68;
  }
  if (A.id === 'isole') {
    const L = []; for (let x = 1; x < W - 1; x++) if (x !== 3 && x !== 11 && x !== 7) L.push([x, 6]); for (let y = 1; y < H - 1; y++) if (y !== 3 && y !== 9 && y !== 6) L.push([7, y]);
    addWalls(cells, L, safe); crate = 0.7;
  }
  if (A.id === 'aperta') { addWalls(cells, [[4, 4], [10, 4], [4, 8], [10, 8], [7, 6], [2, 6], [12, 6], [7, 2], [7, 10]], safe); crate = 0.42; itemP = 0.5; }
  fillCrates(cells, r, crate, safe);
  const hidden = new Int8Array(W * H);
  for (let i = 0; i < W * H; i++) if (cells[i] === 2 && r() < itemP) hidden[i] = pickItem(r);
  return { id: A.id, name: A.name, cells, hidden, spawns: SPAWNS.slice(0, Math.max(2, Math.min(4, n))), range: A.id === 'aperta' ? 3 : 2 };
}

// ───────── adventure
export const LEVEL_NAMES = [
  ['Il vialetto', 'Aiuola fiorita', 'Siepe a labirinto', 'Orto dei vasi', 'Serra di vetro', 'Il trono dell’orto'],
  ['Il cancello', 'Nastro trasportatore', 'Ingranaggi', 'Magazzino di latta', 'La caldaia', 'Sala delle presse'],
  ['Pista gelata', 'Pupazzi di neve', 'Crepacci', 'Grotta di cristallo', 'Bufera', 'L’iceberg reale'],
  ['Sentiero di cenere', 'Rocce calde', 'Fiume di lava', 'Fumarole', 'Il cratere', 'Cuore del vulcano'],
];
function bfsDist(cells, sx, sy, passCrates = false) {
  const d = new Int16Array(W * H).fill(-1), q = [idx(sx, sy)]; d[q[0]] = 0;
  for (let h = 0; h < q.length; h++) { const i = q[h], x = i % W, y = (i / W) | 0; for (const [dx, dy] of N4) { const j = idx(x + dx, y + dy); if (d[j] < 0 && cells[j] !== 1 && (passCrates || cells[j] === 0)) { d[j] = d[i] + 1; q.push(j); } } }
  return d;
}
function makeLevel(w, k, seed, o = {}) {
  const r = rng(seed), boss = k === 5 && !o.noBoss, Wd = WORLDS[w];
  const spawn = [1, 1], safe = safeCells(1, 1).concat([[3, 1], [1, 3]]);
  let cells = base(w !== 2 || k % 2 === 0);
  // world flavour: extra walls (kept connected)
  const extra = [];
  if (w === 0) for (let i = 0; i < 2 + k; i++) extra.push([1 + Math.floor(r() * (W - 2)), 1 + Math.floor(r() * (H - 2))]);
  if (w === 1) { for (let y = 3; y < H - 2; y += 4) for (let x = 3; x < W - 3; x++) if ((x + y + k) % 5 !== 0 && x % 2 === 1) extra.push([x, y]); }
  if (w === 2 && k % 2 === 1) for (let i = 0; i < 10; i++) extra.push([2 + 2 * Math.floor(r() * 6), 2 + 2 * Math.floor(r() * 5)]);
  if (w === 3) for (let i = 0; i < 6 + k; i++) extra.push([2 + Math.floor(r() * (W - 4)), 2 + Math.floor(r() * (H - 4))]);
  if (boss) { // open arena around the boss
    for (let y = 4; y <= 8; y++) for (let x = 5; x <= 9; x++) if (!(x % 2 === 0 && y % 2 === 0)) cells[idx(x, y)] = 0;
    extra.length = 0;
  }
  addWalls(cells, extra, safe.concat(boss ? [[7, 6]] : []));
  fillCrates(cells, r, boss ? 0.3 : Math.min(0.66, 0.42 + k * 0.035 + w * 0.02), safe);
  if (boss) for (let y = 4; y <= 8; y++) for (let x = 5; x <= 9; x++) if (cells[idx(x, y)] === 2) cells[idx(x, y)] = 0;
  const dist = bfsDist(cells, 1, 1, true);
  // hidden power-ups: a guaranteed extra bomb and longer flame near the start, a few more around
  const hidden = new Int8Array(W * H);
  const crates = []; for (let i = 0; i < W * H; i++) if (cells[i] === 2) crates.push(i);
  crates.sort((a, b) => dist[a] - dist[b] || a - b);
  const near = crates.filter((i) => dist[i] >= 2 && dist[i] <= 7);
  const put = (list, item) => { if (!list.length) return; const i = list.splice(Math.floor(r() * list.length), 1)[0]; hidden[i] = item; };
  put(near, 2); put(near, 1);
  for (const i of crates) if (!hidden[i] && r() < 0.13 + w * 0.01) hidden[i] = pickItem(r);
  // the door: under a crate far from the start (boss levels: appears where the boss falls)
  let door = null;
  if (!boss) {
    const far = crates.filter((i) => dist[i] >= 9 && !hidden[i]); const pool = far.length ? far : crates.filter((i) => !hidden[i]);
    const i = pool[Math.floor(r() * pool.length)] ?? crates[crates.length - 1]; door = [i % W, (i / W) | 0];
  }
  // enemies on free floor, away from the start
  const nE = boss ? 1 : Math.min(10, 2 + Math.floor(k * 0.6) + (w >= 2 ? 1 : 0) + (o.extra || 0));
  const pool = Wd.pool.slice(0, Math.min(Wd.pool.length, 2 + Math.floor(k / 2)));
  const enemies = [];
  const freeFar = () => { const d2 = bfsDist(cells, 1, 1, true), L = []; for (let i = 0; i < W * H; i++) if (cells[i] === 0 && d2[i] >= 7 && !enemies.some((e) => idx(e.x, e.y) === i) && !(door && idx(door[0], door[1]) === i)) L.push(i); return L; };
  for (let e = 0; e < nE; e++) {
    let L = freeFar();
    if (!L.length) { // carve a spot out of a crate far away
      const cs = crates.filter((i) => cells[i] === 2 && dist[i] >= 8 && !hidden[i] && !(door && idx(door[0], door[1]) === i)); if (!cs.length) break;
      const i = cs[Math.floor(r() * cs.length)]; cells[i] = 0; L = [i];
    }
    const i = L[Math.floor(r() * L.length)];
    const type = boss ? Wd.pool[0] : pool[Math.min(pool.length - 1, Math.floor(r() * pool.length * (0.6 + 0.4 * k / 5)))];
    enemies.push({ type, x: i % W, y: (i / W) | 0 });
  }
  const bossSpec = boss ? { type: Wd.boss, x: 7, y: 6 } : null;
  const par = Math.round(35 + nE * 9 + k * 4 + (boss ? 60 : 0));
  return { world: w, k, cells, hidden, spawn, door, enemies, boss: bossSpec, par };
}
export function adventureLevel(n) {
  n = Math.max(1, Math.min(LEVELS, n | 0));
  const w = Math.floor((n - 1) / 6), k = (n - 1) % 6;
  const L = makeLevel(w, k, 9001 + n * 131);
  return { ...L, n, name: LEVEL_NAMES[w][k] };
}
export function dailyLevel(spec) {
  const L = makeLevel(spec.world % 4, 3, spec.seed || 1, { noBoss: true, extra: spec.twist?.extra || 0 });
  return { ...L, n: 0, name: 'Sfida del giorno', par: L.par + 20 };
}
export const worldOf = (n) => Math.floor((Math.max(1, n) - 1) / 6);
export const isBossLevel = (n) => n % 6 === 0;
export const enemyRoster = (L) => { const m = {}; for (const e of L.enemies) m[e.type] = (m[e.type] || 0) + 1; return m; };
export { ENEMIES };
