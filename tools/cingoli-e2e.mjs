// Cingoli browser test: menu (modes, room map, seats), a campaign room played by the bot and a forced win,
// input mapping (keyboard, mouse, touch sticks), pause, Battaglia + Squadre + Sfida del giorno with CPU seats,
// results and the saved store, at desktop / tablet / phone portrait / phone landscape. Zero console errors.
// Headless WebGL is slow, so the loop is held and the test drives window.__cingoli.step(dt) deterministically.
//   npx vite build && npx vite preview --port 4671 --strictPort
//   node tools/cingoli-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4671/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'cingoli-shots';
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
const only = process.env.ONLY;
const stars = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i % 3 + 1]));

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const tag = C.name;
  page.on('pageerror', (e) => issues.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${tag} console: ${m.text()}`); });
  await page.addInitScript(([c, st]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem('baso_cingoli_v1')) localStorage.setItem('baso_cingoli_v1', JSON.stringify({ stars: st, mode: 'campagna', room: 3, seats: ['mouse', 'cpu', 'cpu', 'cpu'] }));
  }, [C, stars]);
  const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('baso_cingoli_v1') || '{}'));
  const overflow = async (what) => { const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (ov > 2) issues.push(`${tag} ${what} overflows horizontally by ${ov}px`); };
  const waitGame = () => page.waitForFunction(() => window.__cingoli?.game?.scene && window.__cingoli.sim, null, { timeout: 90000 });
  const hold = () => page.evaluate(() => { window.__cingoli.hold = true; });
  const step = (sec, dt = 1 / 30) => page.evaluate(([s, d]) => { const h = window.__cingoli; for (let i = 0; i < s / d && !h.game.over; i++) h.step(d); h.render(); }, [sec, dt]);

  // ───── hub tile + menu
  await page.goto(BASE);
  await page.waitForSelector('#app, .hub, body', { timeout: 30000 });
  await page.goto(BASE + '?game=cingoli');
  await page.waitForSelector('.cg-menu [data-a=cg-play]', { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png` });
  await overflow('menu');
  const roomsShown = await page.$$eval('.cg-room', (e) => e.length);
  if (roomsShown !== 30) issues.push(`${tag}: ${roomsShown} rooms in the map, expected 30`);
  const locked = await page.$$eval('.cg-room.locked', (e) => e.length);
  if (locked < 10) issues.push(`${tag}: expected locked rooms in the map (${locked})`);
  await page.click('[data-a=cg-room][data-id="5"]');
  await page.waitForSelector('.cg-detail h2');
  if (!(await page.textContent('.cg-k')).includes('Stanza 5')) issues.push(`${tag}: room selection did not update`);
  for (const m of ['battaglia', 'squadre', 'sfida', 'campagna']) {
    await page.click(`[data-a=cg-mode][data-id=${m}]`); await page.waitForTimeout(150);
    await overflow(`menu ${m}`);
    if (C.name === 'desktop' || m === 'battaglia') await page.screenshot({ path: `${OUT}/${tag}-menu-${m}.png`, fullPage: true });
  }
  // seat cycling in Battaglia keeps devices unique
  await page.click('[data-a=cg-mode][data-id=battaglia]');
  await page.click('[data-a=cg-dev][data-i="1"]');
  let seats = (await store()).seats; await page.waitForTimeout(100);
  await page.click('[data-a=cg-dev][data-i="0"]');
  seats = (await store()).seats;
  const real = seats.slice(0, 2).filter((s) => s !== 'cpu'); if (new Set(real).size !== real.length) issues.push(`${tag}: duplicate devices ${seats}`);

  // ───── campaign room, bot plays (seat 0 back to mouse+keyboard, or touch on phones)
  await page.evaluate((touch) => { const k = JSON.parse(localStorage.getItem('baso_cingoli_v1')); k.seats = [touch ? 'touch' : 'mouse', 'cpu', 'cpu', 'cpu']; localStorage.setItem('baso_cingoli_v1', JSON.stringify(k)); }, !!C.touch);
  await page.goto(BASE + '?game=cingoli'); await page.waitForSelector('.cg-menu [data-a=cg-play]');
  await page.click('[data-a=cg-mode][data-id=campagna]');
  await page.click('[data-a=cg-room][data-id="3"]');
  await page.click('[data-a=cg-play]');
  await waitGame(); await hold();
  const info = await page.evaluate(() => {
    const h = window.__cingoli, g = h.game;
    return { ms: (() => { const t0 = performance.now(); for (let i = 0; i < 90; i++) h.step(1 / 30); return Math.round(performance.now() - t0); })(), enemies: h.sim.tanks.filter((t) => t.pi < 0).length, state: h.sim.state, rot: g.rot, hud: !!document.querySelector('.cg-hud'), touch: !!document.querySelector('.cg-touch'), dev: g.seatInfo[0].dev };
  });
  console.log(tag, JSON.stringify(info));
  if (info.enemies < 1) issues.push(`${tag}: no enemies`);
  if (!!C.mobile !== !!info.touch && C.name !== 'tablet') issues.push(`${tag}: touch UI mismatch (${info.touch})`);
  if (C.name === 'phone-portrait' && !info.rot) issues.push(`${tag}: portrait should turn the board`);
  if (C.name !== 'phone-portrait' && info.rot) issues.push(`${tag}: landscape should not turn the board`);
  await page.screenshot({ path: `${OUT}/${tag}-room3.png` });
  // inputs
  if (!C.touch) {
    await page.keyboard.down('KeyD');
    let r = await page.evaluate(() => { const g = window.__cingoli.game; return { ...g.readInputs()[0] }; });
    await page.keyboard.up('KeyD');
    if (!(r.mx > 0.9 && Math.abs(r.my) < 0.1)) issues.push(`${tag}: D key does not drive right ${JSON.stringify(r)}`);
    await page.keyboard.down('KeyW'); r = await page.evaluate(() => ({ ...window.__cingoli.game.readInputs()[0] })); await page.keyboard.up('KeyW');
    if (!(r.my < -0.9)) issues.push(`${tag}: W key does not drive up ${JSON.stringify(r)}`);
    // mouse aim: point at the right-hand side of the tank
    const pos = await page.evaluate(() => { const g = window.__cingoli.game, t = g.sim.tanks[0], v = g.cam; const p = new (g.cam.position.constructor)(t.x + 4, 0.4, t.y).project(v); const rc = g.cv.getBoundingClientRect(); return [rc.left + (p.x + 1) / 2 * rc.width, rc.top + (1 - p.y) / 2 * rc.height]; });
    await page.mouse.move(pos[0], pos[1]); await page.mouse.down();
    r = await page.evaluate(() => ({ ...window.__cingoli.game.readInputs()[0] })); await page.mouse.up();
    if (!(r.ax > 0.95 && r.fire)) issues.push(`${tag}: mouse aim/fire not read ${JSON.stringify(r)}`);
  } else {
    // touch twin sticks: drag the left zone to the right, the right zone up
    const r = await page.evaluate(() => {
      const root = document.querySelector('.cg-touch'), zl = root.querySelector('.cg-tz.l'), zr = root.querySelector('.cg-tz.r');
      const ev = (el, type, x, y, id) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true }));
      const W = innerWidth, H = innerHeight;
      ev(zl, 'pointerdown', W * 0.2, H * 0.7, 11); ev(zl, 'pointermove', W * 0.2 + 70, H * 0.7, 11);
      ev(zr, 'pointerdown', W * 0.8, H * 0.7, 12); ev(zr, 'pointermove', W * 0.8, H * 0.7 - 70, 12);
      const g = window.__cingoli.game, rec = { ...g.readInputs()[0] }, rot = g.rot;
      ev(zl, 'pointerup', 0, 0, 11); ev(zr, 'pointerup', 0, 0, 12);
      return { rec, rot };
    });
    // screen right = world +x (landscape) or world -y (portrait); screen up = world -y (landscape) or -x (portrait)
    const exp = r.rot ? { mx: 0, my: -1, ax: -1, ay: 0 } : { mx: 1, my: 0, ax: 0, ay: -1 };
    if (!(Math.abs(r.rec.mx - exp.mx) < 0.15 && Math.abs(r.rec.my - exp.my) < 0.15)) issues.push(`${tag}: left stick maps wrong ${JSON.stringify(r.rec)} (rot ${r.rot})`);
    if (!(Math.abs(r.rec.ax - exp.ax) < 0.15 && Math.abs(r.rec.ay - exp.ay) < 0.15 && r.rec.fire)) issues.push(`${tag}: right stick aim/fire maps wrong ${JSON.stringify(r.rec)} (rot ${r.rot})`);
  }
  // let the bot win the room (a few tries), then the results appear and the store is updated
  let won = false;
  for (let k = 0; k < 4 && !won; k++) {
    await page.evaluate(() => { const h = window.__cingoli; h.sim.autopilot(0); });
    await step(60);
    won = await page.evaluate(() => window.__cingoli.sim.state === 'won');
    if (!won) { await page.evaluate(() => { const h = window.__cingoli; for (const t of h.sim.tanks) if (t.pi < 0) t.alive = false; for (let i = 0; i < 60; i++) h.step(1 / 30); }); won = await page.evaluate(() => window.__cingoli.sim.state === 'won'); }
  }
  await page.evaluate(() => { const h = window.__cingoli; for (let i = 0; i < 120; i++) h.step(1 / 30); h.render(); });
  await page.waitForSelector('.cg-res-card', { timeout: 10000 }).catch(() => issues.push(`${tag}: no results card after winning`));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${tag}-result.png` });
  const st = await store();
  if (!(st.stars?.[3] >= 1) || st.games < 1) issues.push(`${tag}: store not updated after the win ${JSON.stringify(st.stars)}`);
  if (await page.$('[data-a=cg-next]')) { await page.click('[data-a=cg-next]'); await waitGame(); await hold(); await step(4); if (!(await page.textContent('#cg-title')).includes('Stanza 4')) issues.push(`${tag}: next room did not load`); }
  // pause
  await page.keyboard.press('Escape');
  await page.waitForSelector('.cg-pause', { timeout: 5000 }).catch(() => issues.push(`${tag}: no pause overlay on Esc`));
  const paused = await page.evaluate(() => window.__cingoli.game.paused);
  if (!paused) issues.push(`${tag}: game not paused`);
  await page.click('[data-a=cg-resume]');
  if (await page.evaluate(() => window.__cingoli.game.paused)) issues.push(`${tag}: resume failed`);
  await page.click('#cg-pausebtn'); await page.waitForSelector('.cg-pause'); await page.click('[data-a=cg-quit]');
  await page.waitForSelector('.cg-menu');
  await overflow('menu after game');

  // ───── lose a room -> retry counts attempts
  await page.click('[data-a=cg-room][data-id="2"]'); await page.click('[data-a=cg-play]'); await waitGame(); await hold();
  await page.evaluate(() => { const h = window.__cingoli; h.sim.tanks[0].alive = false; h.sim.tanks[0].hp = 0; });
  await step(8);
  await page.waitForSelector('.cg-res-card.lost', { timeout: 10000 }).catch(() => issues.push(`${tag}: no defeat card`));
  await page.click('[data-a=cg-retry]'); await waitGame(); await hold();
  if (await page.evaluate(() => window.__cingoli.game.o.attempt) !== 2) issues.push(`${tag}: retry did not count the attempt`);
  await page.evaluate(() => window.__cingoli.game.togglePause(false)); await page.keyboard.press('Escape'); await page.click('[data-a=cg-quit]'); await page.waitForSelector('.cg-menu');

  // ───── Battaglia (2 players: bot vs CPU), Squadre (4 CPU/bots), Sfida
  const battle = async (mode, seats, name) => {
    await page.evaluate(([m, s]) => { const k = JSON.parse(localStorage.getItem('baso_cingoli_v1')); k.mode = m; k.seats = s; k.n = 3; k.target = 2; k.arena = 2; localStorage.setItem('baso_cingoli_v1', JSON.stringify(k)); }, [mode, seats]);
    await page.evaluate(() => window.__apex.App.go('cingoli', { from: 'launcher' }));
    await page.waitForSelector('[data-a=cg-play]'); await page.click('[data-a=cg-play]');
    await waitGame(); await hold();
    await page.evaluate(() => { const h = window.__cingoli; h.sim.tanks.forEach((t, i) => { if (t.pi >= 0) h.sim.autopilot(i); }); });
    await step(6); await page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
    await page.evaluate(() => { const h = window.__cingoli; for (let i = 0; i < 30 * 600 && !h.game.over; i++) h.step(1 / 30); for (let i = 0; i < 90; i++) h.step(1 / 30); h.render(); });
    await page.waitForSelector('.cg-res-card', { timeout: 10000 }).catch(() => issues.push(`${tag}: no ${name} results`));
    await page.screenshot({ path: `${OUT}/${tag}-${name}-result.png` });
    const info = await page.evaluate(() => { const s = window.__cingoli.sim; return { state: s.state, wins: s.wins.slice(), teams: s.tanks.map((t) => t.team) }; });
    if (info.state !== 'over') issues.push(`${tag}: ${name} did not finish (${info.state})`);
    await page.click('[data-a=cg-back]'); await page.waitForSelector('.cg-menu');
  };
  if (C.name === 'desktop' || C.name === 'phone-portrait') await battle('battaglia', ['mouse', 'cpu', 'cpu', 'cpu'], 'battaglia');
  if (C.name === 'desktop' || C.name === 'tablet') await battle('squadre', ['kb1', 'kb2', 'cpu', 'cpu'], 'squadre');
  if (C.name === 'phone-landscape' || C.name === 'desktop') {
    await page.click('[data-a=cg-mode][data-id=sfida]'); await page.click('[data-a=cg-play]'); await waitGame(); await hold();
    await page.evaluate(() => { const h = window.__cingoli; h.sim.autopilot(0); });
    await step(5); await page.screenshot({ path: `${OUT}/${tag}-sfida.png` });
    await page.evaluate(() => { const h = window.__cingoli; for (let i = 0; i < 30 * 120 && !h.game.over; i++) h.step(1 / 30); for (let i = 0; i < 90; i++) h.step(1 / 30); h.render(); });
    await page.waitForSelector('.cg-res-card', { timeout: 10000 }).catch(() => issues.push(`${tag}: no daily results`));
    const d = (await store()).daily; if (d?.done !== true && !(await page.$('.cg-res-card.lost'))) issues.push(`${tag}: daily not saved`);
    await page.screenshot({ path: `${OUT}/${tag}-sfida-result.png` });
  }
  // quick start from the hub entry (deep link) and a real-time second of the live loop
  await page.goto(BASE + '?game=cingoli'); await page.waitForSelector('.cg-menu');
  await page.evaluate(() => window.__apex.App.go('cingoli', { from: 'launcher', mode: 'campagna', quick: 1 }));
  await waitGame(); await page.waitForFunction(() => window.__cingoli.sim.tick >= 5, null, { timeout: 30000 }).catch(() => {});
  const live = await page.evaluate(() => ({ tick: window.__cingoli.sim.tick, st: window.__cingoli.sim.state }));
  if (live.tick < 5) issues.push(`${tag}: live loop does not advance (tick ${live.tick})`);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.error('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('cingoli e2e ok');
