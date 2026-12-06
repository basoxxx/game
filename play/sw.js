/* Baso Hub service worker (hand-written, no dependencies). Registered by src/main.js only on http(s),
 * never inside Electron (window.apex) and never under webdriver unless ?sw is in the URL.
 *
 * The build step (swPlugin in vite.config.js) replaces the three tokens below after every `vite build`:
 *   BUILD   a hash of the emitted entry files, so every deploy gets its own SW + shell cache
 *   SHELL   the app shell: index.html, manifest, icons and the entry JS/CSS (must all be fetched at install)
 *   WARM    nice-to-have files fetched best-effort at install (covers, web fonts); failures are ignored
 *   HASHED  every content-hashed file of the bundle (used to prune the immutable cache)
 *
 * Strategies
 *   navigations                      network first (fresh index.html), cached shell when offline
 *   hashed js/css/woff2/... assets   cache first (the name changes with the content), kept across deploys
 *   other js/css/woff2, covers       stale-while-revalidate
 *   textures, HDRIs, models (public/assets/**)  stale-while-revalidate in a size-capped runtime cache
 *   cross-origin, non-GET, Range requests: not touched (peer-to-peer signalling, audio ranges ...)
 *
 * A new SW waits until the tabs of the old build are closed (no skipWaiting): an open page keeps finding
 * the chunks of its own build in the cache. On activation every cache of another build is deleted.
 */
const BUILD = '2b55f40b39';
const SHELL = ["./","index.html","manifest.webmanifest","apple-touch-icon.png","icon.svg","assets/index-B6Tv_JOH.js","assets/index-5b9kDJ-D.css"];
const WARM = ["assets/exo-2-latin-400-normal-D8MC3_dU.woff2","assets/exo-2-latin-800-normal-CeuANCVN.woff2","assets/exo-2-latin-900-italic-CxTbkIdY.woff2","assets/titillium-web-latin-400-normal-BmGsO8Gb.woff2","assets/titillium-web-latin-600-normal-DBtSc4_g.woff2","assets/titillium-web-latin-700-normal-YDdGQjzo.woff2","assets/barlow-condensed-latin-600-normal-DepVgxBB.woff2","assets/barlow-condensed-latin-500-normal-BgYH2mbd.woff2","assets/barlow-condensed-latin-800-normal-BKzMuPgK.woff2","assets/barlow-condensed-latin-700-normal-v1xN8_Wq.woff2","assets/barlow-condensed-latin-600-italic--kVCEDSl.woff2","assets/barlow-condensed-latin-700-italic-DjyOzRJ7.woff2","assets/barlow-latin-400-normal-qiz4-Cze.woff2","assets/barlow-latin-400-italic-BjGuzOss.woff2","assets/barlow-condensed-latin-800-italic-Cnej2eWp.woff2","assets/barlow-latin-500-normal-BPAOfeC8.woff2","assets/barlow-latin-700-normal-A9pxMQ4z.woff2","assets/barlow-latin-600-normal-DILqtrty.woff2","covers/apex-480.webp","covers/arcade-480.webp","covers/bastione-480.webp","covers/biliardo-480.webp","covers/botti-480.webp","covers/calcetto-480.webp","covers/carte-480.webp","covers/cingoli-480.webp","covers/cometa-480.webp","covers/derby-480.webp","covers/festa-480.webp","covers/ingorgo-480.webp","covers/kart-480.webp","covers/minigolf-480.webp","covers/officina-480.webp","covers/orda-480.webp","covers/quiz-480.webp","covers/raffica-480.webp","covers/rompicapo-480.webp","covers/serpentone-480.webp","covers/tavolo-480.webp","covers/territorio-480.webp","covers/voragine-480.webp","icon-192.png","icon-512.png"];
const HASHED = ["assets/exo-2-vietnamese-400-normal-BgZK7AGH.woff2","assets/exo-2-cyrillic-400-normal-DkhFZ3TL.woff2","assets/exo-2-cyrillic-ext-400-normal-CkIweJqd.woff2","assets/exo-2-latin-ext-400-normal-BiLgrt0k.woff2","assets/exo-2-latin-400-normal-D8MC3_dU.woff2","assets/exo-2-cyrillic-800-normal-kTtRZlfn.woff2","assets/exo-2-cyrillic-ext-800-normal-CQSPPdm5.woff2","assets/exo-2-vietnamese-800-normal-C3SSKP3N.woff2","assets/exo-2-latin-ext-800-normal-HmSlm8nF.woff2","assets/exo-2-latin-800-normal-CeuANCVN.woff2","assets/exo-2-cyrillic-ext-900-italic-CvBKroOU.woff2","assets/exo-2-cyrillic-900-italic-o9OEAzm3.woff2","assets/exo-2-vietnamese-900-italic-UN9GHNKm.woff2","assets/exo-2-latin-ext-900-italic-Cwt5olww.woff2","assets/exo-2-latin-900-italic-CxTbkIdY.woff2","assets/titillium-web-latin-ext-400-normal-Bot9mzhf.woff2","assets/titillium-web-latin-400-normal-BmGsO8Gb.woff2","assets/titillium-web-latin-ext-600-normal-u1udDzIn.woff2","assets/titillium-web-latin-600-normal-DBtSc4_g.woff2","assets/titillium-web-latin-ext-700-normal-DeLo1m_T.woff2","assets/titillium-web-latin-700-normal-YDdGQjzo.woff2","assets/barlow-condensed-latin-600-normal-DepVgxBB.woff2","assets/barlow-condensed-latin-500-normal-BgYH2mbd.woff2","assets/barlow-condensed-latin-800-normal-BKzMuPgK.woff2","assets/barlow-condensed-latin-700-normal-v1xN8_Wq.woff2","assets/barlow-condensed-latin-600-italic--kVCEDSl.woff2","assets/barlow-condensed-latin-700-italic-DjyOzRJ7.woff2","assets/barlow-latin-400-normal-qiz4-Cze.woff2","assets/barlow-latin-400-italic-BjGuzOss.woff2","assets/barlow-condensed-latin-800-italic-Cnej2eWp.woff2","assets/barlow-latin-500-normal-BPAOfeC8.woff2","assets/barlow-latin-700-normal-A9pxMQ4z.woff2","assets/barlow-latin-600-normal-DILqtrty.woff2","assets/index-5b9kDJ-D.css","assets/derby-D08iN1Kf.css","assets/voragine-DVzrHX3v.css","assets/orda-D5lCoMlV.css","assets/modes-BFn7vaTb.css","assets/screen-QNg2Gobd.css","assets/orda-CHoIdIL7.css","assets/orda-versus-B-jIua2P.css","assets/rallyweekend-Bzl3vrs_.css","assets/weekend-BIkrCC76.css","assets/results-w3oy0tZ2.css","assets/career-1wwhD8h4.css","assets/apex-hVIfyYI8.css","assets/highlights-C2OJYUpY.css","assets/pitwall-e9J_hyKF.css","assets/coop-Cc-6Hcig.css","assets/arcade-BF-9byqX.css","assets/bastione-BRWI7dL0.css","assets/biliardo-B1AqIDtT.css","assets/botti-C21Zurg1.css","assets/calcetto-Cm_DhCh3.css","assets/carte-CV8Ykfos.css","assets/cingoli-uDJRTHli.css","assets/cometa-DKNPB8HE.css","assets/festa-jEeEXYWk.css","assets/ingorgo-ojtMcLYy.css","assets/kart-JMmvc0Gg.css","assets/minigolf-BsBUCB-l.css","assets/officina-vZxNSPbJ.css","assets/quiz-PIpztSRW.css","assets/raffica-CHfIzxq8.css","assets/rompicapo-6DCJKuak.css","assets/serpentone-D13V5yHK.css","assets/tavolo-CSEUNLn4.css","assets/territorio-Bj5BAuqw.css","assets/game-CA7rzuXB.css","assets/game-2XC2Grd-.css","assets/lobby-CTANmJ8j.css","assets/rapier-DpxwuBBO.js","assets/index-B6Tv_JOH.js","assets/hub-BRHO1kpc.js","assets/info-B3VSNfDD.js","assets/car-DZgEKHHD.js","assets/charts-1VIyKaAE.js","assets/team-DVCkZmHc.js","assets/seasonend-8LToY_tb.js","assets/intro-MM3lk3uj.js","assets/newgame-bcBkGMre.js","assets/settings-DNA7_GwU.js","assets/menu-C_ggCixO.js","assets/howto-C286_-_E.js","assets/quickrace-BvgUVK6q.js","assets/derby-BxVT8E2s.js","assets/voragine-Du5SPnbr.js","assets/orda-BBwOboep.js","assets/orda-modes-C8MLn9oZ.js","assets/modes-DntEUDIb.js","assets/screen-Ctz-F5EK.js","assets/orda-DfwWBQVy.js","assets/orda-versus-BfGohgTQ.js","assets/rallyweekend-uXdTDCoY.js","assets/weekend-BrRW6imO.js","assets/results-DmuVTzDL.js","assets/career-ui-HpQuSycc.js","assets/career-Ck3mVNHG.js","assets/pitwall-CzVTTZXj.js","assets/profile-B_pE5Inh.js","assets/coop-DrYjiy3z.js","assets/apex-D3075mLS.js","assets/devtools-BGU76UwU.js","assets/rally-84zeAqea.js","assets/tour-CvjGY6tB.js","assets/trackart-CmdWcOZn.js","assets/world-DvqI8_5m.js","assets/trackview--xDS0bTN.js","assets/trackphys-B5z1Aive.js","assets/race-BPqbKZul.js","assets/teams-BRmcYy6O.js","assets/highlights-CrgdyV4Q.js","assets/highlights-CsFfA096.js","assets/gfx-CEgcnVbx.js","assets/three.module-CGx8xRFj.js","assets/OutputPass-DlkxNW07.js","assets/engineer-BDbRilvs.js","assets/cars-2YI0XYlt.js","assets/BufferGeometryUtils-mhrPJ74H.js","assets/meta-BrVqWshz.js","assets/sim-FcLGQOkX.js","assets/decisions-BeU_yNte.js","assets/race3d-enyxKdjs.js","assets/loader3d-DcMtYUPE.js","assets/race3d-incidents-COzz_pv2.js","assets/vegetation-B0HSmJJ1.js","assets/RoomEnvironment-CfgsGKUZ.js","assets/cars3d-IAlfZbPd.js","assets/perfguard-3Q4HlbwO.js","assets/session-p_6DOJQA.js","assets/link-BZtcBZNa.js","assets/pitwall-GHVmRlzG.js","assets/transport-GAWDdvUg.js","assets/guest-DW6HSD4n.js","assets/coop-BrfRN_2x.js","assets/room-COFrlADb.js","assets/host-CZjDf0P0.js","assets/host-_ykOeI0S.js","assets/panel-DYK5Twbr.js","assets/audio-engine-D5JKu-Cx.js","assets/garage3d-BnbvkZDI.js","assets/migrate-CYtIAKfP.js","assets/arcade-D-0FndKF.js","assets/bastione-C7SPeowt.js","assets/data-FoiH9aq7.js","assets/biliardo-Ce4kV1TV.js","assets/botti-DMqhgRcT.js","assets/calcetto-DTAd69Jk.js","assets/input-D8JxLWah.js","assets/carte-BqLiKc86.js","assets/turns-pmpWFdJO.js","assets/cingoli-CjGFrrw8.js","assets/cometa-ddYuLOKU.js","assets/festa-DcfRkhaT.js","assets/data-HR20TCnG.js","assets/physics-NE2CTPOQ.js","assets/core-Cnh9V0TI.js","assets/holes-BtvlCYct.js","assets/ingorgo-DGj4P6Rk.js","assets/kart-JRqDBgHL.js","assets/minigolf-CtMwMHBX.js","assets/minigolf-C0KGWz-b.js","assets/minigolf-editor-DfYAwafx.js","assets/officina-BWHhGOiY.js","assets/data-DWD5poTo.js","assets/quiz-CmB2Ddcz.js","assets/raffica-mM8iVBVm.js","assets/rompicapo-DlYzbAbc.js","assets/serpentone-CHmVtZ7Y.js","assets/tavolo-qAq9l_Mg.js","assets/territorio-MCXzaFIk.js","assets/game-B4BdrHPH.js","assets/game-BLEB94QC.js","assets/game-Cb_8tH3x.js","assets/view3d-OybZmyaM.js","assets/versus-D7aIDnLX.js","assets/panel-D4YhDVnL.js","assets/bundler-CC9fv0Yj.js","assets/_commonjsHelpers-CqkleIqs.js","assets/browser-CujOq0-h.js","assets/host-CUGbVbIB.js","assets/game-DLo8NwQb.js","assets/models-C72XM7jn.js","assets/lobby-D3svDwaf.js","assets/game-UFphwfG2.js","assets/game-lhjiaigp.js","assets/fx-nqFC6gEh.js","assets/game-BZ8l3cdX.js","assets/ui-DOoVJo3t.js","assets/game-BwaPByQr.js","assets/game-C8Ad8hLt.js","assets/session-CU33rC2E.js","assets/models-BYQU4JpK.js","assets/looks-C10T7UMw.js","assets/models-qSLL468f.js","assets/game-DoUUq9w7.js","assets/worker-Bvo-tek7.js","assets/preview-CycMjwdh.js","assets/game-7f7c_x5J.js","assets/realtime-DYwpZtpe.js","assets/game-BW_UWo-V.js","assets/race3d-BdJ2rnrm.js","assets/models-DrH2UVrF.js","assets/garage3d-C7aQEi1-.js","assets/cinema-CQyWQ3Zi.js","assets/cultura-9-6UOMBy.js","assets/geografia-CM01w6mP.js","assets/lingua-D_-BJx70.js","assets/motori-Dzm79ydW.js","assets/scienza-BSKLClop.js","assets/sport-RO_l_T05.js","assets/storia-CUdcNhB4.js","assets/tecnologia-sVsNJO95.js","assets/answers-BCX6_qEU.js","assets/valid-ChkPk39Y.js","assets/anagram-B93G-ceY.js","assets/game-DyGyLaxF.js","assets/sudoku-ui-ogK1hgMG.js","assets/shell-CiJI3O3j.js","assets/merge-ui-D86VVhGX.js","assets/blocks-ui-l_qOHvEi.js","assets/mahjong-ui-C1AYCK3Z.js","assets/mines-ui-gZDlZWFJ.js","assets/nonogram-ui-CCAQAFCH.js","assets/ponti-ui-COtU4Man.js","assets/game-CmXQVDMG.js","assets/chess-BAV1v1Sh.js","assets/ai-client-DiJwEIb-.js","assets/netplay-C42PoGVc.js","assets/dama-eeRVaFj6.js","assets/four-BaALPvma.js","assets/reversi-DKz0Sxf6.js","assets/mulino-CNzaCdCC.js","assets/navale-D-Rk_jqs.js","assets/backgammon-BwiQ0Ick.js","assets/game-BWytage9.js","assets/astro-view-DOYtbC9c.js","assets/rimbalzo-view-DcbcL11d.js","assets/corri-view-C-CMjnG1.js","assets/labirinto-view-Cw6Wczzr.js","assets/disco-view-Csyw9BdA.js","assets/vola-view-DzhwDxlj.js","assets/torre-view-DrJnh48K.js","assets/board3d-CnzcC__4.js","assets/kit3d-uHP00S4N.js","assets/worker-DNGhmooH.js","assets/four3d-CIrXS_e0.js","assets/four2d-CROQ_rCj.js","assets/reversi3d-mRmW8GC9.js","assets/reversi2d-DG0uXm_g.js","assets/mulino3d-Dnnmawdf.js","assets/mulino2d-DIuY9lkP.js","assets/sea3d-YwOCQ_rs.js","assets/sea2d-2W28msRk.js","assets/backgammon2d-DeuSUPP5.js","assets/worker-BgBjBj7R.js","assets/worker-Csu6Oern.js"];

const C_SHELL = 'baso-shell-' + BUILD;
const C_IMM = 'baso-immutable';          // hashed chunks, shared by builds, pruned to HASHED on activation
const C_SWR = 'baso-swr-' + BUILD;       // unhashed js/css/fonts/covers
const C_RT = 'baso-rt';                  // big textures and models, capped
const RT_MAX = 220;
const scope = self.registration.scope;
const abs = (p) => new URL(p, scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const shell = await caches.open(C_SHELL);
    await shell.addAll(SHELL.map((p) => new Request(abs(p), { cache: 'reload' })));
    // best effort: a failed cover must not block the install
    const swr = await caches.open(C_SWR);
    await Promise.allSettled(WARM.map(async (p) => { const r = await fetch(abs(p)); if (r.ok) await swr.put(abs(p), r); }));
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (!k.startsWith('baso-')) continue;
      if (k === C_SHELL || k === C_SWR || k === C_IMM || k === C_RT) continue;
      await caches.delete(k);
    }
    const imm = await caches.open(C_IMM);
    const keep = new Set(HASHED.map(abs));
    for (const req of await imm.keys()) if (!keep.has(req.url)) await imm.delete(req);
    await self.clients.claim();
  })());
});

const HSET = new Set(HASHED.map(abs));
const isHashed = (url) => HSET.has(url.href);
const isHeavy = (url) => /\/assets\/(tex|hdri|derby|rally|veg|voragine)\//.test(url.pathname) || (url.pathname.includes('/assets/') && /\.(hdr|glb|gltf|bin|ktx2?|basis|exr|png|jpe?g|webp|mp3|ogg|wav)$/i.test(url.pathname));

async function cacheFirst(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req, { ignoreVary: true }) || await caches.match(req, { ignoreVary: true }); // the entry files sit in the shell cache
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') c.put(req, res.clone());
  return res;
}
async function swr(req, name, cap) {
  const c = await caches.open(name);
  const hit = await c.match(req, { ignoreVary: true });
  const net = fetch(req).then(async (res) => {
    if (res.ok && res.type === 'basic') {
      await c.put(req, res.clone());
      if (cap) { const ks = await c.keys(); for (let i = 0; i < ks.length - cap; i++) await c.delete(ks[i]); }
    }
    return res;
  }).catch(() => null);
  if (hit) { net.catch(() => {}); return hit; }
  const res = await net;
  return res || new Response('', { status: 504, statusText: 'offline' });
}
async function navigate(req) {
  try {
    const res = await fetch(req);
    if (res.ok && new URL(req.url).pathname.endsWith('/')) { const c = await caches.open(C_SHELL); c.put(abs('./'), res.clone()); }
    return res;
  } catch {
    const c = await caches.open(C_SHELL);
    return (await c.match(abs('./'), { ignoreSearch: true, ignoreVary: true })) || (await c.match(abs('index.html'), { ignoreSearch: true, ignoreVary: true })) || new Response('Offline', { status: 503 });
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.href.startsWith(scope)) return;
  if (url.pathname.endsWith('/sw.js')) return;
  if (req.mode === 'navigate') { e.respondWith(navigate(req)); return; }
  if (isHashed(url)) { e.respondWith(cacheFirst(req, C_IMM)); return; }
  if (isHeavy(url)) { e.respondWith(swr(req, C_RT, RT_MAX)); return; }
  if (/\.(js|css|woff2?|webp|png|svg|json|webmanifest)$/i.test(url.pathname)) { e.respondWith(swr(req, C_SWR)); return; }
});

self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
