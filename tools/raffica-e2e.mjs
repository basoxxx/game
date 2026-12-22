// Raffica browser test: hub tile, menu tabs at every size, shop (cosmetic + perk), a campaign mission with
// keyboard + mouse, level-up card pick, pause, a forced win with results and store update, the daily
// challenge, 2-player co-op on a tablet, touch twin sticks on a phone (portrait) and survival on a phone in
// landscape. Headless WebGL is slow, so the loop is held and the test drives window.__raffica.step(dt),
// rendering only for screenshots. Zero console errors allowed.
//   npx vite build && npx vite preview --port 4691 --strictPort
//   node tools/raffica-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4691/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'raffica-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|GL_CLOSE_PATH/i;
const issues = [];
const check = (c, msg) => { if (!c) issues.push(msg); else if (process.env.V) console.log('ok  ', msg); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high' },
  { name: 'tablet', vp: [1024, 768], tier: 'med', touch: true },
  { name: 'phone-portrait', vp: [390, 844], tier: 'low', touch: true, mobile: true },
  { name: 'phone-landscape', vp: [844, 390], tier: 'med', touch: true, mobile: true },
];
const only = process.env.ONLY;
const STORE = { gettoni: 1500, stars: { 1: 3, 2: 2, 3: 3 }, kills: 120 };

// helpers run in the page
const steps = (page, sec, extra) => page.evaluate(([sec, extra]) => {
  const h = window.__raffica; h.hold = true;
  const t0 = performance.now();
  for (let i = 0; i < Math.round(sec * 60); i++) { if (extra === 'heal') for (const p of h.sim.players) p.hp = Math.max(p.hp, p.maxHp * 0.6); h.step(1 / 60); }
  h.render();
  const S = h.sim;
  return { ms: Math.round(performance.now() - t0), state: S.state, t: S.t, wave: S.wave, kills: S.kills, score: S.score, pb: S.pb.n, ne: S.ne, players: S.players.map((p) => ({ x: p.x, y: p.y, ax: p.aimX, ay: p.aimY, hp: p.hp, alive: p.alive, cards: Object.values(p.cards).reduce((a, b) => a + b, 0) })) };
}, [sec, extra]);
const waitGame = (page) => page.waitForFunction(() => window.__raffica?.game?.view && window.__raffica.sim, null, { timeout: 60000 });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('baso_raffica_v1') || '{}'));
async function levelUp(page) {
  await page.evaluate(() => { const h = window.__raffica; h.sim.level++; h.sim.pending = 1; for (let i = 0; i < 3; i++) h.step(1 / 60); });
  await page.waitForSelector('.rf-cards.on .rf-card', { timeout: 5000 });
  await page.waitForTimeout(900); // let the cards deal in
}
async function forceEnd(page, won) {
  await page.evaluate((w) => { const h = window.__raffica; h.sim.finish(w); h.step(1 / 60); h.step(1 / 60); h.render(); }, won);
  await page.waitForSelector('.rf-res', { timeout: 8000 });
  await page.waitForTimeout(900);
}
async function quitRun(page) {
  await page.evaluate(() => window.__raffica.game.togglePause(true));
  await page.waitForSelector('.rf-pause [data-a=rf-quit]');
  await page.click('.rf-pause [data-a=rf-quit]');
  await page.waitForSelector('.rf-menu');
}

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => issues.push(`${C.name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${C.name} console: ${m.text()}`); });
  await page.addInitScript(([c, st]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem('baso_raffica_v1')) localStorage.setItem('baso_raffica_v1', JSON.stringify(st));
  }, [C, STORE]);

  // hub tile
  if (C.name === 'desktop') {
    await page.goto(BASE);
    await page.waitForTimeout(1500);
    const tile = await page.evaluate(() => !!document.querySelector('[data-id="raffica"], [data-game="raffica"]') || document.body.innerText.includes('Raffica'));
    check(tile, `${C.name}: Raffica appears in the hub`);
  }
  await page.goto(BASE + '?game=raffica');
  await page.waitForSelector('.rf-menu [data-a=rf-go-mission]', { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${C.name}-home.png`, fullPage: C.name !== 'desktop' });
  check(await overflow(page) <= 2, `${C.name}: menu does not overflow horizontally`);
  for (const t of ['officina', 'aspetto', 'comandi']) {
    await page.click(`[data-a=rf-tab][data-id=${t}]`); await page.waitForTimeout(120);
    const ov = await overflow(page); check(ov <= 2, `${C.name}: ${t} tab does not overflow (${ov})`);
    if (C.name === 'desktop' || C.name === 'phone-portrait') await page.screenshot({ path: `${OUT}/${C.name}-${t}.png`, fullPage: true });
  }
  await page.click('[data-a=rf-tab][data-id=gioca]');
  for (const m of ['campagna', 'sopravvivenza', 'coop']) {
    await page.click(`[data-a=rf-mode][data-id=${m}]`); await page.waitForTimeout(120);
    const ov = await overflow(page); check(ov <= 2, `${C.name}: ${m} page does not overflow (${ov})`);
    if (C.name !== 'phone-landscape') await page.screenshot({ path: `${OUT}/${C.name}-${m}.png`, fullPage: true });
    await page.click('[data-a=rf-mode][data-id=home]');
  }

  if (C.name === 'desktop') {
    // shop: a shell and a perk
    await page.click('[data-a=rf-tab][data-id=aspetto]');
    await page.click('[data-a=rf-buy][data-k=shell][data-id=cobalto]');
    await page.waitForSelector('.modal-wrap', { timeout: 5000 }).catch(() => issues.push('desktop: no purchase dialog'));
    await page.evaluate(() => document.querySelector('.modal-wrap .btn.primary, .modal-wrap button.primary')?.click());
    await page.waitForTimeout(200);
    let st = await store(page);
    check(st.owned?.shell?.includes('cobalto') && st.shell === 'cobalto' && st.gettoni === 1380, `desktop: shell purchase (${st.gettoni}, ${st.shell})`);
    await page.click('[data-a=rf-tab][data-id=officina]');
    await page.click('[data-a=rf-perk][data-id=corazza]');
    await page.evaluate(() => document.querySelector('.modal-wrap .btn.primary, .modal-wrap button.primary')?.click());
    await page.waitForTimeout(200);
    st = await store(page);
    check(st.perks?.includes('corazza') && st.gettoni === 1320, `desktop: perk purchase (${st.gettoni}, ${st.perks})`);
    // locked weapon refuses
    await page.click('[data-a=rf-tab][data-id=gioca]'); await page.click('[data-a=rf-mode][data-id=campagna]');
    await page.click('[data-a=rf-weapon][data-id=laser]'); await page.waitForTimeout(100);
    check((await store(page)).weapon !== 'laser', 'desktop: a locked weapon cannot be picked');
    await page.click('[data-a=rf-weapon][data-id=spargi]');
    check((await store(page)).weapon === 'spargi', 'desktop: an unlocked weapon is picked (3 stars)');
    await page.click('[data-a=rf-weapon][data-id=chiodi]');

    // campaign mission 4 with keyboard + mouse
    await page.click('.rf-m[data-id="4"]');
    await page.click('.rf-go [data-a=rf-go-mission]');
    await waitGame(page);
    let r = await steps(page, 2.2);
    check(r.state === 'play', `desktop: mission starts (${r.state})`);
    const x0 = r.players[0].x;
    await page.keyboard.down('KeyD');
    r = await steps(page, 0.6);
    await page.keyboard.up('KeyD');
    check(r.players[0].x > x0 + 2, `desktop: D moves the bot right (${x0.toFixed(1)} -> ${r.players[0].x.toFixed(1)})`);
    // mouse: aim up-left of the bot and hold the button
    const pt = await page.evaluate(() => { const h = window.__raffica, p = h.sim.players[0], o = [0, 0]; h.game.view.project(p.x - 4, 0, p.y - 3, o); return o; });
    await page.mouse.move(pt[0], pt[1]);
    await page.mouse.down();
    r = await steps(page, 0.5);
    await page.mouse.up();
    const a = r.players[0];
    check(a.ax < -0.3 && a.ay < -0.2, `desktop: the mouse aims (${a.ax.toFixed(2)}, ${a.ay.toFixed(2)})`);
    check(r.pb > 0, `desktop: the mouse fires (${r.pb} bullets)`);
    // dash
    await page.keyboard.down('KeyA'); await page.keyboard.down('Space');
    await steps(page, 0.1); await page.keyboard.up('Space'); await page.keyboard.up('KeyA');
    // fight for a while: the mouse follows the nearest Guasto with the button held
    await page.mouse.down();
    for (let k = 0; k < 8; k++) {
      const q = await page.evaluate(() => { const h = window.__raffica, S = h.sim, p = S.players[0], o = [0, 0]; let best = null, bd = 1e9; for (const e of S.E) if (e.alive) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; best = e; } } h.game.view.project(best ? best.x : p.x + 3, 0, best ? best.y : p.y, o); return o; });
      await page.mouse.move(q[0], q[1]);
      r = await steps(page, 1, 'heal');
    }
    await page.mouse.up();
    await page.screenshot({ path: `${OUT}/desktop-play.png` });
    check(r.kills > 0, `desktop: Guasti are being destroyed (${r.kills})`);
    // level-up cards: pick with the mouse
    await levelUp(page);
    await page.screenshot({ path: `${OUT}/desktop-cards.png` });
    const before = (await steps(page, 0)).players[0].cards;
    await page.click('.rf-card[data-p="0"][data-k="1"]');
    r = await steps(page, 0.2);
    check(r.state !== 'choose' && r.players[0].cards === before + 1, `desktop: card picked with the mouse (${r.state}, ${before} -> ${r.players[0].cards})`);
    // keyboard pick
    await levelUp(page);
    await page.keyboard.press('Digit3');
    r = await steps(page, 0.2);
    check(r.state !== 'choose', `desktop: card picked with key 3 (${r.state})`);
    // pause with Escape, resume
    await page.keyboard.press('Escape');
    await page.waitForSelector('.rf-pause', { timeout: 3000 }).catch(() => issues.push('desktop: Escape did not pause'));
    await page.screenshot({ path: `${OUT}/desktop-pause.png` });
    const tp = (await steps(page, 1)).t;
    const tp2 = (await steps(page, 1)).t;
    check(tp === tp2, 'desktop: the game is frozen while paused');
    await page.click('[data-a=rf-resume]');
    check(await page.evaluate(() => !document.querySelector('.rf-pause') && !window.__raffica.game.paused), 'desktop: resume');
    // forced win → results and store
    const g0 = (await store(page)).gettoni;
    await forceEnd(page, true);
    await page.screenshot({ path: `${OUT}/desktop-results.png` });
    const st2 = await store(page);
    check(st2.stars?.[4] >= 1 && st2.gettoni > g0 && st2.games === 1 && st2.mission === 5, `desktop: the win is saved (stars ${st2.stars?.[4]}, gettoni ${g0} -> ${st2.gettoni}, mission ${st2.mission})`);
    check(await page.evaluate(() => !!document.querySelector('.rf-res [data-a=rf-next][data-id="5"]')), 'desktop: results offer the next mission');
    await page.click('[data-a=rf-next]');
    await waitGame(page);
    r = await steps(page, 1);
    check(r.state === 'intro' || r.state === 'play', 'desktop: next mission starts');
    await quitRun(page);
    // daily challenge (from the home page of the Gioca tab)
    if (await page.$('[data-a=rf-mode][data-id=home]')) await page.click('[data-a=rf-mode][data-id=home]');
    await page.click('.rf-daily [data-a=rf-daily]');
    await waitGame(page);
    r = await steps(page, 6, 'heal');
    const daily = await page.evaluate(() => ({ tw: window.__raffica.sim.twist, w: window.__raffica.sim.weapon(window.__raffica.sim.players[0]).id }));
    check(r.state === 'play' && daily.tw, `desktop: the daily runs with its twist (${daily.tw}, ${daily.w})`);
    await page.screenshot({ path: `${OUT}/desktop-daily.png` });
    await forceEnd(page, false);
    const st3 = await store(page);
    check(st3.daily?.done && st3.gettoni >= st2.gettoni + 50, `desktop: the daily is recorded with its bonus (${st3.gettoni})`);
    await page.click('[data-a=rf-back]');
    await page.waitForSelector('.rf-menu');
    // boss: jump straight to mission 6 and look at the Trebbia
    await page.evaluate(() => window.__rafficaPlay({ mode: 'campagna', mission: 6, seed: 1006, seats: ['cpu'] }));
    await waitGame(page);
    await page.evaluate(() => { const h = window.__raffica, S = h.sim; h.hold = true; for (let i = 0; i < 130; i++) h.step(1 / 60); S.wave = S.waveTotal - 2; for (const e of S.E) if (e.alive) S.killEnemy(e, -1, true); S.spawnQ.length = 0; });
    r = await steps(page, 14, 'heal');
    const boss = await page.evaluate(() => window.__raffica.sim.boss);
    check(!!boss, `desktop: the boss arrives (${r.state})`);
    await page.screenshot({ path: `${OUT}/desktop-boss.png` });
    await quitRun(page);
  }

  if (C.name === 'tablet') {
    // two players on one screen: touch + CPU ally
    await page.click('[data-a=rf-mode][data-id=coop]');
    await page.click('[data-a=rf-coop-n][data-id="2"]');
    await page.screenshot({ path: `${OUT}/tablet-coop-setup.png`, fullPage: true });
    await page.click('[data-a=rf-go-coop]');
    await waitGame(page);
    let r = await steps(page, 2.2);
    check(r.players.length === 2, `tablet: 2 players (${r.players.length})`);
    check(await page.evaluate(() => document.querySelectorAll('.rf-pl').length === 2 && !!document.querySelector('.rf-touch')), 'tablet: two HUD panels and the touch sticks');
    r = await steps(page, 10, 'heal');
    await page.screenshot({ path: `${OUT}/tablet-coop.png` });
    check(r.kills > 0, `tablet: co-op kills (${r.kills})`);
    await levelUp(page);
    await page.screenshot({ path: `${OUT}/tablet-coop-cards.png` });
    await page.tap('.rf-card[data-p="0"][data-k="0"]');
    r = await steps(page, 0.3);
    check(r.state !== 'choose', `tablet: both seats picked (human tap + CPU) (${r.state})`);
    // a downed player gets back up
    await page.evaluate(() => { const S = window.__raffica.sim; S.players[1].hp = 1; S.hurtPlayer ? S.hurtPlayer(S.players[1], 50, 'test') : (S.players[1].hp = 0); });
    r = await steps(page, 6, 'heal');
    check(r.players.every((p) => p.alive), 'tablet: co-op players survive / revive');
    await quitRun(page);
  }

  if (C.name === 'phone-portrait') {
    await page.click('.rf-hero [data-a=rf-go-mission]');
    await waitGame(page);
    let r = await steps(page, 2.2);
    check(await page.evaluate(() => !!document.querySelector('.rf-touch .rf-tz-l')), 'phone: touch sticks are shown');
    // drag the left stick to the right with touch pointer events
    const x0 = r.players[0].x;
    await page.evaluate(() => {
      const z = document.querySelector('.rf-tz-l'), R = z.getBoundingClientRect(), x = R.left + R.width * 0.5, y = R.top + R.height * 0.6;
      const ev = (type, dx) => z.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x + dx, clientY: y, bubbles: true, cancelable: true, isPrimary: true }));
      ev('pointerdown', 0); ev('pointermove', 50); window.__rfTouchUp = () => ev('pointerup', 50);
    });
    r = await steps(page, 0.6);
    await page.evaluate(() => window.__rfTouchUp());
    check(r.players[0].x > x0 + 1.5, `phone: the touch stick moves the bot (${x0.toFixed(1)} -> ${r.players[0].x.toFixed(1)})`);
    // virtual record override (online / tests path)
    await page.evaluate(() => { window.__raffica.game.input.virt[0] = { mx: 0, my: -1, ax: 0, ay: -1, fire: true }; });
    const y0 = r.players[0].y; r = await steps(page, 0.5);
    check(r.players[0].y < y0 - 1 && r.pb > 0, 'phone: a virtual input record drives the seat');
    await page.evaluate(() => { window.__raffica.game.input.virt[0] = null; });
    // auto-aim (portrait default) fires on its own
    r = await steps(page, 8, 'heal');
    await page.screenshot({ path: `${OUT}/phone-portrait-play.png` });
    check(r.kills > 0, `phone: auto-aim kills on its own (${r.kills})`);
    await levelUp(page);
    await page.screenshot({ path: `${OUT}/phone-portrait-cards.png` });
    check(await overflow(page) <= 2, 'phone: cards fit');
    await page.tap('.rf-card[data-p="0"][data-k="2"]');
    await steps(page, 0.2);
    await page.tap('.rf-pausebtn');
    await page.waitForSelector('.rf-pause', { timeout: 3000 }).catch(() => issues.push('phone: the pause button did not pause'));
    await page.screenshot({ path: `${OUT}/phone-portrait-pause.png` });
    await page.tap('[data-a=rf-resume]');
    await forceEnd(page, false);
    await page.screenshot({ path: `${OUT}/phone-portrait-results.png`, fullPage: true });
    check(await overflow(page) <= 2, 'phone: results fit');
    await page.tap('[data-a=rf-back]');
    await page.waitForSelector('.rf-menu');
  }

  if (C.name === 'phone-landscape') {
    await page.click('[data-a=rf-mode][data-id=sopravvivenza]');
    await page.click('[data-a=rf-arena][data-id=reattore]');
    await page.click('[data-a=rf-go-surv]');
    await waitGame(page);
    const r = await steps(page, 12, 'heal');
    check((r.state === 'play' || r.state === 'choose') && r.wave >= 0, `landscape: survival runs (${r.state}, wave ${r.wave})`); // clearing a wave may open the cards
    await page.screenshot({ path: `${OUT}/phone-landscape-play.png` });
    await forceEnd(page, false);
    await page.screenshot({ path: `${OUT}/phone-landscape-results.png` });
    const st = await store(page);
    check(st.best?.reattore, 'landscape: survival record saved');
    await page.tap('[data-a=rf-back]');
  }
  // timing sample for the record
  console.log(`${C.name}: done`);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.map((s) => ' - ' + s).join('\n')); process.exit(1); }
console.log(`OK: no issues (screens in ${OUT}/)`);
