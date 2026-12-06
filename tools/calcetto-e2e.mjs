// Calcetto Baso browser test: menu, amichevole, goal + replay, pause, results, Dischetto, rigori and a cup
// round at desktop / phone portrait (plus tablet / phone landscape). Headless WebGL is slow, so the loop is
// held and the test drives window.__calcetto.step(n) deterministically, rendering only for screenshots.
//   npx vite build && npx vite preview --port 4690 --strictPort
//   node tools/calcetto-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4690/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'calcetto-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST/i;
const issues = [];
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

const CASES = [
  { name: 'desktop', tier: 'high', vp: [1440, 900], full: true },
  { name: 'phone-portrait', tier: 'low', vp: [390, 844], touch: true, mobile: true, full: true },
  { name: 'tablet', vp: [1024, 768], touch: true },
  { name: 'phone-landscape', tier: 'low', vp: [844, 390], touch: true, mobile: true },
];
const only = process.env.ONLY;
for (const C of CASES) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const tag = C.name;
  page.on('pageerror', (e) => issues.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${tag} console: ${m.text()}`); });
  await page.addInitScript(([c]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier || 'med', gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
  }, [C]);
  const shot = async (n) => { await page.evaluate(() => window.__calcetto?.render?.()); await page.waitForTimeout(150); await page.screenshot({ path: `${OUT}/${tag}-${n}.png` }); };
  const act = (a, sel = '') => page.click(`[data-a=${a}]${sel}`);
  const overflow = async (what) => { const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (ov > 2) issues.push(`${tag} ${what} overflows horizontally by ${ov}px`); };
  const ready = () => page.waitForFunction(() => window.__calcetto?.sim && window.__calcetto.game?.view, null, { timeout: 60000 });
  const quit = async () => { await page.evaluate(() => { const g = window.__calcetto; if (g) g.hold = true; }); await page.evaluate(() => window.__apex.App.go('calcetto', { page: 'home' })); await page.waitForSelector('.cc-hero', { timeout: 10000 }).catch(() => issues.push(`${tag}: cannot return to the menu`)); };

  await page.goto(BASE + '?game=calcetto');
  await page.waitForSelector('.cc-hero', { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png` });
  await overflow('menu');

  // setup pages
  for (const pg of ['amichevole', 'coppa', 'campionato', 'dischetto', 'rigori']) {
    await page.evaluate((p) => window.__apex.App.go('calcetto', { page: p }), pg);
    await page.waitForSelector(`.cc-setup[data-page=${pg}], .cc-cup, .cc-setup`, { timeout: 8000 }).catch(() => issues.push(`${tag}: no ${pg} page`));
    await page.waitForTimeout(250);
    if (C.full) await page.screenshot({ path: `${OUT}/${tag}-setup-${pg}.png` });
    await overflow(`setup ${pg}`);
  }

  // quick match
  await page.evaluate(() => window.__apex.App.go('calcetto', { page: 'home' }));
  await page.waitForSelector('[data-a=cc-quick]');
  await act('cc-quick');
  await ready();
  const info = await page.evaluate(() => {
    const g = window.__calcetto; g.hold = true;
    const t0 = performance.now(); g.step(60 * 5); const ms = performance.now() - t0; g.render();
    const s = g.sim.snapshot ? g.sim.snapshot() : null;
    return { ms: Math.round(ms), phase: g.sim.phase, tick: g.sim.tick, players: g.sim.players?.length };
  });
  console.log(tag, JSON.stringify(info));
  await shot('game-start');
  // input
  if (!C.touch) {
    const r = await page.evaluate(async () => { const g = window.__calcetto; g.step(120); return { phase: g.sim.phase }; });
    await page.keyboard.down('KeyD'); await page.evaluate(() => window.__calcetto.step(40)); await page.keyboard.up('KeyD');
    await page.keyboard.down('Space'); await page.evaluate(() => window.__calcetto.step(30)); await page.keyboard.up('Space');
    await page.evaluate(() => window.__calcetto.step(30));
    if (r.phase === undefined) issues.push(`${tag}: no sim phase`);
  } else {
    const ok = await page.evaluate(() => {
      const z = document.querySelector('.cc-zone'), b = document.querySelector('.cc-btn-a'), b2 = document.querySelector('.cc-btn-b');
      if (!z || !b || !b2) return { z: !!z, a: !!b, b: !!b2 };
      const zr = z.getBoundingClientRect();
      const ev = (el, t, x, y, id) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      ev(z, 'pointerdown', zr.left + zr.width / 2, zr.top + zr.height / 2, 11); ev(z, 'pointermove', zr.left + zr.width / 2 + 40, zr.top + zr.height / 2, 11);
      const br = b.getBoundingClientRect(); ev(b, 'pointerdown', br.left + 5, br.top + 5, 12);
      window.__calcetto.step(40);
      ev(b, 'pointerup', br.left + 5, br.top + 5, 12); window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 11 }));
      window.__calcetto.step(20);
      return { ok: true };
    });
    if (!ok.ok) issues.push(`${tag}: touch controls missing ${JSON.stringify(ok)}`);
  }
  await shot('game-play');

  // force a goal: put the ball in front of the opposing goal and run until the phase changes
  const goal = await page.evaluate(() => {
    const g = window.__calcetto, sim = g.sim;
    const W = sim.cfg.W;
    for (let i = 0; i < 60 * 25 && sim.phase !== 'goal'; i++) {
      if (sim.phase === 'play' && i % 30 === 0) { const b = sim.ball; b.x = W / 2 - 0.3; b.y = 0; b.vx = 30; b.vy = 0; b.owner = -1; for (const p of sim.players) if (p.team === 1) { p.x = 0; p.y = (p.id % 2 ? 8 : -8); } }
      g.step(1);
    }
    return { phase: sim.phase, score: sim.score ? sim.score.slice() : null };
  });
  console.log('  goal', JSON.stringify(goal));
  if (goal.phase !== 'goal') issues.push(`${tag}: no goal scored (${JSON.stringify(goal)})`);
  await page.evaluate(() => window.__calcetto.step(60 * 2));
  await shot('goal');
  // run the celebration into the replay
  const rp = await page.evaluate(() => { const g = window.__calcetto; for (let i = 0; i < 60 * 8 && !g.game.replay; i++) g.step(1); return { replay: !!g.game.replay }; });
  if (rp.replay) {
    await page.evaluate(() => window.__calcetto.step(60));
    await shot('replay');
    await page.evaluate(() => document.querySelector('[data-a=cc-skip]')?.click());
    await page.waitForTimeout(100);
    const still = await page.evaluate(() => !!window.__calcetto.game.replay);
    if (still) issues.push(`${tag}: replay skip did not stop the replay`);
  }
  // pause overlay
  await page.evaluate(() => window.__calcetto.game.togglePause(true));
  await page.waitForSelector('.cc-pause', { timeout: 4000 }).catch(() => issues.push(`${tag}: no pause overlay`));
  await shot('pause');
  await page.evaluate(() => window.__calcetto.game.togglePause(false));
  // play to the end
  const end = await page.evaluate(() => { const g = window.__calcetto; for (let i = 0; i < 60 * 600 && !g.game.over; i++) g.step(1); return { over: g.game.over, why: g.sim.result?.why }; });
  console.log('  end', JSON.stringify(end));
  if (!end.over) issues.push(`${tag}: match did not end`);
  await page.waitForSelector('.cc-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: no results`));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${tag}-results.png` });
  await overflow('results');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('baso_calcetto_v1') || '{}').games);
  if (!saved) issues.push(`${tag}: match not saved`);
  await quit();

  if (C.full) {
    // Dischetto
    await page.evaluate(() => window.__apex.App.go('calcetto', { page: 'dischetto' }));
    await page.waitForSelector('[data-a=cc-go]');
    await act('cc-go'); await ready();
    await page.evaluate(() => { const g = window.__calcetto; g.hold = true; g.step(60 * 6); });
    await shot('hockey');
    const he = await page.evaluate(() => { const g = window.__calcetto; for (let i = 0; i < 60 * 400 && !g.game.over; i++) g.step(1); return g.game.over; });
    if (!he) issues.push(`${tag}: hockey did not end`);
    await quit();

    // Rigori
    await page.evaluate(() => window.__apex.App.go('calcetto', { page: 'rigori' }));
    await page.waitForSelector('[data-a=cc-daily-go], [data-a=cc-go]');
    await page.evaluate(() => (document.querySelector('[data-a=cc-daily-go]') || document.querySelector('[data-a=cc-go]')).click());
    await ready();
    await page.evaluate(() => { const g = window.__calcetto; g.hold = true; g.step(60 * 3); });
    await shot('rigori');
    const re = await page.evaluate(() => { const g = window.__calcetto; for (let i = 0; i < 60 * 400 && !g.game.over; i++) g.step(1); return g.game.over; });
    if (!re) issues.push(`${tag}: rigori did not end`);
    await page.waitForSelector('.cc-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: no rigori results`));
    await page.screenshot({ path: `${OUT}/${tag}-rigori-results.png` });
    await quit();

    // Coppa: start, play the first round, view the bracket
    await page.evaluate(() => window.__apex.App.go('calcetto', { page: 'coppa' }));
    await page.waitForSelector('[data-a=cc-cup-new]');
    await act('cc-cup-new');
    await page.waitForSelector('[data-a=cc-cup-go]');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${tag}-cup.png` });
    await overflow('cup');
    await act('cc-cup-go'); await ready();
    const ce = await page.evaluate(() => { const g = window.__calcetto; g.hold = true; for (let i = 0; i < 60 * 600 && !g.game.over; i++) g.step(1); return g.game.over; });
    if (!ce) issues.push(`${tag}: cup match did not end`);
    await page.waitForSelector('.cc-res', { timeout: 8000 }).catch(() => issues.push(`${tag}: no cup results`));
    await page.screenshot({ path: `${OUT}/${tag}-cup-results.png` });
    await quit();

    // Campionato: start, play matchday 1, check the table
    await page.evaluate(() => window.__apex.App.go('calcetto', { page: 'campionato' }));
    await page.waitForSelector('[data-a=cc-lg-new]');
    await act('cc-lg-new');
    await page.waitForSelector('[data-a=cc-lg-go]');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${tag}-league.png` });
    await overflow('league');
    await act('cc-lg-go'); await ready();
    const le = await page.evaluate(() => { const g = window.__calcetto; g.hold = true; for (let i = 0; i < 60 * 600 && !g.game.over; i++) g.step(1); return g.game.over; });
    if (!le) issues.push(`${tag}: league match did not end`);
    await page.waitForSelector('.cc-res .cc-league', { timeout: 8000 }).catch(() => issues.push(`${tag}: no league table in results`));
    await page.screenshot({ path: `${OUT}/${tag}-league-results.png` });
    const lgs = await page.evaluate(() => JSON.parse(localStorage.getItem('baso_calcetto_v1')).league);
    if (!lgs || lgs.day !== 1 || !lgs.days[0].every((m) => m.score)) issues.push(`${tag}: league matchday 1 not saved`);
    await act('cc-lg-next');
    await page.waitForSelector('.cc-league');
    await page.screenshot({ path: `${OUT}/${tag}-league-table.png` });
    await overflow('league table');
    await quit();

    // hub tile
    await page.evaluate(() => window.__apex.App.go('launcher'));
    await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('[data-a=bh-game][data-id=calcetto]')?.click());
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${tag}-hub.png` });
  }
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('calcetto e2e ok');
