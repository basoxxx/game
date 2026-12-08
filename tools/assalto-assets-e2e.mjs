// Assalto Baso — CC0 asset layer in the browser (Playwright). For each case the same scene is drawn twice, with
// the procedural models (?assets=0, "before") and with the CC0 models ("after"), and both screenshots are saved:
//   • royale on the Isola, desktop high and medium: animated soldiers, GLB first-person gun, splatted terrain,
//     instanced vegetation near the camera, POI models, the shader ocean; frame cost with and without;
//   • squadre at Porto Vecchio (medium): soldiers in third person (chase view on a bot), viewmodel;
//   • phone landscape 844×390 with touch (medium): smaller budgets, frame cost;
//   • failure: every /assets/assalto/ request aborted → the match runs on procedural models, no page error.
// The loop is held and the test drives window.__assalto.step(dt). Zero page errors.
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4851 --strictPort
//   node tools/assalto-assets-e2e.mjs [baseUrl] [outDir]          ONLY=royale-high,royale-med,squadre,phone,fail
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4851/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-assets-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: |GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|net::|pointer ?lock|PropertyBinding/i;
const issues = [], perf = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const check = (c, m) => { if (!c) fail(m); else console.log(`  · ok ${m}`); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const only = process.env.ONLY;

// put every player on the ground around a spot, idle (no fighting), the local player looking along yaw
const PLACE = ([x0, z0, yaw, pitch]) => {
  const h = window.__assalto, S = h.sim, g = h.game, W = S.world;
  if (S.br) S.state = 'live';
  S.players.forEach((p, i) => {
    if (S.br) p.brPh = 3;
    p.alive = true; p.hp = p.maxHp;
    const a = i * 2.4, d = i === g.me ? 0 : 5 + (i % 4) * 3;
    p.x = x0 + Math.sin(a) * d; p.z = z0 - 9 - Math.cos(a) * d; p.y = W.ground(p.x, p.z); p.vx = p.vy = p.vz = 0; p.ground = true;
    if (i !== g.me) { p.bot = false; p.human = true; }
    if (!p.guns[0]) p.guns[0] = { id: 'grifone', mag: 30, res: 90 };
    p.cur = 0;
  });
  const me = S.players[g.me]; me.x = x0; me.z = z0; me.y = W.ground(x0, z0); me.yaw = yaw; g.yaw = yaw; g.pitch = pitch;
  for (let i = 0; i < 30; i++) h.step(1 / 30);
};
async function open(C, assets, route) {
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.touch, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => fail(`${C.name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${C.name} console: ${m.text().slice(0, 300)}`); });
  if (route) await page.route('**/assets/assalto/**', (r) => r.abort());
  await page.addInitScript(([c]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: c.mode, map: c.map, bots: 7, diff: 'veterano', opt: { tier: c.tier, sr: 'bilanciato' }, br: { n: 16, duo: false } }));
  }, [C]);
  await page.goto(BASE + '?game=assalto' + (assets ? '' : '&assets=0'));
  await page.waitForSelector('[data-a=as-play]', { timeout: 30000 });
  await page.click('[data-a=as-play]');
  await page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim, null, { timeout: 90000 });
  await page.evaluate(() => { window.__assalto.hold = true; });
  const t0 = Date.now();
  await page.evaluate(() => window.__assalto.game.assetsReady.then(() => 1));
  return { ctx, page, loadMs: Date.now() - t0 };
}
// render n frames (after a warm-up), return ms per frame and the renderer's counters
const frames = (page, n = 24, chase = false) => page.evaluate(([n, chase]) => {
  const h = window.__assalto, g = h.game, v = g.view, S = g.sim;
  let calls = 0, tris = 0, t0 = 0;
  // the first frames at a new spot compile shaders and fill the instance buffers: warm up, then time n frames
  for (let i = -8; i < n; i++) {
    if (i === 0) { t0 = performance.now(); calls = tris = 0; }
    h.step(1 / 60);
    if (chase) {
      const me = S.players[g.me]; let q = null, bd = 1e9;
      for (const p of S.players) { if (p === me || !p.alive) continue; const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < bd) { bd = d; q = p; } }
      if (q) { v.cam.position.set(q.x + Math.sin(q.yaw + 2.6) * 3.4, q.y + 1.8, q.z + Math.cos(q.yaw + 2.6) * 3.4); v.cam.lookAt(q.x, q.y + 1.0, q.z); v.vmRoot.visible = false; }
    }
    v.renderer.info.reset?.(); v.renderer.info.autoReset = false;
    h.render();
    calls += v.renderer.info.render.calls; tris += v.renderer.info.render.triangles; v.renderer.info.autoReset = true;
  }
  return { ms: +((performance.now() - t0) / n).toFixed(1), calls: Math.round(calls / n), tris: Math.round(tris / n) };
}, [n, chase]);

const CASES = [
  { name: 'royale-high', mode: 'royale', map: 'isola', tier: 'high', vp: [1280, 720], spots: [['forest', [300, 380, 0, 0]], ['harbour', [550, 868, 2.4, 0]], ['compound', [716, 345, 0, 0.05]], ['town', [540, 645, 0, 0.02]]] },
  { name: 'royale-med', mode: 'royale', map: 'isola', tier: 'med', vp: [1280, 720], spots: [['forest', [300, 380, 0, 0]], ['beach', [470, 905, 2.0, -0.05]]] },
  { name: 'squadre', mode: 'squadre', map: 'porto', tier: 'med', vp: [1280, 720], chase: true, spots: [['chase', null]] },
  { name: 'phone', mode: 'royale', map: 'isola', tier: 'med', vp: [844, 390], touch: true, spots: [['forest', [300, 380, 0, 0]], ['harbour', [550, 868, 2.4, 0]]] },
];
for (const C of CASES) {
  if (only && !only.split(',').includes(C.name)) continue;
  console.log(`▸ ${C.name}`);
  const res = {};
  for (const assets of [false, true]) {
    const { ctx, page, loadMs } = await open(C, assets);
    const st = await page.evaluate(() => { const g = window.__assalto.game, a = g.assets; return { on: !!a, figs: !!g.view.figs, vm: !!g.view.vmModel, isola: a?.isola?.stats?.() || null, failed: a?.stats?.failed || [], times: a?.times }; });
    if (!assets) check(!st.on && !st.figs && !st.vm, `${C.name}: ?assets=0 keeps the procedural models`);
    else {
      check(st.on && st.figs && st.vm && !st.failed.length, `${C.name}: CC0 models loaded in ${loadMs} ms ${JSON.stringify(st.times)}`);
      if (C.map === 'isola') check(st.isola?.splat && st.isola.props > 40, `${C.name}: splat terrain, ${st.isola?.props} props on colliders`);
    }
    for (const [tag, spot] of C.spots) {
      if (spot) await page.evaluate(PLACE, spot);
      else await page.evaluate(() => { const h = window.__assalto; h.game.autopilot(true); for (let i = 0; i < 90; i++) h.step(1 / 30); });
      const f = await frames(page, 24, !!C.chase);
      const fs = assets ? await page.evaluate(() => { const g = window.__assalto.game; return { figs: g.view.figs?.stats(), veg: g.assets?.isola?.veg?.stats?.() }; }) : {};
      if (assets) {
        check(fs.figs?.drawn > 0, `${C.name}/${tag}: ${fs.figs?.drawn} animated soldiers (budget ${fs.figs?.budget})`);
        if (C.map === 'isola' && tag !== 'town') check(fs.veg?.near > 0, `${C.name}/${tag}: ${fs.veg?.near} GLB plants near (${fs.veg?.nearTris} tris)`);
        if (C.touch) check(fs.figs?.budget <= 10, `${C.name}: phone budget ${fs.figs?.budget}`);
      }
      (res[tag] ||= {})[assets ? 'after' : 'before'] = f;
      await page.screenshot({ path: `${OUT}/${C.name}-${tag}-${assets ? 'after' : 'before'}.png` });
    }
    if (assets && !C.chase) {
      const vm = await page.evaluate(() => { const m = window.__assalto.game.view.vm.model; return !!m && m.children.some((c) => c.isGroup); });
      check(vm, `${C.name}: first-person GLB gun`);
    }
    await ctx.close();
  }
  for (const tag in res) { const r = res[tag]; perf.push([C.name, tag, r.before, r.after]); console.log(`    ${tag}: before ${JSON.stringify(r.before)} after ${JSON.stringify(r.after)}`); }
}
if (!only || only.includes('fail')) {
  console.log('▸ fail (asset requests aborted)');
  const C = { name: 'fail', mode: 'royale', map: 'isola', tier: 'high', vp: [1024, 640] };
  const { ctx, page } = await open(C, true, true);
  const st = await page.evaluate(() => { const g = window.__assalto.game; return { figs: !!g.view.figs, vm: !!g.view.vmModel, failed: g.assets?.stats?.failed?.length || 0, splat: !!g.assets?.isola?.splat }; });
  check(!st.figs && !st.vm && !st.splat && st.failed > 0, `failed loads fall back to procedural models (${st.failed} failed files)`);
  await page.evaluate(PLACE, [300, 380, 0, 0]);
  const f = await frames(page, 12);
  check(f.ms > 0, `the match still renders (${f.ms} ms/frame)`);
  await page.screenshot({ path: `${OUT}/fail-fallback.png` });
  await ctx.close();
}
await browser.close();
console.log('\nperf (ms/frame, draw calls, triangles; headless software GL, relative only):');
for (const [c, t, b, a] of perf) console.log(`  ${c}/${t}: ${b?.ms} → ${a?.ms} ms, calls ${b?.calls} → ${a?.calls}, tris ${b?.tris} → ${a?.tris}`);
console.log(issues.length ? `\n${issues.length} problemi` : '\ntutto ok');
process.exit(issues.length ? 1 : 0);
