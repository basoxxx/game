// Renders the Baso Hub cover for Cingoli from the game itself: node tools/cingoli-cover.mjs [baseUrl]
// Needs a running preview (npx vite preview --port 4671). Writes public/covers/cingoli.webp (1600x900).
// A four-tank Battaglia a few seconds in: shells, crates, debris, HUD hidden.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4671/').replace(/\/?$/, '/');
const W = 1600, H = 900;
mkdirSync('public/covers', { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.addInitScript(() => {
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'high', gfx: 'high', sound: false, music: false }));
  localStorage.setItem('baso_cingoli_v1', JSON.stringify({ mode: 'battaglia', arena: 1, n: 4, target: 3, seats: ['mouse', 'cpu', 'cpu', 'cpu'] }));
});
await page.goto(BASE + '?game=cingoli');
await page.click('[data-a=cg-play]');
await page.waitForFunction(() => window.__cingoli?.game?.scene && window.__cingoli.sim, null, { timeout: 90000 });
await page.evaluate(() => {
  const h = window.__cingoli; h.hold = true;
  document.querySelector('.cg-hud').style.display = 'none';
  h.sim.tanks.forEach((t, i) => h.sim.autopilot(i));
  for (let i = 0; i < 30 * 9; i++) h.step(1 / 30);
  h.render();
});
await page.waitForTimeout(800);
await page.evaluate(() => window.__cingoli.render());
const buf = await page.screenshot({ type: 'png', timeout: 240000 });
const out = await page.evaluate(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/webp', 0.86).split(',')[1];
}, buf.toString('base64'));
writeFileSync('public/covers/cingoli.webp', Buffer.from(out, 'base64'));
console.log('cover cingoli', Math.round(out.length * 0.75 / 1024), 'KB');
await browser.close();
