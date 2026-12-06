// Ingorgo — generator and solver off the main thread (a hard puzzle can take a few seconds to map).
// Generation jobs report their progress ({ id, progress }) so the menus can show a loading bar.
import { generate, dailyLevel, packLevel } from './gen.js';
import { compile, initState, solve } from './core.js';

export function run(type, a, onProgress = null) {
  if (type === 'gen') return generate(a.seed, a.mech, a.d, a.extra || {}, onProgress);
  if (type === 'daily') return dailyLevel(a.date ? new Date(a.date) : new Date(), onProgress);
  if (type === 'pack') return packLevel(a.pack, a.n, onProgress);
  if (type === 'solve') { const B = compile(a.level); const r = solve(B, Int8Array.from(a.state), 300000); return r ? { moves: r.moves, n: r.n } : null; }
  if (type === 'check') { const B = compile(a.level); const r = solve(B, initState(B, a.level), 400000); return r ? { opt: r.n } : null; }
  throw new Error('unknown job ' + type);
}
if (typeof self !== 'undefined' && typeof window === 'undefined') {
  self.onmessage = (e) => {
    const { id, type, args } = e.data;
    try { self.postMessage({ id, ok: true, res: run(type, args, (f) => self.postMessage({ id, progress: f })) }); } catch (err) { self.postMessage({ id, ok: false, err: String(err?.message || err) }); }
  };
}
