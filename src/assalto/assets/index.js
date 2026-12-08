// Assalto Baso — the CC0 asset layer (entry point, loaded lazily by game.js after the view exists).
// attachAssets(view, S, game) upgrades a running view in place and returns its layer (view.assetLayer, also game.assets; driven by
// view.js like a plugin, but kept out of view.plugins, which holds the map's and the mode's own drawables):
//   • figures: animated Toon Shooter soldiers (characters.js) for the nearest players, team-recoloured;
//   • first-person guns from Ultimate Guns (viewmodel.js), hands and muzzle kept from models.js;
//   • terrain maps with biomes (Isola): splatted terrain, instanced GLB vegetation with LOD, POI props on the
//     existing colliders, a shader ocean with shore foam (isola.js).
// Nothing here touches the sim. With tier 'low', ?assets=0, or any load failure, the procedural view stays.
import { assetsOn, assetStats } from './loader.js';

export async function attachAssets(view, S, game) {
  if (!assetsOn(view.tier)) return null;
  const touch = !!game?.o?.touchUI;
  const plug = { figs: null, isola: null, stats: assetStats, ready: false };
  const jobs = [], t0 = performance.now(), T = (k) => () => { plug.times[k] = Math.round(performance.now() - t0); };
  plug.times = {};
  if (S.def.figures !== false) jobs.push(import('./characters.js').then((m) => m.loadFigures(view, S, { touch })).then((f) => { if (f && !view.disposed) { view.figs = f; plug.figs = f; } }).then(T('figs')));
  jobs.push(import('./viewmodel.js').then((m) => m.loadViewmodels()).then((fn) => { if (fn) { view.vmModel = fn; view.vm.id = ''; } }).then(T('vm')));
  if (S.map.terrain && S.map.biomeAt) jobs.push(import('./isola.js').then((m) => m.attachIsola(view, S, { touch })).then((x) => { plug.isola = x; }).then(T('isola')));
  plug.update = (v, dt) => { plug.isola?.update?.(v, dt); };
  plug.onEvent = (v, e) => { plug.figs?.onEvent(e); };
  plug.dispose = () => { plug.figs?.dispose(); plug.isola?.dispose?.(); };
  view.assetLayer = plug;
  if (game) game.assets = plug;
  await Promise.all(jobs.map((j) => j.catch((e) => console.warn('[assalto assets]', e))));
  plug.ready = true;
  return plug;
}
