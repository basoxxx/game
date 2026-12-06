// Territorio browser test: menu, every mode, 2-4 player local layouts, pause, results, touch and controller,
// at desktop / tablet / phone (portrait and landscape). Headless WebGL is slow, so the game loop is held
// and the test drives window.__territorio.step(dt) deterministically.
//   npx vite build && npx vite preview --port 4662 --strictPort
//   node tools/territorio-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4662/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'territorio-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|THREE\.WebGLRenderer/i;
const issues = [];
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const SETTINGS = JSON.stringify({ gfxTier: 'med', gfx: 'high', sound: false, music: false });
const near = (a, b) => a != null && Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.35;

// controller stub: navigator.getGamepads() reads window.__padState (set with padSet)
const PAD_STUB = () => { window.__padState = null; navigator.getGamepads = () => (window.__padState ? [window.__padState] : []); };
const padSet = (page, pressed = []) => page.evaluate((b) => { window.__padState = { id: 'stub pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: b.includes(i), value: b.includes(i) ? 1 : 0 })) }; }, pressed);
const padTap = async (page, btn, ms = 2200) => { await padSet(page, [btn]); await page.waitForTimeout(ms); await padSet(page, []); await page.waitForTimeout(400); };

async function newPage(C, store) {
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const tag = C.name;
  page.on('pageerror', (e) => issues.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${tag} console: ${m.text()}`); });
  if (C.pad) await page.addInitScript(PAD_STUB);
  await page.addInitScript(([s, st]) => { localStorage.setItem('apexdynasty_settings', s); localStorage.setItem('sala_territorio_v1', st); }, [SETTINGS, JSON.stringify({ coins: 500, games: 3, wins: 1, ...store })]);
  return { ctx, page };
}
const waitGame = (page) => page.waitForFunction(() => window.__territorio?.sim && window.__territorio.views, null, { timeout: 60000 });
// advance the held match with the auto-pilot for every human
const auto = (page, secs) => page.evaluate((n) => {
  const g = window.__territorio; g.hold = true; g.count = 0;
  for (const h of g.humans) h.auto = true;
  for (let i = 0; i < n * 30 && !g.sim.over; i++) g.step(1 / 30);
  g.render?.(0);
  return { t: +g.sim.t.toFixed(1), over: g.sim.over, players: g.sim.players.length, humans: g.humans.length, views: g.views.length, pct: +g.sim.pctOf(g.humans[0]).toFixed(1) };
}, secs);
const finish = async (page, tag) => {
  await page.evaluate(() => { const g = window.__territorio; g.sim.finish('time'); g.step(1 / 30); });
  await page.waitForSelector('.tr-res', { timeout: 10000 }).catch(() => issues.push(`${tag}: no results screen`));
};
const overflow = async (page, tag, what) => { const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (ov > 2) issues.push(`${tag} ${what} overflows horizontally by ${ov}px`); };

// ── single player: every mode, at four viewports
const SP = [
  { name: 'desktop', vp: [1440, 900], mode: 'classica', map: 'prato', pad: true },
  { name: 'tablet', vp: [1024, 768], mode: 'battaglia', map: 'laghi', touch: true },
  { name: 'phone-portrait', vp: [390, 844], mode: 'squadre', map: 'cantiere', touch: true, mobile: true },
  { name: 'phone-landscape', vp: [844, 390], mode: 'battaglia', map: 'notte', touch: true, mobile: true },
];
const only = process.env.ONLY;
for (const C of SP) {
  if (only && !only.split(',').includes(C.name)) continue;
  const { ctx, page } = await newPage(C, { mode: C.mode, map: C.map, diff: 'normale' });
  await page.goto(BASE + '?game=territorio');
  await page.waitForSelector('.tr-menu', { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${C.name}-menu.png` });
  await overflow(page, C.name, 'menu');
  for (const t of ['multi', 'garage', 'gioca']) { await page.click(`[data-a=tr-tab][data-id=${t}]`); await page.waitForTimeout(250); await overflow(page, C.name, `tab ${t}`); }
  if (!(await page.evaluate((m) => document.querySelector(`.tr-opt[data-id=${m}]`)?.classList.contains('on'), C.mode))) issues.push(`${C.name}: saved mode ${C.mode} not selected in the menu`);
  await page.click('[data-a=tr-play]');
  await waitGame(page);
  if (C.pad) {
    // controller: the pad bridge must stand aside while playing, Start pauses / resumes (loop not held yet)
    await page.evaluate(() => { const e = new Event('gamepadconnected'); e.gamepad = { id: 'stub pad' }; window.dispatchEvent(e); });
    await padSet(page, []); await page.waitForTimeout(300);
    if (!(await page.evaluate(() => !!document.querySelector('.dz-root canvas')))) issues.push(`${C.name}: dz-root missing while playing`);
    await padTap(page, 0, 700); await padTap(page, 0, 700);
    if (await page.evaluate(() => window.__territorio.paused)) issues.push(`${C.name}: pad A twice paused the game`);
    await padTap(page, 9, 2200);
    if (!(await page.evaluate(() => window.__territorio.paused && !!document.querySelector('.tr-pause')))) issues.push(`${C.name}: pad Start does not pause`);
    if (await page.evaluate(() => !!document.querySelector('.dz-root canvas'))) issues.push(`${C.name}: dz-root should be off while paused`);
    await padTap(page, 9, 2200);
    if (await page.evaluate(() => window.__territorio.paused)) issues.push(`${C.name}: pad Start does not resume`);
    await page.evaluate(() => { window.__padState = null; });
  }
  const info = await auto(page, 25);
  console.log(C.name, C.mode, JSON.stringify(info));
  if (info.humans !== 1) issues.push(`${C.name}: expected 1 human, got ${info.humans}`);
  if (C.mode === 'squadre' && !(await page.evaluate(() => window.__territorio.sim.o.teams))) issues.push(`${C.name}: squadre is not a team match`);
  // input: keyboard / touch stick map to the heading
  if (!info.over) {
    const heading = async () => page.evaluate(() => { const g = window.__territorio; g.me.auto = false; g.step(1 / 30); return g.me.want; });
    if (!C.touch) {
      await page.keyboard.down('KeyD'); let a = await heading(); await page.keyboard.up('KeyD');
      if (!near(a, 0)) issues.push(`${C.name}: D does not steer right (${a})`);
      await page.keyboard.down('ArrowUp'); a = await heading(); await page.keyboard.up('ArrowUp');
      if (!near(a, -Math.PI / 2)) issues.push(`${C.name}: arrow up does not steer up (${a})`);
    } else {
      const r = await page.evaluate(() => {
        const g = window.__territorio, cv = g.cv; g.me.auto = false;
        const ev = (t, x, y) => cv.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 7, clientX: x, clientY: y, bubbles: true }));
        ev('pointerdown', 200, 300); ev('pointermove', 200, 240); g.step(1 / 30); const up = g.me.want;
        ev('pointermove', 280, 240); g.step(1 / 30); const upRight = g.me.want;
        window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 7 }));
        return { up, upRight };
      });
      if (!near(r.up, -Math.PI / 2) || !(r.upRight > -Math.PI / 2 && r.upRight < 0)) issues.push(`${C.name}: touch stick wrong (${JSON.stringify(r)})`);
    }
    // trail danger cue: a foe head within ~6 cells of my trail flashes the cells (grid texture blue channel) and flags the player
    const d = await page.evaluate(() => {
      const g = window.__territorio, s = g.sim, me = g.me; me.auto = false;
      if (!me.alive) return { skipped: true };
      me.shield = 99; me.want = me.ang;
      for (let i = 0; i < 60 && me.trail.length < 4; i++) { if (!me.out) me.want = me.ang; g.step(1 / 30); }
      const foe = s.players.find((q) => q !== me && s.foe(me, q) && q.alive);
      if (!foe || !me.trail.length) return { skipped: true };
      foe.x = me.x + 3; foe.y = me.y; g.dangerT = 0; g.updateDanger(0.1);
      const c = me.trail[me.trail.length - 1], on = g.gridData[c * 4 + 2], cells = g.dangerCells.length, flag = me.danger;
      foe.x = 1; foe.y = 1; g.dangerT = 0; g.updateDanger(0.1);
      return { on, cells, flag, off: g.gridData[c * 4 + 2], left: g.dangerCells.length };
    });
    if (!d.skipped && (d.on !== 255 || !d.flag || !d.cells || d.left > d.cells)) issues.push(`${C.name}: trail danger cue wrong (${JSON.stringify(d)})`);
  }
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${C.name}-game.png` });
  // pause overlay and resume (a one-life mode may already be over: the auto-pilot can die)
  if (!(await page.evaluate(() => window.__territorio.over))) {
  await page.evaluate(() => window.__territorio.togglePause(true));
  await page.waitForSelector('.tr-pause', { timeout: 5000 }).catch(() => issues.push(`${C.name}: no pause overlay`));
  if (await page.evaluate(() => !!document.querySelector('.dz-root canvas'))) issues.push(`${C.name}: dz-root still on while paused`);
  await page.screenshot({ path: `${OUT}/${C.name}-pause.png` });
  await page.click('[data-a=tr-resume]');
  if (await page.evaluate(() => window.__territorio.paused)) issues.push(`${C.name}: resume button did not resume`);
  if (!(await page.evaluate(() => !!document.querySelector('.dz-root canvas')))) issues.push(`${C.name}: dz-root not restored after resume`);
  }
  // play to the end
  const end = await page.evaluate(() => { const g = window.__territorio; for (let i = 0; i < 30 * 400 && !g.sim.over; i++) g.step(1 / 30); return { over: g.sim.over, why: g.sim.why }; });
  console.log('  end', JSON.stringify(end));
  if (!end.over) await page.evaluate(() => { const g = window.__territorio; g.sim.finish('time'); g.step(1 / 30); });
  await page.waitForSelector('.tr-res', { timeout: 10000 }).catch(() => issues.push(`${C.name}: no results screen`));
  if (await page.evaluate(() => !!document.querySelector('.dz-root canvas'))) issues.push(`${C.name}: dz-root still on at the results`);
  await page.evaluate(() => window.__territorio?.render?.(0));
  await page.screenshot({ path: `${OUT}/${C.name}-results.png` });
  const games = await page.evaluate(() => JSON.parse(localStorage.getItem('sala_territorio_v1')).games);
  if (games !== 4) issues.push(`${C.name}: match not saved (games=${games})`);
  // rematch, then back to the menu
  await page.click('[data-a=tr-again]');
  await page.waitForFunction(() => window.__territorio?.sim?.t === 0, null, { timeout: 30000 }).catch(() => issues.push(`${C.name}: rematch failed`));
  await page.evaluate(() => { window.__territorio.hold = true; window.__apex.App.go('launcher'); });
  await page.waitForTimeout(400);
  await ctx.close();
}

// ── local multiplayer layouts: 2 / 3 / 4 players, split and shared screens
const MP = [
  { name: 'mp2-split-desktop', vp: [1440, 900], n: 2, view: 'diviso', mode: 'battaglia', map: 'prato' },
  { name: 'mp3-split-tablet', vp: [1024, 768], n: 3, view: 'diviso', mode: 'battaglia', map: 'laghi', touch: true },
  { name: 'mp4-split-desktop', vp: [1440, 900], n: 4, view: 'diviso', mode: 'eliminazione', map: 'labirinto' },
  { name: 'mp3-shared-landscape', vp: [844, 390], n: 3, view: 'condiviso', mode: 'squadre', map: 'notte', touch: true, mobile: true },
  { name: 'mp2-split-portrait', vp: [390, 844], n: 2, view: 'diviso', mode: 'battaglia', map: 'isole', touch: true, mobile: true },
];
for (const C of MP) {
  if (only && !only.split(',').includes(C.name)) continue;
  const mp = { n: C.n, view: C.view, mode: C.mode, bots: 3, map: C.map, controls: ['wasd', 'frecce', 'ijkl', 'numpad'], colors: ['#ff4d6d', '#2f9bff', '#7ad13a', '#ffd21f'] };
  const { ctx, page } = await newPage(C, { mp });
  await page.goto(BASE + '?game=territorio');
  await page.waitForSelector('.tr-menu', { timeout: 30000 });
  await page.click('[data-a=tr-tab][data-id=multi]'); await page.waitForTimeout(250);
  await overflow(page, C.name, 'multiplayer tab');
  await page.screenshot({ path: `${OUT}/${C.name}-setup.png` });
  await page.click('[data-a=tr-mpplay]');
  await waitGame(page);
  const info = await auto(page, 20);
  console.log(C.name, JSON.stringify(info));
  if (info.humans !== C.n) issues.push(`${C.name}: expected ${C.n} humans, got ${info.humans}`);
  if (info.players !== C.n + 3) issues.push(`${C.name}: expected ${C.n + 3} players, got ${info.players}`);
  const lay = await page.evaluate(() => {
    const g = window.__territorio, W = innerWidth, H = innerHeight;
    return { rects: g.views.filter((v) => v.p || v.shared).map((v) => v.rect), players: g.views.filter((v) => v.p).length, W, H, hud: document.querySelectorAll('.tr-view:not(.ov)').length };
  });
  for (const r of lay.rects) if (!(r.w > 40 && r.h > 40 && r.x >= -1 && r.y >= -1 && r.x + r.w <= lay.W + 1 && r.y + r.h <= lay.H + 1)) issues.push(`${C.name}: a view is off screen (${JSON.stringify(r)})`);
  if (C.view === 'diviso' && lay.players !== C.n) issues.push(`${C.name}: ${lay.players} views for ${C.n} players (an overview tile is extra with 3)`);
  if (C.view === 'condiviso' && !lay.rects.length) issues.push(`${C.name}: shared screen has no view`);
  if (C.mode === 'eliminazione' && (await page.evaluate(() => window.__territorio.sim.o.respawn?.ai))) issues.push(`${C.name}: eliminazione should have no respawns`);
  await overflow(page, C.name, 'game');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${C.name}-game.png` });
  // pause / resume
  await page.evaluate(() => window.__territorio.togglePause(true));
  await page.waitForSelector('.tr-pause', { timeout: 5000 }).catch(() => issues.push(`${C.name}: no pause overlay`));
  await page.click('[data-a=tr-resume]');
  await finish(page, C.name);
  await page.evaluate(() => window.__territorio?.render?.(0));
  await page.screenshot({ path: `${OUT}/${C.name}-results.png` });
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('territorio e2e ok');
