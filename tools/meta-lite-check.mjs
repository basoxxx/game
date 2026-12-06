// Checks the "meta-lite" split: the light modules the Baso Hub entries import (src/<game>/meta-lite.js) must give exactly
// the daily challenges the full meta.js gave before the split (golden hashes of 400 days, made from the old meta.js
// files), meta.js must still export everything it used to, and the small name tables must agree with the full data.
// Run: node tools/meta-lite-check.mjs
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const gold = JSON.parse(readFileSync(new URL('./meta-lite-golden.json', import.meta.url), 'utf8'));
const dates = Array.from({ length: 400 }, (_, i) => new Date(2026, 0, 1 + i, 12));
const sha = (fn) => createHash('sha1').update(dates.map((d) => JSON.stringify(fn(d))).join('\n')).digest('hex');
let n = 0; const ok = (m) => { n++; console.log('ok  ' + m); };

for (const g of ['cingoli', 'serpentone', 'cometa', 'raffica', 'arcade', 'rompicapo']) {
  const full = await import(`../src/${g}/meta.js`), lite = await import(`../src/${g}/meta-lite.js`);
  const fn = g === 'rompicapo' ? 'dailyInfo' : 'dailySpec';
  assert.equal(sha(full[fn]), gold[g], `${g}: full ${fn} differs from the pre-split golden`); ok(`${g}: meta.js ${fn} == golden (400 days)`);
  assert.equal(sha(lite[fn]), gold[g], `${g}: lite ${fn} differs from the pre-split golden`); ok(`${g}: meta-lite.js ${fn} == golden (400 days)`);
  const now = Object.keys(full).sort();
  assert.deepEqual(now.filter((k) => gold[g + ':exports'].includes(k)), gold[g + ':exports'], `${g}: meta.js lost an export`);
  ok(`${g}: meta.js exports preserved (+${now.filter((k) => !gold[g + ':exports'].includes(k)).join(',') || 'none'})`);
  for (const k of Object.keys(lite)) assert.equal(lite[k], full[k] ?? lite[k], `${g}: ${k} differs between lite and full`);
}

// name tables used by the hub cards must match the full data
const sp = await import('../src/serpentone/meta.js');
for (const k of Object.keys(sp.MODES)) assert.equal(sp.MODES[k].name, sp.MODE_NAMES[k]);
for (const k of Object.keys(sp.ARENAS)) assert.equal(sp.ARENAS[k].name, sp.ARENA_NAMES[k]);
assert.deepEqual(Object.keys(sp.ARENAS), Object.keys(sp.ARENA_NAMES)); ok('serpentone: mode/arena names');
const cm = await import('../src/cometa/meta.js');
assert.deepEqual(cm.HULL_IDS, Object.keys(cm.HULLS)); assert.deepEqual(Object.keys(cm.SKIES), Object.keys(cm.SKY_NAMES));
for (const k of cm.HULL_IDS) assert.equal(cm.HULLS[k].name, cm.HULL_NAMES[k]);
for (const k of Object.keys(cm.SKIES)) assert.equal(cm.SKIES[k].name, cm.SKY_NAMES[k]);
assert.equal(cm.MISSIONS.length, cm.MISSION_HEAD.length);
cm.MISSIONS.forEach((m, i) => { assert.deepEqual({ id: m.id, name: m.name, sky: m.sky }, cm.MISSION_HEAD[i]); });
for (const stars of [{}, { 1: 1 }, { 1: 3, 2: 1, 3: 2 }]) for (let i = 0; i < 12; i++) assert.equal(cm.missionOpen({ stars }, i), (i === 0 || (stars[cm.MISSIONS[i - 1].id] || 0) > 0)); ok('cometa: hull/sky names, mission heads, missionOpen');
const rf = await import('../src/raffica/meta.js');
assert.deepEqual(rf.WEAPON_IDS, Object.keys(rf.WEAPONS));
for (const k of rf.WEAPON_IDS) assert.equal(rf.WEAPONS[k].name, rf.WEAPON_NAMES[k]);
assert.equal(rf.MISSIONS.length, rf.MISSION_HEAD.length);
rf.MISSIONS.forEach((m, i) => { assert.deepEqual({ id: m.id, arena: m.arena, name: m.name }, rf.MISSION_HEAD[i]); });
for (const stars of [{}, { 1: 1 }, { 1: 3, 2: 1, 3: 2 }]) for (let i = 0; i < 18; i++) assert.equal(rf.missionOpen({ stars }, i), (i === 0 || (stars[rf.MISSIONS[i - 1].id] || 0) > 0)); ok('raffica: weapon names, mission heads, missionOpen');
console.log(`meta-lite-check: ${n} groups passed`);
