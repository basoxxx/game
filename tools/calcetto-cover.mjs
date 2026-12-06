// Renders the Baso Hub cover for Calcetto Baso from the game itself: node tools/calcetto-cover.mjs [baseUrl]
// Needs a running preview (npx vite preview --port 4690). Writes public/covers/calcetto.webp (1600x900).
// Four staged moments (a match in play, a goal celebration, a penalty, Dischetto) rendered at 800x450, tiled
// 2x2 with white pitch-line seams and the logo plate in the middle.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4690/').replace(/\/?$/, '/');
mkdirSync('public/covers', { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.addInitScript(() => {
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'high', gfx: 'high', sound: false, music: false }));
});
const STAGE = {
  play: (h) => { h.step(60 * 14); h.step(20); },
  goal: (h) => { const s = h.sim; for (let i = 0; i < 60 * 20 && s.phase !== 'goal'; i++) { if (s.phase === 'play' && i % 30 === 0) { const b = s.ball; b.x = s.cfg.W / 2 - 0.3; b.y = 0; b.vx = 30; b.vy = 0; b.owner = -1; for (const p of s.players) if (p.team === 1) { p.x = 0; p.y = p.id % 2 ? 8 : -8; } } h.step(1); } h.step(70); },
  rigori: (h) => { h.step(60 * 3); },
  hockey: (h) => { h.step(60 * 9); },
};
const shots = {};
const go = { play: 'amichevole', goal: 'amichevole', rigori: 'rigori', hockey: 'dischetto' };
for (const g of ['play', 'goal', 'rigori', 'hockey']) {
  await page.goto(BASE + '?game=calcetto');
  await page.waitForSelector('.cc-hero');
  await page.evaluate((p) => window.__apex.App.go('calcetto', { page: p }), go[g]);
  await page.waitForSelector('[data-a=cc-go], [data-a=cc-daily-go]');
  await page.evaluate(() => (document.querySelector('[data-a=cc-daily-go]') || document.querySelector('[data-a=cc-go]')).click());
  await page.waitForFunction(() => window.__calcetto?.sim && window.__calcetto.game?.view, null, { timeout: 60000 });
  await page.evaluate((src) => { const h = window.__calcetto; h.hold = true; document.querySelector('.cc-hud').style.display = 'none'; document.querySelectorAll('.cc-hint,.cc-say,.cc-sub').forEach((e) => { e.style.display = 'none'; }); new Function('h', `(${src})(h)`)(h); h.render(); }, STAGE[g].toString());
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__calcetto.render());
  await page.waitForTimeout(300);
  shots[g] = (await page.screenshot({ type: 'png', timeout: 120000 })).toString('base64');
  console.log('shot', g);
}
await page.setViewportSize({ width: 1600, height: 900 });
await page.goto(BASE + '?game=calcetto');
await page.waitForSelector('.cc-hero');
const out = await page.evaluate(async (S) => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const g = c.getContext('2d');
  const font = getComputedStyle(document.documentElement).getPropertyValue('--display').trim() || 'sans-serif';
  const load = async (b) => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode(); return i; };
  const pos = { play: [0, 0], goal: [800, 0], rigori: [0, 450], hockey: [800, 450] };
  for (const k in pos) g.drawImage(await load(S[k]), pos[k][0], pos[k][1], 800, 450);
  g.save(); g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(797, 0, 6, 900); g.fillRect(0, 447, 1600, 6); g.restore();
  g.save(); g.translate(800, 450); g.rotate(-0.05);
  g.fillStyle = 'rgba(8,24,14,.9)'; g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.shadowColor = '#000'; g.shadowBlur = 30;
  g.beginPath(); g.roundRect(-340, -100, 680, 200, 18); g.fill(); g.stroke(); g.shadowBlur = 0;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `italic 800 112px ${font}`; g.fillStyle = '#ffffff'; g.fillText('CALCETTO', 0, -22);
  g.font = `italic 800 64px ${font}`; g.fillStyle = '#2fd36b'; g.fillText('B A S O', 0, 62);
  g.restore();
  return c.toDataURL('image/webp', 0.86).split(',')[1];
}, shots);
writeFileSync('public/covers/calcetto.webp', Buffer.from(out, 'base64'));
console.log('cover calcetto', Math.round(out.length * 0.75 / 1024), 'KB');
await browser.close();
