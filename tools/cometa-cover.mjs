// Cometa — renders the Baso Hub cover (public/covers/cometa.webp, 1600x900) from the game itself: the hero
// Rondine banks in towards the Fregata Grifone with two wingmen, Corsari fighters come head-on, cannons
// blazing, one of them blowing up. The scene is staged on top of a real sortie (mission 6) and shot from a low
// chase camera, then frozen.
// Needs a running preview:  npx vite preview --port 4693 --strictPort   then   node tools/cometa-cover.mjs [baseUrl]
// Tweak with CC_SEED, CC_FOV, CC_BANK.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4693/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'public/covers/cometa.webp';
const W = 1600, H = 900;
const E = { seed: +(process.env.CC_SEED || 506), fov: +(process.env.CC_FOV || 56), bank: +(process.env.CC_BANK || 0.42) };
mkdirSync('public/covers', { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(300000);
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.addInitScript(() => {
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'high', gfx: 'high', sound: false, music: false }));
  localStorage.setItem('baso_cometa_v1', JSON.stringify({ stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 }, paint: 'cometa' }));
});
await page.goto(BASE + '?game=cometa');
await page.waitForSelector('.cm-menu');
await page.addStyleTag({ content: '.toast, .toasts, .save-pill, .cm-hud, .cm-touch { display: none !important; }' });
await page.evaluate((E) => window.__cometaPlay({ mode: 'campagna', mission: 6, seed: E.seed, seats: ['cpu'], preserve: true }), E);
await page.waitForFunction(() => window.__cometa?.game?.view, null, { timeout: 120000 });
const info = await page.evaluate((E) => {
  const h = window.__cometa, g = h.game, S = g.sim, v = g.view;
  h.hold = true;
  for (let i = 0; i < 8 * 60; i++) { for (const s of S.S) if (s.alive && s.team === 0) s.hp = s.maxHp; h.step(1 / 60); }
  // the stage: everyone flies along +z towards the frigate, the pirates come the other way
  const c = S.C.find((q) => q.on && q.kind === 'fregata');
  Object.assign(c, { x: 40, y: -30, z: 330, h: 2.2, shieldsUp: false }); S.capPose(c);
  const put = (s, x, y, z, fx, fy, fz, yr = 0) => { const l = Math.hypot(fx, fy, fz); Object.assign(s, { alive: true, x, y, z, fx: fx / l, fy: fy / l, fz: fz / l, ux: 0, uy: 1, uz: 0, yr, pr: 0, rollT: 0, hitT: 0, iT: 0, vx: (fx / l) * 70, vy: (fy / l) * 70, vz: (fz / l) * 70, spd: 70, boosting: false }); };
  const friends = S.S.filter((s) => s.team === 0), foes = S.S.filter((s) => s.team === 1);
  for (const s of S.S) s.alive = false;
  put(friends[0], 0, 0, 0, 0.05, 0.04, 1, E.bank);
  if (friends[1]) put(friends[1], -26, 9, 34, 0.08, 0.02, 1, 0.3);
  if (friends[2]) put(friends[2], 30, -6, 52, -0.06, 0.03, 1, -0.5);
  const fp = [[16, 14, 120, -0.3], [-30, 20, 150, 0.4], [44, 2, 175, -0.6], [-6, -14, 205, 0.2], [22, 30, 240, 0.5]];
  fp.forEach((p, k) => { const s = foes[k]; if (s) put(s, p[0], p[1], p[2], -p[0] * 0.004 + 0.02, -0.03, -1, p[3]); });
  // keep the rocks out of the lens
  for (const a of S.A) { const dz = a.z, dx = a.x, dy = a.y; if (dz > -40 && dz < 300 && Math.hypot(dx, dy) < 60 + a.r) { a.x += Math.sign(dx || 1) * 120; } }
  S.B.n = 0; for (const m of S.M) m.on = false;
  // a few frames of fire (pinned in place) to fill the air with bolts
  const keep = S.S.map((s) => s.alive && { x: s.x, y: s.y, z: s.z, fx: s.fx, fy: s.fy, fz: s.fz, yr: s.yr });
  const onEv = g.onEvent; g.onEvent = (e) => { if (e.k === 'shot') v.onEvent(e); };
  g.input.virt[0] = { fire: true, sx: 0, sy: 0 };
  for (let i = 0; i < 24; i++) {
    S.S.forEach((s, j) => { const k = keep[j]; if (!k) return; Object.assign(s, k); s.alive = true; s.hp = s.maxHp; s.heat = 0; s.overT = 0; if (s.team === 1 || j > 0) s.fireT = Math.min(s.fireT || 0, 0); });
    h.step(1 / 60);
  }
  g.onEvent = onEv;
  S.S.forEach((s, j) => { const k = keep[j]; if (k) Object.assign(s, k); });
  v.parts.life.fill(0); v.parts.pos.fill(1e6); v.rings.length = 0; v.flashes.length = 0; v.debris.length = 0; v.bubbles.length = 0;
  // an explosion between the hero and the frigate, a shield flash on the leading pirate
  const vic = foes[2];
  v.onEvent({ k: 'kill', x: vic.x - 6, y: vic.y + 4, z: vic.z - 10, kind: 'caccia', i: vic.i, vx: 0, vy: 0, vz: -40 });
  vic.alive = false; c.shieldsUp = false;
  v.boom(foes[1].x + 14, foes[1].y - 6, foes[1].z + 30, 4, '#ffb347');
  for (let i = 0; i < 9; i++) v.update(1 / 60);
  v.bubbles.push({ i: foes[0].i, t: 0.2, max: 0.3, c: '#ff9a7a' });
  document.querySelector('.cm-hud')?.style.setProperty('display', 'none');
  document.querySelector('.cm-touch')?.style.setProperty('display', 'none');
  const P0 = friends[0];
  v.camOverride = (cam) => { cam.fov = E.fov; cam.position.set(P0.x - 7.5, P0.y + 3.2, P0.z - 15); cam.up.set(0.08, 1, 0).normalize(); cam.lookAt(P0.x + 6, P0.y + 2, P0.z + 90); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
  v.update(0); h.render(); h.render();
  return { t: S.t.toFixed(1), bolts: S.B.n, alive: S.S.filter((s) => s.alive).length };
}, E);
console.log('cover frame', JSON.stringify(info));
await page.waitForTimeout(600);
const buf = await page.screenshot({ type: 'png' });
const out = await page.evaluate(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/webp', 0.86).split(',')[1];
}, buf.toString('base64'));
writeFileSync(OUT, Buffer.from(out, 'base64'));
console.log('cover cometa', OUT, Math.round(out.length * 0.75 / 1024), 'KB');
await browser.close();
