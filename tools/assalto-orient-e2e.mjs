// Assalto Baso: mandatory landscape on phones. Portrait 390x844 (touch) shows the "Ruota il telefono" overlay over the
// menu and the match, pauses the match and hides the touch controls; 844x390 removes it and resumes; desktop never shows it.
// Also checks the menu / HUD layout at 844x390, 740x360, 932x430 (no horizontal overflow, touch buttons inside the screen).
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4871 --strictPort
//   node tools/assalto-orient-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4871/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-orient-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|GL_CLOSE_PATH|pointer ?lock/i;
const issues = [];
const KEY = 'baso_assalto_v1';
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const rs = async (page, vp) => { await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()).catch(() => {}); await page.waitForTimeout(150); await page.setViewportSize(vp); };
const check = (c, m) => { if (!c) issues.push(m); };

async function open(vp, touch, tag) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => issues.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${tag} console: ${m.text()}`); });
  await page.addInitScript(([key]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'med', gfx: 'high', sound: false, music: false }));
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: 'squadre', map: 'porto', bots: 3, diff: 'recluta', xp: 2600 }));
  }, [KEY]);
  return page;
}
const rotVisible = (page) => page.evaluate(() => { const e = document.getElementById('as-rot'); return !!e && getComputedStyle(e).display !== 'none'; });
const menu = async (page) => { await page.goto(BASE + '?game=assalto'); await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 }); };
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const startMatch = async (page) => {
  await page.click('[data-a=as-play]');
  await page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim, null, { timeout: 90000 });
};

// ───── desktop: never
{
  const page = await open([1440, 900], false, 'desktop');
  await menu(page); await page.waitForTimeout(300);
  check(!(await rotVisible(page)), 'desktop: overlay present in the menu');
  await startMatch(page); await page.waitForTimeout(500);
  check(!(await rotVisible(page)), 'desktop: overlay present in the match');
  await rs(page, { width: 600, height: 900 }); await page.waitForTimeout(300);
  check(!(await rotVisible(page)), 'desktop: overlay present on a narrow window');
  await page.screenshot({ path: `${OUT}/desktop.png` });
  await page.context().close();
}

// ───── phone: portrait overlay over the menu, then the match
{
  const page = await open([390, 844], true, 'phone');
  await menu(page); await page.waitForTimeout(300);
  check(await rotVisible(page), 'phone portrait: no overlay over the menu');
  await page.screenshot({ path: `${OUT}/phone-portrait-menu.png` });
  await rs(page, { width: 844, height: 390 }); await page.waitForTimeout(300);
  check(!(await rotVisible(page)), 'phone landscape: overlay still over the menu');
  await page.screenshot({ path: `${OUT}/phone-landscape-menu.png` });
  await startMatch(page);
  await page.evaluate(() => { window.__assalto.hold = true; });
  await page.waitForTimeout(500);
  check(!(await rotVisible(page)), 'phone landscape: overlay in the match');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.as-touch')).display !== 'none'), 'landscape: touch controls hidden');
  check(!(await page.evaluate(() => window.__assalto.game.paused)), 'landscape: match paused');
  // rotate to portrait: overlay, paused, no touch controls
  await rs(page, { width: 390, height: 844 }); await page.waitForTimeout(400);
  check(await rotVisible(page), 'portrait match: no overlay');
  check(await page.evaluate(() => window.__assalto.game.paused), 'portrait match: not paused');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.as-touch')).display === 'none'), 'portrait match: touch controls visible');
  await page.screenshot({ path: `${OUT}/phone-portrait-match.png` });
  // back to landscape: overlay gone, resumed (the pause card is not left behind)
  await rs(page, { width: 844, height: 390 }); await page.waitForTimeout(400);
  check(!(await rotVisible(page)), 'landscape again: overlay still there');
  check(!(await page.evaluate(() => window.__assalto.game.paused)), 'landscape again: still paused');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.as-touch')).display !== 'none'), 'landscape again: touch controls hidden');
  check((await page.locator('.as-pause').count()) === 0, 'landscape again: pause card left over');
  // online: input blocked, sim not paused (simulated flag)
  await page.evaluate(() => { window.__assalto.game.online = {}; });
  await rs(page, { width: 390, height: 844 }); await page.waitForTimeout(300);
  check(!(await page.evaluate(() => window.__assalto.game.paused)), 'online portrait: sim got paused');
  check(await page.evaluate(() => window.__assalto.game.orientBlock === true), 'online portrait: input not blocked');
  await rs(page, { width: 844, height: 390 }); await page.waitForTimeout(300);
  check(await page.evaluate(() => window.__assalto.game.orientBlock === false), 'online landscape: input still blocked');
  await page.evaluate(() => { window.__assalto.game.online = null; });
  // leaving Assalto removes the overlay
  await page.evaluate(() => window.__assalto.game.togglePause(true));
  await page.click('[data-a=as-quit]'); await page.waitForTimeout(300);
  check(await rotVisible(page) === false, 'menu landscape: overlay');
  await page.evaluate(() => { window.__apex.App.go('launcher'); });
  await page.waitForTimeout(500);
  check((await page.locator('#as-rot').count()) === 0, 'leaving Assalto: overlay element left in the DOM');
  await page.context().close();
}

// ───── phone landscape layouts
for (const vp of [[844, 390], [740, 360], [932, 430]]) {
  const tag = `${vp[0]}x${vp[1]}`;
  const page = await open(vp, true, tag);
  await menu(page); await page.waitForTimeout(300);
  check((await overflow(page)) <= 2, `${tag} menu overflows horizontally by ${await overflow(page)}px`);
  const play = await page.evaluate(() => { const b = document.querySelector('[data-a=as-play]'); const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, vh: innerHeight }; });
  check(play.w > 0, `${tag}: play button not rendered`);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png` });
  // the play button can be reached by scrolling (it must exist in a scrollable page)
  await page.evaluate(() => document.querySelector('[data-a=as-play]').scrollIntoView({ block: 'center' }));
  const vis = await page.evaluate(() => { const r = document.querySelector('[data-a=as-play]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  check(vis, `${tag}: play button cannot be scrolled into view`);
  await startMatch(page);
  await page.evaluate(() => { window.__assalto.hold = true; });
  await page.evaluate(() => { const h = window.__assalto; for (let i = 0; i < 150; i++) h.step(1 / 30); h.render(); });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${tag}-match.png` });
  const lay = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight, out = [];
    const boxes = (sel) => [...document.querySelectorAll(sel)].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).map((e) => ({ sel, r: e.getBoundingClientRect() }));
    const btns = boxes('.as-tb'), hud = [...boxes('.as-vit'), ...boxes('.as-ammo'), ...boxes('.as-pausebtn'), ...boxes('.as-boardbtn')];
    for (const b of btns) { const r = b.r; if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push(`button ${b.sel} outside the screen`); }
    const hit = (a, b) => a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2;
    for (const b of btns) for (const h of hud) if (hit(b.r, h.r)) out.push(`touch button overlaps ${h.sel}`);
    return out;
  });
  for (const m of lay) check(false, `${tag} match: ${m}`);
  check((await overflow(page)) <= 2, `${tag} match overflows horizontally`);
  await page.context().close();
}

await browser.close();
if (issues.length) { console.error('FAIL\n' + issues.join('\n')); process.exit(1); }
console.log('assalto orient e2e OK');
