// Assalto Baso — node tests of the CC0 asset layer (no browser, no network).
//   node tools/assalto-assets-test.mjs
// Files: every core file and every pack model in the registry exists in public/assets/assalto, GLBs are meshopt
// compressed and carry the expected scenes / clips (parsed from the GLB JSON chunk), CREDITS.md names every folder,
// size budget of the core set. Code: the sim never imports the asset layer, the loader reports "off" outside a
// browser (tests and the sim fall back to procedural models), the weapon maps cover the game's guns.
// Isola: the POIs are deterministic, every model placement has its collider box (same material) in the map data,
// no POI collider overlaps a building or a loot spot, the splat weights are a partition of unity and match biomes.
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), PUB = join(ROOT, 'public/assets/assalto');
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  FAIL', m); } };
const section = (m) => console.log('▸ ' + m);
const glbJSON = (f) => { const b = readFileSync(f); const len = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + len).toString('utf8')); };
const du = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(join(d, e.name)) : statSync(join(d, e.name)).size), 0);

section('file: core set, packs, crediti');
const CORE = ['chars/soldier.glb', 'chars/enemy.glb', 'chars/hazmat.glb', 'weapons/ug.glb', 'weapons/toon.glb', 'nature/megakit.glb', 'nature/palms.glb', 'nature/palms.json',
  'props/toon.glb', 'props/zk.glb', 'props/island.glb', 'props/kenney-survival.glb', 'props/kenney-pirate.glb', 'vehicles/land.glb', 'vehicles/boats.glb'];
for (const id of ['coast_sand_01', 'aerial_beach_01', 'leafy_grass', 'cliff_side', 'forrest_ground_01', 'seaside_rock']) for (const m of ['diff', 'nor_gl', 'rough']) for (const s of ['1k', '512']) CORE.push(`tex/${id}_${m}_${s}.webp`);
for (const f of CORE) ok(existsSync(join(PUB, f)), `core file ${f}`);
const core = CORE.reduce((n, f) => n + (existsSync(join(PUB, f)) ? statSync(join(PUB, f)).size : 0), 0), all = du(PUB);
ok(core < 14e6, `core set ${(core / 1e6).toFixed(1)} MB (< 14 MB)`);
console.log(`    core ${(core / 1e6).toFixed(1)} MB, everything ${(all / 1e6).toFixed(1)} MB`);
for (const f of CORE.filter((x) => x.endsWith('.glb'))) { const j = glbJSON(join(PUB, f)); ok((j.extensionsUsed || []).includes('EXT_meshopt_compression'), `${f} is meshopt compressed`); }
const soldier = glbJSON(join(PUB, 'chars/soldier.glb'));
const clips = new Set(soldier.animations.map((a) => a.name));
for (const c of ['Idle', 'Idle_Shoot', 'Walk', 'Walk_Shoot', 'Run', 'Run_Gun', 'Run_Shoot', 'Duck', 'Jump', 'Jump_Idle', 'Death']) ok(clips.has(c), `soldier clip ${c}`);
const credits = readFileSync(join(PUB, 'CREDITS.md'), 'utf8');
for (const d of ['chars/', 'weapons/ug', 'nature/megakit', 'props/toon', 'packs/heroes', 'packs/mech', 'tex/', 'CC0']) ok(credits.includes(d), `CREDITS.md mentions ${d}`);

section('codice: il sim non dipende dai modelli, ripieghi');
for (const f of ['sim.js', 'world.js', 'maps.js', 'maps/isola.js', 'maps/isola-poi.js', 'bots.js', 'online.js', 'modes/royale.js']) ok(!/assets\//.test(readFileSync(join(ROOT, 'src/assalto', f), 'utf8').split('\n').filter((l) => /^\s*import/.test(l)).join('\n')), `${f} does not import the asset layer`);
const { assetsOn } = await import('../src/assalto/assets/loader.js');
ok(assetsOn('high') === false && assetsOn('low') === false, 'outside a browser the asset layer is off (procedural models)');
const { ASSET_PACKS } = await import('../src/assalto/assets/packs.js');
for (const id in ASSET_PACKS) {
  const P = ASSET_PACKS[id];
  for (const m of P.models) ok(existsSync(join(PUB, '..', '..', 'assets/assalto', P.dir, m + '.glb')), `pack ${id}: ${m}.glb`);
  if (P.clips !== 'own' && P.clips !== 'none') ok(glbJSON(join(PUB, P.clips)).animations?.length > 10, `pack ${id}: shared clips ${P.clips}`);
  else if (P.clips === 'own') ok(glbJSON(join(PUB, P.dir, P.models[0] + '.glb')).animations?.length > 0, `pack ${id}: ${P.models[0]} has its clips`);
}
const { GUN_MAP } = await import('../src/assalto/assets/characters.js');
const { VM_MAP } = await import('../src/assalto/assets/viewmodel.js');
const { WEAPONS } = await import('../src/assalto/meta.js');
for (const id in WEAPONS) if (WEAPONS[id].slot != null) ok(id in GUN_MAP, `third-person weapon for ${id}`);
const ugNames = new Set(glbJSON(join(PUB, 'weapons/ug.glb')).nodes.map((n) => n.name));
for (const id in VM_MAP) ok(ugNames.has(VM_MAP[id]), `first-person model ${VM_MAP[id]} for ${id}`);
const soldierNodes = new Set(soldier.nodes.map((n) => n.name));
for (const id in GUN_MAP) if (GUN_MAP[id]) ok(soldierNodes.has(GUN_MAP[id]), `hand weapon ${GUN_MAP[id]} in the soldier`);

section('Isola: punti di interesse e collisioni');
const { getMap } = await import('../src/assalto/maps.js');
const { buildIsola } = await import('../src/assalto/maps/isola.js');
const M = getMap('isola'), M2 = buildIsola();
ok(M.poi?.length >= 20 && JSON.stringify(M.poi) === JSON.stringify(M2.poi), `${M.poi?.length} POI models, deterministic`);
const inBox = (b, x, z) => x >= b.a[0] - 1e-6 && x <= b.b[0] + 1e-6 && z >= b.a[2] - 1e-6 && z <= b.b[2] + 1e-6;
for (const it of M.poi) ok(M.boxes.some((b) => b.m === it.hide && inBox(b, it.x, it.z)), `${it.name} at ${it.x.toFixed(0)},${it.z.toFixed(0)} has its collider`);
const poiBoxes = M.boxes.filter((b) => /^poi_/.test(b.m));
ok(poiBoxes.length === M.poi.length, 'one collider per POI model');
const hit = (b, r) => b.a[0] < r.x1 && b.b[0] > r.x0 && b.a[2] < r.z1 && b.b[2] > r.z0;
ok(poiBoxes.every((b) => !M.rects.some((r) => hit(b, r))), 'no POI collider inside a building');
ok(poiBoxes.every((b) => !M.loot.some((l) => inBox(b, l.x, l.z) && l.y < b.b[1])), 'no loot spot buried in a POI collider');
ok(poiBoxes.every((b) => b.b[1] - b.a[1] > 0.1 && Number.isFinite(b.a[1])), 'POI colliders have a height and sit on the ground');
const { World } = await import('../src/assalto/world.js');
const W = new World(M);
ok(M.poi.every((it) => Math.abs(W.ground(it.x, it.z) - it.y) < 3), 'POI models stand on the terrain');

section('Isola: pesi della texture del terreno');
const { splatWeights } = await import('../src/assalto/assets/isola.js');
const SW = splatWeights(M), T = M.terrain, n = T.w * T.d;
let bad = 0, sand = 0, forest = 0, paved = 0, cliff = 0;
for (let i = 0; i < n; i++) {
  const s = SW.w0[i * 3] + SW.w0[i * 3 + 1] + SW.w0[i * 3 + 2] + SW.w1[i * 3] + SW.w1[i * 3 + 1] + SW.w1[i * 3 + 2];
  if (Math.abs(s - 1) > 1e-4) bad++;
  const x = (i % T.w) * T.res, z = Math.floor(i / T.w) * T.res, b = M.biomeAt(x, z);
  if (b === 'beach' && SW.w0[i * 3] + SW.w0[i * 3 + 1] > 0.3) sand++;
  if (b === 'forest' && SW.w1[i * 3 + 1] > 0.3) forest++;
  if (b === 'town' && SW.w1[i * 3 + 2] > 0.5) paved++;
  if (SW.w1[i * 3] > 0.5) cliff++;
}
ok(bad === 0, `weights sum to 1 everywhere (${bad} bad)`);
ok(sand > 500 && forest > 500 && paved > 200 && cliff > 20, `beaches sandy (${sand}), forest floor (${forest}), town streets paved (${paved}), steep cliffs (${cliff})`);

console.log(`\n${passes} ok, ${fails} falliti`);
process.exit(fails ? 1 : 0);
