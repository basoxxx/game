// Biliardo Baso — renders the Baso Hub cover (public/covers/biliardo.webp, 1600x900) from the game itself: a
// Palla 8 table after the break, the cue lined up on a cut into the corner pocket with the aim guide and the
// ghost ball showing, shot from a low camera just behind the cue ball.
// Needs a running preview:  npx vite preview --port 4693 --strictPort   then   node tools/biliardo-cover.mjs [baseUrl]
// Tweak with BC_H (camera height), BC_BACK (distance behind the cue ball), BC_FOV, BC_SIDE (sideways offset).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4693/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'public/covers/biliardo.webp';
const W = 1600, H = 900;
const E = { h: +(process.env.BC_H || 0.78), back: +(process.env.BC_BACK || 0.8), fov: +(process.env.BC_FOV || 44), side: +(process.env.BC_SIDE || -0.12), look: +(process.env.BC_LOOK || 0.62) };
mkdirSync('public/covers', { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(300000);
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.addInitScript(() => {
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'high', gfx: 'high', sound: false, music: false }));
});
await page.goto(BASE + '?game=biliardo');
await page.waitForSelector('.bl-menu');
await page.evaluate(() => window.__biliardoPlay({ mode: 'p8', players: [{ name: 'Tu' }, { name: 'Amico' }], seed: 7, preserve: true }));
await page.waitForFunction(() => window.__biliardo?.game?.view && window.__biliardo.game.phase !== 'intro', null, { timeout: 120000 }).catch(() => {});
const info = await page.evaluate((E) => {
  const h = window.__biliardo, g = h.game, m = g.match, T = g.T, R = T.R;
  h.hold = true;
  for (let i = 0; i < 240 && g.phase === 'intro'; i++) h.step(1 / 60);
  // stage a table after the break (x along the length, z across; the rack end is +x)
  const spots = {
    0: [0.12, 0.1], 11: [0.86, 0.36],
    1: [0.55, -0.32], 2: [1.02, -0.18], 3: [0.3, -0.5], 4: [-0.55, 0.42], 5: [0.98, 0.02], 6: [-0.2, -0.22], 7: [0.7, -0.06],
    8: [0.78, 0.17], 9: [-0.86, -0.38], 10: [0.38, 0.47], 12: [1.12, 0.24], 13: [-0.4, 0.05], 14: [0.62, -0.5], 15: [1.06, -0.4],
  };
  for (const b of m.balls) { const s = spots[b.id]; if (s) { b.x = s[0]; b.z = s[1]; b.on = true; } }
  g.view.setBalls(m.balls);
  // aim the cue ball at the 11 to cut it into the near corner of the far rail
  const O = spots[11], P = [T.L / 2, T.W / 2], ux = P[0] - O[0], uz = P[1] - O[1], ul = Math.hypot(ux, uz);
  const G = [O[0] - ux / ul * 2 * R, O[1] - uz / ul * 2 * R], C = spots[0];
  m.hand = null; g.placeAt = null; g.phase = 'aim';
  g.aimA = Math.atan2(G[1] - C[1], G[0] - C[0]); g.power = 0.62; g.spin = { a: 0, b: 0.25 };
  g.updateAim(); g.drawPower?.();
  for (let i = 0; i < 10; i++) g.view.update(1 / 60);
  for (const s of ['.bl-hud', '.bl-msg', '.bl-over']) document.querySelector(s)?.style.setProperty('display', 'none');
  const dx = Math.cos(g.aimA), dz = Math.sin(g.aimA);
  g.camOverride = (cam) => {
    cam.fov = E.fov; cam.up.set(0, 1, 0);
    cam.position.set(C[0] - dx * E.back - dz * E.side, E.h, C[1] - dz * E.back + dx * E.side);
    cam.lookAt(C[0] + dx * E.look, -0.05, C[1] + dz * E.look); cam.updateProjectionMatrix();
  };
  h.render(); h.render();
  return { phase: g.phase, aim: g.aimA.toFixed(3) };
}, E);
console.log('cover frame', JSON.stringify(info));
await page.waitForTimeout(800);
const buf = await page.screenshot({ type: 'png' });
const out = await page.evaluate(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/webp', 0.86).split(',')[1];
}, buf.toString('base64'));
writeFileSync(OUT, Buffer.from(out, 'base64'));
console.log('cover biliardo', OUT, Math.round(out.length * 0.75 / 1024), 'KB');
await browser.close();
