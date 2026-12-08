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
const BUILD = '33406aace0';
const SHELL = ["./","index.html","manifest.webmanifest","apple-touch-icon.png","icon.svg","assets/index-CmL0ucYt.js","assets/index-5b9kDJ-D.css"];
const WARM = ["assets/exo-2-latin-400-normal-D8MC3_dU.woff2","assets/exo-2-latin-800-normal-CeuANCVN.woff2","assets/exo-2-latin-900-italic-CxTbkIdY.woff2","assets/titillium-web-latin-400-normal-BmGsO8Gb.woff2","assets/titillium-web-latin-600-normal-DBtSc4_g.woff2","assets/titillium-web-latin-700-normal-YDdGQjzo.woff2","assets/barlow-condensed-latin-500-normal-BgYH2mbd.woff2","assets/barlow-condensed-latin-600-normal-DepVgxBB.woff2","assets/barlow-condensed-latin-700-normal-v1xN8_Wq.woff2","assets/barlow-condensed-latin-800-normal-BKzMuPgK.woff2","assets/barlow-condensed-latin-600-italic--kVCEDSl.woff2","assets/barlow-condensed-latin-700-italic-DjyOzRJ7.woff2","assets/barlow-condensed-latin-800-italic-Cnej2eWp.woff2","assets/barlow-latin-400-italic-BjGuzOss.woff2","assets/barlow-latin-400-normal-qiz4-Cze.woff2","assets/barlow-latin-500-normal-BPAOfeC8.woff2","assets/barlow-latin-600-normal-DILqtrty.woff2","assets/barlow-latin-700-normal-A9pxMQ4z.woff2","covers/apex-480.webp","covers/arcade-480.webp","covers/assalto-480.webp","covers/bastione-480.webp","covers/biliardo-480.webp","covers/botti-480.webp","covers/calcetto-480.webp","covers/carte-480.webp","covers/cingoli-480.webp","covers/cometa-480.webp","covers/derby-480.webp","covers/festa-480.webp","covers/ingorgo-480.webp","covers/kart-480.webp","covers/minigolf-480.webp","covers/officina-480.webp","covers/orda-480.webp","covers/quiz-480.webp","covers/raffica-480.webp","covers/rompicapo-480.webp","covers/serpentone-480.webp","covers/tavolo-480.webp","covers/territorio-480.webp","covers/voragine-480.webp","icon-192.png","icon-512.png"];
const HASHED = ["assets/exo-2-cyrillic-ext-400-normal-CkIweJqd.woff2","assets/exo-2-cyrillic-400-normal-DkhFZ3TL.woff2","assets/exo-2-vietnamese-400-normal-BgZK7AGH.woff2","assets/exo-2-latin-ext-400-normal-BiLgrt0k.woff2","assets/exo-2-latin-400-normal-D8MC3_dU.woff2","assets/exo-2-cyrillic-ext-800-normal-CQSPPdm5.woff2","assets/exo-2-cyrillic-800-normal-kTtRZlfn.woff2","assets/exo-2-vietnamese-800-normal-C3SSKP3N.woff2","assets/exo-2-latin-ext-800-normal-HmSlm8nF.woff2","assets/exo-2-latin-800-normal-CeuANCVN.woff2","assets/exo-2-cyrillic-ext-900-italic-CvBKroOU.woff2","assets/exo-2-cyrillic-900-italic-o9OEAzm3.woff2","assets/exo-2-vietnamese-900-italic-UN9GHNKm.woff2","assets/exo-2-latin-ext-900-italic-Cwt5olww.woff2","assets/exo-2-latin-900-italic-CxTbkIdY.woff2","assets/titillium-web-latin-ext-400-normal-Bot9mzhf.woff2","assets/titillium-web-latin-ext-600-normal-u1udDzIn.woff2","assets/titillium-web-latin-400-normal-BmGsO8Gb.woff2","assets/titillium-web-latin-600-normal-DBtSc4_g.woff2","assets/titillium-web-latin-700-normal-YDdGQjzo.woff2","assets/barlow-condensed-latin-500-normal-BgYH2mbd.woff2","assets/titillium-web-latin-ext-700-normal-DeLo1m_T.woff2","assets/barlow-condensed-latin-600-normal-DepVgxBB.woff2","assets/barlow-condensed-latin-700-normal-v1xN8_Wq.woff2","assets/barlow-condensed-latin-800-normal-BKzMuPgK.woff2","assets/barlow-condensed-latin-600-italic--kVCEDSl.woff2","assets/barlow-condensed-latin-700-italic-DjyOzRJ7.woff2","assets/barlow-condensed-latin-800-italic-Cnej2eWp.woff2","assets/barlow-latin-400-italic-BjGuzOss.woff2","assets/barlow-latin-400-normal-qiz4-Cze.woff2","assets/barlow-latin-500-normal-BPAOfeC8.woff2","assets/barlow-latin-600-normal-DILqtrty.woff2","assets/barlow-latin-700-normal-A9pxMQ4z.woff2","assets/index-5b9kDJ-D.css","assets/derby-D08iN1Kf.css","assets/voragine-DVzrHX3v.css","assets/orda-D5lCoMlV.css","assets/modes-BFn7vaTb.css","assets/screen-QNg2Gobd.css","assets/orda-CHoIdIL7.css","assets/orda-versus-B-jIua2P.css","assets/rallyweekend-Bzl3vrs_.css","assets/weekend-BIkrCC76.css","assets/results-w3oy0tZ2.css","assets/career-1wwhD8h4.css","assets/apex-hVIfyYI8.css","assets/highlights-C2OJYUpY.css","assets/pitwall-e9J_hyKF.css","assets/coop-Cc-6Hcig.css","assets/arcade-BF-9byqX.css","assets/assalto-EeSXLGHZ.css","assets/bastione-BRWI7dL0.css","assets/biliardo-B1AqIDtT.css","assets/botti-C21Zurg1.css","assets/calcetto-Cm_DhCh3.css","assets/carte-CV8Ykfos.css","assets/cingoli-uDJRTHli.css","assets/cometa-DKNPB8HE.css","assets/festa-jEeEXYWk.css","assets/ingorgo-ojtMcLYy.css","assets/kart-JMmvc0Gg.css","assets/minigolf-BsBUCB-l.css","assets/officina-vZxNSPbJ.css","assets/quiz-PIpztSRW.css","assets/raffica-CHfIzxq8.css","assets/rompicapo-6DCJKuak.css","assets/serpentone-D13V5yHK.css","assets/tavolo-CSEUNLn4.css","assets/territorio-Bj5BAuqw.css","assets/game-CA7rzuXB.css","assets/game-2XC2Grd-.css","assets/lobby-CTANmJ8j.css","assets/view-Dpqaibr6.css","assets/conquista-view-DoXlYGPC.css","assets/view-hSZiS6RV.css","assets/rapier-DpxwuBBO.js","assets/index-CmL0ucYt.js","assets/hub-Lmxe_gNX.js","assets/info-CBxdtzmd.js","assets/car-3W1-0yoI.js","assets/charts-Cw9fCu41.js","assets/team-f3xrqLOJ.js","assets/seasonend-CnJW2Rqw.js","assets/intro-D8GglY-o.js","assets/newgame-BnwmLgUt.js","assets/settings-DuKkwhYz.js","assets/menu-0bcLW7rI.js","assets/howto-DqIFG0nI.js","assets/quickrace-BrN_8VdX.js","assets/derby-WiIqlqtk.js","assets/voragine-mpGVewBp.js","assets/orda-LhMElbs7.js","assets/orda-modes-DA9g3KcP.js","assets/modes-DntEUDIb.js","assets/screen-Dd6cTH5J.js","assets/orda-DfwWBQVy.js","assets/orda-versus-BGp3PBKG.js","assets/rallyweekend-DU3Vn0KU.js","assets/weekend-DwwmTfOm.js","assets/results-BWlZgax1.js","assets/career-ui-CXuR912W.js","assets/career-Ck3mVNHG.js","assets/pitwall-Cd3Gvi8D.js","assets/profile-DyTI3-4D.js","assets/coop-0hYVtYPc.js","assets/apex-D3075mLS.js","assets/devtools-CGh-uKrq.js","assets/rally-ACIDBN8q.js","assets/tour-CxRnluGE.js","assets/trackart-B_PulKTR.js","assets/world-C-_hRVAT.js","assets/trackview-DR4szF_a.js","assets/trackphys-B5z1Aive.js","assets/race-BvPe5MtB.js","assets/teams-BRmcYy6O.js","assets/highlights-CrgdyV4Q.js","assets/highlights-wREw4oq7.js","assets/gfx-DB5YD0cN.js","assets/three.module-BsP7Wrnv.js","assets/OutputPass-B0qudvki.js","assets/engineer-C1TiSdVN.js","assets/cars-gOiC02dJ.js","assets/BufferGeometryUtils-CP74ZgWr.js","assets/meta-BrVqWshz.js","assets/sim-FcLGQOkX.js","assets/decisions-BtdeXbGT.js","assets/race3d-y1ZuWm4M.js","assets/loader3d-DToNxo8i.js","assets/race3d-incidents-D7OE1y0X.js","assets/vegetation-DBlu3uiG.js","assets/RoomEnvironment-DwGNsFLD.js","assets/cars3d-ClNFD7Ye.js","assets/perfguard-3Q4HlbwO.js","assets/session-BBAu7PFM.js","assets/link-ChsHIB0R.js","assets/pitwall-GHVmRlzG.js","assets/transport-B1cpd_Lw.js","assets/guest-DlxrVB0R.js","assets/coop-Bo2ohKa_.js","assets/room-DxEc4Ykn.js","assets/host-DnZf8hW-.js","assets/host-DkbeSQGa.js","assets/panel-B1VFvovT.js","assets/audio-engine-CTvfRNio.js","assets/garage3d-CiMqI101.js","assets/migrate-SgmzHBXW.js","assets/arcade-BTCqAKcq.js","assets/assalto-CgWSCffx.js","assets/bastione-Ghpmnv8B.js","assets/data-FoiH9aq7.js","assets/biliardo-B0ac5Utm.js","assets/botti-B1rRP9Ty.js","assets/calcetto-DHESayxs.js","assets/input-D8JxLWah.js","assets/carte-C816dBax.js","assets/turns-pmpWFdJO.js","assets/cingoli-5GZ_VveS.js","assets/cometa-jZn-OKKp.js","assets/festa-BQgEvT5J.js","assets/data-HR20TCnG.js","assets/physics-NE2CTPOQ.js","assets/core-Cnh9V0TI.js","assets/holes-BtvlCYct.js","assets/ingorgo-Dn44n-E_.js","assets/kart-Ba52jaSG.js","assets/minigolf-CYXHOeaw.js","assets/minigolf-C0KGWz-b.js","assets/minigolf-editor-C2vxMnwu.js","assets/officina-Bvil0mkK.js","assets/data-DWD5poTo.js","assets/quiz-NrcdZBvW.js","assets/raffica-CMWg7RuH.js","assets/rompicapo-DPpZCpQH.js","assets/serpentone-Dctl-JfF.js","assets/tavolo-DVYpWPn8.js","assets/territorio-Bu80buAQ.js","assets/game-DRbL4AHx.js","assets/GLTFLoader-DfDeZaqg.js","assets/game-C6y2qnD8.js","assets/game-BFkg8_rA.js","assets/view3d-BoD7Yikt.js","assets/versus-C-4SDh2a.js","assets/panel-B_TNo8SW.js","assets/bundler-CC9fv0Yj.js","assets/_commonjsHelpers-CqkleIqs.js","assets/browser-CujOq0-h.js","assets/host-Bnua_Iw6.js","assets/lobby-CcQDH04g.js","assets/game-BZXritif.js","assets/realtime-DYwpZtpe.js","assets/RoundedBoxGeometry-Cyg7hKF0.js","assets/game-C9tfBL89.js","assets/models-DNShKdue.js","assets/game-64JB7u7z.js","assets/game-BRcIP_cn.js","assets/fx-BQb7MWTU.js","assets/game-DCfPQRzE.js","assets/ui-CrtpSS-j.js","assets/game-uCv9IGug.js","assets/game-BXQtb9b3.js","assets/session-B8HisJfH.js","assets/models-CmIhp7s4.js","assets/looks-CEz6-AQs.js","assets/models-C7_CQZBx.js","assets/game-DLrejlu2.js","assets/worker-Dx-5gXb1.js","assets/preview-SUJPJ5e6.js","assets/game-fqHWWpR6.js","assets/game-BkRcrQtu.js","assets/race3d-DpEReiQz.js","assets/models-DuFn8uLE.js","assets/garage3d-3qBMvWzu.js","assets/cinema-CQyWQ3Zi.js","assets/cultura-9-6UOMBy.js","assets/geografia-CM01w6mP.js","assets/lingua-D_-BJx70.js","assets/motori-Dzm79ydW.js","assets/scienza-BSKLClop.js","assets/sport-RO_l_T05.js","assets/storia-CUdcNhB4.js","assets/tecnologia-sVsNJO95.js","assets/answers-BCX6_qEU.js","assets/valid-ChkPk39Y.js","assets/anagram-B93G-ceY.js","assets/game-Bexdk0Y2.js","assets/sudoku-ui-BKE_NkKH.js","assets/shell-CmDzB0-v.js","assets/merge-ui-BdQD_HZ3.js","assets/blocks-ui-DQ8aleR6.js","assets/mahjong-ui-C8jGuVx9.js","assets/mines-ui-CPtVXm0O.js","assets/nonogram-ui-CvAkwN0l.js","assets/ponti-ui-FjrDtW9e.js","assets/game-DhxAEJLV.js","assets/chess-DXSs80H-.js","assets/ai-client-B2dBHSOo.js","assets/netplay-DHJnckY5.js","assets/dama-yxMRyGkF.js","assets/four-YcyDkuN2.js","assets/reversi-DxVozXbV.js","assets/mulino-BZqMP1wo.js","assets/navale-BjfABvaT.js","assets/backgammon-BiQc2apx.js","assets/game-Cs83FklT.js","assets/astro-view-CQ_0pfLk.js","assets/rimbalzo-view-DwS9GXoY.js","assets/corri-view-B2gxjZWW.js","assets/labirinto-view--NVWWyu1.js","assets/disco-view-CqA4Hj3z.js","assets/vola-view-B7Mqcecd.js","assets/torre-view-DCpXz0p9.js","assets/index-CTf8rNH6.js","assets/view-Bkdb9pjH.js","assets/hud-DZDrpi1_.js","assets/zombi-view-BUOyihGi.js","assets/view-DgXJMbau.js","assets/conquista-view-C53JagIA.js","assets/alieni-view-DNWQXCNj.js","assets/isola-view-CNCtDqAc.js","assets/view-DpMWKi35.js","assets/board3d-BdVzYvmP.js","assets/kit3d-CACCi-If.js","assets/worker-C1Qk0MqO.js","assets/four3d-B5AKvdGD.js","assets/four2d-CROQ_rCj.js","assets/reversi3d-SJnJH1aX.js","assets/reversi2d-DG0uXm_g.js","assets/mulino3d-CDoPkh4k.js","assets/mulino2d-pzmqOQ6X.js","assets/sea3d-B4ZPNhZ-.js","assets/sea2d-Cbxobacc.js","assets/backgammon2d-DeuSUPP5.js","assets/characters-Cx32GKKY.js","assets/viewmodel-CgIbv8eQ.js","assets/isola-B2LCYxaq.js","assets/worker-BgBjBj7R.js","assets/worker-Csu6Oern.js"];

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
