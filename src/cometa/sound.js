// Cometa — simulation events to sound (the shared Baso Hub synth in src/ui/audio.js) and controller rumble.
// Only what concerns a local pilot or happens close to one is played; every voice is throttled.
import { sfx, osfx, vsfx, tsfx } from '../ui/audio.js';
import { rumble } from '../ui/gamepad.js';

export class CometaSound {
  constructor(on) { this.on = on; this.last = {}; }
  p(k, ms, f) {
    if (!this.on) return;
    const t = performance.now(); if (t - (this.last[k] || 0) < ms) return; this.last[k] = t;
    try { f(); } catch {}
  }
  // near: distance from the closest local pilot (m); mine: the event belongs to a local pilot
  event(e, mine, near = 1e9) {
    switch (e.k) {
      case 'shot': if (mine) this.p('shot', 60, () => osfx.shoot()); else if (near < 250) this.p('shot2', 140, () => osfx.shoot()); break;
      case 'flak': if (near < 400) this.p('flak', 220, () => tsfx.shot(0)); break;
      case 'hit': this.p('hit', 50, () => osfx.pop()); break;
      case 'hurt': if (mine) { this.p('hurt', 110, () => (e.sh ? osfx.toggle() : osfx.hurt())); rumble(e.sh ? 0.25 : 0.55, 120); } break;
      case 'kill': if (near < 700 || mine) this.p('kill', 70, () => osfx.boom()); if (e.victim >= 0) rumble(1, 450); break;
      case 'sub': this.p('sub', 150, () => osfx.crash()); break;
      case 'cap-dead': this.p('capd', 900, () => { osfx.collapse(); osfx.champ(); }); rumble(1, 700); break;
      case 'mboom': if (near < 500) this.p('mboom', 90, () => tsfx.boom(0, e.big ? 1.2 : 0.7)); break;
      case 'missile': if (mine) this.p('miss', 120, () => tsfx.shot(0, true)); break;
      case 'torpedo': if (near < 500) this.p('torp', 300, () => tsfx.shot(0, true)); break;
      case 'lock': if (mine) this.p('lock', 200, () => vsfx.beep(true)); break;
      case 'warn': if (mine) this.p('warn', 600, () => osfx.alarm()); break;
      case 'dodge': if (mine) this.p('dodge', 200, () => sfx.whoosh()); break;
      case 'boost': if (mine) this.p('boost', 300, () => sfx.whoosh()); break;
      case 'bump': if (mine) { this.p('bump', 200, () => osfx.slam()); rumble(0.7, 160); } break;
      case 'overheat': if (mine) this.p('heat', 500, () => osfx.minus()); break;
      case 'shake': if (mine) this.p('shake', 300, () => osfx.ready()); break;
      case 'deflect': if (mine) this.p('defl', 160, () => osfx.toggle()); break;
      case 'shields-down': this.p('shd', 600, () => osfx.burst()); break;
      case 'engines': this.p('eng', 600, () => osfx.slam()); break;
      case 'wave': this.p('wave', 500, () => osfx.wave()); break;
      case 'clear': this.p('clear', 500, () => osfx.ready()); break;
      case 'go': this.p('go', 500, () => vsfx.beep(true)); break;
      case 'respawn': if (mine) this.p('resp', 400, () => osfx.ready()); break;
      case 'jump': this.p('jump', 400, () => sfx.whoosh()); break;
      case 'ally-hit': this.p('ally', 2500, () => vsfx.beep(false)); break;
      case 'bounds': if (mine) this.p('bounds', 1500, () => vsfx.beep(false)); break;
      case 'down': if (mine) this.p('down', 400, () => vsfx.lost()); break;
      case 'won': this.p('end', 1000, () => vsfx.end(true)); break;
      case 'lost': this.p('end', 1000, () => vsfx.end(false)); break;
    }
  }
}
