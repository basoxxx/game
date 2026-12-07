// Assalto Baso — the two maps of the alien modes, registered with registerMap() when modes/alieni.js is
// imported. Pure data (no three.js): the sim, the nav builder, the tests and the view share it.
//   cittadella  "Isolato Sette": a city block at night, four solid buildings with accessible roofs round a
//               plaza with the district generator. Normal gravity.
//   astronave   "Ponte del Sciame": the mothership interior, a 3x3 grid of rooms behind wide doorways, a
//               reactor hall in the middle with raised pads that only low gravity lets you reach.
// map.alieni = { portals (where aliens materialise), start (co-op spawn points), gen, ants, cores, pickups, grav }
import { registerMap } from '../maps.js';

const T = 0.5;
const box = (x0, z0, x1, z1, h, m, y0 = 0, x = {}) => ({ a: [Math.min(x0, x1), y0, Math.min(z0, z1)], b: [Math.max(x0, x1), y0 + h, Math.max(z0, z1)], m, mask: 3, ...x });
function wallX(L, z, x0, x1, h, m, gaps = [], y0 = 0, t = T) {
  let cur = x0;
  for (const [ga, gb, lin] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (ga > cur) L.push(box(cur, z, ga, z + t, h, m, y0));
    if (lin != null && lin < h) L.push(box(ga, z, gb, z + t, h - lin, m, y0 + lin));
    cur = gb;
  }
  if (x1 > cur) L.push(box(cur, z, x1, z + t, h, m, y0));
}
function wallZ(L, x, z0, z1, h, m, gaps = [], y0 = 0, t = T) {
  let cur = z0;
  for (const [ga, gb, lin] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (ga > cur) L.push(box(x, cur, x + t, ga, h, m, y0));
    if (lin != null && lin < h) L.push(box(x, ga, x + t, gb, h - lin, m, y0 + lin));
    cur = gb;
  }
  if (z1 > cur) L.push(box(x, cur, x + t, z1, h, m, y0));
}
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
function outer(L, W, D, h, m) {
  L.push(box(-1, -1, W + 1, 0, h, m), box(-1, D, W + 1, D + 1, h, m), box(-1, 0, 0, D, h, m), box(W, 0, W + 1, D, h, m));
}
const container = (L, x, z, along = 'x', m = 'cont1', y0 = 0) => L.push(along === 'x' ? box(x, z, x + 6, z + 2.4, 2.6, m, y0) : box(x, z, x + 2.4, z + 6, 2.6, m, y0));
const crate = (L, x, z, s = 1.1, m = 'crate', y0 = 0) => L.push(box(x, z, x + s, z + s, s, m, y0));

// ───────────────────────── Isolato Sette: the city block
function cittadella() {
  const L = [], W = 72, D = 60;
  outer(L, W, D, 6, 'fence');
  // four corner buildings with accessible roofs (solid blocks, stairs up) and two kiosks on the north / south middle
  L.push(box(7, 7, 25, 19, 3.6, 'brick'));   stairs(L, 9, 19, 12, 26, 'n', 0, 3.6, 'stairs');
  L.push(box(47, 7, 65, 19, 4.2, 'wall'));   stairs(L, 40, 12, 47, 15, 'e', 0, 4.2, 'stairs');
  L.push(box(7, 41, 25, 53, 3.6, 'panel'));  stairs(L, 10, 34, 13, 41, 's', 0, 3.6, 'stairs');
  L.push(box(47, 41, 65, 53, 4.2, 'brick')); stairs(L, 40, 44, 47, 47, 'e', 0, 4.2, 'stairs');
  L.push(box(30, 6, 42, 14, 3, 'concrete')); stairs(L, 33, 14, 36, 20, 'n', 0, 3, 'stairs');
  L.push(box(30, 46, 42, 54, 3, 'concrete')); stairs(L, 36, 40, 39, 46, 's', 0, 3, 'stairs');
  // rooftop parapets give cover up there
  L.push(box(7, 7, 25, 7.5, 0.9, 'concrete', 3.6), box(47, 7, 65, 7.5, 0.9, 'concrete', 4.2), box(7, 52.5, 25, 53, 0.9, 'concrete', 3.6), box(47, 52.5, 65, 53, 0.9, 'concrete', 4.2));
  L.push(box(14, 11, 17, 14, 1.0, 'metal', 3.6), box(55, 11, 58, 14, 1.0, 'metal', 4.2), box(14, 46, 17, 49, 1.0, 'metal', 3.6), box(55, 46, 58, 49, 1.0, 'metal', 4.2));
  // the plaza and the generator of the district
  L.push(box(33, 27, 39, 33, 0.3, 'metal'));
  L.push(box(35, 29, 37, 31, 2.4, 'metal', 0.3), box(34.6, 28.6, 37.4, 31.4, 0.4, 'rail', 2.7));
  L.push(box(28, 24, 31, 25, 1.0, 'concrete'), box(41, 24, 44, 25, 1.0, 'concrete'), box(28, 35, 31, 36, 1.0, 'concrete'), box(41, 35, 44, 36, 1.0, 'concrete'));
  L.push(box(26, 28.5, 28.2, 33, 1.3, 'car'), box(44, 27, 46.2, 31.5, 1.3, 'car'));
  crate(L, 36, 20, 1.2, 'crate2'); crate(L, 36.2, 20, 1.0, 'crate', 1.2); crate(L, 33, 39, 1.2); crate(L, 38.5, 39.5, 1.2, 'crate2');
  // streets: containers, cars, crates for cover
  container(L, 1.5, 8, 'z', 'cont2'); container(L, 68, 44, 'z', 'cont3');
  container(L, 12, 1.5, 'x', 'cont1'); container(L, 56, 56, 'x', 'cont2');
  L.push(box(13, 27, 15.2, 31.5, 1.3, 'car'), box(57, 28, 59.2, 32.5, 1.3, 'car'), box(26, 3, 28.2, 6, 1.3, 'car'), box(44, 54, 46.2, 57, 1.3, 'car'));
  crate(L, 20, 30, 1.3, 'crate2'); crate(L, 51, 30, 1.3); crate(L, 27, 21, 1.1); crate(L, 44, 38, 1.1, 'crate2'); crate(L, 4.5, 40, 1.2); crate(L, 66, 18, 1.2, 'crate2');
  L.push(box(9, 30, 11, 31, 1.0, 'concrete'), box(61, 29, 63, 30, 1.0, 'concrete'));
  return {
    id: 'cittadella', W, D, boxes: L, sky: ['#14203a', '#3a3f6b'], fog: ['#1b2540', 26, 95], sun: [-0.3, 1, 0.45], ground: 'asphalt', night: true,
    spawns: [
      [[4, 26, -Math.PI / 2], [4, 30, -Math.PI / 2], [4, 34, -Math.PI / 2], [6, 28, -Math.PI / 2], [6, 32, -Math.PI / 2], [8, 30, -Math.PI / 2], [4, 38, -Math.PI / 2], [6, 24, -Math.PI / 2]],
      [[68, 34, Math.PI / 2], [68, 30, Math.PI / 2], [68, 26, Math.PI / 2], [66, 32, Math.PI / 2], [66, 28, Math.PI / 2], [64, 30, Math.PI / 2], [68, 22, Math.PI / 2], [66, 36, Math.PI / 2]],
    ],
    ffa: [[4, 4], [68, 4], [4, 56], [68, 56], [36, 24], [36, 38], [20, 24], [52, 36]], sites: {},
    lights: [[36, 6.5, 30, '#7dffd8', 60, 30], [16, 5.2, 24, '#ff9a5a', 40, 22], [56, 5.2, 36, '#ff9a5a', 40, 22], [16, 5.2, 36, '#8ab4ff', 35, 20], [56, 5.2, 24, '#8ab4ff', 35, 20], [36, 4.8, 4, '#b08aff', 45, 22], [36, 4.8, 56, '#b08aff', 45, 22], [4, 5, 30, '#b08aff', 40, 20], [68, 5, 30, '#b08aff', 40, 20]],
    alieni: {
      grav: 1, ceil: 10, name: 'Isolato Sette',
      portals: [{ x: 3.5, z: 30 }, { x: 68.5, z: 30 }, { x: 36, z: 3 }, { x: 36, z: 57 }],
      start: [[34, 25.5], [38, 25.5], [34, 34.5], [38, 34.5], [31, 30], [41, 30], [36, 24], [36, 36]],
      gen: { x: 36, z: 30 },
      ants: [{ x: 15, z: 30, r: 4.5 }, { x: 57, z: 30, r: 4.5 }],
      cores: [],
      pickups: [
        { k: 'plasma', x: 16, z: 15, y: 3.6 }, { k: 'raggio', x: 56, z: 15, y: 4.2 }, { k: 'gravita', x: 16, z: 45, y: 3.6 }, { k: 'plasma', x: 56, z: 45, y: 4.2 },
        { k: 'gravita', x: 36, z: 10, y: 3 }, { k: 'raggio', x: 36, z: 50, y: 3 }, { k: 'cura', x: 36, z: 22 }, { k: 'cura', x: 36, z: 38 }, { k: 'munizioni', x: 22, z: 25 }, { k: 'munizioni', x: 50, z: 35 },
      ],
    },
  };
}

// ───────────────────────── Ponte del Sciame: the mothership, low gravity
function astronave() {
  const L = [], W = 64, D = 48, H = 9;
  outer(L, W, D, H, 'hull');
  // the 3x3 grid of rooms: two long walls each way, wide doorways, offset so there are no straight sight lines
  wallZ(L, 21, 0, 16, H, 'hull', [[6, 10]]); wallZ(L, 21, 16, 32, H, 'hull', [[20, 26]]); wallZ(L, 21, 32, D, H, 'hull', [[38, 42]]);
  wallZ(L, 43, 0, 16, H, 'hull', [[6, 10]]); wallZ(L, 43, 16, 32, H, 'hull', [[22, 28]]); wallZ(L, 43, 32, D, H, 'hull', [[38, 42]]);
  wallX(L, 16, 0, 21, H, 'hull', [[8, 12]]); wallX(L, 16, 21, 43, H, 'hull', [[29, 35]]); wallX(L, 16, 43, W, H, 'hull', [[52, 56]]);
  wallX(L, 32, 0, 21, H, 'hull', [[8, 12]]); wallX(L, 32, 21, 43, H, 'hull', [[29, 35]]); wallX(L, 32, 43, W, H, 'hull', [[52, 56]]);
  // (the overhead girders are drawn by the view plugin from alieni.girders: boxes up there would be "floors" for spawning)
  // the reactor hall: the column and four raised pads (2.3 m: only low gravity gets you up there)
  L.push(box(29, 21, 35, 27, 6.5, 'hull2'), box(29.6, 21.6, 34.4, 26.4, 0.5, 'coreb', 6.5));
  for (const [x, z] of [[23, 18], [37, 18], [23, 26], [37, 26]]) L.push(box(x, z, x + 4, z + 4, 2.3, 'hull2'), box(x + 0.2, z + 0.2, x + 3.8, z + 3.8, 0.1, 'pad', 2.3));
  L.push(box(30, 17.5, 34, 18.3, 1.0, 'hull2'), box(30, 29.7, 34, 30.5, 1.0, 'hull2'));
  // the four core rooms (corners): a pedestal for the core and cargo for cover
  const ped = (x, z) => L.push(box(x - 1.6, z - 1.6, x + 1.6, z + 1.6, 1.0, 'hull2'), box(x - 1.9, z - 1.9, x + 1.9, z + 1.9, 0.25, 'pad'));
  ped(10.5, 7.5); ped(53.5, 7.5); ped(10.5, 40.5); ped(53.5, 40.5);
  for (const [x, z] of [[7, 3], [16, 12], [47, 3], [58, 12], [3, 42], [16, 35], [60, 42], [47, 35]]) crate(L, x, z, 1.4, 'crate2');
  // edge halls: cargo pods and low walls for cover, a catwalk on the sides
  for (const [x, z] of [[25, 3], [36, 11], [25, 38], [36, 33], [8, 19], [14, 26], [48, 20], [53, 29]]) L.push(box(x, z, x + 3, z + 1.2, 1.3, 'hull2'));
  for (const [x, z] of [[27, 12], [38, 4], [27, 43], [37, 40]]) crate(L, x, z, 1.2, 'cont2');
  return {
    id: 'astronave', W, D, boxes: L, sky: ['#070a18', '#26204a'], fog: ['#0d1226', 22, 80], sun: [0.2, 1, 0.3], ground: 'deck', night: true,
    spawns: [
      [[3, 20, -Math.PI / 2], [3, 22, -Math.PI / 2], [3, 24, -Math.PI / 2], [3, 26, -Math.PI / 2], [5, 21, -Math.PI / 2], [5, 23, -Math.PI / 2], [5, 25, -Math.PI / 2], [5, 27, -Math.PI / 2]],
      [[61, 20, Math.PI / 2], [61, 22, Math.PI / 2], [61, 24, Math.PI / 2], [61, 26, Math.PI / 2], [59, 21, Math.PI / 2], [59, 23, Math.PI / 2], [59, 25, Math.PI / 2], [59, 27, Math.PI / 2]],
    ],
    ffa: [[3, 3], [61, 3], [3, 45], [61, 45], [32, 12], [32, 36], [20, 24], [44, 24]], sites: {},
    lights: [[32, 7.5, 24, '#7dffd8', 90, 40], [10.5, 6, 8, '#ff7ad8', 55, 26], [53.5, 6, 8, '#ff7ad8', 55, 26], [10.5, 6, 40, '#ff7ad8', 55, 26], [53.5, 6, 40, '#ff7ad8', 55, 26], [32, 6, 6, '#8ab4ff', 45, 22], [32, 6, 42, '#8ab4ff', 45, 22], [6, 6, 24, '#b08aff', 45, 22], [58, 6, 24, '#b08aff', 45, 22]],
    alieni: {
      grav: 0.4, ceil: 7.8, name: 'Ponte del Sciame',
      portals: [{ x: 32, z: 3.5 }, { x: 3.5, z: 24 }, { x: 60.5, z: 24 }, { x: 32, z: 44.5 }],
      start: [[31, 19.4], [33, 19.4], [31, 28.4], [33, 28.4], [28.3, 24], [35.7, 24], [26, 24.5], [38, 24.5]],
      girders: [4, 12, 20, 28, 36, 44, 52, 60],
      gen: { x: 32, z: 24 }, ants: [],
      cores: [{ x: 10.5, y: 1.1, z: 7.5 }, { x: 53.5, y: 1.1, z: 7.5 }, { x: 10.5, y: 1.1, z: 40.5 }, { x: 53.5, y: 1.1, z: 40.5 }],
      pickups: [
        { k: 'plasma', x: 25, z: 20, y: 2.4 }, { k: 'raggio', x: 39, z: 20, y: 2.4 }, { k: 'gravita', x: 25, z: 28, y: 2.4 }, { k: 'gravita', x: 39, z: 28, y: 2.4 },
        { k: 'cura', x: 32, z: 10 }, { k: 'cura', x: 32, z: 38 }, { k: 'munizioni', x: 12, z: 24 }, { k: 'munizioni', x: 52, z: 24 },
      ],
    },
  };
}

registerMap('cittadella', cittadella);
registerMap('astronave', astronave);
export { cittadella, astronave };
