// Utility random helpers
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Swappable source: Math.random by default (looked up at call time, so tools may replace it), or a seeded
// generator installed for the duration of a callback with withRng(), so a race can be reproduced exactly.
let _src = null;
export const rnd = () => (_src || Math.random)();
export function withRng(gen, fn) {
  const prev = _src;
  if (gen) _src = gen;
  try { return fn(); } finally { _src = prev; }
}
export const rand = (a = 0, b = 1) => a + rnd() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const chance = (p) => rnd() < p;
export const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function gauss(mean = 0, sd = 1) {
  let u = 0, v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function weightedPick(items, weightFn) {
  const total = items.reduce((s, it) => s + Math.max(0, weightFn(it)), 0);
  let r = rnd() * total;
  for (const it of items) { r -= Math.max(0, weightFn(it)); if (r <= 0) return it; }
  return items[items.length - 1];
}
let _uid = Date.now() % 100000;
export const uid = (p = 'id') => `${p}_${(_uid++).toString(36)}${Math.floor(rnd() * 1e4).toString(36)}`;
