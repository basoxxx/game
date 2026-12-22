// Voragine online browser test (Playwright): two pages of one browser context play over the "Stesso computer"
// BroadcastChannel. Asserts: same city, holes and names on both pages; the guest's hole moves the host's copy; a bite of
// the guest is scored by the host and shown on both; the city grows back on both; a swallowed guest respawns in the same
// place; the final standings match; the rematch restarts both; the guest is told when the host leaves; no console errors.
//   npx vite build && npx vite preview --port 4793 --strictPort      node tools/voragine-net-e2e.mjs [baseUrl] [shotsDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4793/').replace(/\/?$/, '/'), OUT = process.argv[3];
if (OUT) mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|WebGL|GL Driver|GL_|peerjs|ERR_|WebSocket|net::/i;
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok' : '!!'} ${m}`); if (!c) fails++; };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
async function page(tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(40000);
  // window.__cut = true: the line is down (nothing goes out, nothing comes in)
  await p.addInitScript(() => {
    const B = window.BroadcastChannel;
    window.BroadcastChannel = class extends B {
      postMessage(m) { if (!window.__cut) super.postMessage(m); }
      set onmessage(f) { super.onmessage = f && ((e) => { if (!window.__cut) f(e); }); }
      addEventListener(k, f, o) { super.addEventListener(k, k === 'message' ? (e) => { if (!window.__cut) f(e); } : f, o); }
    };
  });
  p.on('pageerror', (e) => ok(false, `${tag} pageerror ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) ok(false, `${tag} console ${m.text().slice(0, 200)}`); });
  await p.addInitScript(() => { if (!localStorage.vgnet) { localStorage.vgnet = 1; localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false })); localStorage.setItem('sala_voragine_v1', JSON.stringify({ mode: 'classica', city: 'giardino', games: 5 })); } });
  return p;
}
const A = await page('host'), B = await page('ospite'), both = (f, a) => Promise.all([A, B].map((p) => p.evaluate(f, a)));
const click = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const until = (p, f, a) => p.waitForFunction(f, a, { timeout: 120000, polling: 100 })   // generous: with software GL on a busy machine the game runs at a few fps;
await A.goto(BASE + '?game=voragine'); await A.waitForSelector('[data-a=vg-net-host]');
await A.evaluate(() => localStorage.setItem('baso_net_name', 'Anna')); await click(A, '[data-a=vg-net-host]');
await A.waitForSelector('.nl-code[data-code]'); const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
await A.evaluate(() => localStorage.setItem('baso_net_name', 'Bruno'));
await B.goto(BASE + `?join=${code}&g=voragine&local=1`); await B.waitForSelector('.nl-seat.me');
await A.waitForSelector('#nl-start:not([disabled])'); await A.click('#nl-start');
const started = () => Promise.all([A, B].map((p) => until(p, () => window.__voragine?.link && window.__voragine.count <= 0)));
await started();
const sig = await both(() => { const g = window.__voragine; return { objs: g.objs.length, sum: Math.round(g.objs.reduce((a, o) => a + (o.mover ? 0 : o.ox * 3 + o.oz + o.i), 0)), names: g.h.map((h) => h.name).join(), cols: g.h.map((h) => h.color).join(), me: g.me.i, n: g.h.length }; });
ok(sig[0].sum === sig[1].sum && sig[0].objs === sig[1].objs && sig[0].n === 8 && sig[0].cols === sig[1].cols, `stessa città e stesse voragini (${sig[0].objs} oggetti)`);
ok(sig[0].me === 0 && sig[1].me === 1 && sig[0].names.startsWith('Tu,Bruno,') && sig[1].names.startsWith('Anna,Tu,'), `nomi ${sig[0].names.slice(0, 14)} | ${sig[1].names.slice(0, 14)}`);
// quiet rivals, long clock: only the two players act
await A.evaluate(() => { const g = window.__voragine; g.time = 110; g.diff = { ...g.diff, speed: 0 }; });
await B.evaluate(() => { window.__voragine.autopilot = true; });
await until(A, () => window.__voragine.h[1].eaten >= 8).catch(async (e) => {   // say what each page saw, and how fast it was running
  console.log(JSON.stringify(await both(async () => { const g = window.__voragine, h = g.h[1], t0 = performance.now(); let n = 0; while (performance.now() - t0 < 2000) { await new Promise(requestAnimationFrame); n++; } return { fps: n / 2, t: +g.time.toFixed(1), eaten: h.eaten, x: +h.x.toFixed(1), z: +h.z.toFixed(1), alive: h.alive, remote: !!h.remote, auto: !!g.autopilot }; }))); throw e;
}); await B.waitForTimeout(500);
let s = await both(() => { const g = window.__voragine, h = g.h[1], c = g.movers.find((m) => m.st === 0); return { x: h.x, z: h.z, pts: h.pts, eaten: h.eaten, t: g.time, gone: g.objs.filter((o) => o.st === 1 || o.st === 2).length }; });
ok(Math.hypot(s[0].x - s[1].x, s[0].z - s[1].z) < 4, `l’host vede l’ospite dove si trova (scarto ${Math.hypot(s[0].x - s[1].x, s[0].z - s[1].z).toFixed(2)} m)`);
ok(s[0].pts > 0 && Math.abs(s[0].pts - s[1].pts) < 25 && Math.abs(s[0].eaten - s[1].eaten) <= 4, `bocconi dell’ospite contati dall’host (${s.map((q) => `${q.eaten}/${q.pts.toFixed(1)}`).join(' vs ')})`);
ok(Math.abs(s[0].t - s[1].t) < 0.6, `stesso orologio (${s.map((q) => q.t.toFixed(2)).join(' / ')})`);
if (OUT) { await A.screenshot({ path: `${OUT}/host.png` }); await B.screenshot({ path: `${OUT}/ospite.png` }); }
// growing back
await until(A, () => { const g = window.__voragine; return g.regrowing.some((e) => !e.ob.mover && g.h.every((h) => Math.hypot(h.x - e.ob.ox, h.z - e.ob.oz) > h.r + e.ob.r + 14)); });
await B.evaluate(() => { window.__voragine.autopilot = false; });
await B.waitForTimeout(600);
const back = await A.evaluate(() => { const g = window.__voragine; for (const e of g.regrowing) e.t = 0; const far = g.regrowing.filter((e) => !e.ob.mover && g.h.every((h) => Math.hypot(h.x - e.ob.ox, h.z - e.ob.oz) > h.r + e.ob.r + 9)); return far.map((e) => e.ob.id); });
await Promise.all([A, B].map((p) => until(p, (ids) => ids.every((i) => window.__voragine.objs[i].st === 0), back).catch(() => {})));
const gone = await both((ids) => ids.filter((i) => window.__voragine.objs[i].st !== 0).length, back);
ok(back.length > 0 && gone[0] === 0 && gone[1] === 0, `la città ricresce su entrambi (${back.length} oggetti)`);
// the host swallows the guest; it comes back in the same place on both
await A.evaluate(() => { const g = window.__voragine; g.me.pts = 900; g.me.r = 8; g.me.shield = 0; g.h[1].shield = 0; g.swallowHole(g.me, g.h[1]); });
await until(B, () => !window.__voragine.me.alive); ok(true, 'l’ospite viene inghiottito');
await until(B, () => window.__voragine.me.alive); await B.waitForTimeout(400);
s = await both(() => { const h = window.__voragine.h[1]; return [h.x, h.z, h.spawnN, h.alive]; });
ok(Math.hypot(s[0][0] - s[1][0], s[0][1] - s[1][1]) < 2 && s[0][2] === s[1][2] && s[0][3], 'e riparte nello stesso punto');
// the guest, not the computer, drives its hole
const onLine = await A.evaluate(() => window.__voragine.h[1].remote); ok(onLine === true, 'l’ospite guida la sua voragine');
// the guest's line drops for longer than the host waits: the computer drives its hole, then the guest gets it back
await A.evaluate(() => { window.__voragine.time = 110; });
await B.evaluate(() => { window.__cut = true; });
ok(await until(A, () => window.__voragine.h[1].remote === false).then(() => true, () => false), 'linea caduta: il computer guida la voragine dell’ospite');
await A.waitForTimeout(1500);
await B.evaluate(() => { window.__cut = false; });
ok(await until(A, () => window.__voragine.h[1].remote === true).then(() => true, () => false), 'linea tornata: l’ospite riprende la sua voragine');
await B.waitForTimeout(1500);
s = await both(() => { const g = window.__voragine, h = g.h[1]; return { x: h.x, z: h.z, pts: h.pts, t: g.time, over: g.over, gone: g.objs.filter((o) => o.st === 1 || o.st === 2 || o.st === 4).length }; });
ok(!s[1].over && Math.hypot(s[0].x - s[1].x, s[0].z - s[1].z) < 4 && Math.abs(s[0].pts - s[1].pts) < 25 && Math.abs(s[0].t - s[1].t) < 0.6 && Math.abs(s[0].gone - s[1].gone) <= 6, `dopo il rientro stessa partita (${s.map((q) => `${q.x.toFixed(1)},${q.z.toFixed(1)} ${q.pts.toFixed(0)}p ${q.t.toFixed(1)}s ${q.gone} mangiati`).join(' | ')})`);
// final
await A.evaluate(() => { window.__voragine.time = 0.3; });
await Promise.all([A, B].map((p) => p.waitForSelector('.vg-res', { timeout: 20000 })));
const res = await both(() => [...document.querySelectorAll('.vg-res-rank li em')].map((e) => e.textContent).join('|'));
ok(res[0] === res[1] && res[0].split('|').length === 8, 'stessa classifica finale');
if (OUT) await B.screenshot({ path: `${OUT}/risultati.png` });
ok(!!(await A.$('[data-a=vg-net-again]')) && !(await B.$('[data-a=vg-net-again]')), 'solo l’host può dare la rivincita');
const old = await both(() => window.__voragine.seed);
await click(A, '[data-a=vg-net-again]'); await Promise.all([A, B].map((p) => until(p, (o) => window.__voragine && window.__voragine.seed !== o, old[0]))); await started();
const now = await both(() => window.__voragine.seed); ok(now[0] === now[1], 'rivincita: nuova città uguale per tutti');
await A.evaluate(() => window.__voragine.togglePause()); await A.waitForSelector('[data-a=vg-net-leave]'); await click(A, '[data-a=vg-net-leave]');
await B.waitForSelector('.vg-pause h2'); ok(/interrotta/i.test(await B.$eval('.vg-pause h2', (e) => e.textContent)), 'l’host esce: l’ospite viene avvisato');
await browser.close(); console.log(fails ? `${fails} falliti` : 'tutto ok'); process.exit(fails ? 1 : 0);
