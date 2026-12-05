// Raffica — the six arenas as data (no DOM, no three.js). Ground plane coordinates: x to the right, y
// towards the camera (the view maps y to world z). Walls are axis-aligned boxes { x, y, hw, hh } (centre
// and half sizes); the outer border is added by the simulation. Hazards:
//   pits      boxes you fall into (player: damage and back to safe ground, Guasti: gone)
//   conveyors boxes that drag everything along (dx, dy) at spd
//   crushers  boxes that slam every period (telegraph 1 s, deadly 0.25 s)
//   vents     circles that blow plasma every period (telegraph 1 s, live 1.4 s)
//   barrels   explosive barrels (shoot them)
//   laser     a beam rotating around a point
//   airlock   every period the hatch opens and pushes everything along dx
// gates: where the Guasti come in · starts: player spawn points · flow: use the BFS flow field
export const ARENAS = {
  serra: {
    W: 34, H: 24, flow: false,
    walls: [{ x: -9, y: -5, hw: 1.6, hh: 0.8 }, { x: 9, y: -5, hw: 1.6, hh: 0.8 }, { x: -9, y: 5, hw: 1.6, hh: 0.8 }, { x: 9, y: 5, hw: 1.6, hh: 0.8 }, { x: 0, y: 0, hw: 0.9, hh: 0.9, round: true }],
    vents: [], pits: [], conveyors: [], crushers: [], barrels: [],
    gates: [[-15.5, -9], [-15.5, 0], [-15.5, 9], [15.5, -9], [15.5, 0], [15.5, 9], [-6, -10.5], [6, -10.5], [-6, 10.5], [6, 10.5]],
    starts: [[0, 3.5], [-2, 4.5], [2, 4.5], [0, 6]],
    pal: { floor: '#0e2a1c', grid: '#3dff9a', wall: '#1d3b2b', top: '#7dff5a', glow: '#7dff5a', sky: '#04110b', fog: '#071a10', prop: '#2e7d3a' },
  },
  magazzino: {
    W: 34, H: 24, flow: true,
    walls: [
      { x: -10, y: -6, hw: 1.6, hh: 1.6 }, { x: -7, y: -6, hw: 0.8, hh: 0.8 }, { x: 10, y: 6, hw: 1.6, hh: 1.6 }, { x: 7, y: 6, hw: 0.8, hh: 0.8 },
      { x: -10, y: 6.5, hw: 1.2, hh: 2.2 }, { x: 10, y: -6.5, hw: 1.2, hh: 2.2 }, { x: -2.5, y: -7, hw: 2.4, hh: 0.8 }, { x: 2.5, y: 7, hw: 2.4, hh: 0.8 },
      { x: 0, y: 0, hw: 1.2, hh: 1.2 }, { x: -5, y: 1.5, hw: 0.8, hh: 0.8 }, { x: 5, y: -1.5, hw: 0.8, hh: 0.8 },
    ],
    vents: [], pits: [], conveyors: [], crushers: [],
    barrels: [[-4, -3.5], [4, 3.5], [-13, 0], [13, 0], [-6, 8.5], [6, -8.5], [0, -4], [0, 4]],
    gates: [[-15.5, -9], [-15.5, 0], [-15.5, 9.5], [15.5, -9.5], [15.5, 0], [15.5, 9], [-5, -10.5], [6, -10.5], [-6, 10.5], [5, 10.5]],
    starts: [[0, 3], [-2, 3.5], [2, 3.5], [0, -3]],
    pal: { floor: '#24180c', grid: '#ffb21f', wall: '#5a3a1a', top: '#ffb21f', glow: '#ffb21f', sky: '#100904', fog: '#160d05', prop: '#8a5a2a' },
  },
  reattore: {
    W: 32, H: 24, flow: false,
    walls: [{ x: -8, y: -5.5, hw: 1, hh: 1, round: true }, { x: 8, y: -5.5, hw: 1, hh: 1, round: true }, { x: -8, y: 5.5, hw: 1, hh: 1, round: true }, { x: 8, y: 5.5, hw: 1, hh: 1, round: true }, { x: 0, y: 0, hw: 1.1, hh: 1.1, round: true }],
    vents: [], pits: [], conveyors: [], crushers: [], barrels: [],
    laser: { x: 0, y: 0, len: 9.5, spd: 0.55, dmg: 18 },
    gates: [[-14.5, -9], [-14.5, 0], [-14.5, 9], [14.5, -9], [14.5, 0], [14.5, 9], [-4, -10.5], [4, -10.5], [-4, 10.5], [4, 10.5]],
    starts: [[0, 7], [-2.5, 7], [2.5, 7], [0, -7]],
    pal: { floor: '#081a26', grid: '#36e0ff', wall: '#14334a', top: '#36e0ff', glow: '#36e0ff', sky: '#020a12', fog: '#04101a', prop: '#1f5a7a' },
  },
  condotti: {
    W: 36, H: 26, flow: true,
    walls: [{ x: -10.5, y: -4.5, hw: 6.5, hh: 0.5 }, { x: 10.5, y: -4.5, hw: 6.5, hh: 0.5 }, { x: -10.5, y: 4.5, hw: 6.5, hh: 0.5 }, { x: 10.5, y: 4.5, hw: 6.5, hh: 0.5 }, { x: 0, y: -10, hw: 0.5, hh: 2.5 }, { x: 0, y: 10, hw: 0.5, hh: 2.5 }],
    vents: [], pits: [], barrels: [[-14, 0], [14, 0]],
    conveyors: [{ x: -8, y: -8.5, hw: 7, hh: 1.4, dx: 1, dy: 0, spd: 3.2 }, { x: 8, y: 8.5, hw: 7, hh: 1.4, dx: -1, dy: 0, spd: 3.2 }],
    crushers: [{ x: -9, y: 0, hw: 1.6, hh: 1.6, period: 4.2, phase: 0 }, { x: 9, y: 0, hw: 1.6, hh: 1.6, period: 4.2, phase: 2.1 }],
    gates: [[-16.5, -8.5], [-16.5, 0], [-16.5, 8.5], [16.5, -8.5], [16.5, 0], [16.5, 8.5], [-8, -11.5], [8, -11.5], [-8, 11.5], [8, 11.5]],
    starts: [[0, 1.5], [-2, 1.5], [2, 1.5], [0, -1.5]],
    pal: { floor: '#1c0c22', grid: '#ff4fd8', wall: '#3a1a48', top: '#ff4fd8', glow: '#ff4fd8', sky: '#0b0410', fog: '#120618', prop: '#6a2a7a' },
  },
  hangar: {
    W: 36, H: 26, flow: true,
    walls: [{ x: -14, y: -9, hw: 1.5, hh: 1.5 }, { x: -14, y: 9, hw: 1.5, hh: 1.5 }],
    pits: [{ x: -7, y: 0, hw: 2.2, hh: 3.4 }, { x: 7, y: 0, hw: 2.2, hh: 3.4 }, { x: 0, y: -8, hw: 3.2, hh: 1.4 }],
    vents: [], conveyors: [], crushers: [], barrels: [[-3, 6], [3, 6], [-12, 0]],
    airlock: { dx: 1, period: 17, warn: 2.6, live: 2.6, force: 7 },
    gates: [[-16.5, -5], [-16.5, 5], [-10, -11.5], [-3, -11.5], [6, -11.5], [12, -11.5], [-10, 11.5], [0, 11.5], [10, 11.5], [16.5, -10], [16.5, 10]],
    starts: [[0, 4], [-2.5, 4], [2.5, 4], [0, 9]],
    pal: { floor: '#10142a', grid: '#7d8cff', wall: '#242a52', top: '#7d8cff', glow: '#7d8cff', sky: '#05060f', fog: '#080a18', prop: '#3a4280' },
  },
  nucleo: {
    W: 30, H: 30, round: 13.5, flow: false,
    walls: [], pits: [], conveyors: [], crushers: [], barrels: [],
    vents: [{ x: -7, y: -4, r: 1.6, period: 7, phase: 0 }, { x: 7, y: -4, r: 1.6, period: 7, phase: 2.3 }, { x: 0, y: 8, r: 1.6, period: 7, phase: 4.6 }, { x: -7, y: 6, r: 1.3, period: 9, phase: 1.1 }, { x: 7, y: 6, r: 1.3, period: 9, phase: 5.6 }],
    gates: Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2 + 0.31; return [Math.cos(a) * 12.2, Math.sin(a) * 12.2]; }),
    starts: [[0, 8.5], [-2.5, 9], [2.5, 9], [0, 11]],
    pal: { floor: '#200a06', grid: '#ff5b2e', wall: '#4a1a10', top: '#ff5b2e', glow: '#ff5b2e', sky: '#0d0302', fog: '#140503', prop: '#7a2a14' },
  },
};

// flow-field grid resolution (cells per unit = 1)
export const CELL = 1;
