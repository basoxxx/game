// Assalto Baso — drone events to sounds (the dsfx kit of the shared synth). `snd` is the AssaltoSound instance
// (distance attenuation and pan from the listener).
import { dsfx, asfx } from '../../ui/audio.js';
import { rumble } from '../../ui/gamepad.js';

export function droneSound(snd, e, me) {
  if (e.k === 'dshot') { const [v, p] = snd.at(e.x, e.z, 60); if (v > 0.03) dsfx.gun(v, p); return; }
  switch (e.what) {
    case 'launch': {
      if (e.kind === 'jammer') { const [v, p] = snd.at(e.x, e.z, 50); dsfx.emp(Math.max(0.3, v), p); break; }
      if (e.p === me) dsfx.launch(1, 0); else { const [v, p] = snd.at(e.x, e.z, 45); if (v > 0.05) dsfx.launch(v, p); }
      break;
    }
    case 'lost': if (e.p === me) dsfx.lost(); break;
    case 'bump': { const [v, p] = snd.at(e.x, e.z, 30); if (v > 0.05) dsfx.bump(v, p); break; }
    case 'crash': case 'down': { const [v, p] = snd.at(e.x, e.z, 35); if (v > 0.05) dsfx.bump(v, p); break; }
    case 'uav': dsfx.uav(); break;
    case 'ping': if (e.p === me) dsfx.ping(0); break;
    case 'deny': if (e.p === me) asfx.deny(); break;
    case 'gate': dsfx.gate(); try { rumble(0.15, 60); } catch {} break;
    case 'boom': if (e.p === me) { try { rumble(0.6, 200); } catch {} } break;
  }
}
