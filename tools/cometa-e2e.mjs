// Cometa browser test: hub tile, menu tabs and sub-pages at every size (no horizontal overflow), a campaign
// mission flown with keyboard + mouse joystick, pause, a forced win with results and store update, next mission,
// the daily challenge, a capital ship (frigate) on screen, 2-player split screen, the touch stick + buttons on a
// phone in portrait and a skirmish on a phone in landscape. Headless WebGL is slow, so the loop is held and the
// test drives window.__cometa.step(dt), rendering only for screenshots. Zero console errors allowed.
//   npx vite build && npx vite preview --port 4693 --strictPort
//   node tools/cometa-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { installPadStub, setPad } from './gamepad-stub.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4693/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'cometa-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|GL_CLOSE_PATH/i;
const issues = [];
const check = (c, msg) => { if (!c) issues.push(msg); else if (process.env.V) console.log('ok  ', msg); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high' },
  { name: 'phone-portrait', vp: [390, 844], tier: 'low', touch: true, mobile: true },
  { name: 'phone-landscape', vp: [844, 390], tier: 'med', touch: true, mobile: true },
];
const only = process.env.ONLY;
const STORE = { stars: { 1: 3, 2: 2, 3: 3, 4: 1, 5: 1 }, mission: 4, kills: 120, games: 9 };

const steps = (page, sec, extra) => page.evaluate(([sec, extra]) => {
  const h = window.__cometa; h.hold = true;
  const t0 = performance.now();
  for (let i = 0; i < Math.round(sec * 60); i++) {
    if (extra === 'heal') for (let k = 0; k < h.sim.np; k++) { const s = h.sim.S[k]; if (s.alive) s.hp = Math.max(s.hp, s.maxHp * 0.7); }
    h.step(1 / 60);
  }
  h.render();
  const S = h.sim;
  return { ms: Math.round(performance.now() - t0), state: S.state, t: S.t, wave: S.wave, kills: S.kills, score: S.score, bolts: S.B.n, np: S.np,
    ships: S.S.slice(0, S.np).map((s) => ({ x: s.x, y: s.y, z: s.z, fx: s.fx, fy: s.fy, fz: s.fz, hp: s.hp, alive: s.alive, tgt: s.tgt, spd: s.spd, miss: s.miss, rollT: s.rollT })) };
}, [sec, extra]);
const waitGame = (page) => page.waitForFunction(() => window.__cometa?.game?.view && window.__cometa.sim && window.__cometa.game.hud, null, { timeout: 60000 });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('baso_cometa_v1') || '{}'));
async function forceEnd(page, won) {
  await page.evaluate((w) => { const h = window.__cometa; h.game.o.endDelay = 50; h.sim.finish(w); h.step(1 / 60); h.step(1 / 60); h.render(); }, won);
  await page.waitForSelector('.cm-res', { timeout: 8000 });
  await page.waitForTimeout(900);
}
async function quitRun(page) {
  await page.evaluate(() => window.__cometa.game.togglePause(true));
  await page.waitForSelector('.cm-pause [data-a=cm-quit]');
  await page.click('.cm-pause [data-a=cm-quit]');
  await page.waitForSelector('.cm-menu');
}
// HUD sanity: nothing of the per-view HUD sticks out of its view, the reticle is inside the view
const hudCheck = (page) => page.evaluate(() => {
  const vps = [...document.querySelectorAll('.cm-vp')].map((v) => {
    const r = v.getBoundingClientRect(), d = v.querySelector('.cm-dash').getBoundingClientRect(), ret = v.querySelector('.cm-ret').getBoundingClientRect();
    return { w: r.width, h: r.height, dashIn: d.left >= r.left - 1 && d.right <= r.right + 1 && d.bottom <= r.bottom + 1 && d.top >= r.top - 1, retIn: ret.left >= r.left && ret.right <= r.right && ret.top >= r.top && ret.bottom <= r.bottom };
  });
  const top = document.querySelector('.cm-top').getBoundingClientRect();
  return { vps, topIn: top.left >= 0 && top.right <= innerWidth + 1 };
});

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  if (C.name === 'desktop') await installPadStub(page);
  page.on('pageerror', (e) => issues.push(`${C.name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${C.name} console: ${m.text()}`); });
  await page.addInitScript(([c, st]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem('baso_cometa_v1')) localStorage.setItem('baso_cometa_v1', JSON.stringify(st));
  }, [C, STORE]);

  if (C.name === 'desktop') {
    await page.goto(BASE);
    await page.waitForTimeout(1500);
    const tile = await page.evaluate(() => !!document.querySelector('[data-id="cometa"], [data-game="cometa"]') || document.body.innerText.includes('Cometa'));
    check(tile, `${C.name}: Cometa appears in the hub`);
  }
  await page.goto(BASE + '?game=cometa');
  await page.waitForSelector('.cm-menu [data-a=cm-go-mission]', { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${C.name}-home.png`, fullPage: C.name !== 'desktop' });
  check(await overflow(page) <= 2, `${C.name}: menu does not overflow horizontally`);
  for (const t of ['hangar', 'comandi']) {
    await page.click(`[data-a=cm-tab][data-id=${t}]`); await page.waitForTimeout(120);
    const ov = await overflow(page); check(ov <= 2, `${C.name}: ${t} tab does not overflow (${ov})`);
    if (C.name !== 'phone-landscape') await page.screenshot({ path: `${OUT}/${C.name}-${t}.png`, fullPage: true });
  }
  await page.click('[data-a=cm-tab][data-id=gioca]');
  for (const m of ['campagna', 'schermaglia', 'sopravvivenza', 'duo']) {
    await page.click(`[data-a=cm-mode][data-id=${m}]`); await page.waitForTimeout(120);
    const ov = await overflow(page); check(ov <= 2, `${C.name}: ${m} page does not overflow (${ov})`);
    if (C.name !== 'phone-landscape') await page.screenshot({ path: `${OUT}/${C.name}-${m}.png`, fullPage: true });
    await page.click('[data-a=cm-mode][data-id=home]');
  }

  if (C.name === 'desktop') {
    // hangar: a locked hull refuses, an unlocked one (8 stars → Falco) is picked, a paint
    await page.click('[data-a=cm-tab][data-id=hangar]');
    await page.click('[data-a=cm-hull][data-id=testuggine]'); await page.waitForTimeout(80);
    check((await store(page)).hull !== 'testuggine', 'desktop: a locked hull cannot be picked');
    await page.click('[data-a=cm-hull][data-id=falco]'); await page.waitForTimeout(80);
    check((await store(page)).hull === 'falco', 'desktop: an unlocked hull is picked');
    await page.click('[data-a=cm-paint][data-id=oro]'); await page.waitForTimeout(80);
    check((await store(page)).paint === 'oro', 'desktop: paint picked');
    await page.click('[data-a=cm-hull][data-id=rondine]');

    // campaign mission 4 with keyboard + mouse
    await page.click('[data-a=cm-tab][data-id=gioca]');
    await page.click('[data-a=cm-mode][data-id=campagna]');
    await page.click('.cm-m[data-id="4"]');
    await page.click('.cm-go [data-a=cm-go-mission]');
    await waitGame(page);
    let r = await steps(page, 2.4);
    check(r.state === 'play', `desktop: mission starts (${r.state})`);
    // mouse joystick: cursor above the centre pitches the nose up
    const fy0 = r.ships[0].fy;
    await page.mouse.move(720, 450 - 220);
    r = await steps(page, 0.7);
    check(r.ships[0].fy > fy0 + 0.15, `desktop: the mouse above centre pitches up (${fy0.toFixed(2)} -> ${r.ships[0].fy.toFixed(2)})`);
    check(await page.evaluate(() => getComputedStyle(document.querySelector('.cm-cur')).display !== 'none'), 'desktop: the mouse joystick cursor is drawn');
    await page.mouse.move(720, 450);
    // fire with the left button
    await page.mouse.down();
    r = await steps(page, 0.4);
    await page.mouse.up();
    check(r.bolts > 0, `desktop: the left button fires (${r.bolts} bolts)`);
    // boost, dodge
    const sp0 = r.ships[0].spd;
    await page.keyboard.down('Space'); r = await steps(page, 0.8); await page.keyboard.up('Space');
    check(r.ships[0].spd > sp0 + 10, `desktop: Space boosts (${sp0.toFixed(0)} -> ${r.ships[0].spd.toFixed(0)})`);
    await page.keyboard.down('KeyE'); r = await steps(page, 0.1); await page.keyboard.up('KeyE');
    check(r.ships[0].rollT > 0, 'desktop: E starts a barrel roll');
    // fight a while on the autopilot driven through the virtual input (keeps the test short), then look
    await page.evaluate(() => { const g = window.__cometa.game; g.input.seats[0] = 'cpu'; });
    r = await steps(page, 14, 'heal');
    await page.evaluate(() => { const g = window.__cometa.game; g.input.seats[0] = 'auto'; });
    r = await steps(page, 0.1);
    await page.screenshot({ path: `${OUT}/desktop-play.png` });
    check(r.kills > 0, `desktop: Corsari are being shot down (${r.kills})`);
    const hc = await hudCheck(page);
    check(hc.vps[0].dashIn && hc.topIn, `desktop: the HUD fits (${JSON.stringify(hc)})`);
    // pause with Escape
    await page.keyboard.press('Escape');
    await page.waitForSelector('.cm-pause', { timeout: 3000 }).catch(() => issues.push('desktop: Escape did not pause'));
    await page.screenshot({ path: `${OUT}/desktop-pause.png` });
    const tp = (await steps(page, 1)).t, tp2 = (await steps(page, 1)).t;
    check(tp === tp2, 'desktop: the game is frozen while paused');
    check(await page.evaluate(() => !document.getElementById('cm-root').classList.contains('dz-root')), 'desktop: dz-root is off while paused');
    await page.click('[data-a=cm-resume]');
    check(await page.evaluate(() => !document.querySelector('.cm-pause') && !window.__cometa.game.paused && document.getElementById('cm-root').classList.contains('dz-root')), 'desktop: resume');
    // forced win → results and store
    await forceEnd(page, true);
    await page.screenshot({ path: `${OUT}/desktop-results.png` });
    const st2 = await store(page);
    check(st2.stars?.[4] >= 1 && st2.games === STORE.games + 1 && st2.mission === 5, `desktop: the win is saved (stars ${st2.stars?.[4]}, games ${st2.games}, mission ${st2.mission})`);
    check(await page.evaluate(() => !!document.querySelector('.cm-res [data-a=cm-next][data-id="5"]')), 'desktop: results offer the next mission');
    await page.click('[data-a=cm-next]');
    await waitGame(page);
    r = await steps(page, 1);
    check(r.state === 'intro' || r.state === 'play', 'desktop: next mission starts');
    await quitRun(page);
    // daily
    if (await page.$('[data-a=cm-mode][data-id=home]')) await page.click('[data-a=cm-mode][data-id=home]');
    await page.click('.cm-daily [data-a=cm-daily]');
    await waitGame(page);
    await page.evaluate(() => { window.__cometa.game.input.seats[0] = 'cpu'; });
    r = await steps(page, 8, 'heal');
    const tw = await page.evaluate(() => window.__cometa.sim.twist);
    check(r.state === 'play' && tw, `desktop: the daily runs with its twist (${tw})`);
    await page.screenshot({ path: `${OUT}/desktop-daily.png` });
    await forceEnd(page, false);
    const st3 = await store(page);
    check(st3.daily?.done, 'desktop: the daily is recorded');
    await page.click('[data-a=cm-back]');
    await page.waitForSelector('.cm-menu');
    // the frigate: mission 6 on the autopilot, fly until it is on screen
    await page.evaluate(() => window.__cometaPlay({ mode: 'campagna', mission: 6, seed: 506, seats: ['cpu'] }));
    await waitGame(page);
    r = await steps(page, 20, 'heal');
    const cap = await page.evaluate(() => { const S = window.__cometa.sim, c = S.C.find((x) => x.kind === 'fregata'); return c ? { on: c.on, hp: c.hp, subs: c.subs.filter((u) => u.alive).length } : null; });
    check(cap?.on, `desktop: the frigate is in play (${JSON.stringify(cap)})`);
    await page.screenshot({ path: `${OUT}/desktop-frigate.png` });
    await quitRun(page);
    // 2 players split screen (keyboard + keyboard), co-op vs bots
    await page.click('[data-a=cm-mode][data-id=duo]');
    await page.screenshot({ path: `${OUT}/desktop-duo-setup.png`, fullPage: true });
    await page.click('[data-a=cm-go-duo]');
    await waitGame(page);
    r = await steps(page, 2.5);
    check(r.np === 2, `desktop: 2 pilots (${r.np})`);
    check(await page.evaluate(() => document.querySelectorAll('.cm-vp').length === 2 && window.__cometa.game.view.vps.length === 2), 'desktop: two views');
    const p2y = r.ships[1].fy;
    await page.keyboard.down('KeyI'); r = await steps(page, 0.7); await page.keyboard.up('KeyI');
    check(r.ships[1].fy > p2y + 0.15, `desktop: P2 (IJKL) pitches up (${p2y.toFixed(2)} -> ${r.ships[1].fy.toFixed(2)})`);
    await page.evaluate(() => { const g = window.__cometa.game; g.input.seats = ['cpu', 'cpu']; });
    r = await steps(page, 10, 'heal');
    await page.screenshot({ path: `${OUT}/desktop-split.png` });
    const hs = await hudCheck(page);
    check(hs.vps.length === 2 && hs.vps.every((v) => v.dashIn), `desktop: split HUD fits (${JSON.stringify(hs)})`);
    await forceEnd(page, true);
    await page.screenshot({ path: `${OUT}/desktop-split-results.png` });
    await page.click('[data-a=cm-back]');
    await page.waitForSelector('.cm-menu');
    // a controller on index 1 (index 0 empty): left stick steers, RT fires, A boosts, Start pauses and resumes
    await page.evaluate(() => window.__cometaPlay({ mode: 'sopravvivenza' }));
    await waitGame(page);
    r = await steps(page, 2.4);
    const pfy = r.ships[0].fy;
    await setPad(page, 1, { axes: [0, -1, 0, 0] });
    r = await steps(page, 0.7);
    check(r.ships[0].fy > pfy + 0.15, `desktop: pad left stick pitches up (${pfy.toFixed(2)} -> ${r.ships[0].fy.toFixed(2)})`);
    const psp = r.ships[0].spd;
    await setPad(page, 1, { buttons: [0, 7] });
    r = await steps(page, 0.8);
    check(r.ships[0].spd > psp + 10 && r.bolts > 0, `desktop: pad A boosts and RT fires (${psp.toFixed(0)} -> ${r.ships[0].spd.toFixed(0)}, ${r.bolts} bolts)`);
    await setPad(page, 1, {}); await steps(page, 0.1);
    await setPad(page, 1, { buttons: [9] }); await steps(page, 0.1); await setPad(page, 1, {}); await steps(page, 0.1);
    check(await page.evaluate(() => window.__cometa.game.paused && !!document.querySelector('.cm-pause')), 'desktop: pad Start pauses');
    await setPad(page, 1, { buttons: [9] }); await steps(page, 0.1); await setPad(page, 1, {}); await steps(page, 0.1);
    check(await page.evaluate(() => !window.__cometa.game.paused), 'desktop: pad Start resumes (polled while paused)');
    await setPad(page, 1, { remove: true });
    await quitRun(page);
  }

  if (C.name === 'phone-portrait') {
    // survival with the touch stick and buttons
    await page.click('[data-a=cm-mode][data-id=sopravvivenza]');
    await page.click('[data-a=cm-go-surv]');
    await waitGame(page);
    let r = await steps(page, 2.4);
    check(await page.evaluate(() => !!document.querySelector('.cm-touch .cm-tz') && !!document.querySelector('.cm-tb-fire')), 'phone-portrait: touch controls shown');
    const fy0 = r.ships[0].fy;
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    await touch('touchStart', [{ x: 100, y: 640, id: 1 }]);
    await touch('touchMove', [{ x: 100, y: 580, id: 1 }]);
    r = await steps(page, 0.7);
    check(r.ships[0].fy > fy0 + 0.15, `phone-portrait: stick up pitches up (${fy0.toFixed(2)} -> ${r.ships[0].fy.toFixed(2)})`);
    await page.screenshot({ path: `${OUT}/phone-portrait-stick.png` });
    await touch('touchEnd', []);
    const b = await page.evaluate(() => { const r = document.querySelector('.cm-tb-boost').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const sp0 = r.ships[0].spd;
    await touch('touchStart', [{ x: b[0], y: b[1], id: 2 }]);
    r = await steps(page, 0.8);
    await touch('touchEnd', []);
    check(r.ships[0].spd > sp0 + 10, `phone-portrait: Turbo button boosts (${sp0.toFixed(0)} -> ${r.ships[0].spd.toFixed(0)})`);
    // auto fire: fly on the autopilot steering but with the touch record (auto fire on) for a while
    await page.evaluate(() => { window.__cometa.game.input.seats[0] = 'cpu'; });
    r = await steps(page, 12, 'heal');
    await page.evaluate(() => { window.__cometa.game.input.seats[0] = 'auto'; });
    r = await steps(page, 0.1);
    await page.screenshot({ path: `${OUT}/phone-portrait-play.png` });
    const hc = await hudCheck(page);
    check(hc.vps[0].dashIn && hc.topIn, `phone-portrait: HUD fits (${JSON.stringify(hc)})`);
    const overlap = await page.evaluate(() => { const a = document.querySelector('.cm-dash').getBoundingClientRect(); return [...document.querySelectorAll('.cm-tb')].some((b) => { const q = b.getBoundingClientRect(); return !(q.right < a.left || q.left > a.right || q.bottom < a.top || q.top > a.bottom); }); });
    check(!overlap, 'phone-portrait: the dashboard does not sit under the touch buttons');
    await forceEnd(page, false);
    await page.screenshot({ path: `${OUT}/phone-portrait-results.png`, fullPage: true });
    check((await store(page)).best?.waves >= 0, 'phone-portrait: survival recorded');
    await page.click('[data-a=cm-back]');
    await page.waitForSelector('.cm-menu');
  }

  if (C.name === 'phone-landscape') {
    // skirmish (teams) in landscape
    await page.click('[data-a=cm-mode][data-id=schermaglia]');
    await page.click('[data-a=cm-sk][data-k=kind][data-id=squadre]');
    await page.click('[data-a=cm-go-sk]');
    await waitGame(page);
    await page.evaluate(() => { window.__cometa.game.input.seats[0] = 'cpu'; });
    let r = await steps(page, 14, 'heal');
    await page.evaluate(() => { window.__cometa.game.input.seats[0] = 'auto'; });
    r = await steps(page, 0.1);
    check(r.state === 'play', `phone-landscape: skirmish running (${r.state})`);
    await page.screenshot({ path: `${OUT}/phone-landscape-play.png` });
    const hc = await hudCheck(page);
    check(hc.vps[0].dashIn && hc.topIn, `phone-landscape: HUD fits (${JSON.stringify(hc)})`);
    const overlap = await page.evaluate(() => { const a = document.querySelector('.cm-dash').getBoundingClientRect(); return [...document.querySelectorAll('.cm-tb')].some((b) => { const q = b.getBoundingClientRect(); return !(q.right < a.left || q.left > a.right || q.bottom < a.top || q.top > a.bottom); }); });
    check(!overlap, 'phone-landscape: the dashboard does not sit under the touch buttons');
    await forceEnd(page, true);
    await page.screenshot({ path: `${OUT}/phone-landscape-results.png` });
    check((await store(page)).sk?.games >= 1, 'phone-landscape: skirmish recorded');
  }
  await ctx.close();
}
await browser.close();
if (issues.length) { console.error(`FAILED ${issues.length}:\n  ` + issues.join('\n  ')); process.exit(1); }
console.log('OK cometa e2e');
