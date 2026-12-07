// Assalto Baso — the ninja maps (original): the Dojo del Pino (a wooden training hall in a walled garden, duels
// and training) and the Villaggio dei Tetti (a feudal village at night: tiered walkable roofs, alleys, a
// watchtower, lanterns, a palisade). Registered with registerMap; the view reads map.mats / map.deco.
// Infiltrazione extras on the village: map.inf = { start, exit, scrolls, gongs, routes (guard patrols) }.
// Stealth: on night maps map.lights are the lanterns; shade = away from them (ninja/stealth.js).
import { registerMap } from '../maps.js';
import { box, wallX, wallZ, stairs, roof, house, shed, lantern, paperLantern, tree, outer, MMATS, GROUNDS } from '../melee/build.js';

const PI = Math.PI;
export function dojo() {
  const L = [], D = [], W = 32, Dp = 28;
  outer(L, W, Dp, 3, 'intonaco');
  D.push({ t: 'cap', x0: -1, x1: W + 1, z0: -1, z1: 0, y: 3 }, { t: 'cap', x0: -1, x1: W + 1, z0: Dp, z1: Dp + 1, y: 3 }, { t: 'cap', x0: -1, x1: 0, z0: 0, z1: Dp, y: 3 }, { t: 'cap', x0: W, x1: W + 1, z0: 0, z1: Dp, y: 3 });
  // the hall: a raised wooden floor, posts, half-open sliding walls and a ceiling under a tiered roof
  const hx0 = 5, hx1 = 27, hz0 = 4, hz1 = 18, fy = 0.35;
  L.push(box(hx0, hz0, hx1, hz1, fy, 'legno2'));
  L.push(box(hx0 + 1, hz0 + 1, hx1 - 1, hz1 - 1, 0.04, 'tatami', fy));
  wallX(L, hz0, hx0, hx1, 3.6, 'carta', [[9, 12], [20, 23]], fy, 0.2);
  wallX(L, hz1 - 0.2, hx0, hx1, 3.6, 'carta', [[8, 12], [14.5, 17.5], [20, 24]], fy, 0.2);
  wallZ(L, hx0, hz0, hz1, 3.6, 'carta', [[9, 13]], fy, 0.2);
  wallZ(L, hx1 - 0.2, hz0, hz1, 3.6, 'carta', [[9, 13]], fy, 0.2);
  for (const x of [hx0, 11, 16, 21, hx1 - 0.3]) for (const z of [hz0, hz1 - 0.3]) L.push(box(x - 0.05, z - 0.05, x + 0.35, z + 0.35, 3.6, 'legno', fy));
  L.push(box(hx0 - 0.6, hz0 - 0.6, hx1 + 0.6, hz1 + 0.6, 0.3, 'legno', fy + 3.6));
  roof(L, D, hx0, hz0, hx1, hz1, fy + 3.9, 'tegole', 0.9, 'x', 3);
  // inside: weapon racks along the north wall, a low altar
  L.push(box(13, hz0 + 0.2, 19, hz0 + 0.7, 1.3, 'legno', fy), box(7, hz0 + 0.2, 9, hz0 + 0.6, 1.6, 'legno', fy), box(23, hz0 + 0.2, 25, hz0 + 0.6, 1.6, 'legno', fy));
  for (const x of [11, 21]) for (const z of [hz0, hz1]) paperLantern(D, null, x + 0.15, fy + 2.9, z + (z === hz0 ? 1 : -1));
  // the garden: stepping stones, a pond ring, training posts, pines, a well
  L.push(box(3, 21, 9, 26, 0.25, 'pietra'), box(4, 22, 8, 25, 0.06, 'roccia', 0.25));
  for (const [x, z] of [[13, 22], [16, 23.5], [19, 22]]) L.push(box(x - 0.18, z - 0.18, x + 0.18, z + 0.18, 1.6, 'legno2'));
  L.push(box(24, 21, 26.2, 23.2, 0.9, 'pietra2'));
  tree(L, D, 2.5, 2.5, 1.2, '#4f7a3e'); tree(L, D, 29.5, 2.5, 1.1, '#4f7a3e'); tree(L, D, 29, 24.5, 1.2, '#f0b4c8'); tree(L, D, 11, 25.5, 0.9, '#f0b4c8');
  lantern(L, D, null, 4, 19.5); lantern(L, D, null, 28, 19.5);
  const yE = -PI / 2, yW = PI / 2;
  return {
    id: 'dojo', W, D: Dp, boxes: L, deco: D, mats: MMATS, groundMat: GROUNDS.ghiaia, hdri: 'afternoon',
    sky: ['#cfe0ec', '#f4e6cf'], fog: ['#dfe3dc', 30, 90], sun: [0.4, 1, 0.3], ground: 'sand',
    spawns: [[[8.5, 11, yE, fy], [8.5, 14, yE, fy], [7, 8, yE, fy]], [[23.5, 11, yW, fy], [23.5, 14, yW, fy], [25, 8, yW, fy]]],
    ffa: [[8.5, 11], [23.5, 14], [16, 7], [16, 15], [8, 22], [24, 24]], sites: {},
    duel: [[11, 11, yE, fy], [21, 11, yW, fy]], dummies: [[13, 22], [16, 23.5], [19, 22]],
  };
}

export function villaggio() {
  const L = [], D = [], lights = [], W = 66, Dp = 58;
  outer(L, W, Dp, 3.6, 'legno');
  // the palisade gate (south), open
  L.push(box(29, Dp - 0.2, 30, Dp + 1.5, 4.2, 'legno'), box(36, Dp - 0.2, 37, Dp + 1.5, 4.2, 'legno'), box(29, Dp - 0.2, 37, Dp + 1.5, 0.5, 'legno', 4.2));
  L[L.findIndex((b) => b.a[2] === Dp && b.b[0] === W + 1)] = box(-1, Dp, 29, Dp + 1, 3.6, 'legno');
  L.push(box(37, Dp, W + 1, Dp + 1, 3.6, 'legno'));
  // blocks of houses between the streets: main street E-W at z 27-31, N-S at x 31-35; alleys 2.5 m
  const H = (x0, z0, x1, z1, h, o = {}) => house(L, D, x0, z0, x1, z1, h, o);
  // north-west block
  H(3, 3, 11, 9, 3, { door: ['s', 7] }); H(13.5, 3, 20, 10, 3.4, { door: ['s', 16.5], wall: 'legno2' }); H(22.5, 3, 29, 8, 2.8, { door: ['s', 25.5] });
  H(3, 12, 9, 18, 2.8, { door: ['e', 15], wall: 'legno2' }); H(11.5, 13, 18.5, 18.5, 3, { door: ['e', 16] });
  shed(L, D, 21, 12, 28.5, 18, 2.6, 'e', { roof: 'paglia' });
  H(3, 20.5, 10, 25, 2.8, { door: ['s', 6.5] }); H(12.5, 21, 20, 25, 3.2, { door: ['s', 16], wall: 'legno2' }); H(22.5, 21, 28.5, 25, 2.8, { door: ['s', 25] });
  // north-east block (the inn: tall, two tiers)
  H(37.5, 3, 50, 12, 4.4, { door: ['s', 44], tiers: 3, wall: 'legno2' }); H(52.5, 3, 63, 9, 3, { door: ['s', 57] });
  H(37.5, 14.5, 44, 20, 2.8, { door: ['w', 17] }); shed(L, D, 46.5, 14.5, 54, 20, 2.6, 'n', { roof: 'paglia' }); H(56.5, 12, 63, 19, 3.2, { door: ['w', 15.5] });
  H(37.5, 22.5, 45, 25, 2.6, {}); H(47.5, 22, 55, 25, 2.8, {}); H(57.5, 21.5, 63, 25, 2.8, {});
  // south-west block
  H(3, 33, 10, 39, 3, { door: ['n', 6.5] }); H(12.5, 33, 19, 38, 2.8, { door: ['n', 15.5], wall: 'legno2' }); shed(L, D, 21.5, 33, 28.5, 38.5, 2.6, 's', { roof: 'paglia' });
  H(3, 41.5, 9, 48, 3.2, { door: ['e', 44] }); H(11.5, 41, 19, 48, 3, { door: ['n', 15] }); H(21.5, 41, 28.5, 46, 2.8, { door: ['n', 25] });
  H(3, 50.5, 13, 55.5, 2.8, {}); H(15.5, 50.5, 26, 55.5, 2.8, {});
  // south-east block (the storehouse, a garden with a pond)
  H(37.5, 33, 47, 41, 3.6, { door: ['n', 42], wall: 'legno2' }); H(49.5, 33, 56, 39, 2.8, { door: ['n', 52.5] }); H(58.5, 33, 63, 40, 3, { door: ['w', 36.5] });
  L.push(box(40, 45, 50, 52, 0.3, 'pietra'), box(41, 46, 49, 51, 0.05, 'roccia', 0.3));
  tree(L, D, 53, 47, 1.2, '#f0b4c8'); tree(L, D, 58, 52, 1.1, '#f0b4c8'); tree(L, D, 39, 54, 1, '#5d8a48');
  H(52.5, 42, 63, 45, 2.6, {}); H(55, 48.5, 63, 55.5, 3, { door: ['w', 52] });
  // the square: a well, the notice board, the watchtower (stairs up to 3.5 m)
  L.push(box(31.6, 27.6, 34.4, 30.4, 0.9, 'pietra2'));
  // the tower: posts, a floor at 3.5 m under a small roof, a railing open to the south, stairs of whole-metre steps
  L.push(box(29.5, 13, 31, 14.5, 3.2, 'legno'), box(35, 13, 36.5, 14.5, 3.2, 'legno'), box(29.5, 18.5, 31, 20, 3.2, 'legno'), box(35, 18.5, 36.5, 20, 3.2, 'legno'));
  L.push(box(29.5, 13, 36.5, 20, 0.3, 'legno2', 3.2)); roof(L, D, 29.5, 13, 36.5, 20, 5.4, 'tegole', 0.4, 'x', 2);
  L.push(box(29.3, 12.8, 36.7, 13, 1, 'legno', 3.5), box(29.3, 19.8, 31.1, 20, 1, 'legno', 3.5), box(34.9, 19.8, 36.7, 20, 1, 'legno', 3.5), box(36.5, 13, 36.7, 20, 1, 'legno', 3.5), box(29.3, 13, 29.5, 20, 1, 'legno', 3.5));
  for (let k = 0; k < 7; k++) L.push(box(31.2, 26 - k, 34.8, 27 - k, 0.5 * (k + 1), 'legno2'));
  // climbing aids: crates and barrels against walls
  for (const [x, z, s] of [[11.1, 9.5, 1.2], [20.5, 10.5, 1.1], [28.6, 21.2, 1.2], [36.8, 10.5, 1.2], [44.5, 20.5, 1.1], [10.2, 33, 1.2], [19.6, 38.6, 1.1], [47.2, 33, 1.2], [56.2, 39.2, 1.1], [26.4, 25.3, 1.2], [9.3, 48.3, 1.2], [63, 25.5, 1.2]]) L.push(box(x - s / 2, z - s / 2, x + s / 2, z + s / 2, s, 'legno2'));
  // lanterns: the square, the main street, the gate, a few alleys (the rest is in shadow)
  for (const [x, z] of [[30.5, 26.6], [35.5, 31.4], [30.5, 56.5], [35.5, 56.5], [18, 31.4], [48, 26.6], [33, 9.5], [8, 31.4], [58, 31.4], [33, 45]]) lantern(L, D, lights, x, z);
  for (const [x, y, z] of [[7, 2.4, 9.4], [44, 3.6, 12.4], [16.5, 2.6, 10.4], [42, 2.8, 32.6], [15.5, 2.4, 32.6]]) paperLantern(D, lights, x, y, z);
  // Infiltrazione: start at the gate (outside the lanterns' reach), scrolls, gongs, the guards' patrols
  const inf = {
    start: [[33, 56.4, 0], [31.6, 56.4, 0], [34.4, 56.4, 0], [33, 55, 0]],
    exit: { x0: 30, z0: 54.5, x1: 36, z1: 58 },
    scrolls: [{ id: 0, x: 25, y: 0.1, z: 15, name: 'Rotolo del Vento' }, { id: 1, x: 33, y: 3.6, z: 16.2, name: 'Rotolo della Luna' }, { id: 2, x: 50.2, y: 0.1, z: 17.5, name: 'Rotolo del Fuoco' }, { id: 3, x: 25, y: 0.1, z: 36, name: 'Rotolo dell’Acqua' }],
    gongs: [{ x: 31.4, z: 31.4 }, { x: 44, z: 13 }],
    routes: [
      [[33, 50], [33, 33], [20, 29], [33, 33]], [[5, 29], [30, 29], [30, 11], [21, 11]], [[36, 29], [64, 29], [64, 11], [52, 11]],
      [[11.5, 20], [21, 19.5], [21, 11], [11.5, 11]], [[36, 21], [56, 21], [55.5, 12]], [[10, 40], [28, 40], [28, 49], [10, 49]],
      [[36, 42], [52, 42], [52, 47], [36, 47]], [[33, 26.5], [33, 16, 3.5]],
    ],
  };
  return {
    id: 'villaggio', W, D: Dp, boxes: L, deco: D, mats: MMATS, groundMat: GROUNDS.terra, hdri: 'night', night: true, lights,
    sky: ['#1d2140', '#4a3d62'], fog: ['#262a44', 16, 62], sun: [-0.3, 1, 0.4], ground: 'sand',
    spawns: [[[2, 29, -PI / 2], [2, 30.5, -PI / 2], [4, 27.5, -PI / 2], [4, 31.5, -PI / 2], [1.5, 26.5, -PI / 2]], [[64, 29, PI / 2], [64, 30.5, PI / 2], [62, 27.5, PI / 2], [62, 31.5, PI / 2], [64.5, 26.5, PI / 2]]],
    ffa: [[2, 29], [64, 29], [33, 2], [33, 50], [20, 29], [46, 29], [30, 22], [12, 49.3], [55, 46.5]], sites: {}, inf,
  };
}

registerMap('dojo', dojo);
registerMap('villaggio', villaggio);
