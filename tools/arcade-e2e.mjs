// Arcade Baso browser test: hub tile, collection menu, shop, every game at desktop / tablet / phone
// portrait / phone landscape, inputs (keys, mouse, touch drag / swipe), pause, results, two players and
// the daily challenge. Headless WebGL is slow, so the loop is held and the test drives
// window.__arcade.step(dt) deterministically, rendering only for screenshots.
//   npx vite build && npx vite preview --port 4682 --strictPort
//   node tools/arcade-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4682/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'arcade-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|GL_CLOSE_PATH/i;
const issues = [];
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high' },
  { name: 'tablet', vp: [1024, 768], tier: 'med', touch: true },
  { name: 'phone-portrait', vp: [390, 844], tier: 'low', touch: true, mobile: true },
  { name: 'phone-landscape', vp: [844, 390], tier: 'med', touch: true, mobile: true },
];
const GAMES = (process.env.GAMES || 'astro,rimbalzo,corri,labirinto,disco,vola,torre').split(',');
const only = process.env.ONLY;
for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => issues.push(`${C.name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${C.name} console: ${m.text()}`); });
  await page.addInitScript(([c]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem('baso_arcade_v1')) localStorage.setItem('baso_arcade_v1', JSON.stringify({ coins: 1000, unlock: { astro: 2, rimbalzo: 12, labirinto: 3 } }));
  }, [C]);
  await page.goto(BASE + '?game=arcade');
  await page.waitForSelector('.ar-menu [data-a=ar-open]', { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${C.name}-home.png`, fullPage: true });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (ov > 2) issues.push(`${C.name} menu overflows horizontally by ${ov}px`);
  if (C.name === 'desktop') {
    // shop: buy a colour with the seeded coins
    await page.click('[data-a=ar-buy][data-k=skin][data-id=menta]');
    await page.waitForSelector('.modal-wrap', { timeout: 5000 }).catch(() => issues.push(`${C.name}: no purchase dialog`));
    await page.evaluate(() => document.querySelector('.modal-wrap .btn.primary, .modal-wrap [data-a="modal-yes"], .modal-wrap button.primary')?.click());
    await page.waitForTimeout(200);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('baso_arcade_v1')));
    if (!st.owned.skin.includes('menta') || st.skin !== 'menta' || st.coins !== 850) issues.push(`${C.name}: purchase failed (${JSON.stringify(st.owned)}, ${st.coins})`);
    await page.click('[data-a=ar-tab][data-id=trail]'); await page.click('[data-a=ar-buy][data-k=trail][data-id=stelle]');
    await page.evaluate(() => document.querySelector('.modal-wrap .btn.primary, .modal-wrap button.primary')?.click());
    await page.waitForTimeout(150);
  }
  for (const g of GAMES) {
    const two = (C.name === 'tablet' && (g === 'astro' || g === 'vola')) || (C.name === 'desktop' && g === 'torre') || (C.name === 'phone-landscape' && (g === 'rimbalzo' || g === 'disco'));
    await page.evaluate(() => window.__apex.App.go('arcade', { page: 'home' }));
    await page.waitForSelector(`[data-a=ar-open][data-id=${g}]`);
    await page.click(`[data-a=ar-open][data-id=${g}]`);
    await page.waitForSelector('.ar-go [data-a=ar-play]');
    if (two) await page.click('[data-a=ar-players][data-v="2"]');
    if (g === 'labirinto' && C.name === 'phone-portrait') await page.click('[data-a=ar-touch][data-v=dpad]');
    if (g === 'rimbalzo' && C.name === 'tablet') await page.click('[data-a=ar-opt][data-k=endless][data-v="1"]');
    await page.waitForTimeout(150);
    const ov2 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (ov2 > 2) issues.push(`${C.name} ${g} setup overflows by ${ov2}px`);
    if (C.name !== 'desktop' || g === 'astro') await page.screenshot({ path: `${OUT}/${C.name}-${g}-setup.png`, fullPage: true });
    await page.click('[data-a=ar-play]');
    await page.waitForFunction(() => window.__arcade?.view && window.__arcade.sim, null, { timeout: 60000 });
    const info = await page.evaluate((game) => {
      const h = window.__arcade; h.hold = true;
      const auto = () => { const s = h.sim; if (game === 'astro') s.ships.forEach((q) => { q.auto = true; }); else s.auto = true; if (game === 'labirinto' || game === 'astro') s.o.god = true; };
      auto();
      const t0 = performance.now();
      for (let i = 0; i < 60 * 14; i++) h.step(1 / 60);
      const ms = performance.now() - t0;
      h.render();
      const s = h.sim;
      return { ms: Math.round(ms), score: s.score, over: s.over, n: game === 'astro' ? s.enemies.length + s.ebullets.length : game === 'rimbalzo' ? s.left : game === 'corri' || game === 'vola' ? Math.round(s.dist) : game === 'disco' ? s.goals.join('-') : game === 'torre' ? s.height : s.dotsLeft };
    }, g);
    console.log(C.name, g, JSON.stringify(info));
    if (!(info.score > 0)) issues.push(`${C.name} ${g}: no score after 14 s (${JSON.stringify(info)})`);
    // inputs
    const inp = await page.evaluate(async (a) => {
      const h = window.__arcade, s = h.sim, cv = h.cv, R = cv.getBoundingClientRect(), out = {};
      const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
      const touch = (type, x, y) => (type === 'pointerup' ? window : cv).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 9, clientX: x, clientY: y, bubbles: true }));
      if (a.game === 'astro') { const q = s.ships[0]; q.auto = false; key('KeyD', true); h.step(1 / 60); out.ax = q.input.ax; key('KeyD', false); q.x = 45; q.alive = true; const x0 = q.x; if (a.touch) { touch('pointerdown', R.width / 2, R.height * 0.7); touch('pointermove', R.width / 2 + 60, R.height * 0.7); h.step(1 / 60); touch('pointerup', R.width / 2 + 60, R.height * 0.7); out.drag = q.x - x0; } q.auto = true; }
      if (a.game === 'rimbalzo') { s.auto = false; s.input.px = null; const x0 = s.paddle.x, k = x0 > 52 ? 'ArrowLeft' : 'ArrowRight'; key(k, true); for (let i = 0; i < 10; i++) h.step(1 / 60); key(k, false); out.left = (s.paddle.x - x0) * (k === 'ArrowLeft' ? 1 : -1); if (a.touch) { touch('pointerdown', R.width * 0.8, R.height * 0.8); h.step(1 / 60); h.step(1 / 60); out.px = s.input.px; touch('pointerup', R.width * 0.8, R.height * 0.8); } s.auto = true; }
      if (a.game === 'corri') { s.auto = false; s.o.god = true; s.obst = s.obst.filter((o) => o.z0 > s.dist + 40); Object.assign(s.p, { lane: 0, x: 0, fromLane: 0, laneT: 1, stumble: 0 }); const l0 = s.p.lane; key('ArrowLeft', true); h.step(1 / 60); key('ArrowLeft', false); out.lane = s.p.lane - l0; for (let i = 0; i < 20; i++) h.step(1 / 60); if (a.touch) { const l1 = s.p.lane; touch('pointerdown', R.width / 2, R.height / 2); touch('pointermove', R.width / 2 + 80, R.height / 2); h.step(1 / 60); touch('pointerup', R.width / 2 + 80, R.height / 2); out.swipe = s.p.lane - l1; } s.o.god = false; s.auto = true; }
      if (a.game === 'labirinto') { s.auto = false; key('ArrowUp', true); h.step(1 / 60); key('ArrowUp', false); out.want = s.input.want?.join(','); if (a.touch) { touch('pointerdown', R.width / 2, R.height / 2); touch('pointermove', R.width / 2 - 80, R.height / 2); h.step(1 / 60); touch('pointerup', R.width / 2 - 80, R.height / 2); out.swipe = s.input.want?.join(','); } s.auto = true; }
      if (a.game === 'disco') {
        s.auto = false; const two = s.o.players === 2, port = R.height > R.width, P0 = s.pad[0]; P0.x = 30; P0.y = s.W / 2; const x0 = P0.x, y0 = P0.y; // (the pilot may have left it against a wall)
        key('KeyW', true); for (let i = 0; i < 10; i++) h.step(1 / 60); key('KeyW', false); out.key = Math.hypot(P0.x - x0, P0.y - y0);
        out.upAxis = port ? P0.x - x0 : P0.y - y0; // screen "up": +y on the table, or towards the middle when the table is turned
        const ptr = (type, id, x, y) => (type === 'pointerup' ? window : cv).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, bubbles: true }));
        if (a.touch) {
          const at = (fx, fy) => [R.left + R.width * fx, R.top + R.height * fy];
          // landscape: halves are left / right; portrait: bottom / top
          const [lx, ly] = port ? at(0.5, 0.78) : at(0.22, 0.5), [rx, ry] = port ? at(0.5, 0.22) : at(0.78, 0.5);
          ptr('pointerdown', 21, lx, ly); if (two) ptr('pointerdown', 22, rx, ry);
          for (let i = 0; i < 40; i++) h.step(1 / 60);
          out.t0 = s.input[0].tx != null && s.input[0].tx < s.L / 2; out.t1 = !two || (s.input[1].tx != null && s.input[1].tx > s.L / 2);
          out.reach = Math.hypot(s.pad[0].x - s.input[0].tx, s.pad[0].y - s.input[0].ty);
          ptr('pointerup', 21, lx, ly); if (two) ptr('pointerup', 22, rx, ry); h.step(1 / 60);
        }
        s.auto = true; s.input.forEach((q) => { q.tx = q.ty = null; });
      }
      if (a.game === 'torre') {
        s.auto = false; const n0 = s.blocks.length; s.slab.x = s.top.x; key('Space', true); key('Space', false); h.step(1 / 60); out.key = s.blocks.length - n0; // the key drops the slab on the tower
        if (a.touch) { s.slab.x = s.top.x; const n1 = s.blocks.length; touch('pointerdown', R.width / 2, R.height / 2); h.step(1 / 60); touch('pointerup', R.width / 2, R.height / 2); h.step(1 / 60); out.tap = s.over ? -1 : s.blocks.length - n1; } // (lifting the finger is not a second drop)
        s.auto = true;
      }
      if (a.game === 'vola') {
        s.auto = false; s.o.god = true; s.pending = false; s.hero.y = s.H * 0.6; s.hero.vy = 0; /* (free fall: from low down it would bounce on the floor) */ for (let i = 0; i < 25; i++) h.step(1 / 60); const v0 = s.hero.vy; key('Space', true); key('Space', false); h.step(1 / 60); out.key = s.hero.vy - v0;
        if (a.touch) { s.hero.y = s.H * 0.6; s.hero.vy = 0; for (let i = 0; i < 25; i++) h.step(1 / 60); const v1 = s.hero.vy; let flaps = 0; const f0 = s.flap; s.flap = () => { flaps++; f0.call(s); }; touch('pointerdown', R.width / 2, R.height / 2); h.step(1 / 60); touch('pointerup', R.width / 2, R.height / 2); out.tap = s.hero.vy - v1; h.step(1 / 60); delete s.flap; out.flaps = flaps; }
        s.auto = true; // (god stays on until the pause check: this hand-flown stretch may end inside a gate)
      }
      return out;
    }, { game: g, touch: !!C.touch });
    if (g === 'astro' && (!(inp.ax > 0.5) || (C.touch && !(inp.drag > 1)))) issues.push(`${C.name} astro input ${JSON.stringify(inp)}`);
    if (g === 'rimbalzo' && (!(inp.left < -5) || (C.touch && !(inp.px > 60)))) issues.push(`${C.name} rimbalzo input ${JSON.stringify(inp)}`);
    if (g === 'corri' && (inp.lane !== -1 || (C.touch && inp.swipe !== 1))) issues.push(`${C.name} corri input ${JSON.stringify(inp)}`);
    if (g === 'labirinto' && (inp.want !== '0,-1' || (C.touch && inp.swipe !== '-1,0'))) issues.push(`${C.name} labirinto input ${JSON.stringify(inp)}`);
    if (g === 'disco' && !(inp.key > 2 && inp.upAxis > 2 && (!C.touch || (inp.t0 && inp.t1 && inp.reach < 3)))) issues.push(`${C.name} disco input ${JSON.stringify(inp)}`);
    if (g === 'torre' && (inp.key !== 1 || (C.touch && inp.tap !== 1))) issues.push(`${C.name} torre input ${JSON.stringify(inp)}`);
    if (g === 'vola' && (!(inp.key > 40) || (C.touch && (!(inp.tap > 40) || inp.flaps !== 1)))) issues.push(`${C.name} vola input ${JSON.stringify(inp)}`);
    await page.evaluate(() => { const h = window.__arcade; for (let i = 0; i < 30; i++) h.step(1 / 60); h.render(); });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${C.name}-${g}-game.png` });
    // pause
    if (C.name === 'desktop') { await page.keyboard.press('Escape'); await page.waitForTimeout(100); } else await page.evaluate(() => window.__arcade.togglePause(true));
    await page.waitForSelector('.ar-pause', { timeout: 3000 }).catch(() => issues.push(`${C.name} ${g}: no pause`));
    if (g === 'astro') await page.screenshot({ path: `${OUT}/${C.name}-${g}-pause.png` });
    await page.evaluate(() => { window.__arcade.togglePause(false); window.__arcade.sim.o.god = false; });
    // end the game (both turns when two players alternate)
    const end = await page.evaluate(() => {
      const h = window.__arcade;
      const kill = () => { const s = h.sim; s.o.god = false; if (s.crash) s.crash({ type: 'block' }); else if (h.o.game === 'disco') s.finish(1); else s.finish(false); };
      kill(); for (let i = 0; i < 30; i++) h.step(1 / 60);
      if (h.mode2 === 'alt') { for (let i = 0; i < 60 * 4; i++) h.step(1 / 60); h.render(); for (let i = 0; i < 60 * 3; i++) h.step(1 / 60); kill(); for (let i = 0; i < 30; i++) h.step(1 / 60); }
      return { over: h.over, turns: h.results.length, mode2: h.mode2 };
    });
    if (!end.over) issues.push(`${C.name} ${g}: game did not end ${JSON.stringify(end)}`);
    if (two && (g === 'rimbalzo' || ((g === 'vola' || g === 'torre') && end.mode2 === 'alt')) && end.turns !== 2) issues.push(`${C.name} ${g}: alternate turns ${JSON.stringify(end)}`);
    await page.waitForSelector('.ar-res', { timeout: 8000 }).catch(() => issues.push(`${C.name} ${g}: no results`));
    await page.evaluate(() => window.__arcade?.render());
    await page.screenshot({ path: `${OUT}/${C.name}-${g}-results.png` });
    const modal = await page.evaluate(() => document.querySelector('.modal-wrap')?.innerText);
    if (modal) { issues.push(`${C.name}: unexpected dialog: ${modal.slice(0, 300)}`); await page.evaluate(() => window.__apex.App.closeModal()); }
    // rematch then back
    await page.evaluate(() => { window.__prevHost = window.__arcade; });
    await page.click('[data-a=ar-again]');
    await page.waitForFunction(() => window.__arcade?.sim && window.__arcade !== window.__prevHost, null, { timeout: 30000 }).catch(() => issues.push(`${C.name} ${g}: rematch failed`));
    await page.evaluate(() => { window.__arcade.hold = true; });
  }
  if (C.name === 'desktop') {
    // slow frames are split into several steps (a 5 fps frame must not run in slow motion), then capped
    const adv = await page.evaluate(() => { const h = window.__arcade; const c0 = h.clock, n = h.advance(0.2), c1 = h.clock, n2 = h.advance(2), c2 = h.clock, n3 = h.advance(1 / 60); return { n, d: c1 - c0, n2, d2: c2 - c1, n3 }; });
    if (adv.n !== 4 || Math.abs(adv.d - 0.2) > 1e-6 || adv.n2 !== 5 || Math.abs(adv.d2 - 0.25) > 1e-6 || adv.n3 !== 1) issues.push(`slow frames: ${JSON.stringify(adv)}`);
    // losing the window focus releases the keys and pauses
    const bl = await page.evaluate(() => { const h = window.__arcade; h.I.keys.add('KeyD'); window.dispatchEvent(new Event('blur')); return { keys: h.I.keys.size, paused: h.paused }; });
    await page.waitForSelector('.ar-pause', { timeout: 3000 }).catch(() => issues.push('blur: no pause dialog'));
    if (bl.keys !== 0 || !bl.paused) issues.push(`blur: ${JSON.stringify(bl)}`);
    // the pause dialog works with the keyboard: Enter on "Riprendi" resumes, then Escape, Tab, Tab, Enter leaves the game
    await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    if (await page.evaluate(() => window.__arcade?.paused !== false || !!document.querySelector('.ar-pause'))) issues.push('pause: Enter on Riprendi did not resume');
    await page.keyboard.press('Escape'); await page.waitForSelector('.ar-pause', { timeout: 3000 }).catch(() => issues.push('pause: Escape did not open the dialog'));
    await page.waitForTimeout(100); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
    await page.waitForSelector('.ar-go [data-a=ar-play]', { timeout: 5000 }).catch(() => issues.push('pause: Escape, Tab, Tab, Enter did not leave the game'));
    if (await page.evaluate(() => !!window.__arcade)) issues.push('pause: the host is still alive after leaving');
  }
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('baso_arcade_v1')));
  if (GAMES.some((g) => !st.scores[g]?.length && !(g === 'disco' && C.name === 'phone-landscape'))) issues.push(`${C.name}: scores not saved ${JSON.stringify(st.scores)}`);
  if (C.name === 'desktop' && !(st.missions?.length === 3)) issues.push(`${C.name}: runner missions missing`);
  // daily challenge
  await page.evaluate(() => window.__apex.App.go('arcade', { daily: 1 }));
  await page.waitForFunction(() => window.__arcade?.sim, null, { timeout: 60000 });
  const daily = await page.evaluate(() => { const h = window.__arcade; h.hold = true; for (let i = 0; i < 200; i++) h.step(1 / 60); const s = h.sim; s.o.god = false; if (s.crash) s.crash({ type: 'block' }); else s.finish(h.o.game === 'disco' ? 1 : false); for (let i = 0; i < 30; i++) h.step(1 / 60); return { game: h.o.game, over: h.over, daily: !!h.o.daily }; });
  if (!daily.over || !daily.daily) issues.push(`${C.name}: daily ${JSON.stringify(daily)}`);
  await page.waitForSelector('.ar-res', { timeout: 8000 }).catch(() => issues.push(`${C.name}: no daily results`));
  if (C.name === 'desktop') await page.screenshot({ path: `${OUT}/${C.name}-daily-results.png` });
  const d2 = await page.evaluate(() => JSON.parse(localStorage.getItem('baso_arcade_v1')).daily);
  if (!d2?.done) issues.push(`${C.name}: daily not saved`);
  await page.evaluate(() => window.__apex.App.go('launcher'));
  await page.waitForTimeout(600);
  if (C.name === 'desktop') {
    await page.evaluate(() => document.querySelector('[data-a=bh-game][data-id=arcade]')?.click());
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${C.name}-hub.png` });
    const modes = await page.evaluate(() => document.body.textContent.includes('Sfida del giorno') && document.body.textContent.includes('Labirinto Goloso'));
    if (!modes) issues.push('hub: arcade modes not shown');
  }
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('arcade e2e ok');
