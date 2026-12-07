// Assalto Baso — quick look: opens a mode, plays a few seconds (optionally on autopilot) and saves a screenshot
// per graphics tier with the render pipeline's numbers (internal scale, passes, frame time). For the eye.
//   node tools/assalto-shot.mjs [baseUrl] [outDir]     MODE=squadre MAP=porto TIERS=high,med,low SECS=4 AUTO=1
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4791/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-shots';
mkdirSync(OUT, { recursive: true });
const MODE = process.env.MODE || 'squadre', MAP = process.env.MAP || 'porto', SECS = +(process.env.SECS || 4), AUTO = process.env.AUTO !== '0';
const VP = (process.env.VP || '1280x720').split('x').map(Number);
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
for (const tier of (process.env.TIERS || 'high,med,low').split(',')) {
  const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 300)); });
  await page.addInitScript(([t, mode, map]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: t, gfx: t === 'low' ? 'low' : 'high', sound: false, music: false }));
    localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode, map, bots: 7, diff: 'veterano', rangeW: 'grifone', zmap: 'lunapark', opt: { sr: 'bilanciato' } }));
  }, [tier, MODE, MAP]);
  await page.goto(BASE + '?game=assalto');
  await page.waitForSelector('[data-a=as-play]', { timeout: 30000 });
  await page.click('[data-a=as-play]');
  await page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim, null, { timeout: 90000 });
  await page.evaluate(() => { window.__assalto.hold = true; });
  if (AUTO) await page.evaluate(() => window.__assalto.game.autopilot(true));
  if (process.env.DIS) await page.evaluate((d) => { for (const k of d.split(',')) window.__assalto.game.view.pipe.disable(k); }, process.env.DIS);
  await page.evaluate((s) => { const h = window.__assalto; for (let i = 0; i < s * 30; i++) h.step(1 / 30); }, SECS);
  // a few rendered frames for the temporal passes, timed
  const info = await page.evaluate(() => {
    const h = window.__assalto, t0 = performance.now();
    for (let i = 0; i < 12; i++) { h.step(1 / 60); h.render(); }
    return { ms: ((performance.now() - t0) / 12).toFixed(1), pipe: h.game.view.pipe.info?.() };
  });
  console.log(tier, JSON.stringify(info));
  await page.screenshot({ path: `${OUT}/shot-${MODE}-${MAP}-${tier}.png` });
  await ctx.close();
}
await browser.close();
