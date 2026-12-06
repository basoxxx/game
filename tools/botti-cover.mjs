// Renders the Baso Hub cover for Botti from the game itself: node tools/botti-cover.mjs [baseUrl]
// Needs a running preview (npx vite preview --port 4697). Writes public/covers/botti.webp (1600x900).
// A four-Botti battle a few seconds in, caught while blasts are on the board, HUD hidden.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4697/').replace(/\/?$/, '/');
const W = 1600, H = 900;
mkdirSync('public/covers', { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.addInitScript(() => {
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'high', gfx: 'high', sound: false, music: false }));
  localStorage.setItem('baso_botti_v1', JSON.stringify({ mode: 'battaglia', arena: 'classica', n: 4, target: 3, diff: 'difficile', seats: ['kb1', 'cpu', 'cpu', 'cpu'] }));
});
await page.goto(BASE + '?game=botti');
await page.click('[data-a=bt-play]');
await page.waitForFunction(() => window.__botti?.game?.raf && window.__botti.sim, null, { timeout: 90000 });
const fires = await page.evaluate(() => {
  const h = window.__botti; h.hold = true;
  document.querySelector('.bt-hud').style.display = 'none';
  h.sim.players.forEach((p, i) => h.sim.autopilot(i));
  for (let i = 0; i < 30 * 20; i++) h.step(1 / 30);
  // wait for a big moment: many burning cells with every Botto still standing
  const n = () => { let k = 0; for (const f of h.sim.fire) if (f > 0.25) k++; return k; };
  for (let i = 0; i < 30 * 25 && !(n() >= 16 && h.sim.players.filter((p) => p.alive).length >= 3); i++) h.step(1 / 30);
  // a little closer than the game camera
  const g = h.game; g.base.lerp(g.center, 0.18); g.shake = 0;
  h.render();
  return n();
});
await page.waitForTimeout(500);
await page.evaluate(() => { window.__botti.game.shake = 0; window.__botti.render(); });
const buf = await page.screenshot({ type: 'png', timeout: 240000 });
const out = await page.evaluate(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/webp', 0.86).split(',')[1];
}, buf.toString('base64'));
writeFileSync('public/covers/botti.webp', Buffer.from(out, 'base64'));
console.log('cover botti', Math.round(out.length * 0.75 / 1024), 'KB', 'burning cells', fires);
await browser.close();
