// =============================================================================
// Audio facade. The synthesis engine (src/ui/audio-engine.js, ~110 kB: sfx, the generative music,
// engines, ambience and the per-game kits vsfx / osfx / tsfx / csfx / bsfx) is a separate chunk that is
// fetched right after the first paint (see warmAudio(), called on idle from main.js) or on the
// first user gesture, whichever comes first. Everything exported here keeps the original names and
// call signatures; calls made before the chunk has arrived are queued and replayed in order
// (one-shot effects older than 0.6 s are dropped, they would only sound late).
// =============================================================================
let eng = null;       // the loaded engine module
let loading = null;   // its import() promise
let gestured = false;
const queue = [];     // [fn, enqueuedAt, isOneShot]

function flush() {
  const now = performance.now();
  for (const [fn, t, oneShot] of queue.splice(0)) {
    if (oneShot && now - t > 600) continue;
    try { fn(eng); } catch (e) { console.warn('audio', e); }
  }
}
export function warmAudio() {
  if (!loading) {
    loading = import('./audio-engine.js').then((m) => {
      eng = m;
      if (gestured) m._gesture();   // the user already tapped while the chunk was loading
      flush();
      return m;
    }).catch((e) => { loading = null; queue.length = 0; console.warn('audio engine', e); });
  }
  return loading;
}
function call(fn, oneShot = false) {
  if (eng) return fn(eng);
  queue.push([fn, performance.now(), oneShot]);
  warmAudio();
  return undefined;
}
if (typeof window !== 'undefined') {
  const onGesture = () => { if (eng) return; gestured = true; warmAudio(); };
  for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'touchend', 'click']) window.addEventListener(ev, onGesture, { capture: true, passive: true });
}

// objects of functions (sfx.hover(), music.setMood(), vsfx.gulp() ...): a Proxy that forwards each call
function lazyObj(name, oneShot) {
  const cache = {};
  return new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (eng && typeof eng[name][k] !== 'function') return eng[name][k];   // state props (music.mood ...)
      return cache[k] || (cache[k] = (...a) => call((m) => m[name][k](...a), oneShot));
    },
  });
}
const fwd = (name, oneShot = false) => (...a) => call((m) => m[name](...a), oneShot);

export const sfx = lazyObj('sfx', true);
export const vsfx = lazyObj('vsfx', true);
export const osfx = lazyObj('osfx', true);
export const rsfx = lazyObj('rsfx', true);
export const tsfx = lazyObj('tsfx', true);
export const csfx = lazyObj('csfx', true);
export const bsfx = lazyObj('bsfx', true);
export const asfx = lazyObj('asfx', true);
export const msfx = lazyObj('msfx', true);   // Assalto melee (ninja, samurai...)
export const dsfx = lazyObj('dsfx', true);
export const alsfx = lazyObj('alsfx', true);
export const music = lazyObj('music', false);

export const applyVolumes = () => { if (eng) eng.applyVolumes(); };   // nothing to apply before the engine exists (it reads the settings at creation)
export const setAudioScene = fwd('setAudioScene');
export const duck = fwd('duck', true);
export const crowdCheer = fwd('crowdCheer', true);
export const engineView = fwd('engineView');
export const engineStart = fwd('engineStart');
export const engineSet = (...a) => { if (eng) eng.engineSet(...a); };   // per-frame: never queued
export const engineStop = fwd('engineStop');
export const passBy = fwd('passBy', true);
export const audioUnlocked = () => (eng ? eng.audioUnlocked() : false);
export const audioDebug = () => (eng ? eng.audioDebug() : { ctx: false });
export const audioSpectrum = (out) => (eng ? eng.audioSpectrum(out) : null);

// Mixer metadata for settings UIs (kept here so the settings screen does not need the engine chunk)
export const AUDIO_BUSES = [
  { key: 'volume', label: 'Volume generale', def: 0.5 },
  { key: 'musicVol', label: 'Musica', def: 0.55 },
  { key: 'sfxVol', label: 'Effetti e interfaccia', def: 0.8 },
  { key: 'engineVol', label: 'Motori', def: 0.85 },
  { key: 'ambVol', label: 'Ambiente e pubblico', def: 0.7 },
];
