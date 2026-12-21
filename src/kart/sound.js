// Kart Baso — sound: reuses the hub's procedural audio engine (one engine synth: player 1, or the next one still racing; the
// shared effect kits) and maps race events to cartoon sounds. Every call is guarded: audio never
// breaks the game (locked context, muted settings, headless tests).
import { sfx, osfx, music, engineStart, engineSet, engineStop } from '../ui/audio.js';

// final lap: the race song goes up a whole tone and ~8% faster. The engine has no API for it, so the
// playing Song gets a transposed copy of its theme (the shared theme object is never touched) and the
// original is put back when the race ends.
const SEMI = 2, TEMPO = 1.08;
const lift = (T) => ({
  ...T, bpm: T.bpm * TEMPO,
  chords: T.chords?.map((c) => ({ ...c, b: c.b + SEMI, n: c.n.map((n) => n + SEMI) })),
  lead: T.lead?.map((ph) => ph.map(([st, n, len]) => [st, n + SEMI, len])),
  counter: T.counter?.map((ph) => ph.map(([st, n, len]) => [st, n + SEMI, len])),
});

const safe = (f) => { try { f(); } catch { /* audio is optional */ } };
export class KartSound {
  constructor(on) { this.on = on; this.eng = false; this.last = {}; }
  rate(key, gap) { const t = performance.now(); if (t - (this.last[key] || 0) < gap) return false; this.last[key] = t; return true; }
  engine(k, state) {
    if (!this.on) return;
    if (!this.eng && state !== 'done') { safe(() => engineStart('rally')); this.eng = true; }
    if (this.eng) safe(() => engineSet(Math.max(0, k.fwd) / 42, { throttle: k.input.thr ? 1 : 0.2, slip: k.drift ? 0.5 + k.dTier * 0.15 : k.spinT > 0 ? 0.8 : 0, view: 'chase', surface: k.surf === 'road' || k.surf === 'void' ? 'tarmac' : 'gravel' }));
  }
  finalLap() {
    if (!this.on) return;
    safe(() => sfx.sting());
    safe(() => { const s = music.cur; if (!s || !s.T || this.song) return; this.song = s; this.songT = s.T; s.T = lift(s.T); });
  }
  restoreMusic() { safe(() => { if (this.song && this.songT) this.song.T = this.songT; }); this.song = this.songT = null; }
  stopEngine() { if (this.eng) safe(() => engineStop()); this.eng = false; }
  threat(d) { if (this.on && this.rate('threat', d < 14 ? 170 : 420)) safe(() => osfx.beep()); }
  // mine: the event concerns a human player (always audible); near: close to any player (split screen)
  event(e, mine, near) {
    if (!this.on) return;
    const p = (f, key, gap = 60) => { if (!key || this.rate(key, gap)) safe(f); };
    switch (e.t) {
      case 'count': p(() => osfx.beep()); break;
      case 'go': p(() => osfx.go()); break;
      case 'box': if (mine) p(() => sfx.select(), 'box'); break;
      case 'got': if (mine) p(() => osfx.ready(), 'got'); break;
      case 'coin': if (mine) p(() => sfx.coin(), 'coin', 70); break;
      case 'boost': if (mine) p(() => sfx.whoosh(), 'boost', 150); break;
      case 'tier': if (mine) p(() => osfx.toggle(), 'tier', 80); break;
      case 'hit': if (mine || near) p(() => osfx.hit(), 'hit', 90); break;
      case 'explode': if (mine || near) p(() => osfx.boom(), 'boom', 120); break;
      case 'wall': if (mine && e.pow > 0.3) p(() => osfx.slam(), 'wall', 200); break;
      case 'bump': if (mine) p(() => osfx.hurt(), 'bump', 200); break;
      case 'use': if (mine) p(() => osfx.swat(), 'use', 80); break;
      case 'pop': if (near) p(() => osfx.pop(), 'pop', 60); break;
      case 'shield': if (mine || near) p(() => osfx.toggle(), 'shield', 100); break;
      case 'balloon': p(() => osfx.burst(), 'balloon', 100); break;
      case 'steal': if (mine) p(() => osfx.ready(), 'steal'); break;
      case 'respawn': if (mine) p(() => osfx.fall(), 'resp', 300); break;
      case 'land': if (mine && e.pow > 0.35) p(() => osfx.slam(), 'land', 250); break;
      case 'trick': if (mine) p(() => sfx.select(), 'trick'); break;
      case 'lap': if (mine && !e.final) p(() => sfx.notify(), 'lap', 400); break; // final lap: finalLap()
      case 'finish': if (mine) p(() => sfx.win(), 'fin', 1000); break;
      case 'pass': if (mine) p(() => sfx.overtake(), 'pass', 900); break;
      case 'out': p(() => osfx.lose(), 'out', 500); break;
    }
  }
  destroy() { this.stopEngine(); this.restoreMusic(); }
}
