// =============================================================================
// Apex Dynasty — audio engine (Web Audio, 100% procedural: no samples)
//
//   master ─ limiter ─ destination
//     ├─ music  (generative soundtrack: themes with sections, drums, bass, pads,
//     │          arps and hand-written lead melodies; crossfades between moods)
//     ├─ sfx    (premium UI sounds + race events)
//     ├─ eng    (engine synthesis per category, pass-bys, tyre squeal, wind)
//     └─ amb    (crowd, rain, paddock / pit-lane ambience)
//   + a shared convolution reverb and a tempo-synced ping-pong delay.
//
// Public API (kept stable for the rest of the game):
//   sfx.<name>(), music.setMood(m) / music.stop(), engineStart(cat),
//   engineSet(speed01, opts), engineStop(), passBy(intensity, cat),
//   applyVolumes()
// Additions: setAudioScene(screenId), crowdCheer(amount), audioUnlocked(),
//   AUDIO_BUSES (mixer metadata), audioDebug() (levels for tests).
//   duck(depth, hold, buses) — dip music/ambience/engines under an important sound
//   tsfx.* — Cingoli tank-arena kit (shot, bounce, crate, boom, die, pick, mine, laser)
//   bsfx.* — Botti bomb-arena kit (place, boom(p, chain), crate, pick, kick, remote, die, hurry, fall, door…)
//   csfx.* — Calcetto Baso kit (kick, boards, posts, whistle, goal horn, crowd)
//   vsfx.* — Voragine sound kit (gulp(size, kind), level, rival, rivalGone, lost, beep, tick, end)
// Mixing / performance: master → limiter → soft safety clipper (ceiling ≈ -0.6 dBFS);
//   one-shot effect voices are counted and capped (background ones first), every
//   finished one-shot disconnects its nodes, ambience beds tear down when silent.
//   engineSet opts: { rain, crowd, rpm (0..1, overrides the gearbox),
//                     throttle (0..1), slip (0..1 tyre squeal),
//                     view ('onboard'|'cockpit'|'chase'|'tv'|'heli'), surface ('gravel'|'tarmac') }
//   engineStart(cat): formula | junior | endurance (hypercar) | gt | rally
//   engineView(mode): camera mix for the engine (same values as opts.view)
//   passBy(intensity, cat, { speed km/h, dist m, cls: 'gt', side }) — doppler pass-by
// Settings used: sound (effects/engines/ambience), music, engineSound,
//   volume (master), musicVol, sfxVol, engineVol, ambVol.
// =============================================================================
import { getSettings } from '../engine/state.js';

let ctx = null;
const B = {};              // buses and shared fx
let noiseBuf = null, pinkBuf = null, brownBuf = null;
let scene = null;          // current screen id (set by the app router)
const WAVES = {};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------------------
// Context + routing
// ---------------------------------------------------------------------------
function makeNoise(c, kind) {
  const len = c.sampleRate * 2, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'white') d[i] = w;
    else if (kind === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
  }
  return b;
}
// Synthetic hall impulse response: filtered noise with an exponential tail
function makeIR(c, secs = 2.6, decay = 3.2) {
  const len = Math.floor(c.sampleRate * secs), b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len, w = Math.random() * 2 - 1;
      lp += (w - lp) * (0.18 + 0.7 * (1 - t));          // the tail gets darker
      const early = i < c.sampleRate * 0.06 && Math.random() < 0.004 ? (Math.random() * 2 - 1) * 2 : 0;
      d[i] = (lp + early) * Math.pow(1 - t, decay);
    }
  }
  return b;
}
function safetyCurve() {
  const n = 4096, cv = new Float32Array(n), k = 0.79, top = 0.966;   // knee at -2 dBFS, ceiling -0.3 dBFS
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); cv[i] = Math.sign(x) * (a <= k ? a : k + (top - k) * Math.tanh((a - k) / (top - k))); }
  return cv;
}
function ac() {
  if (!unlocked) return null;   // never create the context before a user gesture
  if (!ctx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC({ latencyHint: 'interactive' });
      // safety limiter: keeps sums of many voices from clipping
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -9; lim.knee.value = 8; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.22;
      // final safety: a soft clipper that is transparent below -2 dBFS and never lets a peak reach 0 dBFS
      const clip = ctx.createWaveShaper(); clip.curve = safetyCurve(); clip.oversample = 'none';   // no resampling overshoot
      lim.connect(clip); clip.connect(ctx.destination);
      // make-up gain: voices are mixed with headroom, this brings the sum to a healthy level
      const makeup = ctx.createGain(); makeup.gain.value = 4; makeup.connect(lim);
      B.master = ctx.createGain(); B.master.connect(makeup);
      B.analyser = ctx.createAnalyser(); B.analyser.fftSize = 2048; clip.connect(B.analyser);
      // reverb (pre-delay → convolver → return)
      B.rev = ctx.createDelay(0.2); B.rev.delayTime.value = 0.022;
      const conv = ctx.createConvolver(); conv.buffer = makeIR(ctx);
      const ret = ctx.createGain(); ret.gain.value = 0.85;
      B.rev.connect(conv); conv.connect(ret); ret.connect(B.master);
      // bus → duck (sidechain-style ducking under important sounds) → master
      for (const k of ['music', 'sfx', 'eng', 'amb']) {
        B[k] = ctx.createGain(); B[k].gain.value = 0;
        if (k === 'sfx') { B[k].connect(B.master); continue; }
        B[k + 'Duck'] = ctx.createGain(); B[k].connect(B[k + 'Duck']); B[k + 'Duck'].connect(B.master);
      }
      // post-fader reverb sends (their gain follows the bus volume)
      B.musicRev = ctx.createGain(); B.musicRev.connect(B.rev);
      B.sfxRev = ctx.createGain(); B.sfxRev.connect(B.rev);
      B.engRev = ctx.createGain(); B.engRev.connect(B.rev);
      B.musicRev.gain.value = 0; B.sfxRev.gain.value = 0; B.engRev.gain.value = 0;
      // ping-pong delay for the music (dotted eighths, set per theme)
      B.delay = ctx.createGain();
      const dl = ctx.createDelay(2), dr = ctx.createDelay(2), fb = ctx.createGain(), tone = ctx.createBiquadFilter();
      const pl = ctx.createStereoPanner(), pr = ctx.createStereoPanner(); pl.pan.value = -0.7; pr.pan.value = 0.7;
      tone.type = 'lowpass'; tone.frequency.value = 3200; fb.gain.value = 0.38;
      B.delay.connect(dl); dl.connect(tone); tone.connect(pl); pl.connect(B.music); tone.connect(dr); dr.connect(pr); pr.connect(B.music); dr.connect(fb); fb.connect(dl);
      B.delayL = dl; B.delayR = dr;
      noiseBuf = makeNoise(ctx, 'white'); pinkBuf = makeNoise(ctx, 'pink'); brownBuf = makeNoise(ctx, 'brown');
      applyVolumes();
    } catch (e) { console.warn('audio init failed', e); ctx = null; return null; }
  }
  if (ctx.state === 'suspended' && !document.hidden && unlocked) ctx.resume().catch(() => {});
  return ctx;
}
function setG(node, v, tc = 0.06) { if (node) node.gain.setTargetAtTime(v, ctx.currentTime, tc); }
export function applyVolumes() {
  if (!ctx) return;
  const s = getSettings();
  const fx = s.sound !== false;
  setG(B.master, clamp(s.volume ?? 0.5, 0, 1));
  const mv = s.music === false ? 0 : clamp(s.musicVol ?? 0.55, 0, 1) * 0.9;
  setG(B.music, mv); setG(B.musicRev, mv);
  const sv = fx ? clamp(s.sfxVol ?? 0.8, 0, 1) : 0;
  setG(B.sfx, sv); setG(B.sfxRev, sv);
  const ev = fx && s.engineSound !== false ? clamp(s.engineVol ?? 0.85, 0, 1) : 0;
  setG(B.eng, ev); setG(B.engRev, ev);
  setG(B.amb, fx ? clamp(s.ambVol ?? 0.7, 0, 1) : 0);
  if (engine && (s.engineSound === false || !fx)) engineStop();
}
// Mixer metadata for settings UIs
export const AUDIO_BUSES = [
  { key: 'volume', label: 'Volume generale', def: 0.5 },
  { key: 'musicVol', label: 'Musica', def: 0.55 },
  { key: 'sfxVol', label: 'Effetti e interfaccia', def: 0.8 },
  { key: 'engineVol', label: 'Motori', def: 0.85 },
  { key: 'ambVol', label: 'Ambiente e pubblico', def: 0.7 },
];

// Browsers only allow audio after a user gesture: unlock on the first one.
// iOS Safari only counts touchend / click (not touchstart) as activation, and may leave the
// context 'suspended' or 'interrupted' (calls, Siri, lock screen): keep a cheap listener that
// resumes it on the next gesture, and prime the output with a silent buffer.
let unlocked = false;
export function audioUnlocked() { return unlocked; }
const prime = (c) => { try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, c.sampleRate); s.connect(c.destination); s.start(0); s.onended = () => s.disconnect(); } catch { /* */ } };
const onGesture = () => {
  const first = !unlocked;
  unlocked = true;
  const c = ac(); if (!c) return;
  if (c.state !== 'running') { prime(c); c.resume().then(() => music.resync()).catch(() => {}); }
  if (first) { prime(c); music.kick(); ambience.update(); }
};
// the lazy facade (audio.js) saw a user gesture while this chunk was still loading
export function _gesture() { onGesture(); }
if (typeof window !== 'undefined') {
  const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'touchend', 'click'];
  for (const ev of GESTURES) window.addEventListener(ev, onGesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else if (unlocked) ctx.resume().then(() => music.resync()).catch(() => {});
  });
}
export function setAudioScene(id) {
  scene = id;
  if (ctx) ambience.update();
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------
function src(buf, loop = true) { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = loop; return s; }
function panNode(p, dest) { if (!p) return dest; const n = ctx.createStereoPanner(); n.pan.value = clamp(p, -1, 1); n.connect(dest); return n; }
function sendTo(node, dest, amt) { if (!amt || !dest) return null; const g = ctx.createGain(); g.gain.value = amt; node.connect(g); g.connect(dest); return g; }
// Voice limiting: one-shots count as voices until their source ends. Background voices
// (opts.voice set: engine pops, ambience, debris) give way first; nothing past the hard cap plays.
const VOICE_MAX = 72, VOICE_BG = 44;
let voices = 0;
// effects / engine / ambience voices are counted; the music scheduler has its own budget
const isFx = (d) => d === B.sfx || d === B.eng || d === B.amb || d === B.engRev;
const voiceFree = (o) => !isFx(o?.dest || B.sfx) || voices < (o && o.voice ? VOICE_BG : VOICE_MAX);
// count a voice and disconnect its nodes when the source finishes
function voiceEnd(srcNode, nodes, counted = true) {
  if (counted) voices++;
  srcNode.onended = () => { if (counted) voices = Math.max(0, voices - 1); for (const n of nodes) { if (n) try { n.disconnect(); } catch { /* */ } } nodes.length = 0; };
}

// One-shot oscillator with envelope (UI + race sfx)
function osc(type, f, t, dur, peak, o = {}) {
  const c = ac(); if (!c || !voiceFree(o)) return null;
  const a = o.a ?? 0.004, dest = o.dest || B.sfx;
  const n = c.createOscillator(); n.type = type; n.frequency.setValueAtTime(f, t);
  if (o.slide) n.frequency.exponentialRampToValueAtTime(Math.max(20, f * o.slide), t + (o.slideT ?? dur));
  if (o.detune) n.detune.value = o.detune;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
  let head = n, f2 = null;
  if (o.cut) { f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.cut; f2.Q.value = o.q ?? 0.7; n.connect(f2); head = f2; }
  head.connect(g);
  const pn = panNode(o.pan, dest); g.connect(pn);
  const sg = o.rev ? sendTo(g, dest === B.music ? B.musicRev : B.sfxRev, o.rev) : null;
  n.start(t); n.stop(t + a + dur + 0.05);
  voiceEnd(n, [n, f2, g, pn !== dest ? pn : null, sg], isFx(dest));
  return n;
}
// Filtered noise burst
function nz(dur, peak, o = {}) {
  const c = ac(); if (!c || !voiceFree(o)) return;
  const t = o.t ?? c.currentTime, a = o.a ?? 0.003, dest = o.dest || B.sfx;
  const s = src(o.buf || noiseBuf);
  const f = c.createBiquadFilter(); f.type = o.type || 'bandpass'; f.frequency.setValueAtTime(o.f ?? 1000, t); f.Q.value = o.q ?? 1;
  if (o.sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.sweep), t + (o.sweepT ?? dur));
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
  s.connect(f); f.connect(g);
  let out = dest;
  if (o.pan != null || o.panTo != null) { const p = c.createStereoPanner(); p.pan.setValueAtTime(o.pan || 0, t); if (o.panTo != null) p.pan.linearRampToValueAtTime(o.panTo, t + dur); p.connect(dest); out = p; }
  g.connect(out);
  const sg = o.rev ? sendTo(g, dest === B.music ? B.musicRev : B.sfxRev, o.rev) : null;
  s.start(t, Math.random() * 1.5); s.stop(t + a + dur + 0.05);
  voiceEnd(s, [s, f, g, out !== dest ? out : null, sg], isFx(dest));
}
// FM bell / glassy chime
function bell(f, t, dur, peak, o = {}) {
  const c = ac(); if (!c || !voiceFree(o)) return;
  const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
  car.frequency.value = f; mod.frequency.value = f * (o.ratio ?? 3.5);
  mg.gain.setValueAtTime(f * (o.index ?? 2.2), t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.6);
  mod.connect(mg); mg.connect(car.frequency); car.connect(g);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const dest = o.dest || B.sfx;
  const pn = panNode(o.pan, dest); g.connect(pn);
  const sg = o.rev ? sendTo(g, dest === B.music ? B.musicRev : B.sfxRev, o.rev) : null;
  car.start(t); mod.start(t); car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
  voiceEnd(car, [car, mod, mg, g, pn !== dest ? pn : null, sg], isFx(dest));
}

// ---------------------------------------------------------------------------
// SFX — UI and race events
// ---------------------------------------------------------------------------
let lastHover = 0, lastClick = 0;
const now = () => ac()?.currentTime ?? 0;
export const sfx = {
  // UI: a soft mechanical tick with a little tonal body
  click: () => {
    const c = ac(); if (!c) return; const t = c.currentTime;
    if (t - lastClick < 0.03) return; lastClick = t;
    nz(0.012, 0.045, { type: 'highpass', f: 4200, q: 0.8 });
    osc('sine', 1250, t, 0.035, 0.03, { slide: 0.6 });
    osc('sine', 190, t, 0.07, 0.05, { slide: 0.5 });
  },
  hover: () => {
    const c = ac(); if (!c) return; const t = c.currentTime;
    if (t - lastHover < 0.045) return; lastHover = t;
    nz(0.014, 0.014, { type: 'bandpass', f: 6800, q: 5 });
    osc('sine', 2600, t, 0.025, 0.006, { slide: 1.08 });
  },
  whoosh: () => { const t = now(); nz(0.32, 0.04, { f: 380, q: 1.2, sweep: 3200, pan: -0.6, panTo: 0.6, a: 0.12 }); osc('sine', 110, t + 0.05, 0.16, 0.02, { slide: 0.6 }); },
  back: () => { const t = now(); osc('triangle', 880, t, 0.06, 0.035, { cut: 3000 }); osc('triangle', 587, t + 0.045, 0.08, 0.035, { cut: 3000 }); },
  open: () => { const t = now(); nz(0.16, 0.02, { f: 900, q: 1, sweep: 4200, a: 0.06 }); bell(1318.5, t + 0.03, 0.35, 0.018, { ratio: 2, index: 0.8, rev: 0.25 }); },
  close: () => { nz(0.14, 0.018, { f: 3600, q: 1, sweep: 700, a: 0.02 }); },
  select: () => { const t = now(); osc('triangle', 784, t, 0.05, 0.04, { cut: 4000 }); osc('triangle', 1175, t + 0.04, 0.09, 0.035, { cut: 4000, rev: 0.15 }); },
  tick: () => { const t = now(); osc('square', 1500, t, 0.018, 0.02, { cut: 3000 }); },
  ok: () => {
    const t = now();
    bell(1046.5, t, 0.5, 0.05, { ratio: 2, index: 1.2, rev: 0.3, pan: -0.1 });
    bell(1568, t + 0.075, 0.7, 0.045, { ratio: 2, index: 1.1, rev: 0.35, pan: 0.1 });
    osc('sine', 523, t, 0.25, 0.03);
  },
  bad: () => { const t = now(); osc('square', 233, t, 0.09, 0.04, { cut: 900 }); osc('square', 196, t + 0.11, 0.16, 0.045, { cut: 800 }); },
  notify: () => {
    const t = now(); duck(0.25, 0.6);
    [880, 1108.7, 1318.5].forEach((f, i) => { bell(f, t + i * 0.07, 0.45, 0.04, { ratio: 4, index: 0.9, rev: 0.3, pan: (i - 1) * 0.3 }); osc('sine', f / 2, t + i * 0.07, 0.2, 0.015); });
  },
  // start lights: clean "dash" beeps
  beep: () => { const t = now(); osc('square', 880, t, 0.24, 0.035, { cut: 2600 }); osc('sine', 880, t, 0.28, 0.06); },
  go: () => { const t = now(); duck(0.35, 0.8); osc('square', 1320, t, 0.5, 0.04, { cut: 3200 }); osc('sine', 1320, t, 0.6, 0.07); crowdCheer(0.8); },
  win: () => {
    const t = now(); duck(0.5, 2.2);
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => { brass(f, t + i * 0.1, 0.5, 0.05, i * 0.1 - 0.2); bell(f * 2, t + i * 0.1, 0.8, 0.02, { ratio: 3.5, rev: 0.4 }); });
    brass(523.25, t + 0.55, 1.4, 0.05, -0.3); brass(659.25, t + 0.55, 1.4, 0.045, 0); brass(783.99, t + 0.55, 1.4, 0.045, 0.3);
    nz(1.6, 0.03, { t: t + 0.55, type: 'highpass', f: 6000, q: 0.5, a: 0.005, rev: 0.4 });
    crowdCheer(1);
  },
  overtake: () => { const t = now(); nz(0.45, 0.05, { f: 500, q: 2, sweep: 2600, pan: -0.5, panTo: 0.5, a: 0.08 }); osc('triangle', 660, t + 0.12, 0.12, 0.025, { cut: 3000 }); osc('triangle', 990, t + 0.2, 0.18, 0.025, { cut: 3000, rev: 0.2 }); crowdCheer(0.35); },
  // team radio: squelch + mic click, band-limited like a real radio
  radio: () => {
    const t = now();
    duck(0.45, 1.6, ['music', 'amb', 'eng']);
    osc('square', 1650, t + 0.015, 0.03, 0.014, { cut: 2600 });
    osc('sine', 120, t, 0.03, 0.03);
    radioChatter(t, 1.3, 0, B.sfx);
  },
  // pit stop: four wheel guns off, wheels swapped, guns on, jack drop
  pit: () => {
    const c = ac(); if (!c) return; const t = c.currentTime;
    duck(0.3, 2, ['music']);
    const gun = (t0, p) => {
      const s = src(noiseBuf), f = c.createBiquadFilter(), g = c.createGain(), am = c.createOscillator(), amg = c.createGain();
      f.type = 'bandpass'; f.frequency.setValueAtTime(3200, t0); f.frequency.exponentialRampToValueAtTime(2400, t0 + 0.28); f.Q.value = 2.5;
      am.type = 'square'; am.frequency.value = rnd(55, 75); amg.gain.value = 0.5; am.connect(amg); amg.connect(g.gain);
      g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.028, t0 + 0.01); g.gain.setValueAtTime(0.028, t0 + 0.2); g.gain.linearRampToValueAtTime(0.0001, t0 + 0.3);
      s.connect(f); f.connect(g); g.connect(panNode(p, B.sfx)); s.start(t0, Math.random()); s.stop(t0 + 0.35); am.start(t0); am.stop(t0 + 0.35);
    };
    [-0.7, 0.7, -0.4, 0.4].forEach((p, i) => gun(t + 0.05 + i * 0.03 + Math.random() * 0.03, p));
    [-0.7, 0.7, -0.4, 0.4].forEach((p, i) => gun(t + 1.0 + i * 0.05 + Math.random() * 0.06, p));
    osc('sine', 85, t + 1.75, 0.18, 0.12, { slide: 0.5 }); nz(0.08, 0.05, { t: t + 1.75, type: 'lowpass', f: 600 });
    nz(0.5, 0.015, { t: t + 0.4, type: 'highpass', f: 5000, a: 0.05 });
  },
  crash: () => {
    const c = ac(); if (!c) return; const t = c.currentTime;
    duck(0.45, 0.7, ['music', 'amb']);
    osc('sine', 95, t, 0.4, 0.22, { slide: 0.4 });
    nz(0.55, 0.22, { type: 'lowpass', f: 1800, q: 0.8, sweep: 250, a: 0.002 });
    nz(0.3, 0.12, { f: 900, q: 1.5, sweep: 400 });
    [523, 1307, 2210, 3180].forEach((f, i) => osc('sine', f * rnd(0.97, 1.03), t + 0.01, 0.25 + i * 0.05, 0.025, { pan: rnd(-0.5, 0.5) }));
    for (let i = 0; i < 9; i++) nz(0.03, rnd(0.01, 0.03), { t: t + 0.12 + Math.random() * 0.7, f: rnd(2500, 6000), q: 6, pan: rnd(-0.8, 0.8) });
    crowdCheer(0.5);
  },
  coin: () => { const t = now(); bell(987.8, t, 0.25, 0.04, { ratio: 3, index: 1.5 }); bell(1318.5, t + 0.08, 0.6, 0.045, { ratio: 3, index: 1.5, rev: 0.3 }); nz(0.05, 0.02, { type: 'highpass', f: 7000 }); },
  levelup: () => {
    const t = now(); duck(0.35, 1);
    [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => { pluck(f, t + i * 0.065, 0.4, 0.035, (i - 2.5) * 0.15, B.sfx); });
    bell(2093, t + 0.4, 1.2, 0.03, { ratio: 2, rev: 0.5 });
    nz(0.9, 0.018, { t: t + 0.35, type: 'highpass', f: 8000, a: 0.2, rev: 0.4 });
  },
  cheer: () => crowdCheer(1),
  // stadium PA: chime + announcer-like voice (for race start / finish / safety car moments)
  announce: () => { const t = now(); duck(0.3, 2.4, ['music']); paTones(t, 1.6); announcer(t + 0.85, rnd(1.6, 2.6), B.sfx, 0.02, true); },
  // title-screen hit: sub drop + crash + wide A-minor brass chord
  sting: () => {
    const t = now(); duck(0.5, 1.4);
    osc('sine', 110, t, 1.2, 0.3, { slide: 0.32, slideT: 0.5 });
    nz(2.2, 0.06, { t, type: 'highpass', f: 3500, q: 0.4, a: 0.002, rev: 0.6 });
    nz(0.5, 0.08, { t, type: 'lowpass', f: 900, sweep: 120, a: 0.002 });
    [57, 64, 69, 72, 76].forEach((n, i) => brass(mtof(n), t + 0.02, 1.6, 0.03, (i - 2) * 0.3));
    bell(mtof(88), t + 0.05, 2.2, 0.02, { ratio: 3.5, index: 1, rev: 0.6 });
  },
};
// every sound is a no-op until audio is unlocked, and can never throw into game code
const sfxLast = {};
for (const k of Object.keys(sfx)) {
  const f = sfx[k];
  sfx[k] = (...a) => {
    const c = ac(); if (!c) return;
    if (c.currentTime - (sfxLast[k] ?? -1) < 0.03) return; sfxLast[k] = c.currentTime;
    try { f(...a); } catch (e) { console.warn('sfx', k, e); }
  };
}
// brass-like stab (saw + filter envelope)
function brass(f, t, dur, peak, pan = 0, dest = null) {
  const c = ac(); if (!c || (!dest && !voiceFree())) return;
  const g = c.createGain(), fl = c.createBiquadFilter();
  fl.type = 'lowpass'; fl.Q.value = 2; fl.frequency.setValueAtTime(500, t); fl.frequency.linearRampToValueAtTime(3800, t + 0.06); fl.frequency.setTargetAtTime(1500, t + 0.08, 0.2);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.03); g.gain.setTargetAtTime(peak * 0.6, t + 0.05, 0.2); g.gain.setTargetAtTime(0.0001, t + dur, 0.12);
  const N = [fl, g];
  for (const d of [-7, 7]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(fl); o.start(t); o.stop(t + dur + 0.6); N.push(o); }
  fl.connect(g); const out = dest || B.sfx, pn = panNode(pan, out); g.connect(pn); N.push(pn !== out ? pn : null, sendTo(g, out === B.music ? B.musicRev : B.sfxRev, 0.25));
  voiceEnd(N[2], N, isFx(out));
}
function pluck(f, t, dur, peak, pan, dest, cut = 4500) {
  const c = ctx; const o = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain();
  o.type = 'square'; o.frequency.value = f;
  fl.type = 'lowpass'; fl.Q.value = 3; fl.frequency.setValueAtTime(cut, t); fl.frequency.exponentialRampToValueAtTime(Math.max(200, f * 1.2), t + 0.18);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const pn = panNode(pan, dest);
  o.connect(fl); fl.connect(g); g.connect(pn);
  o.start(t); o.stop(t + dur + 0.05);
  voiceEnd(o, [o, fl, g, pn !== dest ? pn : null], isFx(dest));
  return g;
}

// ---------------------------------------------------------------------------
// VORAGINE sound kit (used by src/voragine/game.js through its Sfx class): shared
// context and effects bus, so it follows the volume settings and the voice limits.
// ---------------------------------------------------------------------------
const VGROUP = { person: 'person', cone: 'prop', hydrant: 'metal', bin: 'metal', lamp: 'metal', bench: 'wood', bush: 'leaf', tree: 'tree', pine: 'tree', kiosk: 'build', fountain: 'water', car: 'car', taxi: 'car', van: 'car', bus: 'car', house: 'build', shop: 'build', apartment: 'build', office: 'tower', tower: 'tower' };
const PENT = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const VS = { last: {}, combo: 0, comboT: -9 };
const vfree = (key, ms) => { const n = performance.now(); if (n - (VS.last[key] || 0) < ms) return false; VS.last[key] = n; return true; };
function debris(t, n, spread, lvl, lo = 1500, hi = 5000) {
  for (let i = 0; i < n; i++) nz(rnd(0.01, 0.04), lvl * rnd(0.4, 1), { t: t + Math.random() * spread, f: rnd(lo, hi), q: rnd(2, 6), pan: rnd(-0.7, 0.7), voice: 'low' });
}
export const vsfx = {
  // size 0..1, kind = KINDS id. Quick successive gulps climb a pentatonic scale (combo).
  gulp(size = 0, kind = '') {
    const t = ctx.currentTime, g = VGROUP[kind] || (size > 0.45 ? 'build' : 'prop');
    if (t - VS.comboT < 0.7) VS.combo = Math.min(PENT.length - 1, VS.combo + 1); else VS.combo = 0;
    VS.comboT = t;
    const up = Math.pow(2, PENT[VS.combo] / 12);
    if (vfree('gulp', 45)) { // the hole's own swallow: a round "gloop" that rises with the combo
      const f = (430 - size * 300) * up;
      osc('sine', f, t, 0.13 + size * 0.2, 0.09 + size * 0.06, { slide: 0.42, a: 0.004 });
      osc('triangle', f * 2.01, t, 0.05, 0.018, { slide: 0.55 });
    }
    switch (g) {
      case 'person': // cartoon squeak
        if (!vfree('person', 70)) break;
        osc('triangle', rnd(950, 1350) * Math.sqrt(up), t + 0.01, 0.13, 0.032, { slide: rnd(1.4, 1.8), slideT: 0.07, cut: 4500, pan: rnd(-0.4, 0.4) });
        osc('sine', rnd(1900, 2400), t + 0.03, 0.07, 0.01, { slide: 0.7 });
        break;
      case 'prop': if (vfree('prop', 60)) { osc('square', rnd(500, 700), t, 0.05, 0.02, { cut: 1600, slide: 0.6 }); nz(0.03, 0.03, { t, f: 2400, q: 2 }); } break;
      case 'metal': if (vfree('metal', 70)) { bell(rnd(650, 1300), t + 0.02, 0.45, 0.026, { ratio: 2.76, index: 2.2, pan: rnd(-0.5, 0.5) }); nz(0.08, 0.025, { t, f: 3500, q: 3 }); } break;
      case 'wood': if (vfree('wood', 70)) { osc('triangle', rnd(180, 260), t, 0.09, 0.05, { slide: 0.7 }); nz(0.05, 0.04, { t, f: 900, q: 2 }); } break;
      case 'leaf': if (vfree('leaf', 80)) nz(0.28, 0.035, { t, type: 'highpass', f: 2500, a: 0.03, pan: rnd(-0.5, 0.5) }); break;
      case 'tree':
        if (!vfree('tree', 90)) break;
        nz(0.4, 0.045, { t, type: 'highpass', f: 2200, a: 0.03, pan: rnd(-0.5, 0.5) });
        osc('sawtooth', rnd(110, 160), t + 0.05, 0.35, 0.02, { slide: 0.7, cut: 700 });   // trunk creak
        osc('sine', 75, t + 0.12, 0.2, 0.06, { slide: 0.6 });
        break;
      case 'water': // fountain: splash and bubbles
        if (!vfree('water', 150)) break;
        nz(0.5, 0.07, { t, f: 700, q: 1, sweep: 3200, a: 0.01 });
        for (let i = 0; i < 6; i++) osc('sine', rnd(500, 1100), t + 0.1 + i * rnd(0.04, 0.09), 0.06, 0.012, { slide: 1.8 });
        break;
      case 'car': { // metal crunch, a thud, and a horn falling away into the hole
        if (!vfree('car', 110)) break;
        nz(0.28, 0.08, { t, f: 1200, q: 1.4, sweep: 500, a: 0.002 });
        osc('sine', 95, t, 0.25, 0.1, { slide: 0.5 });
        debris(t + 0.02, 5, 0.25, 0.03, 2500, 6500);
        if (Math.random() < 0.75) {
          const f0 = kind === 'bus' ? 233 : kind === 'van' ? 311 : kind === 'taxi' ? 466 : 415, d = rnd(0.35, 0.6);
          for (const k of [1, 1.26]) osc('square', f0 * k, t + 0.04, d, 0.012, { cut: 1900, slide: 0.82, slideT: d, a: 0.01, pan: rnd(-0.3, 0.3) });
        }
        break;
      }
      case 'build': case 'tower': { // rumble + debris (+ shattering glass on office blocks and towers)
        if (!vfree('build', 160)) break;
        const k = Math.max(0.4, size), big = g === 'tower';
        nz(0.9 + k * 1.4, 0.14 * k, { t, type: 'lowpass', f: 240, q: 0.6, a: 0.04, buf: brownBuf, sweep: 90 });
        osc('sine', 58, t, 0.6 + k * 0.6, 0.16 * k, { slide: 0.55 });
        nz(0.5, 0.05 * k, { t: t + 0.05, f: 700, q: 0.8, sweep: 250 });
        debris(t + 0.1, big ? 12 : 8, 0.9 + k, 0.03, 900, 4500);
        if (big) for (let i = 0; i < 10; i++) bell(rnd(2800, 6500), t + 0.08 + Math.random() * 0.5, rnd(0.15, 0.4), 0.007, { ratio: rnd(1.4, 2.9), index: 1.5, pan: rnd(-0.8, 0.8) });
        duck(0.25 * k, 0.6, ['music']);
        break;
      }
    }
  },
  // level up: brass triad fanfare, cymbal, sparkle
  level() {
    const t = ctx.currentTime; duck(0.4, 1.1, ['music']);
    [[60, 0], [64, 0.09], [67, 0.18], [72, 0.27]].forEach(([n, d], i) => brass(mtof(n + 12), t + d, i === 3 ? 0.9 : 0.16, 0.05, (i - 1.5) * 0.25));
    brass(mtof(76), t + 0.27, 0.9, 0.035, 0.3);
    drum('crash', t + 0.27, B.sfx, 0.5);
    for (let i = 0; i < 6; i++) bell(mtof(84 + PENT[i]), t + 0.3 + i * 0.05, 0.6, 0.014, { ratio: 3.5, index: 1, rev: 0.4, pan: (i - 2.5) * 0.25 });
  },
  // the player swallowed a rival hole: a big chomp and a triumphant stab
  rival() {
    const t = ctx.currentTime; duck(0.5, 1.2, ['music']);
    osc('sawtooth', 170, t, 0.3, 0.06, { slide: 0.3, cut: 1200 });
    osc('sine', 70, t, 0.6, 0.2, { slide: 0.5 });
    nz(0.5, 0.1, { t, type: 'lowpass', f: 1200, sweep: 150, a: 0.003 });
    [[67, 0.18], [72, 0.18], [76, 0.18], [79, 0.3]].forEach(([n, d], i) => brass(mtof(n), t + d + i * 0.0, 0.8, 0.035, (i - 1.5) * 0.35));
    drum('crash', t + 0.18, B.sfx, 0.4);
  },
  // a rival swallowed another rival somewhere in town: distant bloop
  rivalGone() { const t = ctx.currentTime; osc('sine', 260, t, 0.35, 0.03, { slide: 0.35, rev: 0.4, pan: rnd(-0.7, 0.7) }); nz(0.4, 0.015, { t, type: 'lowpass', f: 500, rev: 0.4 }); },
  // the player got swallowed: sad trombone
  lost() {
    const t = ctx.currentTime; duck(0.5, 1.8, ['music']);
    [[233.1, 0, 0.28], [220, 0.32, 0.28], [207.7, 0.64, 0.28], [196, 0.96, 0.9]].forEach(([f, d, len], i) => {
      osc('sawtooth', f, t + d, len, 0.03, { cut: 900, q: 3, a: 0.03, slide: i === 3 ? 0.94 : 0.99 });
      osc('square', f / 2, t + d, len, 0.012, { cut: 600, a: 0.03 });
    });
  },
  // countdown: 3-2-1 woodblock + tone, then "Via!" (go)
  beep(go = false) {
    const t = ctx.currentTime;
    if (!go) { drum('rim', t, B.sfx, 0.5); bell(784, t, 0.35, 0.04, { ratio: 2, index: 0.6 }); osc('sine', 392, t, 0.18, 0.04); return; }
    [60, 64, 67, 72].forEach((n, i) => brass(mtof(n + 12), t, 0.55, 0.035, (i - 1.5) * 0.3));
    bell(mtof(96), t, 1, 0.02, { ratio: 3.5, rev: 0.4 });
    nz(0.4, 0.04, { t, f: 400, q: 1.2, sweep: 4000, a: 0.08 });
    drum('crash', t, B.sfx, 0.4);
  },
  // last seconds on the clock: ticks that climb
  tick(sec = 5) { const t = ctx.currentTime, f = 1000 + (5 - sec) * 140; drum('rim', t, B.sfx, 0.45); osc('sine', f, t, 0.08, 0.035); },
  // end of the match
  end(win) {
    if (!win) { vsfx.lost(); return; }
    const t = ctx.currentTime; duck(0.5, 2.5, ['music']);
    [[60, 0], [64, 0.12], [67, 0.24], [72, 0.36], [76, 0.48]].forEach(([n, d], i) => brass(mtof(n + 12), t + d, i === 4 ? 1.4 : 0.2, 0.045, (i - 2) * 0.25));
    [60, 64, 67].forEach((n, i) => brass(mtof(n + 12), t + 0.6, 1.4, 0.035, (i - 1) * 0.4));
    drum('crash', t + 0.6, B.sfx, 0.55);
    for (let i = 0; i < 8; i++) bell(mtof(84 + PENT[i]), t + 0.6 + i * 0.06, 0.8, 0.012, { ratio: 3.5, rev: 0.5, pan: (i - 3.5) * 0.2 });
  },
};
for (const k of Object.keys(vsfx)) { const f = vsfx[k]; vsfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('vsfx', k, e); } }; }

// ---------------------------------------------------------------------------
// TERRITORIO combo kit (rsfx): a capture chime whose pitch climbs a major scale with the combo count.
// ---------------------------------------------------------------------------
export const rsfx = {
  combo(n = 1) {
    const t = ctx.currentTime, k = Math.max(0, Math.min(14, n - 1)), deg = [0, 2, 4, 5, 7, 9, 11][k % 7] + 12 * Math.floor(k / 7);
    const f = mtof(67 + deg);
    bell(f, t, 0.32, 0.03, { ratio: 2, index: 0.8 });
    bell(f * 1.5, t + 0.06, 0.4, 0.02, { ratio: 2, index: 0.6 });
    osc('triangle', f / 2, t, 0.1, 0.02, { slide: 1.4, slideT: 0.07 });
  },
};

// ---------------------------------------------------------------------------
// ORDA sound kit (src/orda/game.js): cartoon pops, gate blips that climb with the
// multiplier, thuds on the fortress, a horn for the champion. Same effects bus and
// voice limits as everything else, so the volume settings apply.
// ---------------------------------------------------------------------------
const OS = { gateN: 0, gateT: -9 };
export const osfx = {
  shoot() { const t = ctx.currentTime; osc('sine', rnd(520, 600), t, 0.06, 0.03, { slide: 0.55, voice: 'low' }); nz(0.03, 0.012, { t, type: 'highpass', f: 3000, voice: 'low' }); },
  // gate pass: a bright blip; rapid passes climb the pentatonic scale
  gate(mult = 2) {
    const t = ctx.currentTime;
    if (t - OS.gateT < 0.5) OS.gateN = Math.min(PENT.length - 1, OS.gateN + 1); else OS.gateN = 0;
    OS.gateT = t;
    const f = mtof(72 + PENT[OS.gateN]) * (mult >= 3 ? 1.5 : 1);
    bell(f, t, 0.25, 0.022, { ratio: 2, index: 0.8, pan: rnd(-0.3, 0.3) });
    osc('triangle', f / 2, t, 0.08, 0.02, { slide: 1.5, slideT: 0.06 });
  },
  minus() { const t = ctx.currentTime; osc('square', 300, t, 0.12, 0.02, { slide: 0.5, cut: 1200 }); },
  pop() { const t = ctx.currentTime; osc('sine', rnd(700, 1000), t, 0.05, 0.022, { slide: 0.35, voice: 'low', pan: rnd(-0.5, 0.5) }); nz(0.025, 0.02, { t, f: rnd(1500, 3000), q: 2, voice: 'low' }); },
  fall() { const t = ctx.currentTime; osc('sine', 900, t, 0.45, 0.025, { slide: 0.25, slideT: 0.45 }); },
  swat() { const t = ctx.currentTime; nz(0.12, 0.05, { t, f: 900, q: 1.2, sweep: 2600 }); osc('triangle', rnd(600, 900), t + 0.02, 0.18, 0.02, { slide: 1.8, slideT: 0.12 }); },
  saw() { const t = ctx.currentTime; nz(0.09, 0.04, { t, f: 5200, q: 4 }); osc('sawtooth', 1400, t, 0.06, 0.012, { cut: 4000 }); },
  hit() { const t = ctx.currentTime; osc('sine', 110, t, 0.14, 0.07, { slide: 0.5 }); nz(0.08, 0.035, { t, type: 'lowpass', f: 700 }); },
  crash() { const t = ctx.currentTime; duck(0.3, 0.6, ['music']); nz(0.9, 0.12, { t, type: 'lowpass', f: 300, buf: brownBuf, sweep: 90, a: 0.02 }); osc('sine', 60, t, 0.6, 0.15, { slide: 0.5 }); debris(t + 0.05, 10, 0.7, 0.03, 900, 4500); },
  champ() { const t = ctx.currentTime; duck(0.35, 0.8, ['music']); [[55, 0], [62, 0.12], [67, 0.24]].forEach(([n, d], i) => brass(mtof(n + 12), t + d, i === 2 ? 0.7 : 0.14, 0.05, (i - 1) * 0.3)); drum('tom', t, B.sfx, 0.7, 0, 0.8); },
  boom() { const t = ctx.currentTime; duck(0.5, 0.9, ['music']); osc('sine', 52, t, 0.9, 0.22, { slide: 0.45 }); nz(1.1, 0.14, { t, type: 'lowpass', f: 600, sweep: 80, a: 0.004 }); drum('crash', t + 0.02, B.sfx, 0.5); debris(t + 0.05, 8, 0.6, 0.03, 1200, 5000); },
  slam() { const t = ctx.currentTime; osc('sine', 80, t, 0.25, 0.1, { slide: 0.6 }); nz(0.2, 0.05, { t, type: 'lowpass', f: 900 }); },
  burst() { const t = ctx.currentTime; for (let i = 0; i < 8; i++) osc('sine', mtof(76 + PENT[i]), t + i * 0.03, 0.12, 0.02, { slide: 1.3, pan: (i - 3.5) * 0.2 }); nz(0.3, 0.04, { t, f: 2400, q: 1, sweep: 6000 }); },
  alarm() { const t = ctx.currentTime; for (let i = 0; i < 3; i++) { osc('square', 620, t + i * 0.24, 0.1, 0.025, { cut: 2200 }); osc('square', 460, t + i * 0.24 + 0.12, 0.1, 0.025, { cut: 2200 }); } drum('crash', t, B.sfx, 0.3); },
  wave() { const t = ctx.currentTime; brass(mtof(50), t, 0.4, 0.03, 0); brass(mtof(53), t + 0.15, 0.5, 0.03, 0); },
  hurt() { const t = ctx.currentTime; osc('sawtooth', 160, t, 0.18, 0.04, { slide: 0.6, cut: 900 }); },
  toggle() { const t = ctx.currentTime; osc('square', 880, t, 0.04, 0.012, { cut: 3000 }); osc('square', 660, t + 0.05, 0.04, 0.012, { cut: 3000 }); },
  ready() { const t = ctx.currentTime; [72, 76, 79, 84].forEach((n, i) => bell(mtof(n), t + i * 0.06, 0.5, 0.025, { ratio: 3.5, index: 1, pan: (i - 1.5) * 0.3 })); },
  beep() { vsfx.beep(false); },
  go() { vsfx.beep(true); },
  collapse() { const t = ctx.currentTime; duck(0.6, 2, ['music']); nz(2.2, 0.2, { t, type: 'lowpass', f: 260, buf: brownBuf, sweep: 70, a: 0.05 }); osc('sine', 45, t, 1.6, 0.24, { slide: 0.5 }); debris(t + 0.1, 18, 1.6, 0.035, 700, 5000); },
  win() { vsfx.end(true); },
  lose() { vsfx.lost(); },
};
for (const k of Object.keys(osfx)) { const f = osfx[k]; osfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('osfx', k, e); } }; }

// ---------------------------------------------------------------------------
// CINGOLI — tank arena kit (shots, ricochets, crates, explosions, pickups, mines). Same voice limits as the rest;
// `p` is the stereo position -1..1 (left to right of the board).
// ---------------------------------------------------------------------------
const CS = { shotT: 0, bT: 0, cT: 0 };
export const tsfx = {
  shot(p = 0, rocket = false) {
    const t = ctx.currentTime; if (t - CS.shotT < 0.02) return; CS.shotT = t;
    if (rocket) { nz(0.35, 0.05, { t, f: 500, q: 1.2, sweep: 3200, pan: p, a: 0.05 }); osc('sawtooth', 120, t, 0.3, 0.035, { slide: 2.4, cut: 1800, pan: p }); return; }
    osc('square', 210, t, 0.09, 0.03, { slide: 0.35, cut: 1500, pan: p }); osc('sine', 85, t, 0.14, 0.07, { slide: 0.5, pan: p }); nz(0.07, 0.05, { t, type: 'lowpass', f: 2200, sweep: 300, pan: p });
  },
  bounce(p = 0) { const t = ctx.currentTime; if (t - CS.bT < 0.03) return; CS.bT = t; bell(rnd(1500, 2100), t, 0.2, 0.022, { ratio: 2.7, index: 0.5, pan: p, rev: 0.1 }); nz(0.025, 0.03, { t, type: 'highpass', f: 3500, pan: p }); },
  crate(p = 0) { const t = ctx.currentTime; if (t - CS.cT < 0.04) return; CS.cT = t; nz(0.2, 0.08, { t, f: 650, q: 0.8, sweep: 180, pan: p }); osc('triangle', 170, t, 0.12, 0.05, { slide: 0.5, pan: p }); debris(t + 0.02, 6, 0.4, 0.03, 700, 3200); },
  boom(p = 0, big = 1) { const t = ctx.currentTime; osc('sine', 62, t, 0.55 * big, 0.2, { slide: 0.45, pan: p }); nz(0.6 * big, 0.12, { t, type: 'lowpass', f: 900, sweep: 90, a: 0.004, pan: p }); debris(t + 0.04, 7, 0.5, 0.03, 1200, 5000); },
  die(p = 0) { const t = ctx.currentTime; duck(0.35, 0.6, ['music']); osc('sine', 48, t, 0.9, 0.24, { slide: 0.4, pan: p }); nz(0.9, 0.16, { t, type: 'lowpass', f: 1100, sweep: 70, a: 0.004, pan: p }); debris(t + 0.05, 10, 0.7, 0.035, 900, 5500); },
  hit(p = 0) { const t = ctx.currentTime; osc('square', 300, t, 0.1, 0.04, { slide: 0.4, cut: 1200, pan: p }); nz(0.08, 0.06, { t, f: 2000, q: 1, pan: p }); },
  shield(p = 0) { const t = ctx.currentTime; bell(1318, t, 0.4, 0.04, { ratio: 3, index: 1, pan: p, rev: 0.3 }); osc('sine', 660, t, 0.2, 0.03, { slide: 1.8, pan: p }); },
  pick(p = 0) { const t = ctx.currentTime;[0, 4, 7, 12].forEach((n, i) => bell(mtof(72 + n), t + i * 0.05, 0.3, 0.025, { ratio: 2, index: 0.7, pan: p })); },
  mine(p = 0) { const t = ctx.currentTime; osc('square', 520, t, 0.04, 0.03, { cut: 2400, pan: p }); osc('square', 380, t + 0.07, 0.05, 0.03, { cut: 2000, pan: p }); },
  tick(p = 0) { const t = ctx.currentTime; osc('square', 1700, t, 0.02, 0.012, { cut: 3200, pan: p, voice: 'low' }); },
  laser(p = 0) { const t = ctx.currentTime; osc('sawtooth', 700, t, 0.5, 0.012, { slide: 2.2, cut: 3200, pan: p, a: 0.2, voice: 'low' }); },
  clash(p = 0) { const t = ctx.currentTime; nz(0.07, 0.05, { t, type: 'highpass', f: 4000, pan: p }); osc('triangle', 1400, t, 0.05, 0.02, { slide: 0.5, pan: p }); },
  drop() { const t = ctx.currentTime; bell(mtof(84), t, 0.35, 0.02, { ratio: 3, index: 0.6 }); },
  go() { vsfx.beep(true); },
  count() { vsfx.beep(false); },
};
for (const k of Object.keys(tsfx)) { const f = tsfx[k]; tsfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('tsfx', k, e); } }; }

// ---------------------------------------------------------------------------
// BOTTI — bomb-arena kit (plonk of a dropped bomb, fizzing fuse, booms that climb in pitch along a chain
// reaction, crates, power-ups, kicks, the remote click, the hurry alarm and falling blocks). `p` = pan -1..1.
// ---------------------------------------------------------------------------
const BS = { boomT: -9, chain: 0, cT: 0, pT: 0 };
export const bsfx = {
  place(p = 0) { const t = ctx.currentTime; if (t - BS.pT < 0.03) return; BS.pT = t; osc('sine', 260, t, 0.1, 0.07, { slide: 0.55, pan: p }); osc('triangle', 520, t, 0.04, 0.02, { slide: 0.6, pan: p }); nz(0.05, 0.02, { t, type: 'lowpass', f: 900, pan: p }); },
  fuse(p = 0) { const t = ctx.currentTime; nz(0.14, 0.008, { t, type: 'highpass', f: 5200, pan: p, voice: 'low' }); },
  boom(p = 0, chain = 0, big = 1) {
    const t = ctx.currentTime;
    if (t - BS.boomT < 0.5) BS.chain = Math.min(10, BS.chain + 1); else BS.chain = 0;
    BS.boomT = t;
    const k = Math.max(chain, BS.chain), up = Math.pow(1.06, k), lv = Math.max(0.45, 1 - k * 0.07);
    if (k === 0) duck(0.4, 0.5, ['music']);
    osc('sine', 70 * up, t, 0.5 * big, 0.2 * lv, { slide: 0.42, pan: p });
    nz(0.55 * big, 0.13 * lv, { t, type: 'lowpass', f: 1300 * up, sweep: 90, a: 0.003, pan: p });
    osc('square', 150 * up, t, 0.08, 0.03 * lv, { slide: 0.4, cut: 1500, pan: p });
    if (k > 0) bell(mtof(64 + PENT[Math.min(PENT.length - 1, k)]), t + 0.01, 0.28, 0.018, { ratio: 2.4, index: 1.2, pan: p, rev: 0.2 });
    debris(t + 0.04, 6, 0.45, 0.025, 1000, 4800);
  },
  crate(p = 0) { const t = ctx.currentTime; if (t - BS.cT < 0.035) return; BS.cT = t; nz(0.16, 0.06, { t, f: 700, q: 0.9, sweep: 200, pan: p }); osc('triangle', 190, t, 0.1, 0.04, { slide: 0.5, pan: p }); },
  pick(p = 0, kind = 1) { const t = ctx.currentTime; const base = 72 + (kind % 3) * 2;[0, 4, 7, 12].forEach((n, i) => bell(mtof(base + n), t + i * 0.045, 0.28, 0.024, { ratio: 2, index: 0.7, pan: p })); },
  burn(p = 0) { const t = ctx.currentTime; osc('sawtooth', 500, t, 0.18, 0.015, { slide: 0.4, cut: 1800, pan: p }); },
  kick(p = 0) { const t = ctx.currentTime; osc('sine', 180, t, 0.08, 0.06, { slide: 0.6, pan: p }); nz(0.2, 0.02, { t, f: 1200, q: 2, sweep: 400, pan: p }); },
  stop(p = 0) { const t = ctx.currentTime; osc('sine', 120, t, 0.06, 0.04, { slide: 0.7, pan: p }); },
  remote() { const t = ctx.currentTime; osc('square', 1500, t, 0.03, 0.015, { cut: 3000 }); osc('square', 2100, t + 0.04, 0.03, 0.015, { cut: 3500 }); },
  die(p = 0) { const t = ctx.currentTime; duck(0.4, 0.8, ['music']); osc('square', 660, t, 0.5, 0.03, { slide: 0.25, slideT: 0.5, cut: 2400, pan: p }); osc('sine', 90, t + 0.05, 0.4, 0.12, { slide: 0.5, pan: p }); [0, 1, 2].forEach((i) => bell(mtof(84 - i * 5), t + 0.08 + i * 0.07, 0.25, 0.015, { ratio: 3.1, index: 0.9, pan: p })); },
  shield(p = 0) { const t = ctx.currentTime; bell(1318, t, 0.45, 0.04, { ratio: 3, index: 1, pan: p, rev: 0.3 }); osc('sine', 660, t, 0.2, 0.03, { slide: 1.8, pan: p }); },
  enemy(p = 0) { const t = ctx.currentTime; osc('square', 880, t, 0.06, 0.02, { slide: 1.6, cut: 3000, pan: p }); osc('sine', 300, t + 0.05, 0.14, 0.05, { slide: 0.4, pan: p }); },
  bossHit(p = 0) { const t = ctx.currentTime; osc('sawtooth', 110, t, 0.3, 0.06, { slide: 0.6, cut: 900, pan: p }); nz(0.2, 0.06, { t, type: 'lowpass', f: 800, pan: p }); },
  bossDie() { const t = ctx.currentTime; duck(0.6, 1.6, ['music']); nz(1.6, 0.18, { t, type: 'lowpass', f: 400, buf: brownBuf, sweep: 70, a: 0.03 }); osc('sine', 50, t, 1.3, 0.22, { slide: 0.5 }); debris(t + 0.1, 16, 1.4, 0.035, 700, 5000); },
  door() { const t = ctx.currentTime;[60, 64, 67, 72, 76].forEach((n, i) => bell(mtof(n + 12), t + i * 0.07, 0.6, 0.026, { ratio: 3.5, index: 1, pan: (i - 2) * 0.25, rev: 0.25 })); },
  hurry() { const t = ctx.currentTime; for (let i = 0; i < 4; i++) { osc('square', 740, t + i * 0.22, 0.1, 0.03, { cut: 2600 }); osc('square', 554, t + i * 0.22 + 0.11, 0.1, 0.03, { cut: 2600 }); } },
  fall(p = 0) { const t = ctx.currentTime; osc('sine', 90, t, 0.18, 0.08, { slide: 0.5, pan: p }); nz(0.12, 0.05, { t, type: 'lowpass', f: 700, pan: p }); },
  count(go = false) { vsfx.beep(go); },
  summon(p = 0) { const t = ctx.currentTime; osc('triangle', 300, t, 0.3, 0.03, { slide: 2.2, pan: p }); nz(0.25, 0.02, { t, f: 1800, q: 2, sweep: 5000, pan: p }); },
  slam(p = 0) { const t = ctx.currentTime; osc('sine', 70, t, 0.3, 0.14, { slide: 0.55, pan: p }); nz(0.22, 0.07, { t, type: 'lowpass', f: 600, pan: p }); },
};
for (const k of Object.keys(bsfx)) { const f = bsfx[k]; bsfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('bsfx', k, e); } }; }

// ---------------------------------------------------------------------------
// MUSIC — generative but composed: each theme has chords per bar, a section
// arrangement (intro / verse / chorus / break) with instrument layers, drum
// patterns, bass lines, arps and hand-written lead melodies. Switching mood
// crossfades the outgoing song into the new one.
// ---------------------------------------------------------------------------
// Pattern helpers: 16-step strings, x = hit, X = accent, - = soft
const P16 = (s) => [...s].map((ch) => (ch === 'X' ? 1 : ch === 'x' ? 0.75 : ch === '-' ? 0.4 : 0));
const THEMES = {
  // MENU — "Apex": cinematic synthwave in A minor
  menu: {
    bpm: 100, swing: 0, level: 0.95, cut: 1700,
    chords: [
      { b: 45, n: [57, 60, 64, 71] }, { b: 41, n: [53, 57, 60, 64] }, { b: 48, n: [55, 60, 64, 67] }, { b: 43, n: [55, 59, 62, 67] },
      { b: 45, n: [57, 60, 64, 71] }, { b: 41, n: [53, 57, 60, 65] }, { b: 50, n: [53, 57, 62, 65] }, { b: 40, n: [56, 59, 64, 68] },
    ],
    sections: [
      { name: 'intro', bars: 4, L: { pad: 1, arp: 0.5, riser: 1 } },
      { name: 'verse', bars: 8, L: { pad: 1, arp: 1, bass: 1, drums: 'lite' } },
      { name: 'chorus', bars: 8, L: { pad: 1, arp: 1, bass: 1, drums: 'full', lead: 1, pump: 1 } },
      { name: 'verse', bars: 8, L: { pad: 1, arp: 1, bass: 1, drums: 'lite', counter: 1 } },
      { name: 'chorus', bars: 8, L: { pad: 1, arp: 1, bass: 1, drums: 'full', lead: 1, counter: 1, pump: 1, bells: 1 } },
      { name: 'break', bars: 4, L: { pad: 1, lead: 0.6, riser: 1, bells: 0.6 } },
    ],
    loopFrom: 1, pump: 0.4,
    drums: {
      lite: { kick: P16('X.........x.....'), snare: P16('........X.......'), hat: P16('..x...x...x...x.'), shaker: P16('-x-x-x-x-x-x-x-x') },
      full: { kick: P16('X...x...X...x...'), snare: P16('....X.......X...'), hat: P16('x-x-x-x-x-x-x-xx'), ohat: P16('..............x.'), rim: P16('...x.......x..x.'), tom: P16('................') },
    },
    bass: P16('X.x.x.xX.x.x.x.x'), bassOct: [0, 0, 12, 0, 0, 12, 0, 0, 0, 0, 12, 0, 0, 12, 0, 12],
    arp: { order: [0, 1, 2, 3, 2, 1, 2, 3], rate: 2, oct: 12, wave: 'square', vol: 0.022 },
    leadWave: 'saw',
    lead: [
      [[0, 76, 4], [4, 74, 2], [6, 72, 2], [8, 71, 4], [12, 72, 4]],
      [[0, 69, 6], [6, 72, 2], [8, 76, 4], [12, 77, 4]],
      [[0, 79, 6], [6, 77, 2], [8, 76, 4], [12, 72, 4]],
      [[0, 74, 8], [8, 71, 4], [12, 74, 4]],
      [[0, 76, 4], [4, 74, 2], [6, 72, 2], [8, 71, 4], [12, 72, 4]],
      [[0, 69, 4], [4, 72, 4], [8, 77, 4], [12, 81, 4]],
      [[0, 81, 4], [4, 79, 2], [6, 77, 2], [8, 77, 4], [12, 76, 4]],
      [[0, 76, 8], [8, 80, 4], [12, 83, 4]],
    ],
    counter: [[[8, 64, 8]], [[8, 65, 8]], [[8, 67, 8]], [[8, 62, 8]], [[8, 64, 8]], [[8, 65, 8]], [[8, 62, 8]], [[8, 59, 8]]],
  },
  // MANAGEMENT — "Paddock": warm lo-fi house, electric piano, swing
  manage: {
    bpm: 90, swing: 0.16, level: 1.1, cut: 1300,
    chords: [
      { b: 38, n: [53, 57, 60, 64] }, { b: 43, n: [53, 59, 64, 69] }, { b: 36, n: [52, 55, 59, 62] }, { b: 45, n: [55, 61, 64, 70] },
    ],
    sections: [
      { name: 'intro', bars: 2, L: { keys: 1, vinyl: 1, pad: 0.5 } },
      { name: 'verse', bars: 8, L: { keys: 1, bass: 1, drums: 'lofi', vinyl: 1, pad: 0.35 } },
      { name: 'chorus', bars: 8, L: { keys: 1, bass: 1, drums: 'lofi2', lead: 1, pad: 0.6, vinyl: 1 } },
      { name: 'verse', bars: 8, L: { keys: 1, bass: 1, drums: 'lofi2', vinyl: 1, counter: 1 } },
      { name: 'break', bars: 4, L: { keys: 1, pad: 0.8, vinyl: 1 } },
    ],
    loopFrom: 1,
    drums: {
      lofi: { kick: P16('X......x..x.....'), snare: P16('....X.......X...'), hat: P16('x.-.x.-.x.-.x.-.') },
      lofi2: { kick: P16('X......x..x...-.'), snare: P16('....X.......X..-'), hat: P16('x-x-x-x-x-x-x-x-'), shaker: P16('-x-x-x-x-x-x-x-x'), rim: P16('..-.......-...-.') },
    },
    bassLine: [[0, 0, 6], [7, 7, 2], [10, 12, 3], [14, 10, 2]],   // [step, semis above root, len]
    keysHits: [[0, 7, 0.9], [6, 2, 0.5], [10, 4, 0.6]],             // [step, len, vel]
    leadWave: 'bell',
    lead: [
      [[2, 69, 2], [4, 72, 2], [7, 76, 5], [14, 74, 2]],
      [[0, 71, 6], [8, 69, 2], [10, 71, 2], [12, 74, 4]],
      [[2, 76, 2], [4, 79, 4], [10, 76, 2], [12, 74, 4]],
      [[0, 73, 6], [6, 76, 2], [8, 79, 4], [12, 77, 4]],
    ],
    counter: [[[12, 72, 4]], [[12, 71, 4]], [[12, 67, 4]], [[12, 69, 4]]],
  },
  // RACE — "Lights Out": tense driving electronica in E minor (sits under the engines)
  race: {
    bpm: 128, swing: 0, level: 0.55, cut: 2000,
    chords: [{ b: 40, n: [52, 55, 59, 64] }, { b: 36, n: [52, 55, 60, 64] }, { b: 38, n: [50, 54, 57, 62] }, { b: 35, n: [51, 54, 59, 63] }],
    sections: [
      { name: 'verse', bars: 8, L: { bass: 1, arp: 1, drums: 'drive', pump: 1 } },
      { name: 'chorus', bars: 8, L: { bass: 1, arp: 1, drums: 'full', stabs: 1, pad: 0.6, pump: 1 } },
      { name: 'break', bars: 4, L: { pad: 1, arp: 0.7, riser: 1 } },
      { name: 'drop', bars: 8, L: { bass: 1, arp: 0.8, drums: 'full', stabs: 1, lead: 0.7, pump: 1 } },
    ],
    loopFrom: 0, pump: 0.45,
    drums: {
      drive: { kick: P16('X...X...X...X...'), hat: P16('..x...x...x...x.'), snare: P16('................'), shaker: P16('-x---x---x---x--') },
      full: { kick: P16('X...X...X...X...'), clap: P16('....X.......X...'), hat: P16('-.x--.x--.x--.x-'), ohat: P16('..x...x...x...x.'), tom: P16('.............x.x') },
    },
    leadWave: 'saw',
    lead: [
      [[0, 76, 3], [3, 79, 3], [6, 76, 2], [8, 74, 4], [12, 71, 4]],
      [[0, 72, 3], [3, 76, 3], [6, 79, 2], [8, 81, 4], [12, 79, 4]],
      [[0, 78, 3], [3, 74, 3], [6, 69, 2], [8, 74, 4], [12, 78, 4]],
      [[0, 75, 3], [3, 78, 3], [6, 83, 2], [8, 81, 4], [12, 78, 4]],
    ],
    bass: P16('-xx-xx-xx-xx-xxx'), bassOct: [0, 12, 0, 0, 12, 0, 0, 12, 0, 0, 12, 0, 0, 12, 0, 12],
    arp: { order: [0, 2, 1, 3, 2, 1, 3, 2], rate: 1, oct: 12, wave: 'square', vol: 0.014 },
    stabs: P16('X..x..x...x..x..'),
  },
  // VICTORY — "Podio": bright anthem in C major with brass and bells
  win: {
    bpm: 116, swing: 0, level: 0.72, cut: 2400,
    chords: [
      { b: 36, n: [60, 64, 67, 72] }, { b: 35, n: [59, 62, 67, 71] }, { b: 33, n: [57, 60, 64, 69] }, { b: 41, n: [57, 60, 65, 69] },
      { b: 40, n: [55, 60, 64, 67] }, { b: 41, n: [57, 60, 65, 69] }, { b: 43, n: [55, 59, 62, 67] }, { b: 36, n: [55, 60, 64, 72] },
    ],
    sections: [
      { name: 'stinger', bars: 1, L: { stinger: 1, pad: 1 } },
      { name: 'chorus', bars: 8, L: { pad: 1, bass: 1, drums: 'full', lead: 1, brass: 1, pump: 1, bells: 0.7 } },
      { name: 'verse', bars: 8, L: { pad: 1, arp: 1, bass: 1, drums: 'lite', counter: 1 } },
      { name: 'chorus', bars: 8, L: { pad: 1, arp: 0.6, bass: 1, drums: 'full', lead: 1, brass: 1, pump: 1, bells: 1 } },
    ],
    loopFrom: 1, pump: 0.3,
    counter: [[[8, 64, 8]], [[8, 62, 8]], [[8, 60, 8]], [[8, 65, 8]], [[8, 64, 8]], [[8, 65, 8]], [[8, 67, 8]], [[8, 64, 8]]],
    drums: {
      lite: { kick: P16('X.......X.......'), snare: P16('....X.......X...'), hat: P16('x.x.x.x.x.x.x.x.'), shaker: P16('-x-x-x-x-x-x-x-x') },
      full: { kick: P16('X...X...X...X..x'), snare: P16('....X.......X...'), clap: P16('....X.......X...'), hat: P16('x-x-x-x-x-x-x-x-'), ohat: P16('..x...x...x...x.'), tom: P16('............x.xx') },
    },
    bass: P16('X.x.X.x.X.x.X.xx'), bassOct: [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 7],
    arp: { order: [0, 1, 2, 3, 2, 1, 2, 3], rate: 2, oct: 12, wave: 'square', vol: 0.02 },
    leadWave: 'saw',
    lead: [
      [[0, 67, 2], [2, 72, 2], [4, 76, 4], [8, 79, 6], [14, 76, 2]],
      [[0, 74, 4], [4, 71, 2], [6, 74, 2], [8, 79, 8]],
      [[0, 81, 4], [4, 79, 2], [6, 76, 2], [8, 72, 4], [12, 76, 4]],
      [[0, 77, 4], [4, 76, 2], [6, 74, 2], [8, 72, 8]],
      [[0, 79, 4], [4, 81, 2], [6, 79, 2], [8, 76, 4], [12, 72, 4]],
      [[0, 77, 4], [4, 76, 2], [6, 74, 2], [8, 72, 4], [12, 69, 4]],
      [[0, 71, 4], [4, 72, 2], [6, 74, 2], [8, 79, 8]],
      [[0, 84, 12]],
    ],
    brassHits: P16('X.....x.....x...'),
  },
  // DERBY — "Scontro": garage punk-rock in E, distorted power chords
  derby: {
    bpm: 152, swing: 0, level: 1.05, cut: 2600,
    chords: [
      { b: 40, n: [40, 47, 52] }, { b: 40, n: [40, 47, 52] }, { b: 43, n: [43, 50, 55] }, { b: 45, n: [45, 52, 57] },
      { b: 40, n: [40, 47, 52] }, { b: 40, n: [40, 47, 52] }, { b: 48, n: [48, 55, 60] }, { b: 38, n: [38, 45, 50] },
    ],
    sections: [
      { name: 'intro', bars: 4, L: { guitar: 'mute', drums: 'rock' } },
      { name: 'verse', bars: 8, L: { guitar: 'mute', bass: 1, drums: 'rock' } },
      { name: 'chorus', bars: 8, L: { guitar: 'open', bass: 1, drums: 'rock2', lead: 1 } },
      { name: 'break', bars: 4, L: { guitar: 'open', drums: 'half' } },
    ],
    loopFrom: 1,
    drums: {
      rock: { kick: P16('X.....x.X.......'), snare: P16('....X.......X...'), hat: P16('x.x.x.x.x.x.x.x.') },
      rock2: { kick: P16('X.x...x.X.x.....'), snare: P16('....X.......X..x'), ohat: P16('x.x.x.x.x.x.x.x.') },
      half: { kick: P16('X.......x.......'), snare: P16('........X.......'), ohat: P16('x...x...x...x...') },
    },
    bass: P16('x.x.x.x.x.x.x.x.'), bassOct: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    guitarPat: P16('X.x.x.x.X.x.x.xx'),
    leadWave: 'dist',
    lead: [
      [[0, 64, 2], [2, 67, 2], [4, 69, 2], [6, 67, 2], [8, 64, 4], [12, 62, 2], [14, 64, 2]],
      [[0, 64, 8], [8, 71, 4], [12, 69, 4]],
      [[0, 67, 4], [4, 69, 2], [6, 71, 2], [8, 74, 4], [12, 71, 4]],
      [[0, 69, 6], [6, 67, 2], [8, 69, 8]],
      [[0, 64, 2], [2, 67, 2], [4, 69, 2], [6, 67, 2], [8, 64, 4], [12, 62, 2], [14, 64, 2]],
      [[0, 64, 8], [8, 76, 4], [12, 74, 4]],
      [[0, 72, 4], [4, 71, 2], [6, 67, 2], [8, 64, 8]],
      [[0, 62, 4], [4, 64, 2], [6, 66, 2], [8, 67, 4], [12, 66, 4]],
    ],
  },
};
// VORAGINE — "Buco Goloso": bouncy, cheeky pop in C (mallets, slap bass, claps, boings)
THEMES.voragine = {
  bpm: 128, swing: 0.07, level: 0.95, cut: 2600, pump: 0.35,
  chords: [
    { b: 36, n: [60, 64, 67, 72] }, { b: 33, n: [57, 60, 64, 69] }, { b: 41, n: [53, 57, 60, 65] }, { b: 43, n: [55, 59, 62, 67] },
    { b: 36, n: [60, 64, 67, 72] }, { b: 40, n: [56, 59, 62, 64] }, { b: 41, n: [57, 60, 65, 69] }, { b: 43, n: [55, 59, 62, 65] },
  ],
  sections: [
    { name: 'intro', bars: 2, L: { plucks: 1, drums: 'intro' } },
    { name: 'verse', bars: 8, L: { plucks: 1, bass: 1, drums: 'bounce', counter: 1 } },
    { name: 'chorus', bars: 8, L: { plucks: 0.7, bass: 1, drums: 'full', lead: 1, pump: 1, pad: 0.5, boing: 1 } },
    { name: 'break', bars: 4, L: { arp: 1, drums: 'half', riser: 1, plucks: 0.5 } },
    { name: 'chorus', bars: 8, L: { plucks: 0.7, bass: 1, drums: 'full', lead: 1, pump: 1, pad: 0.5, boing: 1, bells: 0.8 } },
  ],
  loopFrom: 1,
  drums: {
    intro: { clap: P16('....X.......X...'), hat: P16('..x...x...x...x.') },
    bounce: { kick: P16('X...X...X...X...'), clap: P16('....X.......X...'), hat: P16('..x...x...x...x.'), shaker: P16('-x-x-x-x-x-x-x-x') },
    full: { kick: P16('X...X...X...X...'), clap: P16('....X.......X...'), snare: P16('....x.......x..-'), ohat: P16('..x...x...x...x.'), shaker: P16('-x-x-x-x-x-x-x-x'), rim: P16('.x.....x.x......'), tom: P16('..............xx') },
    half: { kick: P16('X.......X.......'), clap: P16('........X.......'), hat: P16('x.x.x.x.x.x.x.x.') },
  },
  bassLine: [[0, 0, 2], [3, 12, 1], [4, 0, 2], [6, 7, 2], [8, 0, 2], [11, 12, 1], [12, 7, 2], [14, 12, 2]],
  plucks: P16('..x...x...x..x.x'),
  arp: { order: [0, 1, 2, 3, 2, 1, 3, 2], rate: 1, oct: 12, wave: 'square', vol: 0.016 },
  leadWave: 'mallet',
  lead: [
    [[0, 72, 2], [2, 76, 2], [4, 79, 2], [6, 76, 1], [7, 79, 1], [8, 84, 4], [12, 79, 2], [14, 76, 2]],
    [[0, 76, 2], [2, 72, 2], [4, 69, 4], [8, 72, 2], [10, 76, 2], [12, 74, 4]],
    [[0, 72, 2], [2, 77, 2], [4, 81, 2], [6, 77, 2], [8, 84, 3], [11, 81, 1], [12, 77, 4]],
    [[0, 79, 2], [2, 74, 2], [4, 71, 2], [6, 74, 2], [8, 79, 6], [14, 83, 2]],
    [[0, 84, 2], [2, 79, 2], [4, 76, 2], [6, 79, 2], [8, 72, 4], [12, 76, 2], [14, 79, 2]],
    [[0, 80, 3], [3, 76, 1], [4, 71, 2], [6, 74, 2], [8, 76, 4], [12, 80, 4]],
    [[0, 81, 2], [2, 77, 2], [4, 72, 2], [6, 77, 2], [8, 81, 2], [10, 84, 2], [12, 86, 4]],
    [[0, 83, 2], [2, 79, 2], [4, 74, 2], [6, 71, 2], [8, 79, 4], [12, 67, 2], [14, 71, 2]],
  ],
  counter: [[[0, 67, 6], [8, 72, 6]], [[0, 64, 6], [8, 69, 6]], [[0, 65, 6], [8, 69, 6]], [[0, 67, 6], [8, 71, 6]], [[0, 67, 6], [8, 72, 6]], [[0, 68, 6], [8, 71, 6]], [[0, 69, 6], [8, 72, 6]], [[0, 71, 6], [8, 74, 6]]],
};
// ORDA — "Marcia dei Fagioli": a bouncy brass-and-mallet march in F, claps and toms
THEMES.orda = {
  bpm: 132, swing: 0.04, level: 0.95, cut: 2800, pump: 0.3,
  chords: [
    { b: 41, n: [57, 60, 65, 69] }, { b: 38, n: [57, 62, 65, 69] }, { b: 46, n: [58, 62, 65, 70] }, { b: 48, n: [55, 60, 64, 67] },
    { b: 41, n: [57, 60, 65, 69] }, { b: 45, n: [57, 61, 64, 69] }, { b: 46, n: [58, 62, 65, 70] }, { b: 48, n: [58, 60, 64, 67] },
  ],
  sections: [
    { name: 'intro', bars: 2, L: { drums: 'march', brass: 1 } },
    { name: 'verse', bars: 8, L: { plucks: 1, bass: 1, drums: 'march', counter: 1 } },
    { name: 'chorus', bars: 8, L: { plucks: 0.6, bass: 1, drums: 'full', lead: 1, brass: 1, pump: 1, boing: 1 } },
    { name: 'break', bars: 4, L: { arp: 1, drums: 'half', riser: 1 } },
    { name: 'chorus', bars: 8, L: { plucks: 0.6, bass: 1, drums: 'full', lead: 1, brass: 1, pump: 1, bells: 0.8 } },
  ],
  loopFrom: 1,
  drums: {
    march: { kick: P16('X.......X.......'), snare: P16('....x..-....x.x-'), clap: P16('....X.......X...'), hat: P16('x.x.x.x.x.x.x.x.') },
    full: { kick: P16('X...X...X...X...'), clap: P16('....X.......X...'), snare: P16('..-.x.-...-.x.xx'), ohat: P16('..x...x...x...x.'), tom: P16('..............xX') },
    half: { kick: P16('X.......X.......'), clap: P16('........X.......'), shaker: P16('-x-x-x-x-x-x-x-x') },
  },
  bassLine: [[0, 0, 2], [4, 7, 2], [8, 0, 2], [12, 7, 1], [14, 12, 2]],
  plucks: P16('..x...x...x...x.'),
  brassHits: P16('X.....x.....x...'),
  arp: { order: [0, 1, 2, 3, 2, 1, 0, 2], rate: 1, oct: 12, wave: 'square', vol: 0.014 },
  leadWave: 'mallet',
  lead: [
    [[0, 72, 2], [2, 77, 2], [4, 81, 2], [6, 77, 2], [8, 84, 4], [12, 81, 4]],
    [[0, 81, 2], [2, 77, 2], [4, 74, 4], [8, 77, 2], [10, 81, 2], [12, 79, 4]],
    [[0, 77, 2], [2, 82, 2], [4, 86, 2], [6, 82, 2], [8, 81, 3], [11, 79, 1], [12, 77, 4]],
    [[0, 79, 2], [2, 76, 2], [4, 72, 2], [6, 76, 2], [8, 79, 6], [14, 84, 2]],
    [[0, 84, 2], [2, 81, 2], [4, 77, 2], [6, 81, 2], [8, 72, 4], [12, 77, 2], [14, 81, 2]],
    [[0, 81, 3], [3, 76, 1], [4, 73, 2], [6, 76, 2], [8, 81, 4], [12, 85, 4]],
    [[0, 82, 2], [2, 77, 2], [4, 74, 2], [6, 77, 2], [8, 82, 2], [10, 86, 2], [12, 89, 4]],
    [[0, 88, 2], [2, 84, 2], [4, 79, 2], [6, 76, 2], [8, 84, 4], [12, 72, 4]],
  ],
  counter: [[[0, 65, 6], [8, 69, 6]], [[0, 62, 6], [8, 65, 6]], [[0, 65, 6], [8, 70, 6]], [[0, 64, 6], [8, 67, 6]], [[0, 65, 6], [8, 69, 6]], [[0, 64, 6], [8, 69, 6]], [[0, 65, 6], [8, 70, 6]], [[0, 64, 6], [8, 67, 6]]],
};
// ASSALTO melee (ninja, samurai) — "Kumo": taiko and plucked koto-like mallets in a D in-scale (D Eb G A Bb)
THEMES.kumo = {
  bpm: 96, swing: 0.06, level: 0.9, cut: 2300, pump: 0.12,
  chords: [
    { b: 38, n: [62, 69, 74] }, { b: 38, n: [62, 67, 70] }, { b: 43, n: [62, 67, 70] }, { b: 45, n: [63, 69, 74] },
    { b: 38, n: [62, 69, 74] }, { b: 46, n: [62, 67, 70] }, { b: 43, n: [62, 67, 70] }, { b: 45, n: [63, 69, 72] },
  ],
  sections: [
    { name: 'intro', bars: 2, L: { drums: 'taiko' } },
    { name: 'verse', bars: 8, L: { plucks: 1, bass: 1, drums: 'taiko', counter: 1 } },
    { name: 'chorus', bars: 8, L: { plucks: 0.6, bass: 1, drums: 'full', lead: 1, bells: 0.6 } },
    { name: 'break', bars: 4, L: { arp: 1, drums: 'half', riser: 1 } },
    { name: 'chorus', bars: 8, L: { plucks: 0.6, bass: 1, drums: 'full', lead: 1, brass: 0.6 } },
  ],
  loopFrom: 1,
  drums: {
    taiko: { kick: P16('X.....x.X.......'), tom: P16('......x.....x.xX'), shaker: P16('..x...x...x...x.') },
    full: { kick: P16('X..x..x.X..x....'), tom: P16('....x.....x.x.xX'), clap: P16('........X.......'), shaker: P16('-x-x-x-x-x-x-x-x') },
    half: { kick: P16('X.......x.......'), tom: P16('..............xx') },
  },
  bassLine: [[0, 0, 3], [6, 7, 2], [8, 0, 3], [12, 5, 2]],
  plucks: P16('x..x..x...x..x..'),
  brassHits: P16('X...............'),
  arp: { order: [0, 1, 2, 1, 0, 2, 1, 2], rate: 1, oct: 12, wave: 'triangle', vol: 0.012 },
  leadWave: 'mallet',
  lead: [
    [[0, 74, 2], [2, 75, 2], [4, 79, 4], [8, 81, 2], [10, 82, 2], [12, 81, 4]],
    [[0, 79, 3], [3, 75, 1], [4, 74, 4], [8, 70, 2], [10, 74, 2], [12, 75, 4]],
    [[0, 82, 2], [2, 81, 2], [4, 79, 2], [6, 75, 2], [8, 74, 6], [14, 79, 2]],
    [[0, 81, 4], [4, 82, 2], [6, 86, 2], [8, 81, 4], [12, 79, 4]],
    [[0, 86, 2], [2, 82, 2], [4, 81, 2], [6, 79, 2], [8, 75, 4], [12, 74, 4]],
    [[0, 74, 2], [2, 79, 2], [4, 81, 2], [6, 82, 2], [8, 81, 3], [11, 79, 1], [12, 75, 4]],
    [[0, 79, 2], [2, 81, 2], [4, 82, 4], [8, 86, 4], [12, 82, 4]],
    [[0, 81, 2], [2, 79, 2], [4, 75, 2], [6, 74, 2], [8, 74, 8]],
  ],
  counter: [[[0, 62, 6], [8, 63, 6]], [[0, 62, 6], [8, 67, 6]], [[0, 62, 6], [8, 67, 6]], [[0, 63, 6], [8, 69, 6]], [[0, 62, 6], [8, 69, 6]], [[0, 62, 6], [8, 65, 6]], [[0, 62, 6], [8, 67, 6]], [[0, 63, 6], [8, 69, 6]]],
};
THEMES.intro = THEMES.menu;

function curve(k) { const n = 1024, cv = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; cv[i] = Math.tanh(x * k) / Math.tanh(k); } return cv; }
let distCurve = null;

class Song {
  constructor(name, start, fadeIn) {
    this.name = name; this.T = THEMES[name];
    this.out = ctx.createGain(); this.out.gain.value = 0.0001;
    this.out.connect(B.music);
    this.out.gain.setTargetAtTime(this.T.level, start, fadeIn / 3);
    this.rev = ctx.createGain(); this.rev.gain.value = 0.6; this.out.connect(this.rev); this.rev.connect(B.musicRev);
    this.step = 0; this.next = start; this.alive = true; this.endAt = Infinity;
    this.sec = 0; this.secBar = 0; this.bar = 0; this.loops = 0;
    const spb = 60 / this.T.bpm;
    B.delayL.delayTime.setTargetAtTime(spb * 0.75, start, 0.1); B.delayR.delayTime.setTargetAtTime(spb * 0.75, start, 0.1);
    this.dly = ctx.createGain(); this.dly.gain.value = 0.9; this.dly.connect(B.delay);
    // harmony / bass / arps go through a sidechain "pump" that dips on every kick
    this.pump = ctx.createGain(); this.pump.connect(this.out);
  }
  fadeOut(t, dur) { this.out.gain.cancelScheduledValues(t); this.out.gain.setValueAtTime(Math.max(0.0001, this.out.gain.value), t); this.out.gain.setTargetAtTime(0.0001, t, dur / 4); this.endAt = t + dur; }
  release() { for (const n of [this.out, this.rev, this.dly, this.pump]) { try { n.disconnect(); } catch { /* */ } } }
  get section() { return this.T.sections[this.sec]; }
  // advance the arrangement one bar
  nextBar() {
    this.bar++; this.secBar++;
    if (this.secBar >= this.section.bars) {
      this.secBar = 0; this.sec++;
      if (this.sec >= this.T.sections.length) { this.sec = this.T.loopFrom; this.loops++; }
    }
  }
  schedule(until) {
    const spb16 = 60 / this.T.bpm / 4;
    while (this.next < until) {
      const s16 = this.step % 16;
      const swing = s16 % 2 === 1 ? this.T.swing * spb16 : 0;
      try { this.play(s16, this.next + swing, spb16); } catch (e) { console.warn(e); }
      this.step++; this.next += spb16;
      if (this.step % 16 === 0) this.nextBar();
    }
  }
  play(s16, t, d16) {
    const T = this.T, sec = this.section, L = sec.L;
    const ch = T.chords[this.secBar % T.chords.length];
    const lastBar = this.secBar === sec.bars - 1;
    const nextSec = T.sections[this.sec + 1 >= T.sections.length ? T.loopFrom : this.sec + 1];
    const out = this.out, mel = this.pump;
    // ---- harmony (through the pump)
    if (L.pad && s16 === 0) padChord(ch.n.map((n) => n + 12 * (ch.n[0] < 50 ? 1 : 0)), t, d16 * 16, mel, L.pad * 0.03, T.cut);
    if (L.keys) for (const [st, len, vel] of T.keysHits) if (s16 === st) for (const n of ch.n) epiano(mtof(n), t, d16 * len, mel, 0.07 * vel * L.keys, (n - 60) / 30);
    if (L.stabs && T.stabs[s16]) for (const n of ch.n.slice(0, 3)) stab(mtof(n + 12), t, d16 * 1.4, mel, 0.018 * T.stabs[s16]);
    if (L.plucks && T.plucks[s16]) ch.n.slice(1).forEach((n, i) => pluck(mtof(n), t, d16 * 1.3, 0.016 * L.plucks * T.plucks[s16], (i - 1) * 0.4, mel, 2600));
    if (L.brass && T.brassHits[s16]) ch.n.slice(0, 3).forEach((n, i) => brass(mtof(n), t, d16 * (s16 === 0 ? 5 : 2), 0.016, (i - 1) * 0.35, mel));
    if (L.guitar && T.guitarPat[s16]) guitar(ch.n, t, d16 * (L.guitar === 'open' && s16 % 8 === 0 ? 7 : 1.6), out, L.guitar === 'mute' ? 0.6 : 1, T.guitarPat[s16]);
    // ---- arp
    if (L.arp && T.arp && s16 % T.arp.rate === 0) {
      const A = T.arp, k = (s16 / A.rate) % A.order.length, n = ch.n[A.order[k] % ch.n.length] + A.oct;
      const g = pluck(mtof(n), t, d16 * 1.8, A.vol * L.arp, k % 2 ? 0.35 : -0.35, mel, 1800 + (L.lead ? 0 : 1600));
      g.connect(this.dly);
    }
    // sparkle: soft bells on chord tones two octaves up
    if (L.bells && s16 % 4 === 2) bell(mtof(ch.n[(s16 >> 2) % ch.n.length] + 24), t, 0.9, 0.007 * L.bells, { ratio: 3.5, index: 0.9, dest: out, pan: ((s16 >> 2) - 1.5) * 0.3, rev: 0.4 });
    // ---- bass
    if (L.bass) {
      if (T.bassLine) { for (const [st, semi, len] of T.bassLine) if (s16 === st) bassNote(mtof(ch.b + semi), t, d16 * len, mel, 0.11, this.name === 'voragine'); }
      else if (T.bass[s16]) bassNote(mtof(ch.b + (T.bassOct?.[s16] || 0)), t, d16 * 1.7, mel, 0.1 * (0.7 + T.bass[s16] * 0.3), this.name === 'derby');
    }
    // ---- melody
    if (L.lead && T.lead) {
      const ph = T.lead[this.secBar % T.lead.length];
      for (const [st, n, len] of ph) if (st === s16) leadNote(mtof(n), t, d16 * len, out, this.dly, 0.03 * L.lead, T.leadWave);
    }
    if (L.counter && T.counter) {
      const ph = T.counter[this.secBar % T.counter.length];
      for (const [st, n, len] of ph) if (st === s16) leadNote(mtof(n), t, d16 * len, out, this.dly, 0.016, 'soft');
    }
    if (L.boing && lastBar && s16 === 14) { osc('sine', 180, t, d16 * 2.5, 0.05, { slide: 3.2, slideT: d16 * 2, dest: out }); osc('triangle', 360, t, d16 * 2, 0.012, { slide: 3, dest: out }); }
    if (L.stinger && s16 === 0) { drum('crash', t, out, 0.5); for (const n of ch.n) brass(mtof(n), t, d16 * 14, 0.02, (n - 64) / 12, out); }
    // ---- drums (pre-rendered kit)
    const D = typeof L.drums === 'string' ? T.drums[L.drums] : null;
    if (D) {
      const fill = lastBar && s16 >= 12 && nextSec && nextSec.name !== sec.name && nextSec.L.drums;
      if (D.kick?.[s16]) {
        drum('kick', t, out, 0.9 * D.kick[s16]);
        if (L.pump && T.pump) { const g = this.pump.gain; g.setValueAtTime(1 - T.pump * D.kick[s16], t); g.setTargetAtTime(1, t + 0.012, d16 * 0.9); }
      }
      if (fill) { drum('snare', t, out, 0.25 + (s16 - 12) * 0.12, 0, 1 + (s16 - 12) * 0.03); if (s16 % 2) drum('tom', t + d16 / 2, out, 0.35, (s16 - 13.5) * 0.3, 1.3 - (s16 - 12) * 0.12); }
      else if (D.snare?.[s16]) drum('snare', t, out, 0.62 * D.snare[s16]);
      if (D.clap?.[s16]) drum('clap', t, out, 0.5 * D.clap[s16], 0.05);
      if (D.hat?.[s16]) drum('hat', t, out, 0.3 * D.hat[s16], (s16 % 4 - 1.5) * 0.15);
      if (D.ohat?.[s16]) drum('ohat', t, out, 0.22 * D.ohat[s16], 0.25);
      if (D.shaker?.[s16]) drum('shaker', t, out, 0.18 * D.shaker[s16], -0.3);
      if (D.rim?.[s16]) drum('rim', t, out, 0.25 * D.rim[s16], 0.2);
      if (D.tom?.[s16]) drum('tom', t, out, 0.4 * D.tom[s16], (s16 % 4 - 1.5) * 0.25, 1.15 - (s16 % 4) * 0.08);
      if (s16 === 0 && this.secBar === 0 && (sec.name === 'chorus' || sec.name === 'drop' || (this.name === 'derby' && sec.name !== 'break'))) drum('crash', t, out, 0.45);
    }
    if (L.vinyl && Math.random() < 0.18) nz(0.004, rnd(0.004, 0.012), { t: t + Math.random() * d16, type: 'highpass', f: 3000, dest: out });
    // riser into the next section
    if (L.riser && lastBar && s16 === 0) nz(d16 * 16, 0.03, { t, f: 400, q: 2, sweep: 6000, a: d16 * 15, dest: out });
  }
}
function padChord(notes, t, dur, out, vol, cut) {
  const c = ctx, fl = c.createBiquadFilter(), g = c.createGain();
  fl.type = 'lowpass'; fl.Q.value = 0.6; fl.frequency.setValueAtTime(cut * 0.5, t); fl.frequency.linearRampToValueAtTime(cut, t + dur * 0.5); fl.frequency.linearRampToValueAtTime(cut * 0.6, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.9, dur * 0.3)); g.gain.setValueAtTime(vol, t + dur * 0.85); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.6);
  fl.connect(g); g.connect(out);
  // slow filter movement so long pads breathe
  const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = rnd(0.15, 0.3); lg.gain.value = cut * 0.15; lfo.connect(lg); lg.connect(fl.frequency);
  lfo.start(t); lfo.stop(t + dur + 0.7); releaseOnEnd(lfo, [lfo, lg, fl, g]);
  notes.forEach((n, i) => {
    for (const det of [-11, 0, 10]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = det + (i - 1.5) * 1.5;
      const p = c.createStereoPanner(); p.pan.value = det / 18;
      o.connect(p); p.connect(fl); o.start(t); o.stop(t + dur + 0.7); releaseOnEnd(o, [o, p]);
    }
  });
}
function epiano(f, t, dur, out, vol, pan = 0) {
  const c = ctx, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
  car.frequency.value = f; mod.frequency.value = f; mg.gain.setValueAtTime(f * 1.4, t); mg.gain.exponentialRampToValueAtTime(f * 0.12, t + 0.5);
  mod.connect(mg); mg.connect(car.frequency); car.connect(g);
  const tine = c.createOscillator(); tine.frequency.value = f * 4.02; const tg = c.createGain(); tg.gain.setValueAtTime(vol * 0.25, t); tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); tine.connect(tg); tg.connect(g);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.setTargetAtTime(vol * 0.45, t + 0.01, 0.35); g.gain.setTargetAtTime(0.0001, t + dur, 0.15);
  const pn = panNode(pan, out); g.connect(pn);
  car.start(t); mod.start(t); tine.start(t); const end = t + dur + 0.8; car.stop(end); mod.stop(end); tine.stop(t + 0.15);
  voiceEnd(car, [car, mod, mg, tine, tg, g, pn !== out ? pn : null], false);
}
function stab(f, t, dur, out, vol) {
  const c = ctx, fl = c.createBiquadFilter(), g = c.createGain();
  fl.type = 'lowpass'; fl.Q.value = 5; fl.frequency.setValueAtTime(3500, t); fl.frequency.exponentialRampToValueAtTime(500, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const N = [fl, g];
  for (const d of [-12, 12]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(fl); o.start(t); o.stop(t + dur + 0.05); N.push(o); }
  fl.connect(g); g.connect(out); voiceEnd(N[2], N, false);
}
function bassNote(f, t, dur, out, vol, dirty = false) {
  const c = ctx, o = c.createOscillator(), sub = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain();
  o.type = 'sawtooth'; o.frequency.value = f; sub.type = 'sine'; sub.frequency.value = f;
  fl.type = 'lowpass'; fl.Q.value = dirty ? 2 : 7; fl.frequency.setValueAtTime(dirty ? 1400 : 1100, t); fl.frequency.exponentialRampToValueAtTime(dirty ? 500 : 220, t + Math.min(0.25, dur));
  const sg = c.createGain(); sg.gain.value = 0.9; sub.connect(sg); sg.connect(g);
  o.connect(fl); fl.connect(g);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.setTargetAtTime(vol * 0.7, t + 0.02, 0.1); g.gain.setTargetAtTime(0.0001, t + dur * 0.9, 0.03);
  g.connect(out);
  o.start(t); sub.start(t); o.stop(t + dur + 0.2); sub.stop(t + dur + 0.2);
  voiceEnd(o, [o, sub, sg, fl, g], false);
}
function leadNote(f, t, dur, out, dly, vol, wave = 'saw') {
  const c = ctx;
  if (wave === 'bell') { bell(f, t, Math.max(0.6, dur * 1.4), vol * 0.9, { ratio: 3.5, index: 1.3, dest: out }); return; }
  if (wave === 'mallet') { // marimba-ish: FM with a woody 4:1 partial, short and bouncy, plus a quiet octave sine into the delay
    bell(f, t, Math.min(0.7, 0.25 + dur * 0.5), vol * 1.6, { ratio: 4, index: 1.1, dest: out, pan: Math.log2(f / 523) * 0.3 });
    osc('sine', f * 2, t, 0.12, vol * 0.25, { dest: dly });
    return;
  }
  const g = c.createGain(), fl = c.createBiquadFilter();
  fl.type = 'lowpass'; fl.Q.value = wave === 'soft' ? 0.5 : 2.5; fl.frequency.setValueAtTime(wave === 'soft' ? 1600 : 1200, t); fl.frequency.linearRampToValueAtTime(wave === 'soft' ? 1800 : 3400, t + 0.05); fl.frequency.setTargetAtTime(wave === 'soft' ? 1400 : 2200, t + 0.06, 0.25);
  const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 5.4; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.5, dur)); vib.connect(vg);
  const types = wave === 'soft' ? ['triangle', 'sine'] : wave === 'dist' ? ['sawtooth', 'square'] : ['sawtooth', 'square'];
  const N = [vib, vg, fl, g];
  types.forEach((ty, i) => { const o = c.createOscillator(); o.type = ty; o.frequency.setValueAtTime(f * (i ? 0.5 : 1) * (wave === 'dist' && i ? 2 : 1), t); o.detune.value = i ? -6 : 5; vg.connect(o.frequency); o.connect(fl); o.start(t); o.stop(t + dur + 0.4); N.push(o); });
  let head = fl;
  if (wave === 'dist') { const sh = c.createWaveShaper(); sh.curve = distCurve || (distCurve = curve(6)); const pf = c.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 3000; fl.connect(sh); sh.connect(pf); head = pf; vol *= 0.6; N.push(sh, pf); }
  head.connect(g);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.setTargetAtTime(vol * 0.75, t + 0.03, 0.2); g.gain.setTargetAtTime(0.0001, t + dur * 0.95, 0.06);
  g.connect(out); g.connect(dly);
  vib.start(t); vib.stop(t + dur + 0.4);
  voiceEnd(vib, N, false);
}
function guitar(notes, t, dur, out, mute, vel) {
  const c = ctx, fl = c.createBiquadFilter(), sh = c.createWaveShaper(), cab = c.createBiquadFilter(), g = c.createGain(), pre = c.createGain();
  pre.gain.value = 0.35;
  sh.curve = distCurve || (distCurve = curve(6));
  fl.type = 'lowpass'; fl.frequency.value = mute < 1 ? 900 : 2600; fl.Q.value = 0.8;
  cab.type = 'peaking'; cab.frequency.value = 1600; cab.Q.value = 1; cab.gain.value = 4;
  const N = [fl, sh, cab, g, pre];
  notes.forEach((n, i) => { for (const d of [-8, 8]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(n + 12); o.detune.value = d + i; o.connect(pre); o.start(t); o.stop(t + dur + 0.1); N.push(o); } });
  voiceEnd(N[5], N, false);
  pre.connect(sh); sh.connect(fl); fl.connect(cab); cab.connect(g);
  const v = 0.045 * vel;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.004); g.gain.setTargetAtTime(v * (mute < 1 ? 0.2 : 0.7), t + 0.01, mute < 1 ? 0.04 : 0.3); g.gain.setTargetAtTime(0.0001, t + dur, 0.03);
  g.connect(out);
}
// ---- drum kit: rendered once into buffers (one source + gain per hit: cheap, consistent, punchy)
let KIT = null;
function biquadBP(d, sr, f, q) { // in-place 2-pole band-pass (RBJ)
  const w = (2 * Math.PI * f) / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b0 = al / a0, b2 = -al / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) { const x = d[i], y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; d[i] = y; }
}
function hp1(d, k) { let px = 0, py = 0; for (let i = 0; i < d.length; i++) { const y = k * (py + d[i] - px); px = d[i]; py = y; d[i] = y; } }
function buildKit(c) {
  const sr = c.sampleRate;
  const mk = (secs, fn, post) => {
    const b = c.createBuffer(1, Math.floor(sr * secs), sr), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = fn(i / sr);
    if (post) post(d);
    let pk = 0; for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
    const fade = Math.floor(sr * 0.005);
    for (let i = 0; i < d.length; i++) d[i] = (d[i] / (pk || 1)) * (i > d.length - fade ? (d.length - i) / fade : 1);
    return b;
  };
  const W = () => Math.random() * 2 - 1;
  let ph = 0;
  const kick = mk(0.55, (t) => { const f = 46 + 120 * Math.exp(-t / 0.032) + 30 * Math.exp(-t / 0.004); ph += (2 * Math.PI * f) / sr; const body = Math.sin(ph) * Math.exp(-t / 0.3) * (1 - Math.exp(-t / 0.0012)); const click = t < 0.004 ? W() * 0.35 * (1 - t / 0.004) : 0; return Math.tanh((body + click) * 1.6); });
  let p1 = 0, p2 = 0;
  const snare = mk(0.4, (t) => { p1 += (2 * Math.PI * (185 + 40 * Math.exp(-t / 0.01))) / sr; p2 += (2 * Math.PI * 330) / sr; return (Math.sin(p1) * 0.6 + Math.sin(p2) * 0.3) * Math.exp(-t / 0.055) + W() * 0.75 * Math.exp(-t / 0.12); }, (d) => hp1(d, 0.96));
  const clap = mk(0.45, (t) => { let e = 0; for (const b of [0, 0.011, 0.023, 0.034]) if (t >= b && t < b + 0.012) e = Math.max(e, Math.exp(-(t - b) / 0.004)); if (t > 0.034) e = Math.max(e, 0.8 * Math.exp(-(t - 0.034) / 0.11)); return W() * e; }, (d) => biquadBP(d, sr, 1250, 1.1));
  const MF = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 1.6);
  const metal = (t) => { let s = 0; for (const f of MF) s += Math.sign(Math.sin(2 * Math.PI * f * t)); return s / 6 + W() * 0.4; };
  const hat = mk(0.12, (t) => metal(t) * Math.exp(-t / 0.02), (d) => { biquadBP(d, sr, 9500, 0.8); hp1(d, 0.7); });
  const ohat = mk(0.7, (t) => metal(t) * Math.exp(-t / 0.18), (d) => { biquadBP(d, sr, 9000, 0.7); hp1(d, 0.7); });
  const crash = mk(2.4, (t) => (metal(t * 1.3) * 0.5 + W()) * Math.exp(-t / 0.75) * (1 - Math.exp(-t / 0.002)), (d) => { hp1(d, 0.8); biquadBP(d, sr, 7000, 0.5); });
  const shaker = mk(0.09, (t) => W() * (1 - Math.exp(-t / 0.008)) * Math.exp(-t / 0.03), (d) => biquadBP(d, sr, 7500, 1.2));
  let pr = 0;
  const rim = mk(0.08, (t) => { pr += (2 * Math.PI * 1700) / sr; return (Math.sin(pr) * 0.7 + Math.sin(pr * 0.47) * 0.5) * Math.exp(-t / 0.012) + (t < 0.002 ? W() : 0); });
  let pt = 0;
  const tom = mk(0.6, (t) => { pt += (2 * Math.PI * (95 + 70 * Math.exp(-t / 0.06))) / sr; return Math.sin(pt) * Math.exp(-t / 0.2) + W() * 0.15 * Math.exp(-t / 0.02); });
  return { kick, snare, clap, hat, ohat, crash, shaker, rim, tom };
}
function drum(name, t, out, vol, pan = 0, rate = 1) {
  const c = ctx; if (isFx(out) && !voiceFree()) return;
  if (!KIT) KIT = buildKit(c);
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = KIT[name]; s.playbackRate.value = rate;
  g.gain.value = vol * 0.32; s.connect(g);
  const nodes = [s, g];
  if (pan) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); p.connect(out); nodes.push(p); } else g.connect(out);
  s.start(t); voiceEnd(s, nodes, isFx(out));
}

export const music = {
  mood: null, songs: [], timer: null, cur: null,
  setMood(m) {
    if (m === 'race' && scene === 'derby') m = 'derby';
    if (m === 'derby' && scene === 'voragine') m = 'voragine';
    if (m && !THEMES[m]) m = 'manage';
    if (m === this.mood && this.cur?.alive) return;
    this.mood = m;
    if (!ctx || !unlocked) return;
    this.start();
  },
  kick() { if (this.mood && (!this.cur || !this.cur.alive || this.cur.name !== this.mood)) this.start(); },
  start() {
    const c = ac(); if (!c || !this.mood) return;
    const t = c.currentTime;
    const prev = this.cur;
    const xf = this.mood === 'win' ? 0.6 : prev ? 2.2 : 1.2;
    if (prev) prev.fadeOut(t, xf);
    // align the new song to the next beat of the old one when crossfading
    let start = t + 0.08;
    if (prev?.alive && prev.next > t) { const d16 = 60 / prev.T.bpm / 4; start = prev.next + ((4 - (prev.step % 4)) % 4) * d16; if (start - t > 0.6) start = t + 0.08; }
    this.cur = new Song(this.mood, start, xf);
    this.songs.push(this.cur);
    if (!this.timer) this.timer = setInterval(() => this.tick(), 25);
  },
  resync() { const t = ctx.currentTime; for (const s of this.songs) if (s.next < t) s.next = t + 0.05; },
  tick() {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    for (const s of this.songs) {
      if (s.next < t - 0.25) s.next = t + 0.02; // tab was throttled: skip ahead instead of bursting
      if (t < s.endAt) s.schedule(t + 0.14);
      else if (s.alive) { s.alive = false; setTimeout(() => s.release(), 3000); }
    }
    this.songs = this.songs.filter((s) => s.alive);
    if (!this.songs.length) { clearInterval(this.timer); this.timer = null; }
  },
  stop() {
    this.mood = null;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const s of this.songs) if (s.endAt === Infinity) s.fadeOut(t, 1.2);
    this.cur = null;
  },
};

// ---------------------------------------------------------------------------
// AMBIENCE — crowd, rain, wind, paddock / pit lane
// ---------------------------------------------------------------------------
const PADDOCK_SCENES = new Set(['weekend', 'rally']);
// pre-rendered textures (built once): applause (many hand claps) and rain drops hitting bodywork
function makeApplause(c, secs = 3) {
  const len = Math.floor(c.sampleRate * secs), b = c.createBuffer(2, len, c.sampleRate), L = b.getChannelData(0), R = b.getChannelData(1);
  const n = Math.floor(secs * 140), cl = Math.floor(c.sampleRate * 0.012);
  for (let k = 0; k < n; k++) {
    const at = Math.floor(Math.random() * (len - cl)), pan = Math.random(), amp = 0.25 + Math.random() * 0.75, lpK = 0.3 + Math.random() * 0.6;
    let lp = 0;
    for (let i = 0; i < cl; i++) { lp += ((Math.random() * 2 - 1) - lp) * lpK; const v = lp * amp * Math.exp(-i / (cl * 0.22)); L[at + i] += v * (1 - pan); R[at + i] += v * pan; }
  }
  return b;
}
function makeDrops(c, secs = 2) {
  const len = Math.floor(c.sampleRate * secs), b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), n = Math.floor(secs * 90), dl = Math.floor(c.sampleRate * 0.02);
    for (let k = 0; k < n; k++) {
      const at = Math.floor(Math.random() * (len - dl)), f = 1400 + Math.random() * 4200, amp = 0.15 + Math.random() * 0.85, w = (2 * Math.PI * f) / c.sampleRate;
      for (let i = 0; i < dl; i++) d[at + i] += Math.sin(w * i * (1 + i / dl * 0.4)) * amp * Math.exp(-i / (c.sampleRate * 0.0025)) + (i < 30 ? (Math.random() * 2 - 1) * amp * 0.5 : 0);
    }
  }
  return b;
}
let applauseBuf = null, dropsBuf = null;
// Ducking: important sounds push music / ambience / engines down for a moment
export function duck(depth = 0.5, hold = 0.6, which = ['music', 'amb']) {
  if (!ctx) return;
  const t = ctx.currentTime;
  for (const k of which) {
    const g = B[k + 'Duck']?.gain; if (!g) continue;
    const lvl = k === 'music' ? 1 - depth : 1 - depth * 0.6;
    g.cancelScheduledValues(t); g.setTargetAtTime(Math.max(0.05, lvl), t, 0.03); g.setTargetAtTime(1, t + hold, 0.35);
  }
}
const ambience = {
  crowd: null, rain: null, paddock: null, crowdLvl: 0, rainLvl: 0, windLvl: 0, timer: null, lastThunder: 0,
  ensure() {
    if (this.crowd || !ac()) return;
    const c = ctx;
    applauseBuf = applauseBuf || makeApplause(c); dropsBuf = dropsBuf || makeDrops(c);
    // crowd murmur: three bands of pink noise with slow, independent swells
    const mk = (f, q, base) => {
      const s = src(pinkBuf), fl = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
      fl.type = 'bandpass'; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0;
      lfo.frequency.value = rnd(0.07, 0.2); lg.gain.value = base * 0.35; lfo.connect(lg);
      const amp = c.createGain(); amp.gain.value = 1; lg.connect(amp.gain);
      s.connect(fl); fl.connect(amp); amp.connect(g); g.connect(B.amb); s.start(0, Math.random()); lfo.start();
      this.loops.push(s, lfo); this.outs.push(g);
      return { g, base };
    };
    this.loops = []; this.outs = []; this.lastCheer = c.currentTime;
    this.crowd = [mk(700, 0.7, 1), mk(1900, 1.6, 0.6), mk(350, 0.8, 0.5)];
    // cheer layers: a vowel-shaped roar ("ohhh → aaah") and applause, silent until a swell
    const rs0 = src(pinkBuf), f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter(), roar = c.createGain();
    f1.type = 'bandpass'; f1.frequency.value = 500; f1.Q.value = 2.2; f2.type = 'bandpass'; f2.frequency.value = 1100; f2.Q.value = 3;
    roar.gain.value = 0; rs0.connect(f1); rs0.connect(f2); f1.connect(roar); f2.connect(roar); roar.connect(B.amb); const rsend = sendTo(roar, B.rev, 0.25); rs0.start(0, Math.random());
    const ap = src(applauseBuf), apf = c.createBiquadFilter(), apg = c.createGain();
    apf.type = 'highpass'; apf.frequency.value = 700; apg.gain.value = 0; ap.connect(apf); apf.connect(apg); apg.connect(B.amb); const asend = sendTo(apg, B.rev, 0.2); ap.start();
    this.cheer = { f1, f2, roar, apg };
    // rain: hiss on the ground, drops on the bodywork, a low wash for heavy rain
    const rs = src(noiseBuf), rf = c.createBiquadFilter(), rf2 = c.createBiquadFilter(), rg = c.createGain();
    rf.type = 'highpass'; rf.frequency.value = 1800; rf2.type = 'lowpass'; rf2.frequency.value = 9000; rg.gain.value = 0;
    rs.connect(rf); rf.connect(rf2); rf2.connect(rg); rg.connect(B.amb); rs.start();
    const dr = src(dropsBuf), drg = c.createGain(), drf = c.createBiquadFilter(); drf.type = 'highpass'; drf.frequency.value = 900; drg.gain.value = 0;
    dr.playbackRate.value = 1.15; dr.connect(drf); drf.connect(drg); drg.connect(B.amb); dr.start();
    const rw = src(brownBuf), rwf = c.createBiquadFilter(), rwg = c.createGain(); rwf.type = 'lowpass'; rwf.frequency.value = 380; rwg.gain.value = 0;
    rw.connect(rwf); rwf.connect(rwg); rwg.connect(B.amb); rw.start(0, Math.random());
    this.rain = { rg, drg, rwg };
    // wind: pink noise with slow gusts (a moving band-pass and level)
    const ws = src(pinkBuf), wf = c.createBiquadFilter(), wg = c.createGain(), gust = c.createOscillator(), gg = c.createGain(), gf = c.createGain(), wamp = c.createGain();
    wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = 0.8; wg.gain.value = 0; wamp.gain.value = 0.7;
    gust.frequency.value = 0.09; gg.gain.value = 0.3; gf.gain.value = 160; gust.connect(gg); gg.connect(wamp.gain); gust.connect(gf); gf.connect(wf.frequency);
    ws.connect(wf); wf.connect(wamp); wamp.connect(wg); wg.connect(B.amb); ws.start(0, Math.random()); gust.start();
    this.wind = wg;
    this.loops.push(rs0, ap, rs, dr, rw, ws, gust); this.outs.push(roar, rsend, apg, asend, rg, drg, rwg, wg);
    // when everything has been silent for a while, tear the beds down (no idle DSP on phones)
    clearInterval(this.idleTimer);
    this.idleTimer = setInterval(() => this.idleCheck(), 3000);
  },
  idleCheck() {
    if (!this.crowd || !ctx) return;
    const t = ctx.currentTime;
    if (engine || this.paddock || this.crowdLvl > 0.005 || this.rainLvl > 0.005 || this.windLvl > 0.005 || t - this.lastCheer < 9) return;
    clearInterval(this.idleTimer); this.idleTimer = null;
    for (const s of this.loops) { try { s.stop(); } catch { /* */ } }
    for (const g of this.outs) { if (g) try { g.disconnect(); } catch { /* */ } }
    this.loops = []; this.outs = []; this.crowd = this.rain = this.wind = this.cheer = null;
    this.crowdLvl = this.rainLvl = this.windLvl = 0;
  },
  setCrowd(v) { if (!this.crowd && v < 0.005) return; if (this.crowd && Math.abs(v - this.crowdLvl) < 0.01) return; this.ensure(); if (!this.crowd) return; this.crowdLvl = v; for (const L of this.crowd) L.g.gain.setTargetAtTime(v * 0.05 * L.base, ctx.currentTime, 0.8); },
  setWind(v) { if (!this.wind && v < 0.005) return; if (this.wind && Math.abs(v - this.windLvl) < 0.02) return; this.ensure(); if (!this.wind) return; this.windLvl = v; this.wind.gain.setTargetAtTime(v * 0.014, ctx.currentTime, 1.2); },
  setRain(v) {
    if (!this.rain && v < 0.005) return;
    if (this.rain && Math.abs(v - this.rainLvl) < 0.01) return; this.ensure(); if (!this.rain) return;
    this.rainLvl = v; const t = ctx.currentTime, onCar = engine ? engine.V.rain : 0.3;
    this.rain.rg.gain.setTargetAtTime(v * 0.05, t, 0.8);
    this.rain.drg.gain.setTargetAtTime(v * 0.05 * onCar, t, 0.8);
    this.rain.rwg.gain.setTargetAtTime(Math.max(0, v - 0.4) * 0.06, t, 1);
    if (v > 0.75 && t - this.lastThunder > 40 && Math.random() < 0.5) { this.lastThunder = t; thunder(t + rnd(2, 8)); }
  },
  // paddock bed: distant generators + random pit-lane events (wheel guns, revs, PA, radio, tools)
  update() {
    if (!ctx || !unlocked) return;
    const want = PADDOCK_SCENES.has(scene) && !engine;
    if (want && !this.paddock) {
      const c = ctx, s = src(brownBuf), fl = c.createBiquadFilter(), g = c.createGain();
      fl.type = 'lowpass'; fl.frequency.value = 220; g.gain.value = 0; g.gain.setTargetAtTime(0.06, c.currentTime, 1.5);
      s.connect(fl); fl.connect(g); g.connect(B.amb); s.start();
      const hum = c.createOscillator(), hg = c.createGain(); hum.frequency.value = 100; hg.gain.value = 0; hg.gain.setTargetAtTime(0.0035, c.currentTime, 1.5); hum.connect(hg); hg.connect(B.amb); hum.start();
      this.paddock = { s, g, hum, hg, fl };
      this.setWind(0.25); this.setCrowd(0.12);
      const loop = () => { if (!this.paddock) return; this.paddockEvent(); this.timer = setTimeout(loop, rnd(2000, 6000)); };
      this.timer = setTimeout(loop, 1200);
    } else if (!want && this.paddock) {
      const p = this.paddock; this.paddock = null; clearTimeout(this.timer);
      const t = ctx.currentTime;
      p.g.gain.setTargetAtTime(0, t, 0.5); p.hg.gain.setTargetAtTime(0, t, 0.5);
      p.s.stop(t + 3); p.hum.stop(t + 3); releaseOnEnd(p.s, [p.s, p.fl, p.g, p.hum, p.hg]);
      if (!engine) { this.setWind(0); this.setCrowd(0); }
    }
  },
  paddockEvent() {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime, r = Math.random(), far = { dest: B.amb };
    if (r < 0.28) { // distant wheel gun rattle
      const p = rnd(-0.8, 0.8), n = 1 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) nz(rnd(0.12, 0.3), 0.012, { ...far, t: t + i * rnd(0.15, 0.4), f: rnd(2400, 3400), q: 3, pan: p, voice: 'amb' });
    } else if (r < 0.48) { // an engine blipping in a garage down the lane
      const c = ctx, o = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain(), pn = c.createStereoPanner();
      o.type = 'sawtooth'; const f0 = rnd(90, 140); o.frequency.setValueAtTime(f0, t);
      const blips = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < blips; i++) { const tb = t + i * 0.55; o.frequency.setTargetAtTime(f0 * rnd(2.4, 3.6), tb, 0.06); o.frequency.setTargetAtTime(f0, tb + 0.22, 0.12); }
      fl.type = 'lowpass'; fl.frequency.value = 700; pn.pan.value = rnd(-0.9, 0.9);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.012, t + 0.1); g.gain.setTargetAtTime(0.0001, t + blips * 0.55, 0.2);
      o.connect(fl); fl.connect(g); g.connect(pn); pn.connect(B.amb); o.start(t); o.stop(t + blips * 0.55 + 1.2); releaseOnEnd(o, [o, fl, g, pn]);
    } else if (r < 0.66) { // PA announcer: chime, then formant "speech" with a big stadium echo
      paTones(t, 0.8);
      announcer(t + 0.9, rnd(1.4, 3), B.amb, 0.011, true);
    } else if (r < 0.86) { // team radio chatter from a neighbouring garage
      radioChatter(t, 0.5, rnd(-0.8, 0.8), B.amb);
    } else { // tools / spanner clink
      bell(rnd(2200, 3400), t, 0.25, 0.006, { ratio: 2.7, index: 1, dest: B.amb, pan: rnd(-0.7, 0.7) });
      if (Math.random() < 0.5) bell(rnd(2200, 3400), t + rnd(0.15, 0.4), 0.2, 0.004, { ratio: 2.7, index: 1, dest: B.amb, pan: rnd(-0.7, 0.7) });
    }
  },
};
// formant-filtered noise with a syllable rhythm: reads as speech without words
function announcer(t, dur, dest, lvl, big = false) {
  const c = ctx, s = src(pinkBuf), f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter(), g = c.createGain(), pn = c.createStereoPanner();
  f1.type = 'bandpass'; f1.Q.value = 5; f2.type = 'bandpass'; f2.Q.value = 7; pn.pan.value = rnd(-0.4, 0.4);
  g.gain.setValueAtTime(0, t);
  for (let x = 0; x < dur; x += rnd(0.08, 0.2)) {
    const v = Math.random(); // vowel: low/high formant pairs
    f1.frequency.setValueAtTime(350 + v * 500, t + x); f2.frequency.setValueAtTime(900 + (1 - v) * 1400, t + x);
    if (Math.random() < 0.12) { x += rnd(0.12, 0.3); continue; }   // word gaps
    g.gain.setValueAtTime(lvl * rnd(0.4, 1), t + x); g.gain.setTargetAtTime(lvl * 0.04, t + x + 0.05, 0.03);
  }
  g.gain.setValueAtTime(0, t + dur);
  s.connect(f1); s.connect(f2); f1.connect(g); f2.connect(g); g.connect(pn); pn.connect(dest);
  if (big) sendTo(g, B.rev, 0.9);
  s.start(t, Math.random()); s.stop(t + dur + 0.1); releaseOnEnd(s, [s, f1, f2, g, pn]);
}
// two-tone stadium chime that precedes an announcement
function paTones(t, k = 1) {
  [[659.25, 0], [523.25, 0.32]].forEach(([f, d]) => bell(f, t + d, 1.1, 0.012 * k, { ratio: 2, index: 0.6, dest: B.amb, rev: 0.6 }));
}
// band-limited radio: squelch, chatter, release click
function radioChatter(t, k = 1, pan = 0, dest = B.sfx) {
  nz(0.06, 0.04 * k, { t, f: 2300, q: 3.5, dest, pan, voice: 'amb' });
  const c = ctx, s = src(noiseBuf), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), fm = c.createBiquadFilter(), g = c.createGain(), dist = c.createWaveShaper(), pn = c.createStereoPanner();
  hp.type = 'highpass'; hp.frequency.value = 450; lp.type = 'lowpass'; lp.frequency.value = 2800; fm.type = 'bandpass'; fm.Q.value = 4;
  dist.curve = distCurve || (distCurve = curve(6)); pn.pan.value = pan;
  const dur = rnd(0.8, 1.8);
  g.gain.setValueAtTime(0, t + 0.06);
  for (let x = 0.06; x < dur; x += rnd(0.07, 0.16)) { fm.frequency.setValueAtTime(rnd(600, 1800), t + x); g.gain.setValueAtTime(0.02 * k * rnd(0.4, 1), t + x); g.gain.setTargetAtTime(0.002 * k, t + x + 0.04, 0.03); }
  g.gain.setValueAtTime(0, t + dur);
  s.connect(fm); fm.connect(dist); dist.connect(hp); hp.connect(lp); lp.connect(g); g.connect(pn); pn.connect(dest);
  s.start(t, Math.random()); s.stop(t + dur + 0.05); releaseOnEnd(s, [s, fm, dist, hp, lp, g, pn]);
  nz(0.05, 0.03 * k, { t: t + dur, f: 2600, q: 3, dest, pan, voice: 'amb' });
}
// distant thunder roll in heavy rain
function thunder(t) {
  nz(rnd(3, 5), 0.05, { t, type: 'lowpass', f: 260, q: 0.5, a: 0.6, buf: brownBuf, dest: B.amb, pan: rnd(-0.5, 0.5), voice: 'amb' });
  nz(0.6, 0.02, { t: t + 0.2, type: 'lowpass', f: 900, sweep: 200, a: 0.05, dest: B.amb, voice: 'amb' });
}
// crowd swell: roar opens from "ohh" to "aah", applause, whistles, an air horn on big moments
export function crowdCheer(amount = 1) {
  if (!ctx || !unlocked) return;
  ambience.ensure(); if (!ambience.crowd) return;
  const t = ctx.currentTime, base = Math.max(ambience.crowdLvl, 0.15), hold = 0.9 + amount * 1.6;
  ambience.lastCheer = t + hold;
  for (const L of ambience.crowd) {
    const g = L.g.gain; g.cancelScheduledValues(t); g.setTargetAtTime(Math.min(1.5, base + amount) * 0.07 * L.base, t, 0.25); g.setTargetAtTime(ambience.crowdLvl * 0.05 * L.base, t + hold, 0.9);
  }
  const C = ambience.cheer;
  C.roar.gain.cancelScheduledValues(t); C.roar.gain.setTargetAtTime(0.05 * amount, t, 0.3); C.roar.gain.setTargetAtTime(0, t + hold * 0.8, 0.8);
  C.f1.frequency.cancelScheduledValues(t); C.f1.frequency.setValueAtTime(420, t); C.f1.frequency.linearRampToValueAtTime(720, t + 0.8);
  C.f2.frequency.cancelScheduledValues(t); C.f2.frequency.setValueAtTime(850, t); C.f2.frequency.linearRampToValueAtTime(1250, t + 0.8);
  C.apg.gain.cancelScheduledValues(t); C.apg.gain.setTargetAtTime(0.09 * amount, t + 0.25, 0.4); C.apg.gain.setTargetAtTime(0, t + hold + 0.4, 1);
  for (let i = 0; i < Math.round(4 * amount); i++) { // whistles in the stands
    const tt = t + rnd(0.1, 1.5), f = rnd(1800, 2800);
    osc('sine', f, tt, rnd(0.2, 0.45), 0.005 * amount, { slide: rnd(1.1, 1.4), dest: B.amb, pan: rnd(-0.8, 0.8), voice: 'amb' });
  }
  if (amount >= 0.8) { // air horn
    const tt = t + rnd(0.3, 1), p = rnd(-0.7, 0.7);
    for (const f of [415, 523]) osc('sawtooth', f * rnd(0.99, 1.01), tt, rnd(0.6, 1.1), 0.004, { cut: 1600, dest: B.amb, pan: p, a: 0.03, voice: 'amb' });
  }
}

// ---------------------------------------------------------------------------
// ENGINES — engine-order synthesis per category
// The oscillators run at the 4-stroke CYCLE rate (rpm/120), so every harmonic k
// is an engine order: firing orders (k = cyl·m) carry the note, half orders give
// the V8 burble / four-pot gargle, small irregular orders the mechanical texture
// (each bank gets its own seed). On top: combustion noise amplitude-modulated at
// the firing rate, induction roar, turbo whistle + flutter, hybrid ERS whine,
// straight-cut gearbox whine, overrun crackle, anti-lag bangs, up/down-shift
// logic with throttle blips, tyre squeal, wind, gravel and spray. A camera mix
// (onboard / chase / tv / heli) rebalances the layers; pass-bys use a physical
// doppler + distance + air-absorption model.
// ---------------------------------------------------------------------------
const ENG = {
  // F1-like 1.6 V6 turbo hybrid: very high revs, smooth even firing, screaming top end, ERS whine, seamless shifts
  formula:   { cyl: 6, idle: 5000, red: 12600, gears: 8, top: 345, gain: 0.15, half: 0.06, irr: 0.04, decay: 0.8, seed: 3, sub: 0.05, rough: 0.03, drive: 1.5, cut: [1500, 9500], body: 1.9, scream: 6, turbo: 0.5, turboF: [5600, 10500], hybrid: 1, intake: 0.2, pops: 0.35, antilag: 0, blip: 1, cutT: 0.018, whine: 0.5 },
  // F2-like 3.4 V6 turbo: lower revs, rawer, bigger shift cuts, more crackle, no hybrid
  junior:    { cyl: 6, idle: 4000, red: 9000, gears: 6, top: 300, gain: 0.16, half: 0.18, irr: 0.12, decay: 0.75, seed: 7, sub: 0.1, rough: 0.08, drive: 2, cut: [1100, 6800], body: 1.7, scream: 3, turbo: 0.75, turboF: [3600, 7600], hybrid: 0, intake: 0.3, pops: 0.6, antilag: 0, blip: 1, cutT: 0.05, whine: 0.7 },
  // LMH/LMDh hypercar: twin-turbo V8 hybrid, deep and smooth, hybrid hum on top
  endurance: { cyl: 8, idle: 3400, red: 9000, gears: 7, top: 340, gain: 0.17, half: 0.3, irr: 0.06, decay: 0.95, seed: 11, sub: 0.2, rough: 0.06, drive: 1.7, cut: [900, 6200], body: 1.6, scream: 1.5, turbo: 0.45, turboF: [4200, 8600], hybrid: 0.55, intake: 0.25, pops: 0.45, antilag: 0, blip: 1, cutT: 0.03, whine: 0.45 },
  // GT3: big naturally aspirated cross-plane V8, lumpy burble, loud overrun
  gt:        { cyl: 8, idle: 1900, red: 7800, gears: 6, top: 290, gain: 0.18, half: 0.85, irr: 0.15, decay: 1.05, seed: 5, sub: 0.38, rough: 0.14, drive: 2.2, cut: [700, 5000], body: 1.4, scream: -1, turbo: 0, turboF: [3000, 6000], hybrid: 0, intake: 0.35, pops: 1, antilag: 0, blip: 1.3, cutT: 0.06, whine: 0.3 },
  // Rally1-like 1.6 turbo four: gravelly, big whistle, anti-lag bangs and wastegate flutter
  rally:     { cyl: 4, idle: 3000, red: 7800, gears: 5, top: 200, gain: 0.18, half: 0.5, irr: 0.2, decay: 0.8, seed: 13, sub: 0.22, rough: 0.16, drive: 2.4, cut: [700, 4800], body: 1.5, scream: -1, turbo: 1.4, turboF: [2600, 6800], hybrid: 0, intake: 0.4, pops: 1, antilag: 1, blip: 1.2, cutT: 0.04, whine: 1, gravel: 1 },
  // Scontro Totale cars
  banger:    { cyl: 8, idle: 850, red: 6000, gears: 7, top: 200, gain: 0.14, half: 0.9, irr: 0.25, decay: 1.2, seed: 17, sub: 0.6, rough: 0.35, drive: 2.8, cut: [380, 3000], body: 1.3, scream: -3, turbo: 0, turboF: [3000, 6000], hybrid: 0, intake: 0.3, pops: 0.7, antilag: 0, blip: 0.6, cutT: 0.07, whine: 0.2 },
  hatch:     { cyl: 4, idle: 900, red: 7000, gears: 6, top: 180, gain: 0.18, half: 0.45, irr: 0.2, decay: 0.9, seed: 19, sub: 0.22, rough: 0.2, drive: 2.2, cut: [500, 3800], body: 1.5, scream: -2, turbo: 0.3, turboF: [3000, 6500], hybrid: 0, intake: 0.4, pops: 0.45, antilag: 0, blip: 0.6, cutT: 0.05, whine: 0.3 },
};
// camera mixes: how much induction / gearbox / wind the microphone hears, distance filter, reverb, level
const VIEWS = {
  onboard: { intake: 1.8, whine: 1.7, wind: 1.6, lp: 15000, rev: 0.02, gain: 1, rain: 1.4 },
  chase:   { intake: 1, whine: 0.8, wind: 1, lp: 12000, rev: 0.06, gain: 1, rain: 1 },
  tv:      { intake: 0.45, whine: 0.15, wind: 0.35, lp: 6500, rev: 0.2, gain: 0.85, rain: 0.6 },
  heli:    { intake: 0.2, whine: 0, wind: 0.2, lp: 2600, rev: 0.32, gain: 0.5, rain: 0.4 },
};
VIEWS.cockpit = VIEWS.onboard; VIEWS.auto = VIEWS.tv;
let engView = 'chase';
// order spectrum for one bank of an engine, as a PeriodicWave on the cycle frequency
function engineWave(P, bank = 0) {
  const id = `eng:${P.cyl}:${P.seed + bank}:${P.half}:${P.irr}:${P.decay}`;
  if (WAVES[id]) return WAVES[id];
  const K = 128, re = new Float32Array(K + 1), im = new Float32Array(K + 1), half = P.cyl / 2;
  let s = (P.seed + bank * 31) * 7919 + 1;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 1; k <= K; k++) {
    const m = Math.max(0.5, k / P.cyl);
    let a;
    if (k % P.cyl === 0) a = Math.pow(m, -P.decay);
    else if (k % half === 0) a = P.half * Math.pow(m, -P.decay);
    else a = P.irr * (0.3 + 0.7 * r()) * Math.pow(m, -P.decay - 0.2);
    const ph = r() * Math.PI * 2;
    re[k] = a * Math.cos(ph); im[k] = a * Math.sin(ph);
  }
  return (WAVES[id] = ctx.createPeriodicWave(re, im));
}
// disconnect a group of nodes once their source has finished (no node leaks)
function releaseOnEnd(srcNode, nodes) {
  srcNode.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch { /* */ } } nodes.length = 0; };
}
let engine = null;
export function engineView(mode) {
  if (!VIEWS[mode]) return;
  engView = mode;
  const e = engine; if (!e || !ctx) return;
  const V = (e.V = VIEWS[mode]), t = ctx.currentTime;
  e.cam.frequency.setTargetAtTime(V.lp, t, 0.12);
  e.revG.gain.setTargetAtTime(V.rev, t, 0.12);
  e.viewG.gain.setTargetAtTime(V.gain, t, 0.12);
  if (ambience.rain) { const v = ambience.rainLvl; ambience.rainLvl = -1; ambience.setRain(v); }   // drops on the car follow the camera
}
export function engineStart(cat = 'formula') {
  const st = getSettings();
  if (st.sound === false || st.engineSound === false) return;
  const c = ac(); if (!c || engine) return;
  const key = scene === 'derby' ? (cat === 'rally' ? 'hatch' : 'banger') : ENG[cat] ? cat : 'formula';
  const P = ENG[key];
  const t = c.currentTime, N = [];
  const G = (v) => { const g = c.createGain(); g.gain.value = v; N.push(g); return g; };
  const F = (type, f, q = 0.7) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; N.push(n); return n; };
  const O = (type) => { const o = c.createOscillator(); if (typeof type === 'string') o.type = type; else o.setPeriodicWave(type); N.push(o); return o; };
  const S = (buf) => { const s = src(buf); N.push(s); return s; };
  // output chain: shift-cut gain → camera distance filter → view level → engine bus (+ reverb send)
  const out = G(0.0001); out.gain.setTargetAtTime(P.gain * 0.5, t, 0.4);
  const cam = F('lowpass', 12000, 0.5), viewG = G(1), revG = G(0.06);
  out.connect(cam); cam.connect(viewG); viewG.connect(B.eng); viewG.connect(revG); revG.connect(B.engRev);
  // engine core: two banks on the cycle frequency + firing-order sub, cycle roughness
  const amp = G(1 - P.rough);
  const o1 = O(engineWave(P, 0)), o2 = O(engineWave(P, 1)); o2.detune.value = 7;
  const g2 = G(0.5); o1.connect(amp); o2.connect(g2); g2.connect(amp);
  const sub = O('sine'), subG = G(P.sub); sub.connect(subG); subG.connect(amp);
  const lfo = O('triangle'), lfoG = G(P.rough); lfo.connect(lfoG); lfoG.connect(amp.gain);
  const drive = G(P.drive), sh = c.createWaveShaper(); sh.curve = curve(1.8); sh.oversample = '2x'; N.push(sh);
  const lp = F('lowpass', P.cut[0], 0.9);
  const body = F('peaking', 1000, 1.4); body.gain.value = 5;
  const hs = F('highshelf', 2600); hs.gain.value = P.scream;
  const post = G(0.55);
  amp.connect(drive); drive.connect(sh); sh.connect(lp); lp.connect(body); body.connect(hs); hs.connect(post); post.connect(out);
  // combustion noise: band-passed noise amplitude-modulated at the firing rate
  const ns = S(noiseBuf), nf = F('bandpass', 900, 1.4), cn = G(0.5), am = O('sine'), amG = G(0.5), ng = G(0);
  am.connect(amG); amG.connect(cn.gain); ns.connect(nf); nf.connect(cn); cn.connect(ng); ng.connect(lp);
  // induction roar (what the onboard camera hears): the shaped core through a boomy band
  const ib = F('bandpass', 600, 0.9), ig = G(0); sh.connect(ib); ib.connect(ig); ig.connect(out);
  // turbo: compressor whistle (blade-pass + harmonic) and airy intake hiss
  const tb = O('sine'), tb2 = O('sine'), tbg = G(0), tb2g = G(0.35); tb.connect(tbg); tb2.connect(tb2g); tb2g.connect(tbg); tbg.connect(out);
  const ta = S(noiseBuf), taf = F('bandpass', 4000, 6), tag = G(0); ta.connect(taf); taf.connect(tag); tag.connect(out);
  // hybrid ERS whine (MGU-K partials) and straight-cut gearbox whine
  const hy = O('sine'), hy2 = O('triangle'), hyg = G(0), hy2g = G(0.4); hy.connect(hyg); hy2.connect(hy2g); hy2g.connect(hyg); hyg.connect(out);
  const gw = O('sine'), gwg = G(0); gw.connect(gwg); gwg.connect(out);
  // layers that do not follow the engine's shift cuts: tyres, wind, gravel, spray
  const sq = S(noiseBuf), sqf = F('bandpass', 1750, 14), sqf2 = F('bandpass', 2450, 10), sqg = G(0), wob = O('sine'), wobg = G(90);
  wob.frequency.value = 7; wob.connect(wobg); wobg.connect(sqf.frequency);
  sq.connect(sqf); sq.connect(sqf2); sqf.connect(sqg); sqf2.connect(sqg); sqg.connect(cam);
  const wd = S(pinkBuf), wdf = F('bandpass', 500, 0.5), wdg = G(0); wd.connect(wdf); wdf.connect(wdg); wdg.connect(B.eng);
  const gv = S(brownBuf), gvf = F('lowpass', 520, 0.7), gvg = G(0); gv.connect(gvf); gvf.connect(gvg); gvg.connect(cam);
  const sp = S(noiseBuf), spf = F('highpass', 2600, 0.5), spg = G(0); sp.connect(spf); spf.connect(spg); spg.connect(cam);
  const oscs = [o1, o2, sub, lfo, am, tb, tb2, hy, hy2, gw, wob], srcs = [ns, ta, sq, wd, gv, sp];
  oscs.forEach((o) => o.start(t)); srcs.forEach((s) => s.start(t, Math.random()));
  engine = {
    P, key, N, out, cam, viewG, revG, o1, o2, sub, lfo, am, drive, lp, body, nf, ng, ib, ig, tb, tb2, tbg, taf, tag, hy, hy2, hyg, gw, gwg, sqg, wdg, gvg, spg,
    oscs, srcs, V: VIEWS[engView], gear: 1, kmh: 0, rpm: P.idle, thr: 0.3, boost: 0, lastT: t, lastPop: 0, lastShift: 0, alUntil: 0, nextAL: 0, blipT: 0, liftT: 0,
  };
  engineView(engView);
  setEngineFreq(engine, P.idle, t);
  ambience.update();
}
function setEngineFreq(e, rpm, t, tc = 0.035) {
  const P = e.P, fc = rpm / 120, f = fc * P.cyl;
  e.o1.frequency.setTargetAtTime(fc, t, tc); e.o2.frequency.setTargetAtTime(fc, t, tc);
  e.sub.frequency.setTargetAtTime(f / 2, t, tc);
  e.lfo.frequency.setTargetAtTime(fc, t, tc);
  e.am.frequency.setTargetAtTime(f, t, tc);
  e.body.frequency.setTargetAtTime(Math.min(4200, f * P.body), t, 0.05);
  e.nf.frequency.setTargetAtTime(Math.min(6500, f * 3.2), t, 0.05);
  e.ib.frequency.setTargetAtTime(Math.min(1800, f * 1.1), t, 0.05);
  e.hy.frequency.setTargetAtTime((rpm / 60) * 7.5, t, 0.05); e.hy2.frequency.setTargetAtTime((rpm / 60) * 11.2, t, 0.05);
  e.gw.frequency.setTargetAtTime((rpm / 60) * (2.1 + e.gear * 0.17), t, tc);
}
// speed01: 0..1 of the category top speed.
// opts: { rain, crowd, rpm (0..1), throttle (0..1), slip (0..1), view ('onboard'|'chase'|'tv'|'heli'), surface ('gravel'|'tarmac') }
export function engineSet(speed01, opts = {}) {
  if (!engine || !ctx) return;
  const e = engine, P = e.P, t = ctx.currentTime;
  if (opts.view && opts.view !== engView) engineView(opts.view);
  const V = e.V;
  const dt = clamp(t - e.lastT, 0.001, 0.25); e.lastT = t;
  const kmh = Math.max(0, speed01) * P.top;
  const stopped = opts.rpm == null && speed01 <= 0.01;
  // gearbox: equal speed bands per gear, upshift at the top of the band, downshift with hysteresis
  const band = P.top / P.gears;
  const ideal = Math.min(P.gears, Math.max(1, Math.floor(kmh / band) + 1));
  let gear = e.gear;
  if (opts.rpm != null || stopped) gear = opts.rpm != null ? ideal : 1;
  else if (ideal > gear) gear = ideal;
  else while (gear > 1 && kmh < (gear - 1) * band - band * 0.12) gear--;
  const lo = (gear - 1) * band * 0.78, hi = gear * band;
  const frac = opts.rpm != null ? clamp(opts.rpm, 0, 1) : clamp((kmh - lo) / (hi - lo), 0, 1);
  let rpm = stopped ? P.idle * 0.85 : P.idle + (P.red - P.idle) * frac;
  if (stopped) rpm *= 1 + Math.sin(t * 9) * 0.015;            // idle hunting
  // throttle estimate from acceleration (unless given)
  const acc = (kmh - e.kmh) / dt; e.kmh = kmh;
  const thrRaw = opts.throttle != null ? opts.throttle : stopped ? 0.08 : clamp(0.6 + acc / 45, 0, 1);
  const braking = opts.throttle != null ? opts.throttle < 0.1 && !stopped : acc < -25;
  const prevThr = e.thr;
  e.thr += (thrRaw - e.thr) * Math.min(1, dt * 7);
  const thr = e.thr;
  let tc = 0.035;
  if (gear !== e.gear && !stopped && opts.rpm == null) {
    if (gear > e.gear && t - e.lastShift > 0.12) {
      // upshift: torque cut (seamless on the hybrids, a proper bark on the others), fast rpm drop
      e.lastShift = t; tc = 0.012;
      e.out.gain.cancelScheduledValues(t); e.out.gain.setTargetAtTime(P.gain * 0.22, t, 0.008); e.out.gain.setTargetAtTime(P.gain * (0.55 + 0.45 * thr), t + P.cutT, 0.025);
      if (P.antilag) pop(e, t + 0.015, 1.2); else if (P.pops > 0.5 && Math.random() < 0.6) pop(e, t + 0.02, 0.7);
    } else if (gear < e.gear) {
      // downshift: the throttle blip
      e.blipT = t; tc = 0.015;
      e.out.gain.cancelScheduledValues(t); e.out.gain.setTargetAtTime(P.gain * 0.85 * P.blip, t, 0.01); e.out.gain.setTargetAtTime(P.gain * 0.4, t + 0.07, 0.04);
      setEngineFreq(e, Math.min(P.red * 1.02, rpm * 1.1), t, 0.01);
      if (P.pops > 0.3 && Math.random() < P.pops) for (let i = 0; i < 1 + Math.floor(Math.random() * 3); i++) pop(e, t + 0.07 + i * rnd(0.03, 0.08), 0.55);
      e.lastShift = t;
    }
  }
  e.gear = gear;
  // lift-off: overrun crackle, turbo blow-off / flutter, anti-lag window
  if (prevThr > 0.55 && thr < 0.45 && rpm > P.idle * 1.4) {
    e.liftT = t;
    const n = Math.round(P.pops * 4 * Math.random()) + (P.antilag ? 2 : 0);
    for (let i = 0; i < n; i++) pop(e, t + 0.05 + i * rnd(0.05, 0.13), P.antilag ? 1 : 0.6);
    if (P.turbo > 0.3 && e.boost > 0.35) blowOff(e, t);
    if (P.antilag) e.alUntil = t + 1.8;
  }
  if (P.antilag && t < e.alUntil && thr < 0.4 && !stopped && t >= e.nextAL) { pop(e, t + 0.01, rnd(0.9, 1.4)); e.nextAL = t + rnd(0.07, 0.26); }
  if (t - e.blipT > 0.07) setEngineFreq(e, rpm, t, tc);
  e.rpm = rpm;
  const load = stopped ? 0.35 : 0.42 + 0.58 * thr;
  e.lp.frequency.setTargetAtTime(P.cut[0] + (P.cut[1] - P.cut[0]) * (0.2 + 0.8 * thr) * (0.35 + 0.65 * frac), t, 0.06);
  e.drive.gain.setTargetAtTime(P.drive * (0.6 + thr * 0.8), t, 0.06);
  e.ng.gain.setTargetAtTime(P.intake * (0.15 + thr * frac) * 0.6, t, 0.08);
  e.ig.gain.setTargetAtTime(P.intake * V.intake * (0.05 + 0.25 * thr * (0.4 + frac)), t, 0.08);
  if (t - e.lastShift > 0.09) e.out.gain.setTargetAtTime(P.gain * load, t, 0.08);
  // turbo spools with lag; anti-lag keeps it lit off throttle
  const boostWant = stopped ? 0 : Math.max(thr * (0.3 + 0.7 * frac), P.antilag && t < e.alUntil ? 0.7 : 0);
  e.boost += (boostWant - e.boost) * Math.min(1, dt * (boostWant > e.boost ? 1.6 : 3.5));
  const [tf0, tf1] = P.turboF;
  e.tb.frequency.setTargetAtTime(tf0 + e.boost * (tf1 - tf0), t, 0.08); e.tb2.frequency.setTargetAtTime((tf0 + e.boost * (tf1 - tf0)) * 1.5, t, 0.08);
  e.tbg.gain.setTargetAtTime(P.turbo * e.boost * e.boost * 0.01, t, 0.08);
  e.taf.frequency.setTargetAtTime(tf0 * 0.9 + e.boost * tf0, t, 0.1); e.tag.gain.setTargetAtTime(P.turbo * e.boost * 0.008, t, 0.1);
  // hybrid: ERS whine on deploy (low gears, full throttle) and loudest when harvesting under braking
  e.hyg.gain.setTargetAtTime(P.hybrid * (stopped ? 0.0015 : 0.003 + (braking ? 0.009 : 0) + thr * (1 - frac) * 0.003), t, 0.1);
  // straight-cut gearbox: whines with load and speed, heard mostly onboard
  e.gwg.gain.setTargetAtTime(stopped ? 0 : P.whine * V.whine * 0.004 * (0.3 + thr) * clamp(kmh / P.top + 0.2, 0, 1), t, 0.08);
  // tyres, wind, gravel, spray
  const sp01 = clamp(kmh / P.top, 0, 1), rain = opts.rain || 0;
  const slip = opts.slip != null ? clamp(opts.slip, 0, 1) : clamp((-acc - 70) / 180, 0, 0.6) * (rain > 0.3 ? 0.4 : 1);
  e.sqg.gain.setTargetAtTime(slip * 0.05, t, 0.05);
  e.wdg.gain.setTargetAtTime(sp01 * sp01 * 0.03 * V.wind, t, 0.2);
  const gravel = opts.surface ? (opts.surface === 'gravel' ? 1 : 0) : P.gravel || 0;
  e.gvg.gain.setTargetAtTime(gravel * Math.pow(sp01, 0.7) * 0.07, t, 0.15);
  if (gravel && sp01 > 0.05 && Math.random() < sp01 * dt * 16) stone(t + Math.random() * 0.02, sp01);
  e.spg.gain.setTargetAtTime(rain * sp01 * 0.03 * V.rain, t, 0.2);
  ambience.setCrowd(opts.crowd || 0);
  ambience.setRain(rain);
  ambience.setWind(0.3 + sp01 * 0.4);
  return gear;
}
// backfire / anti-lag bang: a sharp crack plus (for big ones) a low boom with a bit of space
function pop(e, t, k) {
  if (t - e.lastPop < 0.035) return; e.lastPop = t;
  const lvl = rnd(0.05, 0.12) * k * e.P.gain * 10 * (0.6 + 0.4 * e.V.gain);
  nz(rnd(0.008, 0.03), lvl, { t, f: rnd(350, 1300), q: 1.2, dest: B.eng, a: 0.001, voice: 'eng' });
  if (k > 0.9) {
    osc('sine', rnd(60, 100), t, 0.1, 0.07 * k, { slide: 0.45, dest: B.eng, voice: 'eng' });
    nz(0.12, lvl * 0.5, { t, type: 'lowpass', f: 900, sweep: 200, dest: B.engRev, a: 0.001, voice: 'eng' });
  }
}
// turbo blow-off: a dump-valve "pssh" and, on the rally car, the wastegate flutter
function blowOff(e, t) {
  const P = e.P, k = P.turbo * e.boost;
  nz(0.3, 0.022 * k, { t, f: 3200, q: 1.1, sweep: 1100, dest: B.eng, a: 0.008, voice: 'eng' });
  if (P.turbo > 1) for (let i = 0; i < 6; i++) nz(0.03, 0.03 * k * (1 - i / 7), { t: t + 0.02 + i * rnd(0.035, 0.05), f: rnd(1300, 2100), q: 2.5, dest: B.eng, a: 0.002, voice: 'eng' });
}
// a stone flicked into the wheel arch
function stone(t, sp) { nz(rnd(0.005, 0.014), rnd(0.01, 0.035) * sp, { t, type: 'bandpass', f: rnd(2500, 6500), q: rnd(3, 8), dest: B.eng, pan: rnd(-0.6, 0.6), voice: 'eng' }); }
export function engineStop() {
  if (!engine || !ctx) return;
  const e = engine; engine = null;
  const t = ctx.currentTime;
  for (const g of [e.out, e.sqg, e.wdg, e.gvg, e.spg]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.2); }
  ambience.setCrowd(0); ambience.setRain(0); ambience.setWind(0);
  const end = t + 1.4;
  e.oscs.forEach((o) => { try { o.stop(end); } catch { /* */ } }); e.srcs.forEach((s) => { try { s.stop(end); } catch { /* */ } });
  releaseOnEnd(e.o1, e.N);
  ambience.update();
}

// Pass-by: the car's own engine voice on a straight line past the microphone.
// Doppler factor c/(c + radial velocity), 1/r level, air absorption (low-pass falls
// with distance), pan from the bearing. intensity 0..1 = how close it passes.
// o: { speed (km/h), dist (m), cls ('gt' | 'hypercar'), side (-1|1), dur }
const MAX_PASSBY = 3;
let lastPass = 0, passLive = 0;
export function passBy(intensity = 1, cat = 'formula', o = {}) {
  const st = getSettings(); if (st.sound === false || st.engineSound === false) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime; if (t - lastPass < 0.12 || passLive >= MAX_PASSBY) return; lastPass = t;
  let key = ENG[cat] ? cat : 'formula';
  if (o.cls === 'gt') key = 'gt'; else if (cat === 'endurance' && o.cls == null && Math.random() < 0.4) key = 'gt'; // mixed-class traffic
  const P = ENG[key];
  const v = (o.speed ?? P.top * rnd(0.7, 0.9)) / 3.6, d = o.dist ?? 2.5 + (1 - clamp(intensity, 0, 1)) * 26;
  const dur = o.dur ?? 2.6, tc = dur * 0.42, side = o.side ?? (Math.random() < 0.5 ? -1 : 1);
  const rpm0 = P.red * rnd(0.74, 0.86), rpm1 = P.red * rnd(0.88, 0.97);   // accelerating past
  const n = 96, fr = new Float32Array(n), gn = new Float32Array(n), cut = new Float32Array(n), pan = new Float32Array(n), air = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const tau = (i / (n - 1)) * dur - tc, x = v * tau, r = Math.hypot(x, d), vr = (v * x) / r;
    const dop = 343 / (343 + vr), rpm = rpm0 + (rpm1 - rpm0) * (i / (n - 1));
    fr[i] = (rpm / 120) * dop;
    const lvl = Math.min(1, 3 / r) * (i === 0 || i === n - 1 ? 0.0001 : 1);
    gn[i] = Math.max(0.0001, 0.075 * lvl);
    air[i] = Math.max(0.0001, 0.03 * lvl * clamp(1.2 - r / 40, 0.15, 1));
    cut[i] = clamp(16000 / (1 + r / 7), 500, 15000);
    pan[i] = clamp((x / r) * 0.9 * side, -1, 1);
  }
  const N = [];
  const osc1 = c.createOscillator(); osc1.setPeriodicWave(engineWave(P, 0));
  const osc2 = c.createOscillator(); osc2.setPeriodicWave(engineWave(P, 1)); osc2.detune.value = 8;
  const m = c.createGain(); m.gain.value = 0.6;
  const sh = c.createWaveShaper(); sh.curve = curve(2.2);
  const hs = c.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = 2600; hs.gain.value = P.scream;
  const lpf = c.createBiquadFilter(); lpf.type = 'lowpass'; lpf.Q.value = 0.6;
  const g = c.createGain(), p = c.createStereoPanner();
  const ns = src(noiseBuf), nf = c.createBiquadFilter(), ngn = c.createGain();
  nf.type = 'bandpass'; nf.frequency.value = 1100; nf.Q.value = 0.7;
  osc1.connect(m); osc2.connect(m); m.connect(sh); sh.connect(hs); hs.connect(lpf); lpf.connect(g); g.connect(p);
  ns.connect(nf); nf.connect(ngn); ngn.connect(p); p.connect(B.eng);
  const rv = c.createGain(); rv.gain.value = 0.12; g.connect(rv); rv.connect(B.engRev);
  N.push(osc1, osc2, m, sh, hs, lpf, g, p, ns, nf, ngn, rv);
  osc1.frequency.setValueCurveAtTime(fr, t, dur); osc2.frequency.setValueCurveAtTime(fr, t, dur);
  g.gain.setValueCurveAtTime(gn, t, dur); ngn.gain.setValueCurveAtTime(air, t, dur);
  lpf.frequency.setValueCurveAtTime(cut, t, dur); p.pan.setValueCurveAtTime(pan, t, dur);
  const end = t + dur + 0.02;
  osc1.start(t); osc2.start(t); ns.start(t, Math.random()); osc1.stop(end); osc2.stop(end); ns.stop(end);
  passLive++;
  osc1.onended = () => { passLive = Math.max(0, passLive - 1); for (const x of N) { try { x.disconnect(); } catch { /* */ } } };
}

// Test/diagnostic helper: RMS + peak of the master output and bus states
export function audioDebug() {
  if (!ctx) return { ctx: false };
  const a = B.analyser, d = new Float32Array(a.fftSize); a.getFloatTimeDomainData(d);
  let rms = 0, peak = 0; for (const v of d) { rms += v * v; peak = Math.max(peak, Math.abs(v)); }
  const fd = new Float32Array(a.frequencyBinCount); a.getFloatFrequencyData(fd);
  let bi = 0; for (let i = 3; i < fd.length; i++) if (fd[i] > fd[bi]) bi = i;
  return { state: ctx.state, rms: Math.sqrt(rms / d.length), peak, peakHz: (bi * ctx.sampleRate) / a.fftSize, mood: music.mood, song: music.cur?.name, section: music.cur?.section?.name, songs: music.songs.length, voices, passLive, engine: engine ? { key: engine.key, gear: engine.gear, thr: +engine.thr.toFixed(2), boost: +engine.boost.toFixed(2) } : null, paddock: !!ambience.paddock, scene };
}
export function audioSpectrum(out) { if (!ctx) return null; const a = B.analyser; const fd = out || new Uint8Array(a.frequencyBinCount); a.getByteFrequencyData(fd); return fd; }

// ---------------------------------------------------------------------------
// Calcetto Baso sound kit: ball, boards, posts, whistle, goal horn and the crowd
// ---------------------------------------------------------------------------
const cwT = {};
const cfree = (k, ms) => { const t = performance.now(); if (t - (cwT[k] || 0) < ms) return false; cwT[k] = t; return true; };
export const csfx = {
  kick(power = 0.5, pass = false) {
    if (!cfree('kick', 40) || !ac()) return; const t = now();
    osc('sine', 120 + power * 70, t, 0.1, 0.1 + power * 0.07, { slide: 0.38 });
    nz(0.05 + power * 0.04, 0.05 + power * 0.04, { t, type: 'lowpass', f: 900 + power * 900 });
    if (!pass) osc('triangle', 520, t, 0.05, 0.02, { slide: 0.5, cut: 2400 });
  },
  touch() { if (!cfree('touch', 90) || !ac()) return; const t = now(); osc('sine', 150, t, 0.05, 0.04, { slide: 0.6 }); nz(0.03, 0.02, { t, type: 'lowpass', f: 700 }); },
  wall(s = 10) { if (!cfree('wall', 60) || !ac()) return; const t = now(), k = Math.min(1, s / 28); osc('sine', 210, t, 0.07, 0.03 + k * 0.05, { slide: 0.55, pan: rnd(-0.4, 0.4) }); nz(0.05, 0.015 + k * 0.03, { t, type: 'highpass', f: 2600 }); },
  post() { if (!cfree('post', 80) || !ac()) return; const t = now(); bell(rnd(820, 980), t, 0.7, 0.05, { ratio: 2.76, index: 2.4, rev: 0.3 }); osc('sine', 130, t, 0.1, 0.06, { slide: 0.5 }); nz(0.06, 0.04, { t, f: 3000, q: 2 }); },
  net() { if (!cfree('net', 120) || !ac()) return; nz(0.32, 0.05, { type: 'lowpass', f: 1400, sweep: 260, a: 0.02 }); },
  tackle() { if (!cfree('tackle', 120) || !ac()) return; const t = now(); nz(0.14, 0.07, { t, f: 600, q: 1, sweep: 220 }); osc('sine', 90, t, 0.18, 0.1, { slide: 0.5 }); },
  dash() { if (!cfree('dash', 150) || !ac()) return; nz(0.18, 0.025, { f: 900, q: 1.5, sweep: 2600, a: 0.04 }); },
  smash() { if (!cfree('smash', 100) || !ac()) return; const t = now(); nz(0.1, 0.07, { t, f: 2200, q: 2 }); osc('square', 260, t, 0.08, 0.04, { slide: 0.4, cut: 1400 }); osc('sine', 90, t, 0.15, 0.1, { slide: 0.45 }); },
  save() { if (!cfree('save', 150) || !ac()) return; const t = now(); nz(0.1, 0.06, { t, type: 'lowpass', f: 1200 }); osc('sine', 100, t, 0.12, 0.09, { slide: 0.5 }); crowdCheer(0.45); },
  count(n = 1) { if (!ac()) return; const t = now(); osc('square', 740 - n * 40, t, 0.2, 0.035, { cut: 2600 }); osc('sine', 740 - n * 40, t, 0.25, 0.06); },
  whistle(long = false) {
    if (!ac()) return; const t = now(), d = long ? 0.9 : 0.4;
    duck(0.4, d + 0.3, ['music']);
    for (const f of [2860, 3010]) osc('sine', f, t, d, 0.04, { a: 0.02, slide: 1.02, slideT: d * 0.3 });
    nz(d, 0.02, { t, type: 'highpass', f: 5000 });
  },
  goal(big = 1) {
    if (!ac()) return; const t = now();
    duck(0.55, 3, ['music']);
    [57, 61, 64].forEach((n, i) => brass(mtof(n + 12), t + 0.04 * i, 1.1, 0.05, (i - 1) * 0.3));
    brass(mtof(69), t + 0.5, 1.1, 0.05, 0);
    nz(0.5, 0.05, { t, type: 'highpass', f: 4000 });
    crowdCheer(1.3 * big);
  },
  miss() { if (!ac()) return; const t = now(); osc('sawtooth', 220, t, 0.45, 0.025, { slide: 0.6, cut: 700 }); crowdCheer(0.3); },
  crowd(v) { try { ambience.setCrowd(v); } catch { /* */ } },
  cheer(a = 0.6) { crowdCheer(a); },
};

// ---------------------------------------------------------------------------
// ASSALTO — first-person shooter kit (asfx). Synth only: punchy gun shots per weapon class with distance
// (v = 0..1 loudness, p = pan), dry clicks, reloads, hit-marker ticks (body / head / tag-out), hurt thumps,
// footsteps, grenades and blasts, the Bomba device beeps, round stings, buy, shambling zombie groans.
// ---------------------------------------------------------------------------
const AS = {};
const afree = (k, ms) => { const t = performance.now(); if (t - (AS[k] || 0) < ms) return false; AS[k] = t; return true; };
export const asfx = {
  shot(kind = 'rifle', v = 1, p = 0) {
    if (!afree('shot' + kind + (v > 0.9 ? 'm' : ''), v > 0.9 ? 25 : 45)) return; const t = now(), a = Math.max(0.05, v);
    const far = v < 0.6, cut = far ? 1600 + v * 2000 : 6000;
    if (kind === 'pistol') { nz(0.09, 0.09 * a, { t, type: 'lowpass', f: cut, sweep: 500, pan: p }); osc('square', 180, t, 0.06, 0.05 * a, { slide: 0.4, cut: 1800, pan: p }); osc('sine', 95, t, 0.1, 0.09 * a, { slide: 0.5, pan: p }); }
    else if (kind === 'smg') { nz(0.06, 0.08 * a, { t, type: 'lowpass', f: cut * 0.9, sweep: 600, pan: p }); osc('square', 240, t, 0.04, 0.035 * a, { slide: 0.45, cut: 2200, pan: p }); osc('sine', 110, t, 0.06, 0.07 * a, { slide: 0.5, pan: p }); }
    else if (kind === 'shotgun') { nz(0.28, 0.16 * a, { t, type: 'lowpass', f: cut * 0.7, sweep: 200, pan: p, rev: 0.15 }); osc('sine', 62, t, 0.25, 0.16 * a, { slide: 0.45, pan: p }); debris(t + 0.02, 3, 0.15, 0.02 * a, 1500, 5000); }
    else if (kind === 'sniper') { duck(0.25, 0.4, ['music']); nz(0.5, 0.17 * a, { t, type: 'lowpass', f: cut, sweep: 180, pan: p, rev: 0.35 }); osc('sine', 55, t, 0.45, 0.2 * a, { slide: 0.4, pan: p }); osc('square', 400, t, 0.05, 0.05 * a, { slide: 0.3, cut: 3000, pan: p }); }
    else { nz(0.13, 0.11 * a, { t, type: 'lowpass', f: cut, sweep: 350, pan: p, rev: far ? 0.3 : 0.08 }); osc('square', 150, t, 0.07, 0.05 * a, { slide: 0.45, cut: 1600, pan: p }); osc('sine', 80, t, 0.12, 0.11 * a, { slide: 0.5, pan: p }); }
  },
  dry() { const t = now(); osc('square', 1400, t, 0.015, 0.02, { cut: 3000 }); nz(0.02, 0.02, { t, type: 'highpass', f: 3000 }); },
  reload(step = 0) { const t = now(); nz(0.05, 0.04, { t, f: 1800 + step * 600, q: 3 }); osc('square', 600 + step * 200, t + 0.03, 0.03, 0.015, { cut: 2500 }); },
  knife() { if (!afree('knife', 80)) return; nz(0.14, 0.05, { f: 2500, q: 1.5, sweep: 5000, a: 0.02 }); },
  clang() { const t = now(); bell(rnd(1700, 2100), t, 0.25, 0.03, { ratio: 2.4, index: 1.2 }); },
  switch() { if (!afree('sw', 60)) return; const t = now(); nz(0.04, 0.03, { t, f: 1200, q: 2 }); osc('square', 420, t + 0.04, 0.025, 0.015, { cut: 2000 }); },
  hit(head = false, kill = false) {
    if (!afree('hm', 35)) return; const t = now();
    if (kill) { bell(1320, t, 0.3, 0.05, { ratio: 2, index: 0.8 }); bell(1760, t + 0.06, 0.35, 0.04, { ratio: 2, index: 0.6 }); return; }
    if (head) { bell(2200, t, 0.18, 0.045, { ratio: 3.1, index: 1.4 }); return; }
    osc('square', 1900, t, 0.02, 0.022, { cut: 4000 }); nz(0.02, 0.025, { t, type: 'highpass', f: 4000 });
  },
  hurt(v = 1) { if (!afree('hurt', 90)) return; const t = now(); osc('sine', 90, t, 0.16, 0.09 * v, { slide: 0.6 }); nz(0.1, 0.05 * v, { t, type: 'lowpass', f: 600 }); },
  out() { const t = now(); duck(0.4, 0.8, ['music']); osc('sine', 880, t, 0.6, 0.04, { slide: 0.25, slideT: 0.6 }); nz(0.6, 0.04, { t, f: 2000, q: 1, sweep: 300 }); },
  tagout(p = 0) { if (!afree('tag', 60)) return; const t = now(); osc('sine', 1200, t, 0.35, 0.03, { slide: 2.2, slideT: 0.3, pan: p }); nz(0.25, 0.025, { t, f: 3000, q: 2, sweep: 7000, pan: p }); },
  spawn() { const t = now(); osc('sine', 300, t, 0.3, 0.03, { slide: 3, slideT: 0.25 }); },
  step(v = 0.5, p = 0) { if (!afree('step' + (v > 0.8 ? 'm' : ''), 70)) return; const t = now(); nz(0.05, 0.03 * v, { t, type: 'lowpass', f: 500 + rnd(0, 300), pan: p, voice: 'low' }); osc('sine', rnd(70, 95), t, 0.04, 0.025 * v, { slide: 0.6, pan: p, voice: 'low' }); },
  land(v = 1) { const t = now(); nz(0.1, 0.06 * v, { t, type: 'lowpass', f: 400 }); osc('sine', 70, t, 0.12, 0.08 * v, { slide: 0.5 }); },
  jump() { if (!afree('jump', 120)) return; nz(0.06, 0.02, { type: 'lowpass', f: 800 }); },
  throw() { nz(0.18, 0.035, { f: 900, q: 1, sweep: 2400, a: 0.03 }); },
  bounce(v = 1, p = 0) { if (!afree('bnc', 60)) return; const t = now(); bell(rnd(900, 1200), t, 0.12, 0.02 * v, { ratio: 2.2, index: 0.6, pan: p }); },
  boom(v = 1, p = 0) { const t = now(); duck(0.45, 0.8, ['music']); osc('sine', 48, t, 0.8, 0.22 * v, { slide: 0.45, pan: p }); nz(1.0, 0.15 * v, { t, type: 'lowpass', f: 900 * Math.max(0.4, v), sweep: 80, a: 0.004, pan: p, rev: 0.25 }); debris(t + 0.05, 8, 0.7, 0.03 * v, 900, 5000); },
  smoke(p = 0) { nz(1.4, 0.05, { type: 'bandpass', f: 1400, q: 0.6, sweep: 500, a: 0.1, pan: p }); },
  beep(fast = false) { if (!afree('bb', 60)) return; const t = now(); osc('square', fast ? 1760 : 1320, t, 0.05, 0.03, { cut: 4000 }); },
  plant() { const t = now(); [0, 0.12, 0.24].forEach((d, i) => osc('square', 880 + i * 220, t + d, 0.06, 0.03, { cut: 3500 })); duck(0.3, 0.6, ['music']); },
  defuse() { const t = now(); [76, 79, 84].forEach((n, i) => bell(mtof(n), t + i * 0.08, 0.5, 0.035, { ratio: 2, index: 0.8 })); },
  bombBoom() { const t = now(); duck(0.7, 2.2, ['music']); osc('sine', 38, t, 1.8, 0.3, { slide: 0.4 }); nz(2.2, 0.22, { t, type: 'lowpass', f: 500, buf: brownBuf, sweep: 60, a: 0.02 }); debris(t + 0.1, 16, 1.4, 0.04, 700, 5000); },
  round() { const t = now(); brass(mtof(57), t, 0.3, 0.035, -0.2); brass(mtof(64), t + 0.14, 0.45, 0.035, 0.2); },
  win() { vsfx.end(true); },
  lose() { vsfx.end(false); },
  buy() { const t = now(); bell(mtof(84), t, 0.2, 0.025, { ratio: 2, index: 0.5 }); nz(0.05, 0.02, { t, f: 2500, q: 2 }); },
  deny() { osc('square', 220, now(), 0.12, 0.025, { cut: 1200 }); },
  tick() { osc('sine', 1500, now(), 0.03, 0.02); },
  groan(p = 0, v = 0.5) { if (!afree('groan', 260)) return; const t = now(), f = rnd(85, 130); osc('sawtooth', f, t, rnd(0.5, 0.9), 0.022 * v, { slide: rnd(0.7, 0.9), cut: 700, pan: p, a: 0.12, voice: 'low' }); osc('sawtooth', f * 1.5, t + 0.05, 0.6, 0.01 * v, { slide: 0.8, cut: 900, pan: p, a: 0.15, voice: 'low' }); },
  crumble(p = 0) { if (!afree('crum', 50)) return; const t = now(); nz(0.35, 0.05, { t, f: 1400, q: 0.8, sweep: 400, pan: p }); debris(t + 0.02, 5, 0.3, 0.02, 1200, 4500); },
  wave() { const t = now(); duck(0.4, 1.4, ['music']); [45, 48, 52].forEach((n, i) => brass(mtof(n), t + i * 0.25, 0.7, 0.04, (i - 1) * 0.3)); drum('tom', t, B.sfx, 0.6, 0, 0.7); },
  cash() { if (!afree('cash', 40)) return; const t = now(); bell(mtof(88), t, 0.15, 0.018, { ratio: 2, index: 0.4 }); },
  door() { const t = now(); nz(0.6, 0.07, { t, type: 'lowpass', f: 700, sweep: 200, a: 0.05 }); osc('sawtooth', 70, t, 0.5, 0.03, { slide: 0.7, cut: 400 }); },
  perk() { const t = now(); [72, 76, 79, 84, 88].forEach((n, i) => bell(mtof(n), t + i * 0.06, 0.4, 0.03, { ratio: 3, index: 1 })); },
  crate() { const t = now(); for (let i = 0; i < 10; i++) bell(mtof(72 + (i * 5) % 17), t + i * 0.09, 0.2, 0.018, { ratio: 2.5, index: 0.8, pan: (i % 3 - 1) * 0.4 }); },
  plank() { if (!afree('plank', 90)) return; const t = now(); nz(0.12, 0.05, { t, f: 700, q: 1.2 }); osc('triangle', 180, t, 0.08, 0.03, { slide: 0.6 }); },
  down() { const t = now(); duck(0.5, 1.2, ['music']); osc('sawtooth', 300, t, 0.9, 0.03, { slide: 0.4, cut: 900 }); },
};
for (const k of Object.keys(asfx)) { const f = asfx[k]; asfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('asfx', k, e); } }; }

// ---------------------------------------------------------------------------
// ASSALTO MELEE kit (msfx): blade swishes (light / heavy, v = loudness, p = pan), steel on steel (block), the
// bright ring of a perfect parry, a guard breaking, a soft body thud (no gore), whooshes for dodges, throws and
// double jumps, the grapple rope, a kiai shout (a short vocal-like formant), the takedown, the smoke puff of a
// defeated ninja, the petals chime of a defeated samurai, the gong (alarms, rounds), stance clicks, the bow.
// ---------------------------------------------------------------------------
export const msfx = {
  swish(heavy = false, v = 1, p = 0) { if (!afree('msw' + (heavy ? 'h' : ''), 45)) return; const t = now(); nz(heavy ? 0.26 : 0.14, (heavy ? 0.07 : 0.05) * v, { t, f: heavy ? 900 : 1600, q: 1.3, sweep: heavy ? 3200 : 5200, a: heavy ? 0.06 : 0.025, pan: p }); },
  steel(v = 1, p = 0) { if (!afree('mst', 40)) return; const t = now(); bell(rnd(1500, 1900), t, 0.35, 0.045 * v, { ratio: 2.71, index: 2, pan: p, rev: 0.12 }); bell(rnd(2600, 3100), t + 0.005, 0.22, 0.02 * v, { ratio: 1.6, index: 1, pan: p }); nz(0.05, 0.05 * v, { t, type: 'highpass', f: 3500, pan: p }); },
  parry(p = 0) { const t = now(); duck(0.3, 0.4, ['music']); bell(2350, t, 0.9, 0.06, { ratio: 3.01, index: 2.6, pan: p, rev: 0.35 }); bell(3520, t + 0.02, 0.7, 0.03, { ratio: 2, index: 1, pan: p, rev: 0.3 }); nz(0.08, 0.06, { t, type: 'highpass', f: 5000, pan: p }); },
  brk(p = 0) { const t = now(); bell(900, t, 0.3, 0.04, { ratio: 1.41, index: 3, pan: p }); nz(0.2, 0.07, { t, type: 'lowpass', f: 1200, sweep: 300, pan: p }); osc('sine', 120, t, 0.18, 0.06, { slide: 0.5, pan: p }); },
  thud(v = 1, p = 0, heavy = false) { if (!afree('mth', 40)) return; const t = now(); osc('sine', heavy ? 85 : 120, t, heavy ? 0.2 : 0.12, (heavy ? 0.12 : 0.08) * v, { slide: 0.55, pan: p }); nz(0.08, 0.05 * v, { t, type: 'lowpass', f: 900, pan: p }); },
  whoosh(v = 1, p = 0) { if (!afree('mwh', 60)) return; nz(0.28, 0.05 * v, { f: 500, q: 0.8, sweep: 1800, a: 0.06, pan: p }); },
  throw(kind = 'shuriken', p = 0) { if (!afree('mthr', 40)) return; const t = now(); if (kind === 'freccia') { osc('triangle', 220, t, 0.1, 0.04, { slide: 0.5, pan: p }); nz(0.2, 0.04, { t, f: 2600, q: 2, sweep: 900, pan: p }); } else nz(0.16, 0.04, { t, f: kind === 'shuriken' ? 4200 : 2200, q: 3, sweep: kind === 'shuriken' ? 2000 : 900, pan: p }); },
  stick(p = 0) { if (!afree('msti', 50)) return; const t = now(); osc('triangle', rnd(320, 420), t, 0.08, 0.035, { slide: 0.7, pan: p }); nz(0.04, 0.03, { t, f: 2500, q: 2, pan: p }); },
  rope(on = true) { const t = now(); if (on) { nz(0.35, 0.05, { t, f: 1800, q: 4, sweep: 600 }); bell(1200, t + 0.3, 0.2, 0.02, { ratio: 2.2, index: 0.8 }); } else nz(0.12, 0.03, { t, f: 900, q: 2 }); },
  kiai(p = 0) { const t = now(); duck(0.35, 0.5, ['music']); const f0 = rnd(170, 210); osc('sawtooth', f0, t, 0.32, 0.05, { slide: 0.8, cut: 1100, q: 4, pan: p, a: 0.02 }); osc('sawtooth', f0 * 1.5, t + 0.01, 0.28, 0.02, { slide: 0.75, cut: 2400, q: 6, pan: p, a: 0.02 }); nz(0.2, 0.03, { t, f: 2400, q: 3, pan: p }); },
  takedown(p = 0) { const t = now(); osc('sine', 140, t, 0.18, 0.08, { slide: 0.5, pan: p }); nz(0.1, 0.04, { t, type: 'lowpass', f: 700, pan: p }); bell(660, t + 0.12, 0.5, 0.02, { ratio: 2, index: 0.4, pan: p }); },
  poof(p = 0) { if (!afree('mpoof', 60)) return; const t = now(); nz(0.7, 0.07, { t, f: 700, q: 0.6, sweep: 2200, a: 0.02, pan: p, rev: 0.2 }); osc('sine', 260, t, 0.3, 0.025, { slide: 2.2, slideT: 0.25, pan: p }); },
  petals(p = 0) { const t = now(); [79, 84, 86, 91].forEach((n, i) => bell(mtof(n), t + i * 0.09, 0.9, 0.022, { ratio: 2, index: 0.5, pan: p + (i - 1.5) * 0.15, rev: 0.4 })); },
  gong(v = 1) { const t = now(); duck(0.4, 1.2, ['music']); bell(98, t, 3.2, 0.11 * v, { ratio: 1.48, index: 3.2, rev: 0.5 }); bell(147, t + 0.01, 2.4, 0.05 * v, { ratio: 2.76, index: 1.5, rev: 0.4 }); },
  stance() { if (!afree('mstn', 50)) return; const t = now(); nz(0.04, 0.03, { t, f: 2200, q: 2 }); osc('triangle', 520, t, 0.04, 0.015, { slide: 1.4 }); },
  draw() { if (!afree('mdr', 200)) return; const t = now(); osc('triangle', 140, t, 0.5, 0.02, { slide: 1.6, slideT: 0.5, cut: 900 }); },
  exhausted() { if (!afree('mex', 400)) return; const t = now(); nz(0.5, 0.03, { t, f: 600, q: 1, sweep: 300, a: 0.15 }); },
  alarm() { if (!afree('mal', 700)) return; const t = now(); for (let i = 0; i < 3; i++) bell(mtof(81), t + i * 0.22, 0.4, 0.035, { ratio: 3.5, index: 2 }); },
  pickup() { const t = now(); [76, 83, 88].forEach((n, i) => bell(mtof(n), t + i * 0.07, 0.5, 0.03, { ratio: 2, index: 0.7 })); },
};
for (const k of Object.keys(msfx)) { const f = msfx[k]; msfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('msfx', k, e); } }; }

// ---------------------------------------------------------------------------
// ASSALTO — drone kit (dsfx). Synth only: rotor whirr, link lost, EMP pulse, radar ping, the armed quad's
// stream, the UAV sweep, a plastic bump, a time-trial gate.
// ---------------------------------------------------------------------------
const DS = {};
const dfree = (k, ms) => { const t = performance.now(); if (t - (DS[k] || 0) < ms) return false; DS[k] = t; return true; };
export const dsfx = {
  launch(v = 1, p = 0) { if (!dfree('dl', 120)) return; const t = now(); osc('sawtooth', 160, t, 0.5, 0.03 * v, { slide: 2.4, slideT: 0.45, cut: 1800, pan: p }); nz(0.4, 0.035 * v, { t, type: 'bandpass', f: 1500, q: 1, sweep: 3500, pan: p }); },
  lost() { if (!dfree('dlost', 200)) return; const t = now(); nz(0.5, 0.06, { t, type: 'highpass', f: 2500 }); osc('square', 880, t, 0.4, 0.025, { slide: 0.3, cut: 2500 }); },
  emp(v = 1, p = 0) { if (!dfree('demp', 120)) return; const t = now(); osc('sine', 90, t, 0.6, 0.14 * v, { slide: 3.5, slideT: 0.5, pan: p }); nz(0.7, 0.07 * v, { t, type: 'bandpass', f: 600, q: 0.8, sweep: 5000, pan: p }); },
  ping(p = 0) { const t = now(); bell(mtof(88), t, 0.3, 0.03, { ratio: 2, index: 0.5, pan: p }); bell(mtof(95), t + 0.09, 0.3, 0.02, { ratio: 2, index: 0.5, pan: p }); },
  gun(v = 1, p = 0) { if (!dfree('dg', 45)) return; const t = now(); nz(0.04, 0.05 * v, { t, type: 'highpass', f: 2200, pan: p }); osc('square', 520, t, 0.035, 0.02 * v, { slide: 0.5, cut: 2600, pan: p }); },
  uav() { const t = now(); [64, 71, 76].forEach((n, i) => bell(mtof(n), t + i * 0.12, 0.5, 0.03, { ratio: 2, index: 0.7 })); },
  bump(v = 1, p = 0) { if (!dfree('db', 90)) return; const t = now(); osc('triangle', 200, t, 0.07, 0.04 * v, { slide: 0.5, pan: p }); nz(0.05, 0.03 * v, { t, type: 'lowpass', f: 1200, pan: p }); },
  gate() { if (!dfree('dgt', 60)) return; const t = now(); bell(mtof(84), t, 0.25, 0.03, { ratio: 2, index: 0.5 }); bell(mtof(91), t + 0.07, 0.3, 0.025, { ratio: 2, index: 0.5 }); },
};
for (const k of Object.keys(dsfx)) { const f = dsfx[k]; dsfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('dsfx', k, e); } }; }

// ---------------------------------------------------------------------------
// ALIENI (Assalto Baso, alien modes) — synth kit alsfx: energy bolts, the beam-down of a new alien, the sniper's
// charge and shot, blink, dissolving into light, the gravity well, pickups, cloak and jetpack. v = loudness, p = pan.
// ---------------------------------------------------------------------------
export const alsfx = {
  beam(p = 0, v = 0.6) { if (!afree('beam', 120)) return; const t = now(); osc('sine', 300, t, 0.7, 0.04 * v, { slide: 3.2, slideT: 0.6, pan: p }); osc('triangle', 900, t + 0.1, 0.5, 0.015 * v, { slide: 0.5, pan: p }); },
  bolt(p = 0, v = 0.6, big = false) { if (!afree('abolt' + (big ? 'b' : ''), 45)) return; const t = now(); osc('sawtooth', big ? 260 : 700, t, big ? 0.3 : 0.14, 0.035 * v, { slide: 0.3, cut: 3500, pan: p }); osc('sine', big ? 90 : 160, t, 0.12, 0.05 * v, { slide: 0.5, pan: p }); },
  charge(p = 0, v = 0.6) { if (!afree('achg', 200)) return; const t = now(); osc('sine', 260, t, 0.5, 0.03 * v, { slide: 3, slideT: 0.5, pan: p }); osc('square', 520, t, 0.5, 0.01 * v, { slide: 2.5, cut: 2400, pan: p }); },
  lock() { if (!afree('alock', 600)) return; const t = now(); [0, 0.18, 0.36].forEach((d, i) => osc('square', 1500 + i * 220, t + d, 0.06, 0.03, { cut: 4000 })); },
  snipe(p = 0, v = 1) { const t = now(); duck(0.3, 0.5, ['music']); osc('sawtooth', 1800, t, 0.3, 0.06 * v, { slide: 0.15, cut: 5000, pan: p }); nz(0.35, 0.1 * v, { t, type: 'highpass', f: 2500, sweep: 700, pan: p, rev: 0.3 }); osc('sine', 80, t, 0.3, 0.12 * v, { slide: 0.4, pan: p }); },
  blink(p = 0, v = 0.6) { if (!afree('ablink', 90)) return; const t = now(); osc('sine', 2400, t, 0.18, 0.035 * v, { slide: 0.2, pan: p }); nz(0.15, 0.04 * v, { t, f: 3500, q: 2, sweep: 600, pan: p }); },
  dissolve(p = 0, v = 0.6) { if (!afree('adis', 40)) return; const t = now(); osc('sine', 500, t, 0.4, 0.035 * v, { slide: 3.5, slideT: 0.35, pan: p }); bell(mtof(88 + Math.floor(rnd(0, 6))), t + 0.05, 0.3, 0.02 * v, { ratio: 3, index: 0.8, pan: p }); },
  shield(p = 0, v = 0.6) { if (!afree('ashield', 80)) return; const t = now(); bell(rnd(500, 700), t, 0.4, 0.03 * v, { ratio: 2.7, index: 1.5, pan: p }); nz(0.25, 0.03 * v, { t, f: 2000, q: 1, sweep: 5000, pan: p }); },
  zip(p = 0, v = 0.6) { if (!afree('azip', 80)) return; nz(0.1, 0.04 * v, { f: 2800, q: 2, sweep: 6000, pan: p }); },
  stomp(p = 0, v = 1) { const t = now(); duck(0.4, 0.7, ['music']); osc('sine', 55, t, 0.7, 0.2 * v, { slide: 0.4, pan: p }); nz(0.7, 0.14 * v, { t, type: 'lowpass', f: 700, sweep: 90, a: 0.004, pan: p, rev: 0.2 }); },
  well(p = 0, v = 0.8) { const t = now(); osc('sine', 700, t, 0.9, 0.05 * v, { slide: 0.18, slideT: 0.8, pan: p }); osc('triangle', 120, t, 1.2, 0.06 * v, { slide: 2, slideT: 1.0, pan: p }); },
  wellEnd(p = 0, v = 0.8) { const t = now(); osc('sine', 110, t, 0.6, 0.12 * v, { slide: 0.3, pan: p }); nz(0.4, 0.09 * v, { t, type: 'lowpass', f: 1600, sweep: 150, pan: p }); },
  pick(k = '') { const t = now(); const base = k === 'cura' ? 76 : k === 'gravita' ? 64 : k === 'munizioni' ? 72 : 79; [0, 4, 7].forEach((n, i) => bell(mtof(base + n), t + i * 0.06, 0.4, 0.03, { ratio: 2.5, index: 0.9 })); },
  cloak(on = true, p = 0, v = 0.7) { const t = now(); osc('sine', on ? 900 : 300, t, 0.5, 0.035 * v, { slide: on ? 0.25 : 3, slideT: 0.45, pan: p }); nz(0.4, 0.03 * v, { t, f: 4000, q: 1, sweep: on ? 500 : 6000, pan: p }); },
  jet(p = 0, v = 0.5) { if (!afree('ajet', 110)) return; nz(0.14, 0.04 * v, { type: 'lowpass', f: 900, sweep: 300, pan: p, voice: 'low' }); },
};
for (const k of Object.keys(alsfx)) { const f = alsfx[k]; alsfx[k] = (...a) => { if (!ac()) return; try { f(...a); } catch (e) { console.warn('alsfx', k, e); } }; }
