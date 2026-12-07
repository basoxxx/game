// Assalto Baso — sim events to sounds (the asfx kit of the shared synth, src/ui/audio.js) with distance
// attenuation and stereo pan from the listener, plus controller rumble for the local player.
import { asfx, alsfx, music } from '../ui/audio.js';
import { rumble } from '../ui/gamepad.js';
import { droneSound } from './drones/sound.js';
import { WEAPONS } from './meta.js';

const KIND = { vespa: 'pistol', zanzara: 'smg', grifone: 'rifle', tuono: 'shotgun', airone: 'sniper' };

export class AssaltoSound {
  constructor(on) { this.on = on; this.L = { x: 0, z: 0, yaw: 0 }; }
  listener(x, z, yaw) { this.L.x = x; this.L.z = z; this.L.yaw = yaw; }
  // loudness 0..1 and pan -1..1 of a world point
  at(x, z, range = 40) {
    const L = this.L, dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz);
    const v = Math.max(0, 1 - d / range) ** 1.3;
    // right vector of the listener = (cos yaw, -sin yaw)
    const p = d < 0.5 ? 0 : Math.max(-1, Math.min(1, (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / d));
    return [v, p * 0.8];
  }
  event(e, me, S) {
    if (!this.on) return;
    const P = S.players;
    try {
      switch (e.k) {
        case 'shot': {
          const kind = KIND[e.w] || 'rifle';
          if (e.p === me) { asfx.shot(kind, 1, 0); rumble(e.w === 'airone' || e.w === 'tuono' ? 0.6 : 0.18, e.w === 'airone' ? 140 : 50); }
          else { const [v, p] = this.at(e.x, e.z, kind === 'sniper' ? 120 : 70); if (v > 0.02) asfx.shot(kind, v * 0.85, p); }
          break;
        }
        case 'empty': if (e.p === me) asfx.dry(); break;
        case 'reload': if (e.p === me) asfx.reload(0); break;
        case 'reloaded': if (e.p === me) asfx.reload(1); break;
        case 'switch': if (e.p === me) asfx.switch(); break;
        case 'knife': if (e.p === me) asfx.knife(); break;
        case 'clang': if (e.p === me) asfx.clang(); break;
        case 'hit': if (e.p === me && e.v !== me) asfx.hit(e.head, e.kill); if (e.v === me) { asfx.hurt(Math.min(1, e.dmg / 40)); rumble(0.5, 120); } break;
        case 'kill': if (e.v === me) { asfx.out(); rumble(1, 300); } else { const q = P[e.v]; if (q) { const [v, p] = this.at(e.x, e.z, 50); if (v > 0.02) asfx.tagout(p); } } break;
        case 'spawn': if (e.p === me) asfx.spawn(); break;
        case 'step': if (e.p !== me) { const [v, p] = this.at(e.x, e.z, 22); if (v > 0.05) asfx.step(v, p); } else asfx.step(0.35, 0); break;
        case 'land': if (e.p === me) asfx.land(Math.min(1, e.v / 14)); break;
        case 'jump': if (e.p === me) asfx.jump(); break;
        case 'throw': if (e.p === me) asfx.throw(); break;
        case 'bounce': { const [v, p] = this.at(e.x, e.z, 25); if (v > 0.05) asfx.bounce(v, p); break; }
        case 'boom': { const [v, p] = this.at(e.x, e.z, 90); asfx.boom(Math.max(0.15, v), p); if (v > 0.5) rumble(v, 250); break; }
        case 'smoke': { const [v, p] = this.at(e.x, e.z, 40); if (v > 0.05) asfx.smoke(p); break; }
        case 'plant': asfx.plant(); break;
        case 'defuse': asfx.defuse(); break;
        case 'bombboom': asfx.bombBoom(); rumble(1, 600); break;
        case 'round': case 'go': asfx.round(); break;
        case 'buy': if (e.p === me) asfx.buy(); break;
        case 'tgtdown': asfx.hit(e.head, true); break;
        case 'z': this.zombi(e, me, S); break;
        case 'drone': case 'dshot': droneSound(this, e, me); break;
        case 'al': this.alieni(e, me, S); break;
      }
    } catch {}
  }
  // the zombie mode's events (k: 'z', t: what)
  zombi(e, me, S) {
    const zat = (id) => S.zb?.Z.find((z) => z.id === id);
    switch (e.t) {
      case 'rise': { const [v, p] = this.at(e.x, e.z, 30); if (v > 0.05) asfx.groan(p, v); break; }
      case 'swing': case 'windup': { const z = zat(e.id); if (z) { const [v, p] = this.at(z.x, z.z, 20); if (v > 0.1) asfx.groan(p, Math.min(1, v * 1.4)); } break; }
      case 'fuse': { const z = zat(e.id); if (z) { const [v] = this.at(z.x, z.z, 25); if (v > 0.1) asfx.beep(true); } break; }
      case 'die': { const [v, p] = this.at(e.x, e.z, 40); if (v > 0.05) asfx.crumble(p); break; }
      case 'plank': if (e.up) { if (e.p === me) asfx.plank(); } else { const [v] = this.at(e.x ?? 0, e.z ?? 0, 30); if (v > 0.1) asfx.plank(); } break;
      case 'slam': { const [v, p] = this.at(e.x, e.z, 50); asfx.boom(Math.max(0.2, v), p); if (v > 0.4) rumble(v, 300); break; }
      case 'wave': asfx.wave(); break;
      case 'clear': asfx.round(); break;
      case 'buy': if (e.p === me) asfx.cash(); break;
      case 'perk': if (e.p === me) asfx.perk(); break;
      case 'crate': asfx.crate(); break;
      case 'door': asfx.door(); break;
      case 'down': if (e.p === me) { asfx.down(); rumble(1, 400); } break;
      case 'deny': if (e.p === me) asfx.deny(); break;
      case 'revive': case 'back': if (e.p === me) asfx.spawn(); break;
      case 'boss': asfx.defuse(); break;
    }
  }
  // the alien modes' events (k: 'al', t: what): the alsfx kit
  alieni(e, me, S) {
    const A = (id) => S.al?.A?.find((a) => a.id === id);
    const at = (x, z, r) => this.at(x, z, r);
    switch (e.t) {
      case 'rise': { const [v, p] = at(e.x, e.z, 45); if (v > 0.03) alsfx.beam(p, v); break; }
      case 'bolt': { const [v, p] = at(e.x, e.z, 60); if (v > 0.03) alsfx.bolt(p, v, e.big); break; }
      case 'charge': { const a = A(e.id); if (a) { const [v, p] = at(a.x, a.z, 35); if (v > 0.05) alsfx.charge(p, v); } break; }
      case 'lock': { if (e.who === me) alsfx.lock(); else { const [v, p] = at(e.x, e.z, 50); if (v > 0.05) alsfx.charge(p, v * 0.7); } break; }
      case 'snipe': { const [v, p] = at(e.x, e.z, 100); alsfx.snipe(p, Math.max(0.3, v)); break; }
      case 'blink': { const [v, p] = at(e.x, e.z, 60); if (v > 0.03) alsfx.blink(p, v); break; }
      case 'die': { const [v, p] = at(e.x, e.z, 50); if (v > 0.03) alsfx.dissolve(p, v); break; }
      case 'shield': { const [v, p] = at(e.x, e.z, 40); if (v > 0.03) alsfx.shield(p, v); break; }
      case 'swing': { const [v, p] = at(e.x, e.z, 25); if (v > 0.05) alsfx.zip(p, v); break; }
      case 'stomp': { const [v, p] = at(e.x, e.z, 70); alsfx.stomp(p, Math.max(0.25, v)); rumble(Math.max(0.2, v), 300); break; }
      case 'well': { const [v, p] = at(e.x, e.z, 50); alsfx.well(p, Math.max(0.2, v)); break; }
      case 'wellend': { const [v, p] = at(e.x, e.z, 50); alsfx.wellEnd(p, Math.max(0.2, v)); break; }
      case 'pick': if (e.p === me) alsfx.pick(e.k); break;
      case 'wave': asfx.wave(); break;
      case 'clear': case 'mwin': asfx.round(); break;
      case 'obj': if (e.done) asfx.defuse(); else asfx.tick(); break;
      case 'cloak': { const q = S.players[e.p]; if (q) { const [v, p] = e.p === me ? [1, 0] : at(q.x, q.z, 30); if (v > 0.05) alsfx.cloak(e.on, p, v); } break; }
      case 'jet': { const [v, p] = e.p === me ? [0.6, 0] : at(e.x, e.z, 30); if (v > 0.05) alsfx.jet(p, v); break; }
      case 'back': if (e.p === me) asfx.spawn(); break;
    }
  }
  beep(fast) { if (this.on) asfx.beep(fast); }
  mood(m) { try { music.setMood?.(m); } catch {} }
}
export { WEAPONS };
