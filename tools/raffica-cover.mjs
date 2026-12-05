// Raffica — renders the Baso Hub cover (public/covers/raffica.webp, 1600x900) from the game itself: three
// autopilot bots in different shells hold the Magazzino against a crowd of Guasti, the frame is frozen in
// mid-fight (bullets, an explosion, sparks) and shot from a lower, closer camera than the gameplay one.
// Needs a running preview:  npx vite preview --port 4691 --strictPort   then   node tools/raffica-cover.mjs [baseUrl]
// Tweak with RC_ARENA, RC_T (seconds of fighting), RC_SEED, RC_H (camera height), RC_BACK, RC_FOV.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4691/').replace(/\/?$/, '/');
const W = 1600, H = 900;
const E = { arena: process.env.RC_ARENA || 'serra', t: +(process.env.RC_T || 14), seed: +(process.env.RC_SEED || 31), h: +(process.env.RC_H || 8.2), back: +(process.env.RC_BACK || 7.6), fov: +(process.env.RC_FOV || 50) };
mkdirSync('public/covers', { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(300000);
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.addInitScript(() => {
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'high', gfx: 'high', sound: false, music: false }));
  localStorage.setItem('baso_raffica_v1', JSON.stringify({ owned: { shell: ['arancio', 'menta', 'cobalto', 'fragola'], trail: ['fiamme'], shot: [] }, trail: 'fiamme', coop: { n: 3, shells: ['arancio', 'cobalto', 'menta'] } }));
});
await page.goto(BASE + '?game=raffica');
await page.waitForSelector('.rf-menu');
await page.evaluate((E) => window.__rafficaPlay({ mode: 'sopravvivenza', arena: E.arena, seed: E.seed, seats: ['cpu', 'cpu', 'cpu'], preserve: true }), E);
await page.waitForFunction(() => window.__raffica?.game?.view, null, { timeout: 120000 });
const info = await page.evaluate((E) => {
  const h = window.__raffica, g = h.game, S = g.sim, v = g.view;
  h.hold = true;
  // give the bots something to show: upgraded weapons and a busy field
  S.players[0].weapons[0] = { id: 'chiodi', lv: 3 }; S.players[1].weapons[0] = { id: 'spargi', lv: 2 }; S.players[2].weapons[0] = { id: 'arco', lv: 2 };
  S.players.forEach((p) => S.recalc(p));
  for (let i = 0; i < E.t * 60; i++) { for (const p of S.players) p.hp = Math.max(p.hp, p.maxHp * 0.7); if (S.state === 'choose') for (const p of S.players) p.input.pick = 0; h.step(1 / 60); }
  // stage the shot: the three bots in a wedge, a crowd of Guasti closing in from the far side
  for (const e of S.E) if (e.alive) S.killEnemy(e, -1, true);
  S.spawnQ.length = 0; S.eb.n = 0; S.pb.n = 0; S.pu.n = 0;
  const F = [[0.2, 4.0], [-3.1, 5.6], [3.2, 5.3]];
  S.players.forEach((p, i) => { p.x = F[i][0]; p.y = F[i][1]; p.vx = p.vy = 0; });
  const types = ['rotella', 'rotella', 'sputa', 'ariete', 'scudato', 'rotella', 'botto', 'saldatore', 'rotella', 'cecchino'];
  for (let k = 0; k < 22; k++) { const a = -Math.PI / 2 + (k / 21 - 0.5) * 2.5, r = 6.5 + (k % 3) * 1.9; const x = Math.cos(a) * r * 1.15, y = 4.5 + Math.sin(a) * r; if (S.solidAt(x, y, 0.8)) continue; const e = S.spawnEnemy(types[k % types.length], x, y, k === 7, k === 7 ? 'corazzato' : null, 0); if (e) e.spawnT = 0; }
  // fight for half a second with the bots pinned in place and the view's own effects muted
  const onEv = g.onEvent; g.onEvent = (e) => { if (e.k === 'shot' || e.k === 'arc') v.onEvent(e); };
  for (let i = 0; i < 30; i++) { S.players.forEach((p, j) => { p.x = F[j][0]; p.y = F[j][1]; p.vx = p.vy = 0; p.hp = p.maxHp; }); h.step(1 / 60); }
  g.onEvent = onEv;
  v.rings.length = 0; v.parts.life.fill(0); v.parts.pos.fill(-999);
  // freeze: no more simulation, only the view and a few staged effects
  const cx = S.players.reduce((a, p) => a + p.x, 0) / S.players.length, cy = S.players.reduce((a, p) => a + p.y, 0) / S.players.length;
  v.onEvent({ k: 'boom', x: cx + 5.5, y: cy - 6.5, r: 1.8, kind: 0 });
  v.onEvent({ k: 'kill', x: cx - 4.5, y: cy - 5, t: 0, elite: 0, r: 0.6, by: 0 });
  for (let i = 0; i < 5; i++) v.update(1 / 60);
  document.querySelector('.rf-hud')?.style.setProperty('display', 'none');
  document.querySelector('.rf-touch')?.style.setProperty('display', 'none');
  v.camOverride = (cam) => { cam.fov = E.fov; cam.position.set(cx + 0.8, E.h, cy + E.back); cam.lookAt(cx + 0.2, 0, cy - 2.6); cam.updateProjectionMatrix(); };
  v.update(0); h.render(); h.render();
  return { t: S.t.toFixed(1), wave: S.wave, enemies: S.ne, kills: S.kills, pb: S.pb.n };
}, E);
console.log('cover frame', JSON.stringify(info));
await page.waitForTimeout(800);
const buf = await page.screenshot({ type: 'png' });
const out = await page.evaluate(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/webp', 0.86).split(',')[1];
}, buf.toString('base64'));
writeFileSync('public/covers/raffica.webp', Buffer.from(out, 'base64'));
console.log('cover raffica', Math.round(out.length * 0.75 / 1024), 'KB');
await browser.close();
