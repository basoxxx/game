// Assalto Baso — the maps, built from data: axis-aligned boxes (static, merged by the view), spawns per
// squad, free-for-all spawns, bomb sites, and for the zombie map the doors, barricaded windows, wall
// weapons, perk machines, the mystery crate and the zombie spawn pockets. Units are metres, y is up,
// x grows east and z grows south. No three.js here: the sim, the nav builder, the tests and the view share it.
//
// box: { a: [x0, y0, z0], b: [x1, y1, z1], m: material, mask }   mask bit 1 blocks players, bit 2 blocks
// zombies (both by default); bullets stop on every box except `see` ones (planks). door: id of a gate
// that opens (box removed) when bought.

const T = 0.5;   // wall thickness
const box = (x0, z0, x1, z1, h, m, y0 = 0, x = {}) => ({ a: [Math.min(x0, x1), y0, Math.min(z0, z1)], b: [Math.max(x0, x1), y0 + h, Math.max(z0, z1)], m, mask: 3, ...x });

// a wall along x at z (from x0 to x1), with doorways [[xa, xb, lintelY?]]
function wallX(L, z, x0, x1, h, m, gaps = [], y0 = 0, t = T) {
  let cur = x0;
  for (const [ga, gb, lin] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (ga > cur) L.push(box(cur, z, ga, z + t, h, m, y0));
    if (lin != null && lin < h) L.push(box(ga, z, gb, z + t, h - lin, m, y0 + lin));
    cur = gb;
  }
  if (x1 > cur) L.push(box(cur, z, x1, z + t, h, m, y0));
}
// a wall along z at x (from z0 to z1)
function wallZ(L, x, z0, z1, h, m, gaps = [], y0 = 0, t = T) {
  let cur = z0;
  for (const [ga, gb, lin] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (ga > cur) L.push(box(x, cur, x + t, ga, h, m, y0));
    if (lin != null && lin < h) L.push(box(x, ga, x + t, gb, h - lin, m, y0 + lin));
    cur = gb;
  }
  if (z1 > cur) L.push(box(x, cur, x + t, z1, h, m, y0));
}
// solid stairs from height h0 to h1 inside the rectangle, rising towards dir ('n' | 's' | 'e' | 'w')
function stairs(L, x0, z0, x1, z1, dir, h0, h1, m) {
  const len = dir === 'n' || dir === 's' ? z1 - z0 : x1 - x0;
  const n = Math.max(2, Math.ceil((h1 - h0) / 0.32)), run = len / n, rise = (h1 - h0) / n;
  for (let i = 0; i < n; i++) {
    const top = h0 + rise * (i + 1);
    if (dir === 'n') L.push(box(x0, z1 - run * (i + 1), x1, z1 - run * i, top, m));
    else if (dir === 's') L.push(box(x0, z0 + run * i, x1, z0 + run * (i + 1), top, m));
    else if (dir === 'e') L.push(box(x0 + run * i, z0, x0 + run * (i + 1), z1, top, m));
    else L.push(box(x1 - run * (i + 1), z0, x1 - run * i, z1, top, m));
  }
}
const container = (L, x, z, along = 'x', m = 'cont1', y0 = 0) => L.push(along === 'x' ? box(x, z, x + 6, z + 2.4, 2.6, m, y0) : box(x, z, x + 2.4, z + 6, 2.6, m, y0));
const crate = (L, x, z, s = 1.2, m = 'crate', y0 = 0) => L.push(box(x, z, x + s, z + s, s, m, y0));
function outer(L, W, D, h, m) {
  L.push(box(-1, -1, W + 1, 0, h, m), box(-1, D, W + 1, D + 1, h, m), box(-1, 0, 0, D, h, m), box(W, 0, W + 1, D, h, m));
}

// ───────────────────────── Porto Vecchio: harbour warehouse + container yard + quay
function porto() {
  const L = [], W = 64, D = 44;
  outer(L, W, D, 6, 'wall');
  // the warehouse (site A), north-east, no roof; catwalk along the north wall
  wallZ(L, 34, 0, 17, 6, 'brick', [[12, 15, 2.6]]);
  wallX(L, 16.5, 34.5, 52, 6, 'brick', [[40, 43.5, 2.8]]);
  wallZ(L, 51.5, 0, 16.5, 6, 'brick', [[9, 12, 2.6]]);
  L.push(box(34.5, 0, 51.5, 3.5, 0.3, 'metal', 2.7));                 // catwalk
  L.push(box(37.5, 3.3, 51.5, 3.5, 1.0, 'rail', 3.0));                 // railing
  stairs(L, 34.5, 3.5, 36.5, 11, 'n', 0, 2.95, 'metal');
  crate(L, 41, 7.5, 1.3); crate(L, 44, 11, 1.2); crate(L, 44, 11, 1.1, 'crate2', 1.2); crate(L, 47.5, 5.5, 1.4, 'crate2');
  L.push(box(38, 12.5, 40.5, 13.7, 1.0, 'metal'));                     // workbench
  crate(L, 48.5, 13, 1.2);
  // north-west yard: container lanes
  container(L, 12, 3, 'x', 'cont2'); container(L, 12, 3, 'x', 'cont3', 2.6);
  container(L, 22, 6.5, 'z', 'cont1');
  container(L, 10, 11, 'x', 'cont1');
  crate(L, 17, 13.5); crate(L, 27, 2); crate(L, 28.2, 2, 1.0, 'crate2');
  // the middle: long containers and a stack you can climb with crates
  container(L, 26, 19, 'z', 'cont3');
  container(L, 18, 28, 'x', 'cont2');
  crate(L, 24.2, 28.6, 1.1); crate(L, 25.3, 28.6, 1.8, 'crate2');      // steps up to the container roof
  container(L, 34, 23, 'x', 'cont1');
  container(L, 12, 20, 'z', 'cont1');
  L.push(box(26.2, 17.2, 28.2, 19, 1.8, 'crate2'), box(43.4, 25.5, 45.2, 27.2, 1.8, 'crate'));   // close the last base-to-base sight lines
  crate(L, 7, 9); crate(L, 8, 33); crate(L, 15, 37, 1.3, 'crate2');
  // south yard + quay (site B) with the crane platform
  container(L, 41, 31.5, 'z', 'cont3');
  container(L, 46, 27, 'x', 'cont2');
  crate(L, 48, 34, 1.2); crate(L, 46.6, 37.5, 1.3, 'crate2');
  L.push(box(52, 35, 58, 41, 1.0, 'concrete'));                         // crane base
  stairs(L, 49.5, 37, 52, 39.5, 'e', 0, 1.0, 'concrete');
  L.push(box(53, 36, 54, 37, 9, 'crane'), box(56, 36, 57, 37, 9, 'crane'), box(53, 39, 54, 40, 9, 'crane'), box(56, 39, 57, 40, 9, 'crane'));
  L.push(box(52, 35.5, 58, 40.5, 1.2, 'crane', 9), box(38, 37.2, 58, 38.2, 0.8, 'crane', 10.2));
  container(L, 30, 34, 'x', 'cont1'); crate(L, 36.5, 39);
  // defenders' entry from the east and the low wall of the quay
  L.push(box(56, 20, 58, 26, 1.1, 'concrete'));
  L.push(box(4, 41.5, 30, 42.3, 1.0, 'concrete'), box(36, 42, 50, 42.6, 0.9, 'concrete'));
  return {
    id: 'porto', W, D, boxes: L, sky: ['#9fd0f0', '#e8f2f6'], fog: ['#cfe3ee', 40, 120], sun: [0.55, 1, 0.35], ground: 'asphalt',
    water: { side: 's' },
    spawns: [
      [[3, 18, -Math.PI / 2], [3, 21, -Math.PI / 2], [3, 24, -Math.PI / 2], [3, 27, -Math.PI / 2], [5, 19.5, -Math.PI / 2], [5, 22.5, -Math.PI / 2], [5, 25.5, -Math.PI / 2], [6.5, 21, -Math.PI / 2]],
      [[61, 18, Math.PI / 2], [61, 21, Math.PI / 2], [61, 24, Math.PI / 2], [61, 27, Math.PI / 2], [59, 19.5, Math.PI / 2], [59, 22.5, Math.PI / 2], [59, 25.5, Math.PI / 2], [61, 29, Math.PI / 2]],
    ],
    ffa: [[3, 5], [3, 38], [20, 16], [30, 10], [44, 9], [43, 2.2, 0, 3.0], [46, 22], [60, 4], [60, 40], [36, 30], [20, 40], [14, 26], [28, 41], [55, 30]],
    sites: { A: { x0: 39, z0: 4.5, x1: 50, z1: 15, y: 0 }, B: { x0: 39, z0: 29.5, x1: 51, z1: 41.5, y: 0 } },
  };
}

// ───────────────────────── Borgo Sabbia: adobe houses, roof terraces, a covered market
function borgo() {
  const L = [], W = 60, D = 48;
  outer(L, W, D, 5, 'adobe2');
  const house = (x, z, w, d, h, m = 'adobe') => L.push(box(x, z, x + w, z + d, h, m));
  // west houses (attackers come from the west)
  house(9, 3, 7, 7, 4); stairs(L, 16, 3.5, 19, 5.5, 'w', 0, 4, 'adobe2');
  house(9, 36, 8, 8, 3.2, 'adobe3'); house(10, 17, 5, 5, 2.4, 'adobe2');
  // the main street and its arch
  house(22, 0, 8, 9, 5, 'adobe3'); house(22, 13, 8, 6, 3.6);
  L.push(box(22, 9, 30, 13, 1.2, 'adobe2', 3.6));                      // arch over the street (passage below)
  house(22, 30, 6, 6, 3.5, 'adobe2'); house(20, 40, 10, 8, 4.5);
  stairs(L, 28, 30.5, 31, 33, 'w', 0, 3.5, 'adobe');
  // the covered market in the middle: pillars, roof slab, stalls
  for (const [x, z] of [[33, 18], [41, 18], [33, 27], [41, 27], [37, 18], [37, 27]]) L.push(box(x, z, x + 0.7, z + 0.7, 3.3, 'stone'));
  L.push(box(32.5, 17.5, 42.2, 28.2, 0.35, 'canvas', 3.3));
  L.push(box(34.5, 20.5, 36.5, 21.5, 1.0, 'wood'), box(38.5, 24, 40.5, 25, 1.0, 'wood'), box(35, 24.5, 36, 25.5, 1.0, 'crate'));
  // the well
  L.push(box(29.5, 21.5, 31.2, 23.2, 1.0, 'stone'));
  // site A: north-east square with low walls; site B: south-east courtyard
  house(45, 0, 6, 6, 4.5, 'adobe2');
  L.push(box(44, 10, 49, 10.8, 1.1, 'adobe2'), box(51, 5, 51.8, 9, 1.1, 'adobe2'));
  crate(L, 47, 6, 1.2); crate(L, 47.2, 6.1, 1.0, 'crate2', 1.2);
  house(34, 2, 6, 6, 3.2, 'adobe'); stairs(L, 40, 2.5, 42.5, 5, 'w', 0, 3.2, 'adobe2');
  // site B courtyard walls with an entry gap
  wallX(L, 31, 44, 58, 3, 'adobe3', [[48, 51]]);
  house(44, 40, 4, 8, 3.2, 'adobe2');
  crate(L, 50, 37, 1.3); L.push(box(53, 35, 55.5, 36, 1.0, 'wood')); crate(L, 52, 42, 1.2, 'crate2');
  // the east (defenders) houses
  house(53, 14, 7, 6, 4, 'adobe3'); house(53, 24, 7, 5, 3.0);
  // the two screens in front of the bases: without them each side was shot from the other base at the whistle
  L.push(box(45, 19.6, 46, 26.6, 2.6, 'adobe2'), box(8.2, 26.3, 8.8, 30.6, 2.6, 'adobe2'));
  // carts and palms (trunks) for cover in the west
  L.push(box(5, 27, 7.5, 28.2, 1.2, 'wood'), box(17, 26, 19.5, 27.2, 1.2, 'wood'));
  for (const [x, z] of [[19, 10], [6, 13], [27, 26], [49, 29]]) L.push(box(x, z, x + 0.5, z + 0.5, 4.5, 'palm'));
  return {
    id: 'borgo', W, D, boxes: L, sky: ['#f2c98a', '#fff0d6'], fog: ['#f3dcb6', 35, 110], sun: [0.4, 1, -0.5], ground: 'sand',
    spawns: [
      [[3, 20, -Math.PI / 2], [3, 23, -Math.PI / 2], [3, 26, -Math.PI / 2], [3, 29, -Math.PI / 2], [5, 21.5, -Math.PI / 2], [5, 24.5, -Math.PI / 2], [5, 27.5, -Math.PI / 2], [3, 32, -Math.PI / 2]],
      [[57, 30, Math.PI / 2], [57, 22, Math.PI / 2], [57, 11, Math.PI / 2], [55, 11, Math.PI / 2], [57, 21, Math.PI / 2], [50, 22.5, Math.PI / 2], [50, 25, Math.PI / 2], [56, 32.5, Math.PI / 2]],
    ],
    ffa: [[3, 3], [4, 44], [12, 30], [18, 14], [26, 22], [37, 22.5], [36, 12], [48, 15], [57, 3], [56, 45], [38, 44], [26, 37], [12, 6, 0, 4]],
    sites: { A: { x0: 42, z0: 6, x1: 55, z1: 14, y: 0 }, B: { x0: 45, z0: 32, x1: 59, z1: 47, y: 0 } },
  };
}

// ───────────────────────── Uffici Bassi: two floors of open office, a central staircase
function uffici() {
  const L = [], W = 56, D = 40, F = 3.4;   // F = upper floor height
  outer(L, W, D, 7, 'panel');
  // upper floor slab over the north half (z 0..16) with the stairwell hole near the middle
  L.push(box(0, 0, 24, 16, 0.4, 'slab', F - 0.4), box(30, 0, W, 16, 0.4, 'slab', F - 0.4), box(24, 0, 30, 6, 0.4, 'slab', F - 0.4));
  stairs(L, 24.5, 6, 29.5, 16, 'n', 0, F, 'stairs');
  // ground floor north rooms (under the slab)
  wallZ(L, 12, 0, 16, F - 0.4, 'panel', [[6, 9]]);
  wallZ(L, 40, 0, 16, F - 0.4, 'panel', [[8, 11]]);
  wallX(L, 15.5, 0, 24, F - 0.4, 'panel', [[4, 7], [16, 19]]);
  wallX(L, 15.5, 30, W, F - 0.4, 'panel', [[34, 37], [47, 50]]);
  // upper floor walls and railing round the stairwell
  wallX(L, 15.5, 0, 24, 1.1, 'glass', [], F);
  wallX(L, 15.5, 30, W, 1.1, 'glass', [], F);
  wallZ(L, 18, 0, 15.5, 2.6, 'panel2', [[6, 9]], F);
  wallZ(L, 38, 0, 15.5, 2.6, 'panel2', [[4, 7]], F);
  L.push(box(23.5, 6, 24, 15.5, 1.1, 'glass', F), box(30, 6, 30.5, 15.5, 1.1, 'glass', F));
  // desks and partitions (ground, north rooms)
  const desk = (x, z, y = 0, along = 'x') => L.push(along === 'x' ? box(x, z, x + 1.8, z + 0.9, 0.78, 'desk', y) : box(x, z, x + 0.9, z + 1.8, 0.78, 'desk', y));
  desk(3, 3); desk(3, 10); desk(7, 6, 0, 'z'); desk(15, 3); desk(19, 9); desk(43, 3); desk(47, 9); desk(51, 4, 0, 'z');
  L.push(box(31.5, 2, 32, 9, 1.4, 'part'), box(35, 7.5, 38.5, 8, 1.4, 'part'));
  // upper floor furniture
  desk(4, 4, F); desk(9, 11, F); desk(20, 3, F); desk(33, 4, F); desk(44, 10, F); desk(50, 3, F);
  L.push(box(12, 6, 12.5, 12, 1.4, 'part', F), box(45, 2, 45.5, 7, 1.4, 'part', F));
  // a second stair at the far east up to the upper floor (defenders' shortcut) and a ladder-like stack west
  stairs(L, 51, 16, 55.5, 24, 'n', 0, F, 'stairs');
  stairs(L, 1, 16, 4.5, 23, 'n', 0, F, 'stairs');
  // south half: open-plan ground floor with cubicles (site B) and the lobby (spawns at both ends)
  for (const [x, z] of [[14, 24], [14, 31], [20, 24], [20, 31]]) { L.push(box(x, z, x + 4, z + 0.4, 1.5, 'part'), box(x, z, x + 0.4, z + 3.5, 1.5, 'part')); desk(x + 1, z + 1.5); }
  for (const [x, z] of [[36, 22], [42, 22], [36, 30], [42, 30]]) { L.push(box(x, z, x + 4, z + 0.4, 1.5, 'part'), box(x + 3.6, z, x + 4, z + 3.5, 1.5, 'part')); desk(x + 1, z + 1.5); }
  L.push(box(27, 21, 29, 23, 1.0, 'plant'), box(27, 33, 29, 35, 1.0, 'plant'));    // planters
  L.push(box(25.5, 27, 30.5, 28.5, 1.1, 'desk'));                                    // reception counter
  // the two lobbies are walled off from the open plan (no spawn-to-spawn sight line): one doorway each,
  // offset from each other, plus the stairs to the upper floor inside each lobby
  wallZ(L, 10, 16, D, F - 0.4, 'panel', [[24.5, 27.5]]);
  wallZ(L, 45.5, 16, D, F - 0.4, 'panel', [[35.5, 38.5]]);
  return {
    id: 'uffici', W, D, boxes: L, sky: ['#bcd4e6', '#eef3f7'], fog: ['#d8e2ea', 30, 95], sun: [-0.4, 1, 0.3], ground: 'carpet',
    spawns: [
      [[3, 34, -Math.PI / 2], [3, 31, -Math.PI / 2], [3, 28, -Math.PI / 2], [6, 37, -Math.PI / 2], [6, 32.5, -Math.PI / 2], [6, 29, -Math.PI / 2], [3, 37.5, -Math.PI / 2], [8, 27, -Math.PI / 2]],
      [[53, 34, Math.PI / 2], [53, 31, Math.PI / 2], [53, 28, Math.PI / 2], [50, 37, Math.PI / 2], [50, 32.5, Math.PI / 2], [50, 29, Math.PI / 2], [53, 37.5, Math.PI / 2], [48, 27, Math.PI / 2]],
    ],
    ffa: [[3, 3], [21, 12], [32, 3], [53, 12], [6, 13, 0, F], [28, 3, 0, F], [52, 12, 0, F], [16, 3, 0, F], [28, 30], [17, 37], [40, 37], [12, 20], [44, 19]],
    sites: { A: { x0: 31, z0: 0.5, x1: 37.5, z1: 15, y: F }, B: { x0: 13, z0: 22, x1: 26, z1: 37, y: 0 } },
  };
}

// ───────────────────────── Poligono: the shooting range (training)
function poligono() {
  const L = [], W = 30, D = 70;
  outer(L, W, D, 6, 'panel');
  // firing line: a counter with lane dividers
  L.push(box(2, 60, 28, 60.8, 1.05, 'desk'));
  for (let x = 2; x <= 28; x += 5.2) L.push(box(x, 58.5, x + 0.2, 61.5, 2.2, 'part'));
  // back wall berm and a few barriers downrange
  L.push(box(0, 0, W, 3, 3, 'sandbag'));
  L.push(box(6, 30, 10, 31, 1.0, 'sandbag'), box(20, 22, 24, 23, 1.0, 'sandbag'), box(12, 14, 18, 15, 1.2, 'sandbag'));
  return {
    id: 'poligono', W, D, boxes: L, sky: ['#a8cde8', '#eef6fb'], fog: ['#dbe9f2', 60, 160], sun: [0.3, 1, 0.6], ground: 'grass',
    spawns: [[[15, 64, 0]], [[15, 66, 0]]], ffa: [[15, 64, 0]], sites: {},
    lanes: [5, 10, 15, 20, 25], rows: [48, 38, 26, 12],
  };
}

// ───────────────────────── Luna Park Spento: the zombie map, four areas behind doors
// Areas: 0 Ingresso (start, south middle), 1 Giostre (west), 2 Autoscontri (east), 3 Ruota (north).
// Windows (barricades) are openings in the outer wall of an area; zombies spawn in the pocket behind them.
function lunapark() {
  const L = [], W = 64, D = 58;
  outer(L, W, D, 6, 'fence');
  const doors = [], windows = [], wallbuys = [], perks = [], pockets = [];
  // outer pockets for zombies are outside the play walls: the inner play area walls run 3 m inside
  const H = 4.5;
  // inner walls (play area x 3..61, z 3..55)
  const win = (id, area, x, z, axis, outward) => {
    // axis 'x': window along an x-running wall at z (opening x..x+2); 'z': along a z-running wall at x
    windows.push({ id, area, x: axis === 'x' ? x + 1 : x + 0.25, z: axis === 'x' ? z + 0.25 : z + 1, axis, out: outward });
  };
  // south wall of the Ingresso and of the side areas
  wallX(L, 55, 3, 61, H, 'brick', [[25, 27], [37, 39]]);  win(0, 0, 25, 55, 'x', 1); win(9, 0, 37, 55, 'x', 1);
  wallZ(L, 3, 3, 55, H, 'brick', [[44, 46], [26, 28], [8, 10]]); win(1, 1, 3, 44, 'z', -1); win(2, 1, 3, 26, 'z', -1); win(3, 3, 3, 8, 'z', -1);
  wallZ(L, 60.5, 3, 55, H, 'brick', [[44, 46], [26, 28], [8, 10]]); win(4, 2, 60.5, 44, 'z', 1); win(5, 2, 60.5, 26, 'z', 1); win(6, 3, 60.5, 8, 'z', 1);
  wallX(L, 3, 3, 61, H, 'brick', [[20, 22], [42, 44]]); win(7, 3, 20, 3, 'x', -1); win(8, 3, 42, 3, 'x', -1);
  // Ingresso: walls with doors to the Giostre (west) and the Autoscontri (east)
  wallZ(L, 22, 34, 55, H, 'stripe', [[42, 46, 3]]); doors.push({ id: 'giostre', name: 'Cancello delle Giostre', cost: 750, area: 1, box: box(22, 42, 22.5, 46, 3, 'gate') });
  wallZ(L, 42, 34, 55, H, 'stripe', [[42, 46, 3]]); doors.push({ id: 'scontri', name: 'Cancello degli Autoscontri', cost: 750, area: 2, box: box(42, 42, 42.5, 46, 3, 'gate') });
  wallX(L, 34, 22, 42.5, H, 'stripe', []);      // Ingresso north wall: no direct way to the Ruota
  // Giostre (west, x 3..22, z 18..55) and Autoscontri (east, x 42..61, z 18..55) both lead north to the Ruota
  wallX(L, 18, 3, 22, H, 'stripe', [[10, 14, 3]]); doors.push({ id: 'ruota1', name: 'Passaggio della Ruota', cost: 1000, area: 3, box: box(10, 18, 14, 18.5, 3, 'gate') });
  wallX(L, 18, 42, 61, H, 'stripe', [[50, 54, 3]]); doors.push({ id: 'ruota2', name: 'Passaggio della Ruota', cost: 1000, area: 3, box: box(50, 18, 54, 18.5, 3, 'gate') });
  wallZ(L, 22, 18, 34, H, 'stripe'); wallZ(L, 42, 18, 34, H, 'stripe');
  for (const d of doors) L.push({ ...d.box, door: d.id });
  // window sills: players cannot climb in (mask 1), zombies can; planks are zombie-only and see-through
  for (const w of windows) {
    if (w.axis === 'x') { L.push(box(w.x - 1, w.z - 0.25, w.x + 1, w.z + 0.25, 1.0, 'sill', 0, { mask: 1 })); L.push(box(w.x - 1, w.z - 0.25, w.x + 1, w.z + 0.25, 2.2, 'plank', 0, { mask: 2, see: true, bar: w.id })); }
    else { L.push(box(w.x - 0.25, w.z - 1, w.x + 0.25, w.z + 1, 1.0, 'sill', 0, { mask: 1 })); L.push(box(w.x - 0.25, w.z - 1, w.x + 0.25, w.z + 1, 2.2, 'plank', 0, { mask: 2, see: true, bar: w.id })); }
    // an invisible, see-through blocker above the sill: players cannot climb out (zombies climb in by script)
    if (w.axis === 'x') L.push(box(w.x - 1, w.z - 0.25, w.x + 1, w.z + 0.25, 1.8, 'none', 1.0, { mask: 1, see: true }));
    else L.push(box(w.x - 0.25, w.z - 1, w.x + 0.25, w.z + 1, 1.8, 'none', 1.0, { mask: 1, see: true }));
    // the pocket outside the window where zombies appear
    const px = w.axis === 'x' ? w.x : w.x + w.out * 1.6, pz = w.axis === 'x' ? w.z + w.out * 1.6 : w.z;
    pockets.push({ x: px, z: pz, win: w.id, area: w.area });
  }
  // props. Ingresso: ticket booth, benches; the start
  L.push(box(28, 38, 36, 41, 2.6, 'booth'), box(28, 38, 36, 41, 0.4, 'roofred', 2.6));
  L.push(box(25, 49, 28, 49.8, 0.6, 'wood'), box(36, 49, 39, 49.8, 0.6, 'wood'));
  // Giostre: carousel (round-ish platform), tea cups
  L.push(box(7, 27, 17, 37, 0.6, 'carousel'), box(11.3, 31.3, 12.7, 32.7, 4, 'pole', 0.6), box(8, 28, 16, 36, 0.4, 'roofred', 4.6));
  for (const [x, z] of [[8, 46], [15, 49], [9, 51]]) L.push(box(x, z, x + 2, z + 2, 1.0, 'cup'));
  // Autoscontri: the bumper car floor ring and cars
  L.push(box(46, 26, 57, 27, 0.9, 'stripe'), box(46, 37, 57, 38, 0.9, 'stripe'));
  for (const [x, z] of [[48, 30], [53, 33], [50, 35], [55, 29]]) L.push(box(x, z, x + 1.6, z + 1.1, 0.8, 'car'));
  L.push(box(45, 46, 52, 52, 2.8, 'booth'));
  // Ruota (north): the big wheel base, the stage
  L.push(box(28, 6, 36, 10, 1.2, 'concrete'), box(29, 7.5, 30, 8.5, 12, 'crane', 1.2), box(34, 7.5, 35, 8.5, 12, 'crane', 1.2));
  L.push(box(8, 6, 18, 12, 1.0, 'wood')); stairs(L, 18, 7, 20.5, 11, 'w', 0, 1.0, 'wood');
  L.push(box(46, 6, 55, 9, 1.6, 'booth'));
  // wall weapons (chalk outlines), perk machines, the mystery crate (positions on the floor in front of them)
  wallbuys.push({ id: 'wb-vespa', w: 'vespa', cost: 300, area: 0, x: 24, z: 52, wall: 'w' });
  wallbuys.push({ id: 'wb-zanzara', w: 'zanzara', cost: 1000, area: 0, x: 40, z: 37, wall: 'e' });
  wallbuys.push({ id: 'wb-tuono', w: 'tuono', cost: 1200, area: 1, x: 5, z: 21, wall: 'w' });
  wallbuys.push({ id: 'wb-grifone', w: 'grifone', cost: 1800, area: 2, x: 59, z: 21, wall: 'e' });
  wallbuys.push({ id: 'wb-airone', w: 'airone', cost: 2400, area: 3, x: 24, z: 5, wall: 'n' });
  perks.push({ id: 'pelle', area: 1, x: 20.2, z: 52 });
  perks.push({ id: 'lampo', area: 2, x: 43.8, z: 52 });
  perks.push({ id: 'mano', area: 0, x: 37.8, z: 53.3 });
  perks.push({ id: 'doppio', area: 3, x: 40, z: 5 });
  const crates = [{ x: 32, z: 44.8, area: 0 }, { x: 10, z: 22, area: 1 }, { x: 54, z: 22, area: 2 }, { x: 14, z: 5, area: 3 }];
  return {
    id: 'lunapark', W, D, boxes: L, sky: ['#2b2547', '#6b4a6e'], fog: ['#3a2f4c', 18, 70], sun: [0.3, 1, 0.5], ground: 'tiles', night: true,
    spawns: [[[30, 51, 0], [33, 51, 0], [30, 47.5, 0], [34, 47.5, 0]], [[32, 51, 0]]], ffa: [[32, 50]], sites: {},
    zombi: { doors, windows, pockets, wallbuys, perks, crates, areas: ['Ingresso', 'Giostre', 'Autoscontri', 'Ruota'] },
    // lamps of the fair (night maps): [x, y, z, colour, intensity, distance]
    lights: [[32, 4.2, 47, '#ffd9a0', 55, 24], [12, 5.2, 32, '#ff6ad8', 45, 22], [12, 4.2, 48, '#6ad8ff', 35, 18], [51, 4.2, 32, '#6ad8ff', 45, 22], [51, 4.2, 48, '#ffd25a', 35, 18], [32, 6, 13, '#d86aff', 55, 28], [14, 4.2, 9, '#8aff6a', 30, 16], [50, 4.2, 12, '#ff8a5a', 30, 16], [32, 4.2, 25, '#ffd9a0', 35, 18]],
  };
}

// Large outdoor maps (optional "terrain" type): a heightfield of w x d samples every `res` metres, row-major
// (z rows, x columns), read by World.ground() for movement / rays and drawn by the view as one displaced mesh.
// fn(x, z) gives the height in metres. Put it on map data as `terrain`; boxes then sit on top as usual
// (give them a0 y = makeTerrain's height at their footprint). Example:
//   terrain: makeTerrain(257, 257, 4, (x, z) => 6 * Math.sin(x / 90) * Math.cos(z / 70)), W: 1024, D: 1024
export function makeTerrain(w, d, res, fn) {
  const h = new Float32Array(w * d);
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) h[z * w + x] = fn(x * res, z * res);
  return { w, d, res, h };
}

const BUILD = { porto, borgo, uffici, poligono, lunapark };
const cache = {};
export function getMap(id) { return cache[id] || (cache[id] = (BUILD[id] || porto)()); }
// another package (or a mode) can add a map at runtime: registerMap('isola', () => ({ id: 'isola', W, D, boxes, ... }))
export function registerMap(id, build) { BUILD[id] = build; delete cache[id]; if (!MAP_BUILDERS.includes(id)) MAP_BUILDERS.push(id); }
export const MAP_BUILDERS = Object.keys(BUILD);
