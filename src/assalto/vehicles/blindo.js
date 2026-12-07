// Assalto Baso — the Tasso: a light armoured car. Slower and heavier than the Grillo, bullets barely scratch it
// (the Martello launcher, mines and grenades do the work), a manned turret with a Mitragliera on the roof and
// two passengers in the back. Everyone aboard sits inside the hull (hidden: only its destruction hurts them).
// Model: vehicles/models.js ('blindo').
import { Wheeled } from './wheeled.js';
import { registerVehicle } from './base.js';

export class Blindo extends Wheeled {
  static kind = 'blindo';
  static NAME = 'Tasso';
  static size = [1.22, 2.25, 2.75];
  static hp = 900;
  static RESIST = { bullet: 0.06, blast: 0.9 };
  static MASS = 2.2;
  static CREW_DMG = 160;
  static WHEELS = { base: 3.4, track: 2.06, r: 0.55 };
  static ENGINE = { ...Wheeled.ENGINE, acc: 7.5, vmax: 18, rev: 6, brake: 14, grip: 13, steer: 0.5, climb: 1.1 };
  static STEPV = 0.7;
  static CAM = { dist: 8.2, up: 2.8, near: 2.5 };
  static SEATS = [
    { dx: -0.5, dy: 1.45, dz: -1.3, role: 'drive', camera: 'third', hidden: true },
    { dx: 0, dy: 1.9, dz: 0.1, role: 'gun', camera: 'third', weapon: 'mitragliera', mount: [0, 2.55, 0.1], hidden: true, name: 'torretta' },
    { dx: -0.5, dy: 1.4, dz: 1.5, role: 'passenger', camera: 'third', hidden: true },
    { dx: 0.5, dy: 1.4, dz: 1.5, role: 'passenger', camera: 'third', hidden: true },
  ];
}
registerVehicle(Blindo);
