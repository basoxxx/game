// Assalto Baso — the samurai maps (original), built from boxes with melee/build.js:
//   tempio     Tempio della Gru: a walled temple courtyard. A hall on a stone platform, a pagoda, a bell
//              pavilion, a raked garden, a torii and the sand ring of the honour duels.
//   bambu      Foresta di Bambù: dense bamboo groves cut by paths, a shrine in the central clearing, a farmhouse.
//              map.ronin = { start, gates } for the Ronin waves (the bandits come out of the gates).
//   castello   Castello dell’Airone: a field, the outer wall with its gate, the outer courtyard, the inner wall with
//              the second gate, the keep on its stone base. map.siege = { gates, keep, atk, atkFwd, def, defKeep }.
// Stairs are whole-metre steps of at most 0.5 m so the nav graph and the step-up both take them.
import { registerMap } from '../maps.js';
import { box, wallX, wallZ, roof, house, shed, lantern, bamboo, tree, outer, mrng, MMATS, GROUNDS } from '../melee/build.js';

const PI = Math.PI;
const caps = (D, W, Dp, y) => D.push({ t: 'cap', x0: -1, x1: W + 1, z0: -1, z1: 0, y }, { t: 'cap', x0: -1, x1: W + 1, z0: Dp, z1: Dp + 1, y }, { t: 'cap', x0: -1, x1: 0, z0: 0, z1: Dp, y }, { t: 'cap', x0: W, x1: W + 1, z0: 0, z1: Dp, y });
// steps of 1 m and 0.5 m rise, rising toward dir ('n': toward -z, 's': +z, 'e': +x, 'w': -x), from (x0, z0) for n steps
function steps(L, x0, z0, w, n, dir, m = 'pietra2', rise = 0.5, base = 0) {
  for (let k = 0; k < n; k++) {
    const top = base + rise * (k + 1);
    if (dir === 'n') L.push(box(x0, z0 - k - 1, x0 + w, z0 - k, top, m));
    else if (dir === 's') L.push(box(x0, z0 + k, x0 + w, z0 + k + 1, top, m));
    else if (dir === 'e') L.push(box(x0 + k, z0, x0 + k + 1, z0 + w, top, m));
    else L.push(box(x0 - k - 1, z0, x0 - k, z0 + w, top, m));
  }
}
const torii = (L, D, x, z, w, h, ax = 'x') => {
  D.push({ t: 'torii', x, z, w, h, ax });
  for (const s of [-1, 1]) { const px = ax === 'x' ? x + s * w / 2 : x, pz = ax === 'x' ? z : z + s * w / 2; L.push(box(px - 0.2, pz - 0.2, px + 0.2, pz + 0.2, h, 'lacca')); }
};

export function tempio() {
  const L = [], D = [], W = 48, Dp = 44;
  outer(L, W, Dp, 2.6, 'intonaco'); caps(D, W, Dp, 2.6);
  // the hall on its platform (1.2 m), stairs at the front, open to the south
  const fy = 1.2;
  L.push(box(12, 3, 36, 13, fy, 'pietra2'));
  steps(L, 20, 15, 8, 2, 'n', 'pietra2', 0.4);   // z 14-15 → 0.4, z 13-14 → 0.8 (the platform is 1.2)
  wallX(L, 3, 13, 35, 3.4, 'legno', [], fy, 0.3);
  wallZ(L, 13, 3, 12.5, 3.4, 'carta', [[7, 9]], fy, 0.25);
  wallZ(L, 34.75, 3, 12.5, 3.4, 'carta', [[7, 9]], fy, 0.25);
  for (const x of [13, 18, 23, 25, 30, 34.7]) L.push(box(x, 12.2, x + 0.3, 12.5, 3.4, 'lacca', fy));
  roof(L, D, 13, 3, 35, 12.5, fy + 3.4, 'tegole2', 0.9, 'x', 3);
  L.push(box(21, 4, 27, 5, 1, 'lacca', fy), box(15, 3.4, 16.4, 4, 1.6, 'legno', fy), box(31.6, 3.4, 33, 4, 1.6, 'legno', fy));
  // the pagoda (east): three tiers, each roof walkable
  L.push(box(38, 16, 45, 23, 3, 'intonaco')); roof(L, D, 38, 16, 45, 23, 3, 'tegole', 0.6, 'x', 2);
  L.push(box(39.5, 17.5, 43.5, 21.5, 2.4, 'intonaco', 3.84)); roof(L, D, 39.5, 17.5, 43.5, 21.5, 6.24, 'tegole', 0.5, 'x', 2);
  L.push(box(40.5, 18.5, 42.5, 20.5, 2, 'intonaco', 7.08)); roof(L, D, 40.5, 18.5, 42.5, 20.5, 9.08, 'tegole', 0.4, 'x', 1);
  // the bell pavilion (west): four posts, a roof, the bell
  for (const [x, z] of [[4, 17], [9.6, 17], [4, 22.6], [9.6, 22.6]]) L.push(box(x, z, x + 0.4, z + 0.4, 3, 'lacca'));
  roof(L, D, 4, 17, 10, 23, 3, 'tegole2', 0.5, 'x', 2);
  L.push(box(6.5, 19.5, 7.5, 20.5, 1.1, 'ferro', 1.7));
  // the raked garden (west) with its rocks, the path, the sand ring of the duels
  L.push(box(3, 27, 12, 37, 0.03, 'pietra'), box(5, 29, 6.6, 30.4, 0.8, 'roccia'), box(8.4, 32.5, 9.6, 33.6, 1.1, 'roccia'), box(4.5, 34, 5.4, 35, 0.5, 'roccia'));
  L.push(box(22, 15, 26, 43, 0.03, 'pietra'), box(17, 21, 31, 31, 0.04, 'terra'));
  for (const [x, z] of [[17, 21], [31, 21], [17, 31], [31, 31]]) L.push(box(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.5, 'pietra2'));
  D.push({ t: 'flag', x: 16.6, z: 26, h: 3.2, c: '#f2efe6', yaw: PI / 2 }, { t: 'flag', x: 31.4, z: 26, h: 3.2, c: '#b3372c', yaw: -PI / 2 });
  for (const [x, z] of [[19, 17.5], [29, 17.5], [19, 35], [29, 35]]) lantern(L, D, null, x, z);
  torii(L, D, 24, 39, 6, 4.4);
  tree(L, D, 6, 40, 1.1, '#f0b4c8'); tree(L, D, 42, 33, 1.2, '#f0b4c8'); tree(L, D, 40, 40.5, 1, '#f0b4c8'); tree(L, D, 14, 38, 0.9, '#5d8a48');
  tree(L, D, 44.5, 5, 1.2, '#4f7a3e'); tree(L, D, 3.5, 5, 1.1, '#4f7a3e'); tree(L, D, 34, 37, 0.9, '#f0b4c8');
  const yN = 0, yS = PI;
  return {
    id: 'tempio', W, D: Dp, boxes: L, deco: D, mats: MMATS, groundMat: GROUNDS.ghiaia, hdri: 'afternoon',
    sky: ['#e9c9a4', '#f6e4cc'], fog: ['#ead7c0', 30, 95], sun: [-0.5, 0.8, 0.35], ground: 'sand',
    spawns: [[[22, 41.5, yN], [26, 41.5, yN], [20, 40, yN], [28, 40, yN], [24, 42.5, yN]], [[20, 11, yS, fy], [28, 11, yS, fy], [16, 9, yS, fy], [32, 9, yS, fy], [24, 8, yS, fy]]],
    ffa: [[24, 41], [24, 10, 0, fy], [7, 25], [42, 27], [14, 33], [36, 33], [44, 12], [4, 12]], sites: {},
    duel: [[24, 30, yN], [24, 22, yS]],
  };
}

export function bambu() {
  const L = [], D = [], W = 60, Dp = 56, rnd = mrng(7331);
  outer(L, W, Dp, 2.6, 'siepe'); caps(D, W, Dp, 2.6);
  // paths (polylines, 2.4 m clear each side) and clearings where no bamboo grows
  const paths = [[[30, 54], [30, 40], [30, 28]], [[30, 28], [19, 21], [11, 12], [3, 3]], [[30, 28], [43, 21], [51, 11], [57, 3]], [[30, 28], [44, 38], [50, 46]], [[2, 28], [16, 30], [30, 28]], [[30, 28], [45, 30], [58, 28]], [[3, 53], [12, 44], [16, 30]], [[57, 53], [50, 46]]];
  const clear = [[30, 27, 8.5], [11, 12, 5], [48, 44, 6.5], [4, 28, 4], [56, 28, 4], [3, 3, 3.5], [57, 3, 3.5], [3, 53, 3.5], [57, 53, 3.5], [30, 53, 3.5]];
  const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const open = (x, z) => clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r) || paths.some((P) => P.some((a, i) => i > 0 && segD(x, z, P[i - 1], a) < 2.4));
  for (let z = 2.2; z < Dp - 1.5; z += 2.7) for (let x = 2.2 + ((z * 7) % 1.3); x < W - 1.5; x += 2.7) {
    const jx = x + (rnd() - 0.5) * 1.2, jz = z + (rnd() - 0.5) * 1.2;
    if (open(jx, jz) || rnd() < 0.18) continue;
    bamboo(L, D, jx, jz, rnd, 7 + rnd() * 4);
  }
  // the shrine: a stone base, posts, a roof, a torii and two lanterns
  L.push(box(26, 20, 34, 24.5, 0.5, 'pietra2'));
  for (const [x, z] of [[26.4, 20.4], [33.2, 20.4], [26.4, 23.7], [33.2, 23.7]]) L.push(box(x, z, x + 0.4, z + 0.4, 2.6, 'lacca', 0.5));
  L.push(box(26.4, 20.2, 33.6, 20.6, 2.6, 'legno', 0.5));
  roof(L, D, 26, 20, 34, 24.5, 3.1, 'tegole2', 0.6, 'x', 2);
  L.push(box(29.2, 20.8, 30.8, 21.6, 0.9, 'legno2', 0.5));
  torii(L, D, 30, 31, 4.4, 3.8);
  lantern(L, D, null, 27, 29.5); lantern(L, D, null, 33, 29.5);
  // the farmhouse (south-east clearing), a woodpile, a cart
  house(L, D, 45, 40.5, 51, 45, 2.8, { door: ['s', 48], wall: 'legno2' });
  L.push(box(52, 42, 53.2, 44.5, 1, 'legno'), box(44, 47, 47, 48.4, 1.1, 'legno2'));
  // rocks along the paths
  for (const [x, z, s] of [[24, 36, 1.2], [38, 25, 1], [14, 25, 1.1], [20, 46, 0.9], [44, 14, 1]]) L.push(box(x - s / 2, z - s / 2, x + s / 2, z + s / 2, s * 0.8, 'roccia'));
  tree(L, D, 9, 14.5, 1.1, '#f0b4c8'); tree(L, D, 34.5, 34, 1, '#f0b4c8');
  const yE = -PI / 2, yW = PI / 2;
  return {
    id: 'bambu', W, D: Dp, boxes: L, deco: D, mats: MMATS, groundMat: GROUNDS.muschio, hdri: 'afternoon',
    sky: ['#bcd3b0', '#e6eed8'], fog: ['#b7c8a4', 14, 64], sun: [0.3, 1, 0.5], ground: 'sand',
    spawns: [[[3, 28, yE], [5, 26.5, yE], [5, 29.5, yE], [3, 30.5, yE], [3.5, 25.5, yE]], [[57, 28, yW], [55, 26.5, yW], [55, 29.5, yW], [57, 30.5, yW], [56.5, 25.5, yW]]],
    ffa: [[30, 32], [11, 12], [48, 48.5], [4, 28], [56, 28], [30, 52], [16, 30], [44, 21]], sites: {},
    duel: [[30, 33, 0], [30, 26, PI]],
    ronin: { start: [[28.5, 33.5, 0], [31.5, 33.5, 0], [30, 35, 0], [26, 28, 0], [34, 28, 0]], gates: [[3, 3], [57, 3], [3, 53], [57, 53], [30, 53], [56, 28], [4, 28]] },
  };
}

export function castello() {
  const L = [], D = [], W = 64, Dp = 74;
  outer(L, W, Dp, 2.4, 'siepe'); caps(D, W, Dp, 2.4);
  const WH = 4.5;
  // the outer wall: south (with the gate), sides and north; a walk on top (2 m) with merlons on the outside
  L.push(box(4, 50, 29, 52, WH, 'pietra2'), box(35, 50, 60, 52, WH, 'pietra2'), box(29, 50, 35, 52, 0.5, 'pietra2', WH));
  L.push(box(28.4, 49.6, 29.6, 52.4, WH + 1.2, 'legno'), box(34.4, 49.6, 35.6, 52.4, WH + 1.2, 'legno'));
  L.push(box(29.6, 50.4, 34.4, 51.6, WH, 'legno', 0, { door: 'porta1' }));
  L.push(box(4, 4, 6, 50, WH, 'pietra2'), box(58, 4, 60, 50, WH, 'pietra2'), box(4, 4, 60, 6, WH, 'pietra2'));
  for (let x = 4.5; x < 59.5; x += 2) if (x < 28 || x > 35.5) L.push(box(x, 51.65, x + 1, 52, 0.9, 'pietra2', WH));
  // stairs up onto the south wall, inside, at both ends
  steps(L, 17, 48, 2, 9, 'w', 'pietra2'); steps(L, 47, 48, 2, 9, 'e', 'pietra2');
  // the inner wall with the second gate
  L.push(box(6, 24, 29, 26, 4, 'intonaco'), box(35, 24, 58, 26, 4, 'intonaco'), box(29, 24, 35, 26, 0.4, 'legno', 4));
  L.push(box(28.4, 23.6, 29.6, 26.4, 4.8, 'legno'), box(34.4, 23.6, 35.6, 26.4, 4.8, 'legno'));
  L.push(box(29.6, 24.4, 34.4, 25.6, 4, 'legno', 0, { door: 'porta2' }));
  steps(L, 20, 26, 2, 8, 'w', 'pietra2'); steps(L, 44, 26, 2, 8, 'e', 'pietra2');
  // the keep: a stone base (2.5 m) with stairs, the walled hall on it (the room to hold), two roofs above
  const ky = 2.5;
  L.push(box(24, 8, 40, 18, ky, 'pietra2'));
  steps(L, 30, 23, 4, 5, 'n', 'pietra2');
  wallX(L, 8.6, 24.6, 39.4, 3.5, 'intonaco', [], ky, 0.4);
  wallX(L, 17, 24.6, 39.4, 3.5, 'intonaco', [[30.2, 33.8]], ky, 0.4);
  wallZ(L, 24.6, 8.6, 17.4, 3.5, 'intonaco', [[12, 14]], ky, 0.4);
  wallZ(L, 39, 8.6, 17.4, 3.5, 'intonaco', [[12, 14]], ky, 0.4);
  roof(L, D, 24.6, 8.6, 39.4, 17.4, ky + 3.5, 'tegole', 0.8, 'x', 2);
  L.push(box(28, 10.5, 36, 15.5, 2.6, 'intonaco', ky + 3.5 + 0.84)); roof(L, D, 28, 10.5, 36, 15.5, ky + 3.5 + 0.84 + 2.6, 'tegole', 0.6, 'x', 2);
  D.push({ t: 'flag', x: 24, z: 8, h: 6, c: '#f2efe6', yaw: 0 }, { t: 'flag', x: 40, z: 8, h: 6, c: '#f2efe6', yaw: 0 });
  // the inner bailey: a storehouse, a well; the outer courtyard: stables, a storehouse, carts, trees
  house(L, D, 8, 9, 15, 15, 3, { door: ['e', 12], wall: 'intonaco' }); L.push(box(46, 12, 48.4, 14.4, 0.9, 'pietra2'));
  shed(L, D, 8, 34, 17, 40, 2.8, 'e', { roof: 'tegole' }); house(L, D, 47, 33, 55, 40, 3.2, { door: ['w', 36.5], wall: 'legno2' });
  L.push(box(22, 40, 24.5, 41.4, 1.1, 'legno2'), box(40, 31, 42.4, 32.4, 1.1, 'legno2'), box(36, 44, 37.4, 45.4, 1, 'legno'));
  tree(L, D, 20, 31, 1.1, '#f0b4c8'); tree(L, D, 44, 44, 1, '#f0b4c8'); tree(L, D, 19, 12, 1, '#f0b4c8'); tree(L, D, 45, 19, 1, '#5d8a48');
  // the field outside: wooden shields, rocks, the attackers' camp
  for (const [x, z] of [[20, 58], [44, 58], [26, 62], [38, 62], [14, 64], [50, 64]]) L.push(box(x - 1.2, z - 0.15, x + 1.2, z + 0.15, 1.6, 'legno'));
  for (const [x, z, s] of [[8, 58, 1.4], [56, 58, 1.2], [31, 60, 0.8]]) L.push(box(x - s / 2, z - s / 2, x + s / 2, z + s / 2, s * 0.8, 'roccia'));
  shed(L, D, 4, 66, 12, 71, 2.4, 'n', { roof: 'paglia', wall: 'carta' }); shed(L, D, 52, 66, 60, 71, 2.4, 'n', { roof: 'paglia', wall: 'carta' });
  D.push({ t: 'flag', x: 14, z: 68, h: 3.6, c: '#3a5fa8', yaw: 0 }, { t: 'flag', x: 50, z: 68, h: 3.6, c: '#3a5fa8', yaw: 0 });
  lantern(L, D, null, 26, 47); lantern(L, D, null, 38, 47); lantern(L, D, null, 26, 21); lantern(L, D, null, 38, 21);
  const yN = 0, yS = PI;
  const atk = [[28, 69, yN], [32, 69, yN], [36, 69, yN], [24, 70, yN], [40, 70, yN], [30, 71, yN], [34, 71, yN], [20, 70, yN]];
  const atkFwd = [[26, 44, yN], [30, 45, yN], [34, 45, yN], [38, 44, yN], [22, 46, yN], [42, 46, yN]];
  const def = [[26, 30, yS], [32, 32, yS], [38, 30, yS], [20, 22, yS], [44, 22, yS], [22, 20, yS], [42, 20, yS], [18, 18, yS]];
  const defKeep = [[27, 11, yS, ky], [37, 11, yS, ky], [32, 10, yS, ky], [27, 15, yS, ky], [37, 15, yS, ky]];
  return {
    id: 'castello', W, D: Dp, boxes: L, deco: D, mats: MMATS, groundMat: GROUNDS.erba, hdri: 'afternoon',
    sky: ['#b8cde0', '#f0e2c8'], fog: ['#d6dccf', 34, 110], sun: [0.45, 0.9, 0.5], ground: 'sand',
    spawns: [atk, def], ffa: [[32, 66], [32, 40], [20, 30], [44, 30], [22, 19], [12, 46], [52, 46]], sites: {},
    siege: {
      gates: [{ id: 'porta1', name: 'Porta esterna', x0: 29.6, z0: 50.4, x1: 34.4, z1: 51.6, h: WH, hp: 600, front: [32, 53.2] }, { id: 'porta2', name: 'Porta interna', x0: 29.6, z0: 24.4, x1: 34.4, z1: 25.6, h: 4, hp: 600, front: [32, 27.2] }],
      keep: { x: 32, y: ky, z: 13, r: 3.2 }, atk, atkFwd, def, defKeep,
    },
  };
}

registerMap('tempio', tempio);
registerMap('bambu', bambu);
registerMap('castello', castello);
