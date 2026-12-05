// Quiz e Parole — the no-repeat question picker, kept free of Vite-only imports so the node tests can load it.
import { qzLoad, qzSave } from './store.js';

// next question for a category: unseen first; when a category (at that difficulty) is used up its history
// is cleared and it starts over. `avoid` keeps one game free of duplicates whatever happens.
export function pickFrom(bank, cat, diff, avoid) {
  const d = qzLoad(); const seen = new Set(d.seen[cat] || []);
  // `avoid` covering the whole category (a long run in a single-category mode) falls back to the full bank
  let all = bank[cat].filter((q) => !avoid.has(q.id));
  if (!all.length) all = bank[cat];
  const byDiff = diff ? all.filter((q) => q.d === diff) : all;
  let pool = byDiff.filter((q) => !seen.has(q.id));
  if (!pool.length) {
    // pool exhausted: forget the ones of this difficulty and start again
    const drop = new Set(byDiff.map((q) => q.id));
    d.seen[cat] = (d.seen[cat] || []).filter((id) => !drop.has(id)); qzSave(d);
    pool = byDiff.length ? byDiff : all;
  }
  const q = pool[Math.floor(Math.random() * pool.length)];
  return q;
}
