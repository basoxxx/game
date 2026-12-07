// Assalto Baso — "Pilota di droni": the FPV time-trial courses on the existing maps. A course is a start point for
// the racer drone and a list of rings [x, y, z, radius] flown in order, each in the direction from the previous
// ring (or the start) to the next one: prepare() derives every ring's normal from that. Medals are times in
// seconds (gold, silver, bronze) for the whole run including the penalties (+3 s per crash).
// No DOM, no three.js: the menu, the mode, the view and the tests read it.
export const CRASH_PENALTY = 3;

export const COURSES = [
  {
    id: 'porto-giro', map: 'porto', name: 'Giro dei Container', level: 1,
    sub: 'Sopra le pile di container del Porto Vecchio, in un anello largo con una picchiata finale.',
    start: [5, 2.6, 21],
    rings: [[14, 4.8, 21, 2.8], [24, 7, 13, 2.8], [33, 7.6, 22, 2.8], [44, 7.6, 28, 2.8], [52, 7.4, 20, 2.8], [44, 7.4, 8, 2.8], [30, 7.4, 8, 2.8], [18, 7.2, 14, 2.8], [10, 4.6, 24, 2.6], [14, 2.4, 30, 2.4]],
    medals: [16, 24, 38],
  },
  {
    id: 'porto-gru', map: 'porto', name: 'Gru e Magazzino', level: 3,
    sub: 'Dentro il magazzino scoperchiato, poi su fino alla gru della banchina: anelli stretti e una picchiata.',
    start: [6, 2.6, 36],
    rings: [[16, 4.6, 34, 2.4], [28, 7.2, 30, 2.4], [40, 7.6, 22, 2.4], [43, 7.2, 13.5, 2.3], [43, 3.5, 9, 2.2], [47, 6.2, 5, 2.3], [54, 8.4, 14, 2.4], [58, 12.6, 24, 2.4], [56, 13.4, 31, 2.4], [42, 9.8, 36, 2.4], [32, 5.2, 38, 2.4], [20, 3.6, 30, 2.4]],
    medals: [15, 23, 36],
  },
  {
    id: 'borgo-tetti', map: 'borgo', name: 'Tetti di Sabbia', level: 2,
    sub: 'Da una terrazza all’altra del Borgo Sabbia, sopra il mercato coperto e il grande arco.',
    start: [4, 2.6, 22],
    rings: [[13, 6.4, 21, 2.8], [22, 7.2, 12, 2.8], [30, 7.4, 6, 2.8], [38, 7, 14, 2.8], [46, 7, 24, 2.8], [53, 7.4, 32, 2.8], [44, 7, 40, 2.8], [30, 6.6, 36, 2.8], [18, 6.4, 30, 2.8], [10, 5, 22, 2.6]],
    medals: [15, 22, 35],
  },
  {
    id: 'uffici-corsia', map: 'uffici', name: 'Corsia degli Uffici', level: 2,
    sub: 'Rasoterra tra i pilastri del piano terra degli Uffici Bassi, per la porta, poi su e sopra i soppalchi.',
    start: [4, 1.6, 26],
    rings: [[10.5, 2, 25.8, 1.3], [20, 2, 26.5, 1.9], [30, 2.2, 30, 1.9], [36, 2.2, 36.5, 1.9], [45.5, 2, 36.5, 1.4], [50, 3.2, 31, 2], [50, 6.8, 20, 2.4], [40, 7.4, 10, 2.6], [24, 7.4, 12, 2.6], [10, 6.8, 22, 2.6], [6, 2.2, 31, 2]],
    medals: [26, 38, 55],
  },
];
export const courseById = (id) => COURSES.find((c) => c.id === id) || COURSES[0];
export const coursesOf = (map) => COURSES.filter((c) => c.map === map);

// rings with their normals (the flight direction through them), the yaw/pitch to draw them, and the total length
export function prepare(def) {
  const pts = [def.start, ...def.rings];
  const rings = def.rings.map((r, i) => {
    const prev = pts[i], next = def.rings[i + 1] || [r[0] + (r[0] - prev[0]), r[1] + (r[1] - prev[1]), r[2] + (r[2] - prev[2])];
    let dx = next[0] - prev[0], dy = next[1] - prev[1], dz = next[2] - prev[2];
    const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
    return { x: r[0], y: r[1], z: r[2], r: r[3], nx: dx, ny: dy, nz: dz, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy) };
  });
  let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  const first = rings[0];
  return { rings, len, startYaw: first ? first.yaw : 0 };
}
// 1 gold, 2 silver, 3 bronze, 0 none
export function medalFor(def, t) { const m = def.medals; return t <= m[0] ? 1 : t <= m[1] ? 2 : t <= m[2] ? 3 : 0; }
export const MEDAL_NAMES = ['', 'Oro', 'Argento', 'Bronzo'];
export const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${String(Math.floor((t % 1) * 10))}`;
