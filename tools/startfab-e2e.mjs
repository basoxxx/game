// Floating start button (src/platform/startfab.js): shown while the menu's main button is out of sight, starts the
// game, gone in the match and once the real button is on screen.   node tools/startfab-e2e.mjs [baseUrl]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4791/').replace(/\/?$/, '/');
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
for (const [g, w, h] of [['botti', 844, 390], ['assalto', 844, 390], ['cingoli', 1280, 640]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage(); p.setDefaultTimeout(40000);
  p.on('pageerror', (e) => ok(false, `${g} pageerror ${e.message}`));
  await p.addInitScript(() => localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false })));
  await p.goto(`${BASE}?game=${g}`);
  await p.waitForSelector('.start-fab'); ok(true, `${g}: shown while the start button is below the fold`);
  const real = p.locator('.btn.primary.big:not([disabled])').first();
  await real.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  ok(await p.waitForSelector('.start-fab', { state: 'detached' }).then(() => true, () => false), `${g}: gone when the real button is on screen`);
  await p.evaluate(() => { document.querySelector('.full-screen').scrollTop = 0; });
  await p.click('.start-fab');
  ok(await p.waitForSelector('.dz-root', { state: 'attached' }).then(() => true, () => false), `${g}: starts the game`);
  ok(await p.waitForSelector('.start-fab', { state: 'detached' }).then(() => true, () => false), `${g}: not there in the match`);
  await p.context().close();
}
await b.close(); console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
