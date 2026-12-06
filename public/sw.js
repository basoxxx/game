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
const BUILD = '__BUILD_ID__';
const SHELL = /*__SHELL__*/[];
const WARM = /*__WARM__*/[];
const HASHED = /*__HASHED__*/[];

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
