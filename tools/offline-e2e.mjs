// PWA offline check: first visit (service worker installs and takes control), then the network is cut and the
// page is reloaded; the Baso Hub must come up from the caches. Also checks the SW is not registered without ?sw
// under automation, and that a lazily loaded game opens offline after it was visited online.
//   npx vite build && node tools/offline-e2e.mjs        (starts its own vite preview on PORT, default 4391)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = process.env.PORT || 4391;
const BASE = `http://127.0.0.1:${PORT}/`;
const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { stdio: 'ignore' });
const fails = [];
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 500)); }
  const browser = await chromium.launch();
  // 1. automation without ?sw: no registration
  { const ctx = await browser.newContext(); const p = await ctx.newPage(); await p.goto(BASE); await p.waitForTimeout(1500);
    ok(await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length) === 0, 'no service worker under webdriver without ?sw'); await ctx.close(); }
  // 2. with ?sw: install, claim, offline reload
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?sw=1&nointro');
  await page.waitForFunction(() => window.__apex?.App?.cur === 'launcher', null, { timeout: 30000 });
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  ok(true, 'service worker installed and controlling the page');
  const names = await page.evaluate(async () => (await caches.keys()).sort());
  ok(names.some((n) => n.startsWith('baso-shell-')), 'shell cache present: ' + names.join(', '));
  // visit a lightweight game online so its chunk lands in the runtime cache
  await page.evaluate(() => window.__apex.App.go('quiz', {}));
  await page.waitForFunction(() => window.__apex.App.cur === 'quiz', null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__apex.App.go('launcher', {}));
  await page.waitForTimeout(1500);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.__apex?.App?.cur, null, { timeout: 30000 });
  const cur = await page.evaluate(() => window.__apex.App.cur);
  ok(cur === 'launcher', 'offline reload shows the hub (cur=' + cur + ')');
  const tiles = await page.locator('.lg-screen').count();
  ok(tiles > 0, 'hub DOM rendered offline');
  await page.evaluate(() => window.__apex.App.go('quiz', {}));
  await page.waitForFunction(() => window.__apex.App.cur === 'quiz', null, { timeout: 15000 }).then(() => ok(true, 'previously visited game opens offline'), () => ok(false, 'previously visited game opens offline'));
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  await ctx.setOffline(false);
  await browser.close();
} catch (e) { console.error(e); fails.push(String(e)); } finally { srv.kill(); }
console.log(fails.length ? `\n${fails.length} failure(s)` : '\nall good');
process.exit(fails.length ? 1 : 0);
