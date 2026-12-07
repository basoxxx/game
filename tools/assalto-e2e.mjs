// Assalto Baso browser test: the menu (modes, maps, weapons, Armeria, options), the shooting range (keyboard
// look + fire hits targets), a short bot match (squadre, the local player moves and shoots, then plays on
// autopilot to the end), the scoreboard, pause, a Bomba match on autopilot to the results, the daily, at
// desktop and phone landscape (touch: stick, look, fire button). Zero console errors. Headless WebGL is slow,
// so the loop is held and the test drives window.__assalto.step(dt) deterministically.
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4791 --strictPort
//   node tools/assalto-e2e.mjs [baseUrl] [outDir]          ONLY=desktop|phone-landscape
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4791/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|GL_CLOSE_PATH|pointer ?lock/i;
const issues = [];
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high' },
  { name: 'phone-landscape', vp: [844, 390], tier: 'med', touch: true, mobile: true },
];
const only = process.env.ONLY;
const KEY = 'baso_assalto_v1';

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const tag = C.name;
  page.on('pageerror', (e) => issues.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${tag} console: ${m.text()}`); });
  await page.addInitScript(([c, key]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: 'squadre', map: 'porto', bots: 5, diff: 'recluta', xp: 2600 }));
  }, [C, KEY]);
  const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const setStore = (patch) => page.evaluate(([k, p]) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...s, ...p })); }, [KEY, patch]);
  const overflow = async (what) => { const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (ov > 2) issues.push(`${tag} ${what} overflows horizontally by ${ov}px`); };
  const waitGame = () => page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim, null, { timeout: 90000 });
  const hold = () => page.evaluate(() => { window.__assalto.hold = true; });
  const step = (sec, dt = 1 / 30) => page.evaluate(([s, d]) => { const h = window.__assalto; for (let i = 0; i < s / d && !h.game.over; i++) h.step(d); h.render(); return h.game.over; }, [sec, dt]);
  const menu = async () => { await page.goto(BASE + '?game=assalto'); await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 }); };
  const me = () => page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; return { x: p.x, z: p.z, yaw: p.yaw, shots: p.shots, hits: p.hits, kills: p.kills, alive: p.alive }; });

  // ───── menu
  await page.goto(BASE);
  await page.waitForSelector('#app, body', { timeout: 30000 });
  await menu();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png` });
  await overflow('menu');
  for (const m of ['online', 'allenamento', 'sfida', 'bomba', 'tutti', 'squadre']) {
    await page.click(`[data-a=as-mode][data-id=${m}]`); await page.waitForTimeout(120);
    await overflow(`menu ${m}`);
    if (tag === 'desktop') await page.screenshot({ path: `${OUT}/${tag}-menu-${m}.png`, fullPage: true });
  }
  await page.click('[data-a=as-map][data-id=borgo]'); await page.click('[data-a=as-prim][data-id=zanzara]');
  await page.click('[data-a=as-sr][data-id=qualita]');
  { const s = await store(); if (s.map !== 'borgo' || s.primary !== 'zanzara' || s.opt?.sr !== 'qualita') issues.push(`${tag}: menu choices not saved ${s.map} ${s.primary} ${s.opt?.sr}`); }
  // a locked colour is refused, an open one is taken (xp 2600 = level 4)
  await page.click('[data-a=as-skin][data-id=oro]', { force: true }); await page.click('[data-a=as-skin][data-id=bosco]');
  { const s = await store(); if (s.skin !== 'bosco') issues.push(`${tag}: skin choice ${s.skin}`); }
  await setStore({ map: 'porto', primary: 'grifone' });

  // ───── range: look and shoot
  await setStore({ mode: 'allenamento', rangeW: 'grifone' });
  await menu();
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  await step(3.2);
  // aim at a raised target and fire (the test aims through the game's view angles)
  let rangeHits = 0;
  for (let k = 0; k < 40 && rangeHits < 3; k++) {
    await page.evaluate(() => {
      const g = window.__assalto.game, S = g.sim, p = S.players[0];
      const T = S.range.targets.filter((t) => t.life > 0 && t.up > 0.95).sort((a, b) => b.z - a.z)[0];
      if (!T) return;
      const ey = S.eye(p), dx = T.x - p.x, dz = T.z - p.z, d = Math.hypot(dx, dz);
      g.yaw = Math.atan2(-dx, -dz); g.pitch = Math.atan2(1.1 - ey, d);
    });
    if (C.touch) { await page.evaluate(() => { window.__assalto.game.input.touch.st.fire = true; }); await step(0.2); await page.evaluate(() => { window.__assalto.game.input.touch.st.fire = false; }); }
    else { await page.mouse.move(C.vp[0] / 2, C.vp[1] / 2); await page.mouse.down(); await step(0.2); await page.mouse.up(); }
    await step(0.3);
    rangeHits = await page.evaluate(() => window.__assalto.sim.range.hits);
  }
  await page.screenshot({ path: `${OUT}/${tag}-range.png` });
  if (rangeHits < 1) issues.push(`${tag}: no range target hit (${JSON.stringify(await me())})`);
  await page.evaluate(() => { window.__assalto.sim.timeLimit = 1; });
  await step(3.5);
  await page.waitForSelector('.as-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: range did not reach the results`));
  await page.screenshot({ path: `${OUT}/${tag}-range-res.png` });
  { const s = await store(); if (!(s.range?.best > 0)) issues.push(`${tag}: range record not saved`); }

  // ───── team deathmatch with bots
  await setStore({ mode: 'squadre', map: 'porto', bots: 5, diff: 'recluta', target: 20 });
  await menu();
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  await step(3.4);
  await page.screenshot({ path: `${OUT}/${tag}-match-start.png` });
  const a0 = await me();
  if (C.touch) {
    await page.evaluate(() => { const t = window.__assalto.game.input.touch.st; t.mz = 1; t.dyaw = 0.6; });
    await step(0.8);
    await page.evaluate(() => { const t = window.__assalto.game.input.touch.st; t.mz = 0; t.fire = true; });
    await step(0.4);
    await page.evaluate(() => { window.__assalto.game.input.touch.st.fire = false; });
  } else {
    await page.mouse.move(C.vp[0] / 2, C.vp[1] / 2);
    await page.keyboard.down('KeyW'); await step(0.8); await page.keyboard.up('KeyW');
    await page.mouse.down(); await step(0.4); await page.mouse.up();
    await page.keyboard.press('KeyR'); await step(0.2);
  }
  const a1 = await me();
  if (Math.hypot(a1.x - a0.x, a1.z - a0.z) < 1) issues.push(`${tag}: the player did not move (${JSON.stringify([a0, a1])})`);
  if (a1.shots < 1) issues.push(`${tag}: the player did not shoot`);
  if (C.touch && Math.abs(a1.yaw - a0.yaw) < 0.2) issues.push(`${tag}: touch look did not turn (${a0.yaw} -> ${a1.yaw})`);
  await page.screenshot({ path: `${OUT}/${tag}-match-fire.png` });
  await page.evaluate(() => { window.__assalto.game.autopilot(true); window.__assalto.sim.target = 8; });
  await step(8);
  await page.screenshot({ path: `${OUT}/${tag}-match-mid.png` });
  // scoreboard
  if (!C.touch) { await page.keyboard.down('Tab'); await step(0.1); }
  else await page.click('.as-boardbtn');
  await page.waitForSelector('.as-board.on', { timeout: 3000 }).catch(() => issues.push(`${tag}: no scoreboard`));
  const rows = await page.$$eval('.as-board tr', (e) => e.length);
  if (rows < 6) issues.push(`${tag}: scoreboard rows ${rows}`);
  await page.screenshot({ path: `${OUT}/${tag}-board.png` });
  if (!C.touch) await page.keyboard.up('Tab'); else await page.click('.as-boardbtn');
  // pause
  if (C.touch) await page.click('.as-pausebtn'); else await page.keyboard.press('Escape');
  await page.waitForSelector('.as-pause', { timeout: 5000 }).catch(() => issues.push(`${tag}: pause did not open`));
  await page.screenshot({ path: `${OUT}/${tag}-pause.png` });
  await page.click('[data-a=as-resume]').catch(() => {});
  await page.waitForTimeout(100);
  if (await page.$('.as-pause')) issues.push(`${tag}: resume did not close the pause`);
  let over = false;
  for (let k = 0; k < 60 && !over; k++) over = await step(5);
  if (!over) issues.push(`${tag}: the match did not end (${await page.evaluate(() => JSON.stringify(window.__assalto.sim.score))})`);
  await page.waitForSelector('.as-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: match did not reach the results`));
  await page.screenshot({ path: `${OUT}/${tag}-match-res.png` });
  { const s = await store(); if (!(s.games >= 2) || !(s.xp > 2600)) issues.push(`${tag}: match not saved (${s.games} games, ${s.xp} xp)`); }
  await overflow('results');

  // ───── Bomba on autopilot (short: first to 2)
  if (tag === 'desktop') {
    await setStore({ mode: 'bomba', map: 'uffici', bots: 5, target: 3 });
    await menu();
    await page.click('[data-a=as-play]');
    await waitGame(); await hold();
    await step(1);
    await page.keyboard.press('KeyB'); await step(0.1);
    await page.waitForSelector('.as-buy.on', { timeout: 3000 }).catch(() => issues.push(`${tag}: no buy menu`));
    await page.screenshot({ path: `${OUT}/${tag}-bomba-buy.png` });
    await page.click('.as-buy [data-buy=armour]').catch(() => issues.push(`${tag}: could not click a shop item`));
    await step(0.2);
    const gun0 = await page.evaluate(() => window.__assalto.sim.players[0].armour);
    if (gun0 !== 100) issues.push(`${tag}: buying did not give the armour (${gun0})`);
    await page.keyboard.press('KeyB');
    await page.evaluate(() => { window.__assalto.game.autopilot(true); window.__assalto.sim.target = 2; });
    let done = false;
    for (let k = 0; k < 120 && !done; k++) { done = await step(5); if (k === 6) await page.screenshot({ path: `${OUT}/${tag}-bomba-mid.png` }); }
    if (!done) issues.push(`${tag}: bomba did not end (${await page.evaluate(() => JSON.stringify([window.__assalto.sim.score, window.__assalto.sim.round]))})`);
    await page.waitForSelector('.as-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: bomba did not reach the results`));
    await page.screenshot({ path: `${OUT}/${tag}-bomba-res.png` });
  }

  // ───── daily
  await setStore({ mode: 'sfida' });
  await menu();
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  await step(3.5);
  await page.screenshot({ path: `${OUT}/${tag}-daily.png` });
  await page.evaluate(() => window.__assalto.game.togglePause(true));
  await page.click('[data-a=as-quit]');
  await page.waitForSelector('.as-menu', { timeout: 10000 }).catch(() => issues.push(`${tag}: quit did not return to the menu`));
  await ctx.close();
  console.log(`${tag} done`);
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-e2e: all good');
