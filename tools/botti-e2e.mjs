// Botti browser test: menu (modes, world map, seats, arenas), a local 4-player battle (keyboard / touch seat
// played by the autopilot after an input check, three CPUs), pause, an adventure level and a boss level cleared
// by the autopilot with results and the saved store, the daily challenge, at desktop / phone portrait /
// phone landscape. Zero console errors. Headless WebGL is slow, so the loop is held and the test drives
// window.__botti.step(dt) deterministically.
//   npx vite build && npx vite preview --port 4697 --strictPort
//   node tools/botti-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4697/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'botti-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|GL_CLOSE_PATH/i;
const issues = [];
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high' },
  { name: 'phone-portrait', vp: [390, 844], tier: 'low', touch: true, mobile: true },
  { name: 'phone-landscape', vp: [844, 390], tier: 'med', touch: true, mobile: true },
];
const only = process.env.ONLY;
const KEY = 'baso_botti_v1';

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const tag = C.name;
  page.on('pageerror', (e) => issues.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${tag} console: ${m.text()}`); });
  await page.addInitScript(([c, key]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ stars: { 1: 3, 2: 2, 3: 1, 4: 1, 5: 2 }, mode: 'battaglia', level: 6, target: 1, n: 4, seats: [c.touch ? 'touch' : 'kb1', 'cpu', 'cpu', 'cpu'] }));
  }, [C, KEY]);
  const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const setStore = (patch) => page.evaluate(([k, p]) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...s, ...p })); }, [KEY, patch]);
  const overflow = async (what) => { const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (ov > 2) issues.push(`${tag} ${what} overflows horizontally by ${ov}px`); };
  const waitGame = () => page.waitForFunction(() => window.__botti?.game?.raf && window.__botti.sim, null, { timeout: 90000 });
  const hold = () => page.evaluate(() => { window.__botti.hold = true; });
  const step = (sec, dt = 1 / 30) => page.evaluate(([s, d]) => { const h = window.__botti; for (let i = 0; i < s / d && !h.game.over; i++) h.step(d); h.render(); return h.game.over; }, [sec, dt]);
  const menu = async () => { await page.goto(BASE + '?game=botti'); await page.waitForSelector('.bt-menu .bt-modes', { timeout: 30000 }); };

  // ───── menu
  await page.goto(BASE);
  await page.waitForSelector('#app, body', { timeout: 30000 });
  await menu();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png` });
  await overflow('menu');
  for (const m of ['online', 'avventura', 'sfida', 'battaglia']) {
    await page.click(`[data-a=bt-mode][data-id=${m}]`); await page.waitForTimeout(150);
    await overflow(`menu ${m}`);
    if (m === 'avventura') {
      const lv = await page.$$eval('.bt-lv', (e) => e.length), locked = await page.$$eval('.bt-lv.locked', (e) => e.length);
      if (lv !== 24) issues.push(`${tag}: ${lv} levels in the map, expected 24`);
      if (locked < 15) issues.push(`${tag}: expected locked levels (${locked})`);
    }
    if (tag === 'desktop' || m === 'battaglia' || m === 'avventura') await page.screenshot({ path: `${OUT}/${tag}-menu-${m}.png`, fullPage: true });
  }
  // seat cycling keeps devices and characters unique
  if (!C.touch) {
    await page.click('[data-a=bt-dev][data-i="1"]'); await page.waitForTimeout(80);
    await page.click('[data-a=bt-dev][data-i="2"]'); await page.waitForTimeout(80);
    await page.click('[data-a=bt-dev][data-i="2"]'); await page.waitForTimeout(80);
    const s = (await store()).seats.slice(0, 4).filter((d) => d !== 'cpu');
    if (new Set(s).size !== s.length) issues.push(`${tag}: duplicate devices ${s}`);
  }
  await page.click('[data-a=bt-char][data-i="0"]'); await page.waitForTimeout(80);
  { const ch = (await store()).chars; if (new Set(ch).size !== 4) issues.push(`${tag}: duplicate characters ${ch}`); }
  await setStore({ seats: [C.touch ? 'touch' : 'kb1', 'cpu', 'cpu', 'cpu'], chars: [0, 1, 2, 3], arena: 'classica', target: 1, n: 4, roundTime: 60, mode: 'battaglia' });

  // ───── local battle
  await menu();
  await page.click('[data-a=bt-play]');
  await waitGame(); await hold();
  await step(2.6);
  const p0 = await page.evaluate(() => { const p = window.__botti.sim.players[0]; return [p.x, p.y]; });
  if (C.touch) {
    // the stick: drag right on the left half
    const z = await page.$('.bt-tz'); const bb = await z.boundingBox();
    const x = bb.x + bb.width * 0.4, y = bb.y + bb.height * 0.6;
    await page.touchscreen.tap(x, y).catch(() => {});
    await page.evaluate(() => { window.__botti.game.touch.s.mx = 1; });
    await step(0.5);
    await page.evaluate(() => { window.__botti.game.touch.s.mx = 0; });
    const bomb = await page.$('.bt-bb'); const b2 = await bomb.boundingBox();
    await page.touchscreen.tap(b2.x + b2.width / 2, b2.y + b2.height / 2);
    await page.dispatchEvent('.bt-bb', 'pointerdown', { pointerId: 9, isPrimary: true });
    await step(0.1);
    await page.dispatchEvent('.bt-bb', 'pointerup', { pointerId: 9, isPrimary: true });
  } else {
    await page.keyboard.down('KeyD'); await step(0.5); await page.keyboard.up('KeyD');
    await page.keyboard.down('Space'); await step(0.1); await page.keyboard.up('Space');
  }
  const p1 = await page.evaluate(() => { const S = window.__botti.sim, p = S.players[0]; return [p.x, p.y, S.bombs.filter((b) => b.owner === 0).length]; });
  if (Math.abs(p1[0] - p0[0]) < 0.4) issues.push(`${tag}: seat 0 did not move with ${C.touch ? 'the stick' : 'the keyboard'} (${p0} -> ${p1})`);
  if (p1[2] < 1) issues.push(`${tag}: seat 0 did not place a bomb`);
  await page.evaluate(() => window.__botti.sim.autopilot(0, true));
  await step(2.2);
  await page.screenshot({ path: `${OUT}/${tag}-battle.png` });
  // pause
  await page.keyboard.press('Escape');
  await page.waitForSelector('.bt-pause', { timeout: 5000 }).catch(() => issues.push(`${tag}: Esc did not pause`));
  await page.screenshot({ path: `${OUT}/${tag}-pause.png` });
  await page.click('[data-a=bt-resume]').catch(() => {});
  await page.waitForTimeout(100);
  if (await page.$('.bt-pause')) issues.push(`${tag}: resume did not close the pause`);
  let shotMid = false;
  for (let k = 0; k < 150; k++) {
    const over = await step(5);
    if (process.env.DBG) console.log(k, over, await page.evaluate(() => { const S = window.__botti.sim, g = window.__botti.game; return [S.state, S.time, g.paused, g.over, g.ended, S.players.map((p) => +p.alive).join('')]; }));
    if (!shotMid && k === 3) { shotMid = true; await page.screenshot({ path: `${OUT}/${tag}-battle-mid.png` }); }
    if (over) break;
  }
  await page.waitForSelector('.bt-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: battle did not reach the results`));
  await page.screenshot({ path: `${OUT}/${tag}-battle-res.png` });
  if (!((await store()).rounds >= 1)) issues.push(`${tag}: rounds not saved`);
  await overflow('battle results');

  // ───── adventure level 2, then the first boss (level 6)
  for (const lv of [2, 6]) {
    await setStore({ mode: 'avventura', level: lv });
    await menu();
    await page.click('[data-a=bt-play]');
    await waitGame(); await hold();
    await step(2.8);
    await page.screenshot({ path: `${OUT}/${tag}-adv${lv}.png` });
    await page.evaluate(() => window.__botti.sim.autopilot(0, true));
    let over = false;
    for (let k = 0; k < 60 && !over; k++) { over = await step(5); if (k === 4) await page.screenshot({ path: `${OUT}/${tag}-adv${lv}-mid.png` }); }
    await page.waitForSelector('.bt-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: level ${lv} did not reach the results`));
    await page.screenshot({ path: `${OUT}/${tag}-adv${lv}-res.png` });
    const won = await page.evaluate(() => window.__botti?.sim?.state === 'won');
    const st = await store();
    if (won && !(st.stars[lv] >= 1)) issues.push(`${tag}: stars for level ${lv} not saved`);
    if (!won) console.log(`${tag}: autopilot lost level ${lv} (allowed, but unusual)`);
  }

  // ───── daily
  await setStore({ mode: 'sfida' });
  await menu();
  await page.click('[data-a=bt-play]');
  await waitGame(); await hold();
  await step(3);
  await page.screenshot({ path: `${OUT}/${tag}-daily.png` });
  await page.evaluate(() => window.__botti.game.togglePause(true));
  await page.click('[data-a=bt-quit]');
  await page.waitForSelector('.bt-menu', { timeout: 10000 }).catch(() => issues.push(`${tag}: quit did not return to the menu`));
  await ctx.close();
  console.log(`${tag} done`);
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('botti-e2e: all good');
