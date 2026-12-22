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
const BUILD = '3dc71c8f7f';
const SHELL = ["./","index.html","manifest.webmanifest","apple-touch-icon.png","icon.svg","assets/index-D2BS0Gvm.js","assets/index-B1oQarVu.css"];
const WARM = ["assets/exo-2-latin-400-normal-D8MC3_dU.woff2","assets/exo-2-latin-800-normal-CeuANCVN.woff2","assets/exo-2-latin-900-italic-CxTbkIdY.woff2","assets/titillium-web-latin-400-normal-BmGsO8Gb.woff2","assets/titillium-web-latin-600-normal-DBtSc4_g.woff2","assets/titillium-web-latin-700-normal-YDdGQjzo.woff2","assets/barlow-condensed-latin-600-normal-DepVgxBB.woff2","assets/barlow-condensed-latin-500-normal-BgYH2mbd.woff2","assets/barlow-condensed-latin-700-normal-v1xN8_Wq.woff2","assets/barlow-condensed-latin-800-normal-BKzMuPgK.woff2","assets/barlow-condensed-latin-800-italic-Cnej2eWp.woff2","assets/barlow-latin-400-normal-qiz4-Cze.woff2","assets/barlow-condensed-latin-700-italic-DjyOzRJ7.woff2","assets/barlow-condensed-latin-600-italic--kVCEDSl.woff2","assets/barlow-latin-500-normal-BPAOfeC8.woff2","assets/barlow-latin-600-normal-DILqtrty.woff2","assets/barlow-latin-400-italic-BjGuzOss.woff2","assets/barlow-latin-700-normal-A9pxMQ4z.woff2","covers/apex-480.webp","covers/arcade-480.webp","covers/assalto-480.webp","covers/bastione-480.webp","covers/biliardo-480.webp","covers/botti-480.webp","covers/calcetto-480.webp","covers/carte-480.webp","covers/cingoli-480.webp","covers/cometa-480.webp","covers/derby-480.webp","covers/festa-480.webp","covers/ingorgo-480.webp","covers/kart-480.webp","covers/minigolf-480.webp","covers/officina-480.webp","covers/orda-480.webp","covers/quiz-480.webp","covers/raffica-480.webp","covers/rompicapo-480.webp","covers/serpentone-480.webp","covers/tavolo-480.webp","covers/territorio-480.webp","covers/voragine-480.webp","icon-192.png","icon-512.png"];
const HASHED = ["assets/exo-2-cyrillic-ext-400-normal-CkIweJqd.woff2","assets/exo-2-cyrillic-400-normal-DkhFZ3TL.woff2","assets/exo-2-vietnamese-400-normal-BgZK7AGH.woff2","assets/exo-2-latin-ext-400-normal-BiLgrt0k.woff2","assets/exo-2-latin-400-normal-D8MC3_dU.woff2","assets/exo-2-cyrillic-ext-800-normal-CQSPPdm5.woff2","assets/exo-2-cyrillic-800-normal-kTtRZlfn.woff2","assets/exo-2-vietnamese-800-normal-C3SSKP3N.woff2","assets/exo-2-latin-ext-800-normal-HmSlm8nF.woff2","assets/exo-2-latin-800-normal-CeuANCVN.woff2","assets/exo-2-cyrillic-ext-900-italic-CvBKroOU.woff2","assets/exo-2-vietnamese-900-italic-UN9GHNKm.woff2","assets/exo-2-latin-ext-900-italic-Cwt5olww.woff2","assets/exo-2-cyrillic-900-italic-o9OEAzm3.woff2","assets/exo-2-latin-900-italic-CxTbkIdY.woff2","assets/titillium-web-latin-ext-400-normal-Bot9mzhf.woff2","assets/titillium-web-latin-400-normal-BmGsO8Gb.woff2","assets/titillium-web-latin-ext-600-normal-u1udDzIn.woff2","assets/titillium-web-latin-ext-700-normal-DeLo1m_T.woff2","assets/titillium-web-latin-600-normal-DBtSc4_g.woff2","assets/titillium-web-latin-700-normal-YDdGQjzo.woff2","assets/barlow-condensed-latin-600-normal-DepVgxBB.woff2","assets/barlow-condensed-latin-500-normal-BgYH2mbd.woff2","assets/barlow-condensed-latin-700-normal-v1xN8_Wq.woff2","assets/barlow-condensed-latin-800-normal-BKzMuPgK.woff2","assets/barlow-condensed-latin-800-italic-Cnej2eWp.woff2","assets/barlow-latin-400-normal-qiz4-Cze.woff2","assets/barlow-condensed-latin-700-italic-DjyOzRJ7.woff2","assets/barlow-condensed-latin-600-italic--kVCEDSl.woff2","assets/barlow-latin-500-normal-BPAOfeC8.woff2","assets/barlow-latin-600-normal-DILqtrty.woff2","assets/barlow-latin-400-italic-BjGuzOss.woff2","assets/barlow-latin-700-normal-A9pxMQ4z.woff2","assets/index-B1oQarVu.css","assets/derby-DZEXkNSb.css","assets/voragine-BuXcUJnD.css","assets/orda-D5lCoMlV.css","assets/modes-BFn7vaTb.css","assets/screen-QNg2Gobd.css","assets/orda-IE2skuhF.css","assets/orda-versus-B-jIua2P.css","assets/rallyweekend-Bzl3vrs_.css","assets/weekend-BIkrCC76.css","assets/results-w3oy0tZ2.css","assets/career-1wwhD8h4.css","assets/apex-3bhAhhZj.css","assets/highlights-C2OJYUpY.css","assets/pitwall-e9J_hyKF.css","assets/coop-Cc-6Hcig.css","assets/arcade-DOz80dFz.css","assets/assalto-3QYIhlbi.css","assets/bastione-LLGtcpQl.css","assets/biliardo-D_vHEjOy.css","assets/botti-BqSIKEPx.css","assets/calcetto-BGDXEaeS.css","assets/carte-BFSXlmgS.css","assets/cingoli-Bofm308V.css","assets/cometa-BUl5fVNJ.css","assets/festa-DXuuKaOI.css","assets/ingorgo-DL6VzlON.css","assets/kart-DVN6Ty4a.css","assets/minigolf-Cs-CNiTo.css","assets/officina-Ofe4iWN6.css","assets/quiz-D2FgqYyp.css","assets/raffica-Bflxt15O.css","assets/rompicapo-BRviKcQi.css","assets/serpentone-BJf3aLoj.css","assets/tavolo-D1TBt-80.css","assets/territorio-B6LoKQR9.css","assets/game-CA7rzuXB.css","assets/lobby-CTANmJ8j.css","assets/game-Dp0B1PJk.css","assets/view-Dpqaibr6.css","assets/conquista-view-DoXlYGPC.css","assets/view-hSZiS6RV.css","assets/rapier-DpxwuBBO.js","assets/index-D2BS0Gvm.js","assets/hub-DE1ZvM-2.js","assets/info-D8at7aSy.js","assets/car-BQArEuYK.js","assets/charts-DgKgeAQ3.js","assets/team-CnZRNy11.js","assets/seasonend-Cb_0TOkE.js","assets/intro-CKXU48I5.js","assets/newgame-ClndzulF.js","assets/settings-D-gLL0vk.js","assets/menu-CQyYKcfd.js","assets/howto-DZ62tezL.js","assets/quickrace-DzMjxwrK.js","assets/derby-BQm8xSgu.js","assets/voragine-Ctxc5w9c.js","assets/orda-05XmO5G3.js","assets/orda-modes-Bm_QZbn2.js","assets/modes-DntEUDIb.js","assets/screen-D7oxBUBk.js","assets/orda-DsNbywto.js","assets/orda-versus-DFdD6t-H.js","assets/rallyweekend-BX_dH5Yl.js","assets/weekend-0qyg8LjR.js","assets/results-BUBrgdiC.js","assets/career-ui-BK5fZIAM.js","assets/career-Ck3mVNHG.js","assets/pitwall-AaQm0WB8.js","assets/profile-nEx0CWDs.js","assets/coop-BDnVexl_.js","assets/apex-CqtSF7dL.js","assets/devtools-B3gVDIkx.js","assets/rally-Dc_kvbh_.js","assets/tour-hYpGHGwD.js","assets/trackart-eqYhdJfN.js","assets/world-BzfZmzqg.js","assets/trackview-CSj5rIxO.js","assets/trackphys-B5z1Aive.js","assets/race-DEt_UGGY.js","assets/teams-BRmcYy6O.js","assets/highlights-CrgdyV4Q.js","assets/highlights-DMDlBwCN.js","assets/gfx-Cv4GULyM.js","assets/three.module-BsP7Wrnv.js","assets/OutputPass-B0qudvki.js","assets/engineer-D3nF9jyE.js","assets/cars-gOiC02dJ.js","assets/BufferGeometryUtils-CP74ZgWr.js","assets/meta-BrVqWshz.js","assets/sim-FcLGQOkX.js","assets/decisions-EuH6jiDD.js","assets/race3d-BmZEio5V.js","assets/loader3d-Dn3Ct0fM.js","assets/race3d-incidents-D7OE1y0X.js","assets/vegetation-O808rdd4.js","assets/RoomEnvironment-DwGNsFLD.js","assets/cars3d-ClNFD7Ye.js","assets/perfguard-3Q4HlbwO.js","assets/session-D7I-WfVw.js","assets/link-BlhM7z-b.js","assets/pitwall-GHVmRlzG.js","assets/transport-Y7cgfzWs.js","assets/guest-CJxUnNKl.js","assets/coop-BajONXiG.js","assets/room-DUqSMAeq.js","assets/host-_c0-5H6y.js","assets/host-gIUQzk_T.js","assets/panel--uJRt8Zn.js","assets/audio-engine-BIC6zIvY.js","assets/garage3d-B-KF3xTT.js","assets/migrate-CHnckvJQ.js","assets/arcade-B0l3xEW8.js","assets/assalto-Cml9tKpg.js","assets/bastione-BQv9Zlmv.js","assets/data-B2i7JBiT.js","assets/biliardo-CmY63LaR.js","assets/botti-Ct5plIsA.js","assets/calcetto-CANQ4WjU.js","assets/input-7cLjCvrm.js","assets/carte-0SOdRo6I.js","assets/turns-pmpWFdJO.js","assets/cingoli-CmTvlrFF.js","assets/cometa-BrhrC4nA.js","assets/festa-CIyvUhDV.js","assets/data-HR20TCnG.js","assets/physics-CKtrk-uG.js","assets/core-Cnh9V0TI.js","assets/holes-BtvlCYct.js","assets/ingorgo-DBIboaIm.js","assets/kart-CAZwN-_0.js","assets/minigolf-Cur_3s3p.js","assets/minigolf-CXwaK-1r.js","assets/minigolf-editor-C7Ndy6_3.js","assets/officina-BaMKZBMw.js","assets/data-BHy_NAbL.js","assets/quiz-DOw22uRf.js","assets/raffica-BY2iO1BC.js","assets/rompicapo-BOuOq9ne.js","assets/serpentone-CAgLe3ec.js","assets/tavolo-0WjXSsek.js","assets/territorio-CVztfUE_.js","assets/game-DsbvF60B.js","assets/GLTFLoader-DfDeZaqg.js","assets/lobby-vx2pVPeM.js","assets/game-CZk4XtvI.js","assets/game-D9ZfFQ0F.js","assets/view3d-fXXMOElE.js","assets/versus-zDbDEKLD.js","assets/panel-B32EADEl.js","assets/bundler-CC9fv0Yj.js","assets/_commonjsHelpers-CqkleIqs.js","assets/browser-CujOq0-h.js","assets/host-C3FIZF0J.js","assets/game-DseX-aDu.js","assets/realtime-DYwpZtpe.js","assets/RoundedBoxGeometry-Cyg7hKF0.js","assets/game-DVyU_a9i.js","assets/models-DNShKdue.js","assets/game-D8dbt3Xm.js","assets/game-CyqOBTWB.js","assets/fx-BQb7MWTU.js","assets/game-DiyomzMr.js","assets/ui-B45D0uxT.js","assets/game-CYOZYsxe.js","assets/game-9QMGzgy0.js","assets/session-B1gGnfQ5.js","assets/models-CmIhp7s4.js","assets/looks-CEz6-AQs.js","assets/models-C7_CQZBx.js","assets/game-DvVu6UMD.js","assets/worker-BpLdmlff.js","assets/preview-CH2BrTE9.js","assets/game-BHNUeNgM.js","assets/game-DLiHA-hG.js","assets/race3d-DY3syvCP.js","assets/models-CWvIbRw6.js","assets/garage3d-Dl5CqB4Z.js","assets/cinema-D9miirCj.js","assets/cultura-Iyy2skHf.js","assets/geografia-CkUsKAx5.js","assets/lingua-1RXtJfgn.js","assets/motori-D880Qldw.js","assets/scienza-BaAgBEVr.js","assets/sport-D7_jVQPX.js","assets/storia-CHV4brpk.js","assets/tecnologia-ehiObR-E.js","assets/answers-BCX6_qEU.js","assets/valid-ChkPk39Y.js","assets/anagram-6OFVrnuV.js","assets/game-BWnd4Kk6.js","assets/sudoku-ui-BNrxWesW.js","assets/shell-D4MC3nIv.js","assets/merge-ui-uqBOS6Ep.js","assets/blocks-ui-B_7tcKMl.js","assets/mahjong-ui-Cc-yDDY2.js","assets/mines-ui-eiZM8OL7.js","assets/nonogram-ui-CYcA9yMx.js","assets/ponti-ui-BjxGNp__.js","assets/game-mmUYL8ux.js","assets/chess-CmVggJnU.js","assets/ai-client-BU396jIZ.js","assets/netplay-CKPps1IR.js","assets/dama-CAsrgjMF.js","assets/four-CIUmBOGX.js","assets/reversi-CZc_dCPY.js","assets/mulino-C2N1QV1I.js","assets/navale-C_cTPINg.js","assets/backgammon-DXsh_v54.js","assets/game-CQRQO3Aq.js","assets/astro-view-CPf3bD2w.js","assets/rimbalzo-view-BpPA6G7W.js","assets/corri-view-DztohqhY.js","assets/labirinto-view-B8Usr2GI.js","assets/disco-view-DLMbqhoX.js","assets/vola-view-CsbqekmS.js","assets/torre-view-DLWa5Kx_.js","assets/index-B6HGObQ0.js","assets/view-BxW_0K1g.js","assets/hud-u6jmP207.js","assets/zombi-view-CekLp3dE.js","assets/view-CDfVW72m.js","assets/conquista-view-Cib4uVIF.js","assets/alieni-view-DDLudgsV.js","assets/isola-view-Ca5jBXjj.js","assets/view-D89_kJk6.js","assets/board3d-DKuDXn_v.js","assets/kit3d-CwSZ0vvO.js","assets/worker-DlIOamM6.js","assets/four3d-DOm-MmLJ.js","assets/four2d-CROQ_rCj.js","assets/reversi3d-DT5uhQle.js","assets/reversi2d-DG0uXm_g.js","assets/mulino3d-Dof6w1nN.js","assets/mulino2d-K398pTFv.js","assets/sea3d-fvP5zljz.js","assets/sea2d-BOWMYEok.js","assets/backgammon2d-BFzcGchY.js","assets/characters-l3vwlbg_.js","assets/viewmodel-BEmM1AAB.js","assets/isola-BGR0d_Vt.js","assets/worker-BgBjBj7R.js","assets/worker-CI8nv8JV.js"];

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
