// Raffica — simulation events to sound effects (the shared Baso Hub synth in src/ui/audio.js) and
// controller rumble. Every voice is throttled so a 60-bullet storm stays a texture, not a wall of noise.
import { sfx, osfx, vsfx } from '../ui/audio.js';
import { rumble } from '../ui/gamepad.js';

export class RafficaSound {
  constructor(on) { this.on = on; this.last = {}; }
  p(k, ms, f) {
    if (!this.on) return;
    const t = performance.now(); if (t - (this.last[k] || 0) < ms) return; this.last[k] = t;
    try { f(); } catch {}
  }
  event(e, humanSeat) {
    switch (e.k) {
      case 'shot':
        if (e.w === 'spargi') this.p('spargi', 90, () => osfx.swat());
        else if (e.w === 'bulloni') this.p('bul', 120, () => osfx.pop());
        else if (e.w === 'sega') this.p('sega', 110, () => osfx.saw());
        else if (e.w === 'arco') this.p('arco', 90, () => osfx.toggle());
        else this.p('shot', 70, () => osfx.shoot());
        break;
      case 'tshot': this.p('tshot', 160, () => osfx.shoot()); break;
      case 'hit': this.p('hit', 55, () => osfx.pop()); break;
      case 'kill': if (e.elite) this.p('ekill', 100, () => osfx.crash()); else this.p('kill', 45, () => osfx.hit()); break;
      case 'boom': this.p('boom', 110, () => osfx.boom()); break;
      case 'hurt': this.p('hurt', 120, () => osfx.hurt()); if (humanSeat) rumble(0.6, 160); break;
      case 'shield': this.p('shield', 120, () => osfx.toggle()); break;
      case 'dash': this.p('dash', 80, () => sfx.whoosh()); break;
      case 'xp': this.p('xp', 65, () => osfx.gate(1)); break;
      case 'levelup': this.p('lvl', 300, () => sfx.levelup()); break;
      case 'pick': this.p('pick', 80, () => sfx.select()); break;
      case 'wave': this.p('wave', 500, () => osfx.wave()); break;
      case 'clear': this.p('clear', 500, () => osfx.ready()); break;
      case 'boss-in': this.p('alarm', 800, () => osfx.alarm()); break;
      case 'phase': this.p('phase', 400, () => { osfx.slam(); osfx.alarm(); }); rumble(0.8, 300); break;
      case 'boss-dead': this.p('bdead', 800, () => { osfx.collapse(); osfx.champ(); }); rumble(1, 600); break;
      case 'weapon': this.p('weapon', 150, () => sfx.coin()); break;
      case 'heal': this.p('heal', 150, () => osfx.ready()); break;
      case 'charge-warn': case 'aim': this.p('warn', 160, () => vsfx.beep(false)); break;
      case 'zap': this.p('zap', 100, () => osfx.saw()); break;
      case 'crush': this.p('crush', 200, () => osfx.slam()); break;
      case 'slam': this.p('slam', 200, () => osfx.slam()); break;
      case 'vent': this.p('vent', 300, () => osfx.burst()); break;
      case 'fall': this.p('fall', 300, () => osfx.fall()); break;
      case 'gadget': this.p('gadget', 150, () => osfx.burst()); break;
      case 'down': this.p('down', 300, () => vsfx.lost()); rumble(1, 400); break;
      case 'revive': case 'second': this.p('rev', 300, () => osfx.ready()); break;
      case 'combo-lost': this.p('combo', 300, () => osfx.minus()); break;
      case 'block': this.p('block', 120, () => osfx.toggle()); break;
      case 'tele': this.p('tele', 200, () => osfx.burst()); break;
      case 'grid': this.p('grid', 300, () => osfx.alarm()); break;
      case 'airlock-warn': this.p('air', 600, () => osfx.alarm()); break;
      case 'airlock': this.p('air2', 600, () => sfx.whoosh()); break;
      case 'won': this.p('end', 1000, () => vsfx.end(true)); break;
      case 'lost': this.p('end', 1000, () => vsfx.end(false)); break;
    }
  }
  beep(go) { this.p(go ? 'go' : 'beep', 200, () => vsfx.beep(go)); }
}
