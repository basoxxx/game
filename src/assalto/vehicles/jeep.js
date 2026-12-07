// Assalto Baso — the Grillo: a light open four-seat jeep. Fast, nimble, thin skin: everyone aboard but the
// driver shoots with their own weapons, and everyone aboard can be shot (no hidden seats).
// Model: vehicles/models.js ('jeep').
import { Wheeled } from './wheeled.js';
import { registerVehicle } from './base.js';

export class Jeep extends Wheeled {
  static kind = 'jeep';
  static NAME = 'Grillo';
  static size = [0.98, 1.65, 2.15];
  static hp = 450;
  static RESIST = { bullet: 0.35, blast: 1 };
  static MASS = 1;
  static WHEELS = { base: 2.6, track: 1.62, r: 0.42 };
  static ENGINE = { ...Wheeled.ENGINE, acc: 10, vmax: 24, rev: 8, grip: 15, steer: 0.56 };
  static CAM = { dist: 6.5, up: 2.1, near: 2 };
  static SEATS = [
    { dx: -0.42, dy: 1.28, dz: -0.15, role: 'drive', camera: 'third' },
    { dx: 0.42, dy: 1.28, dz: -0.15, role: 'passenger', camera: 'third', shoot: true },
    { dx: -0.42, dy: 1.32, dz: 1.05, role: 'passenger', camera: 'third', shoot: true },
    { dx: 0.42, dy: 1.32, dz: 1.05, role: 'passenger', camera: 'third', shoot: true },
  ];
}
registerVehicle(Jeep);
