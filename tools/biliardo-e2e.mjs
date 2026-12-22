// Biliardo Baso browser test: hub tile, menu tabs without overflow (desktop, tablet, phone portrait, phone
// landscape), Palla 8 against the CPU with mouse (ball in hand, hover aim, pull-back shot) and keyboard
// (Space charge), the CPU's turn, pause, a forced end with results and the store, a trick shot solved with its
// stored solution (+ store), the daily trick from the hub deep link, 5 birilli in two on a phone with touch
// (power bar drag), controller aim + A hold/release on desktop, two-page online over BroadcastChannel.
// Headless WebGL is slow, so the loop is held and the test drives window.__biliardo.step(dt).
// Zero console errors allowed.
//   npx vite build && npx vite preview --port 4693 --strictPort
//   node tools/biliardo-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { installPadStub, setPad } from './gamepad-stub.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4693/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'biliardo-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|GL_CLOSE_PATH|peerjs|PeerJS|0\.peerjs|ERR_NAME_NOT_RESOLVED|net::ERR|WebSocket/i;
const issues = [];
const check = (c, msg) => { if (!c) issues.push(msg); else if (process.env.V) console.log('ok  ', msg); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high' },
  { name: 'tablet', vp: [1024, 768], tier: 'med', touch: true, menuOnly: true },
  { name: 'phone-portrait', vp: [390, 844], tier: 'low', touch: true, mobile: true },
  { name: 'phone-landscape', vp: [844, 390], tier: 'med', touch: true, mobile: true, menuOnly: true },
];
const only = process.env.ONLY;
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('baso_biliardo_v1') || '{}'));
const waitGame = (page) => page.waitForFunction(() => window.__biliardo?.game?.view && window.__biliardo.game.match, null, { timeout: 60000 });
const steps = (page, sec) => page.evaluate((sec) => { const h = window.__biliardo; h.hold = true; for (let i = 0; i < Math.round(sec * 60); i++) h.step(1 / 60); return h.state(); }, sec);
const shot = async (page, name) => { await page.evaluate(() => window.__biliardo.render()); await page.screenshot({ path: `${OUT}/${name}.png` }); };
// run until the phase leaves `ph` (or a max time)
async function until(page, pred, max = 30) {
  for (let t = 0; t < max; t += 1) { const s = await steps(page, 1); if (await page.evaluate(pred)) return s; }
  return page.evaluate(() => window.__biliardo.state());
}
async function newCtx(C, pad = false) {
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => issues.push(`${C.name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${C.name} console: ${m.text()}`); });
  await page.addInitScript((c) => { localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false })); }, C);
  if (pad) await installPadStub(page);
  return { ctx, page };
}

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const { ctx, page } = await newCtx(C, C.name === 'desktop');
  if (C.name === 'desktop') {
    await page.goto(BASE); await page.waitForTimeout(1500);
    check(await page.evaluate(() => !!document.querySelector('[data-id="biliardo"], [data-game="biliardo"]') || document.body.innerText.includes('Biliardo Baso')), 'desktop: Biliardo Baso appears in the hub');
  }
  await page.goto(BASE + '?game=biliardo');
  await page.waitForSelector('.bl-menu [data-a=bl-play]', { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${C.name}-menu.png`, fullPage: C.name !== 'desktop' });
  check(await overflow(page) <= 2, `${C.name}: menu does not overflow`);
  for (const t of ['tiri', 'regole']) {
    await page.click(`[data-a=bl-tab][data-id=${t}]`); await page.waitForTimeout(150);
    const ov = await overflow(page); check(ov <= 2, `${C.name}: ${t} tab does not overflow (${ov})`);
    if (!C.menuOnly) await page.screenshot({ path: `${OUT}/${C.name}-${t}.png`, fullPage: true });
  }
  await page.click('[data-a=bl-tab][data-id=gioca]');
  for (const o of ['2p', 'online', 'cpu']) { await page.click(`[data-a=bl-opp][data-v="${o}"]`); await page.waitForTimeout(80); check(await overflow(page) <= 2, `${C.name}: setup ${o} does not overflow`); }
  if (C.menuOnly) {
    // a phone on its side: the rule line, the aim buttons and the table must not cover each other
    await page.click('.bl-go [data-a=bl-play]'); await waitGame(page); await steps(page, 2);
    const clash = () => page.evaluate(() => { const r = (q) => document.querySelector(q)?.getBoundingClientRect(), n = r('.bl-need'), out = []; for (const q of ['.bl-placebtn', '.bl-fine', '.bl-spin', '.bl-power']) { const b = r(q); if (b && n && n.left < b.right && b.left < n.right && n.top < b.bottom && b.top < n.bottom) out.push(q); } return out.join(); });
    check(await clash() === '', `${C.name}: rule line clear of the controls while placing (${await clash()})`);
    await page.tap('.bl-placebtn'); await steps(page, 1);
    check(await clash() === '', `${C.name}: rule line clear of the controls while aiming (${await clash()})`);
    await shot(page, `${C.name}-aim`);
    await ctx.close(); continue;
  }

  if (C.name === 'desktop') {
    // ── Palla 8 vs CPU with mouse + keyboard
    await page.click('[data-a=bl-mode][data-id=p8]'); await page.click('[data-a=bl-level][data-v="0"]');
    await page.click('.bl-go [data-a=bl-play]');
    await waitGame(page);
    let s = await steps(page, 2);
    check(s.phase === 'place' && s.hand === 'kitchen', `desktop: the break starts with ball in hand (${s.phase})`);
    await shot(page, 'desktop-place');
    // place the cue ball with a click behind the head string
    const pt = await page.evaluate(() => { const g = window.__biliardo.game, T = g.T; const [x, y] = g.screenOf(T.head - 0.15, 0.05); const r = g.canvas.getBoundingClientRect(); return [r.left + x, r.top + y]; });
    await page.mouse.move(pt[0], pt[1]); await page.mouse.down(); await page.mouse.up();
    s = await steps(page, 0.3);
    check(s.phase === 'aim', `desktop: a click places the cue ball (${s.phase})`);
    // top view: hover aims at the rack apex
    if (s.cam !== 'top') await page.keyboard.press('KeyV');
    s = await steps(page, 1.2);
    check(s.cam === 'top', 'desktop: V switches to the top view');
    const apex = await page.evaluate(() => { const g = window.__biliardo.game, T = g.T; const [x, y] = g.screenOf(T.foot, 0); const r = g.canvas.getBoundingClientRect(); return [r.left + x, r.top + y]; });
    await page.mouse.move(apex[0], apex[1]);
    s = await steps(page, 0.2);
    check(Math.abs(s.aimA) < 0.12, `desktop: hover aims at the rack (${s.aimA.toFixed(3)})`);
    await shot(page, 'desktop-aim-top');
    await page.keyboard.press('KeyV'); s = await steps(page, 1.2);
    await shot(page, 'desktop-aim-3d');
    // spin: click the top of the spin ball
    const sp = await page.locator('.bl-spin').boundingBox();
    await page.mouse.click(sp.x + sp.width / 2, sp.y + sp.height * 0.2);
    s = await steps(page, 0.1);
    check(s.spin.b > 0.4 && Math.abs(s.spin.a) < 0.15, `desktop: the spin ball sets follow (${JSON.stringify(s.spin)})`);
    await page.keyboard.press('KeyC');
    // Space: hold to charge, release to shoot
    await page.keyboard.down('Space'); await steps(page, 0.9); await page.keyboard.up('Space');
    s = await steps(page, 0.4);
    check(s.phase === 'roll' || s.shotN === 1, `desktop: Space hold + release shoots (${s.phase}, power ${s.power.toFixed(2)})`);
    await shot(page, 'desktop-roll');
    s = await until(page, () => { const s = window.__biliardo.state(); return s.shotN >= 1 && s.phase !== 'roll' && s.phase !== 'settle'; });
    check(s.shotN === 1, `desktop: the break resolves (${s.msg})`);
    await shot(page, 'desktop-after-break');
    // play on until the CPU has shot at least once
    for (let k = 0; k < 6; k++) {
      s = await page.evaluate(() => window.__biliardo.state());
      if (s.turn === 1 || s.over) break;
      if (s.phase === 'place') await page.evaluate(() => window.__biliardo.game.confirmPlace());
      if (s.phase === 'aim') {
        // pull back from the cue ball with the mouse in the top view
        if (s.cam !== 'top') { await page.keyboard.press('KeyV'); await steps(page, 1); }
        const c = await page.evaluate(() => { const g = window.__biliardo.game; const [cx, cz] = g.cuePos(); const [dx, dz] = g.dir(); const a = g.screenOf(cx, cz), b = g.screenOf(cx - dx * 0.25, cz - dz * 0.25); const r = g.canvas.getBoundingClientRect(); return [r.left + a[0], r.top + a[1], r.left + b[0], r.top + b[1]]; });
        await page.mouse.move(c[0], c[1]); await page.mouse.down(); await page.mouse.move((c[0] + c[2]) / 2, (c[1] + c[3]) / 2, { steps: 3 }); await page.mouse.move(c[2], c[3], { steps: 3 });
        await steps(page, 0.05); await shot(page, 'desktop-pull'); await page.mouse.up();
      }
      await until(page, () => { const s = window.__biliardo.state(); return s.phase !== 'roll' && s.phase !== 'settle'; }, 25);
    }
    s = await page.evaluate(() => window.__biliardo.state());
    if (s.turn === 1 && !s.over) {
      await steps(page, 0.7); await shot(page, 'desktop-cpu-aim');
      const n0 = s.shotN;
      s = await until(page, (n) => window.__biliardo.state().shotN > 0 && window.__biliardo.state().phase !== 'cpu' && window.__biliardo.state().phase !== 'cpu-aim' && window.__biliardo.state().phase !== 'roll' && window.__biliardo.state().phase !== 'settle', 40);
      check(s.shotN > n0, `desktop: the CPU takes its shot (${s.shotN}, ${s.msg})`);
    } else check(true, 'desktop: (cpu turn skipped)');
    // pause
    await page.keyboard.press('Escape'); await page.waitForSelector('.bl-pause', { timeout: 4000 });
    await page.screenshot({ path: `${OUT}/desktop-pause.png` });
    check(await page.evaluate(() => !document.getElementById('bl-root').classList.contains('dz-root')), 'desktop: pause gives the pad back to the menus (no dz-root)');
    await page.click('.bl-pause [data-bl=resume]');
    check(await page.evaluate(() => !window.__biliardo.state().paused && document.getElementById('bl-root').classList.contains('dz-root')), 'desktop: resume');
    // controller: stick aims, A hold/release shoots (pad at index 1)
    await until(page, () => { const s = window.__biliardo.state(); return s.over || (s.turn === 0 && (s.phase === 'aim' || s.phase === 'place')); }, 60);
    s = await page.evaluate(() => window.__biliardo.state());
    if (!s.over) {
      if (s.phase === 'place') { await setPad(page, 1, { buttons: [0] }); await steps(page, 0.1); await setPad(page, 1, {}); await steps(page, 0.1); }
      s = await steps(page, 0.1);
      const a0 = s.aimA;
      await setPad(page, 1, { axes: [0.9, 0, 0, 0] }); s = await steps(page, 0.5); await setPad(page, 1, {});
      check(Math.abs(s.aimA - a0) > 0.1, `desktop: the left stick aims (${a0.toFixed(2)} -> ${s.aimA.toFixed(2)})`);
      const n0 = s.shotN;
      await setPad(page, 1, { buttons: [0] }); await steps(page, 0.6); await setPad(page, 1, {});
      s = await steps(page, 0.3);
      check(s.phase === 'roll' || s.shotN > n0, `desktop: A hold + release shoots (${s.phase})`);
      await setPad(page, 1, { buttons: [9] }); await steps(page, 0.1); await setPad(page, 1, {}); s = await steps(page, 0.1);
      check(s.paused, 'desktop: Start pauses');
      await setPad(page, 1, { buttons: [9] }); await steps(page, 0.1); await setPad(page, 1, {}); s = await steps(page, 0.1);
      check(!s.paused, 'desktop: Start resumes');
      await setPad(page, 1, { remove: true });
    }
    // forced end -> results + store
    await page.evaluate(() => { const g = window.__biliardo.game; g.match.winner = 0; g.match.msg = 'Nera in buca: partita vinta!'; g.end(); });
    await page.waitForSelector('#bl-res .bl-card', { timeout: 5000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/desktop-results.png` });
    let st = await store(page);
    check(st.games === 1 && st.wins === 1 && st.modes?.p8?.won === 1 && st.beaten?.p8 === 0, `desktop: results recorded (${st.games}, ${st.wins}, beaten ${st.beaten?.p8})`);
    await page.click('#bl-res [data-a=bl-menu]');
    await page.waitForSelector('.bl-menu');

    // ── trick shot 4 with its stored solution
    await page.click('[data-a=bl-tab][data-id=tiri]');
    await page.click('[data-a=bl-trick][data-id="4"]');
    await waitGame(page); s = await steps(page, 1.6);
    await shot(page, 'desktop-trick');
    // two misses, a third, then the solution button
    for (let k = 0; k < 3; k++) {
      await page.evaluate(() => { const g = window.__biliardo.game; g.aimA = Math.PI; g.shoot(0.15); });
      await until(page, () => window.__biliardo.state().phase === 'aim', 20);
    }
    s = await page.evaluate(() => window.__biliardo.state());
    check(s.tries === 3 && !s.over, `desktop: failed trick attempts are counted (${s.tries})`);
    await page.evaluate(() => window.__biliardo.game.drawHud());
    await page.click('.bl-solbtn'); s = await steps(page, 0.2);
    await shot(page, 'desktop-trick-solution');
    await page.evaluate(() => window.__biliardo.game.shoot());
    await until(page, () => window.__biliardo.state().over, 25);
    await page.waitForSelector('#bl-res .bl-card', { timeout: 5000 });
    await page.screenshot({ path: `${OUT}/desktop-trick-done.png` });
    st = await store(page);
    check(st.tricks?.[4]?.done && st.tricks[4].best === 4, `desktop: trick stored (${JSON.stringify(st.tricks?.[4])})`);

    // ── daily from the hub deep link
    await page.goto(BASE + '?game=biliardo'); await page.waitForSelector('.bl-menu');
    await page.click('.bl-daily [data-a=bl-daily]');
    await waitGame(page); s = await steps(page, 1.6);
    const sol = await page.evaluate(() => { const g = window.__biliardo.game; g.tries = 3; g.showSolution(); g.shoot(); return g.o.trick.id; });
    await until(page, () => window.__biliardo.state().over, 25);
    st = await store(page);
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    check(st.daily?.[today]?.done && st.streak === 1, `desktop: daily trick ${sol} recorded (${JSON.stringify(st.daily)})`);
  }

  if (C.name === 'phone-portrait') {
    // ── 5 birilli in two, touch: drag the power bar
    await page.click('[data-a=bl-mode][data-id=bir]'); await page.click('[data-a=bl-opp][data-v="2p"]');
    await page.click('.bl-go [data-a=bl-play]');
    await waitGame(page); let s = await steps(page, 2);
    check(s.phase === 'place', `phone: 5 birilli starts with the white in hand (${s.phase})`);
    await page.tap('.bl-placebtn'); s = await steps(page, 1);
    check(s.phase === 'aim', `phone: Conferma posizione (${s.phase})`);
    await shot(page, 'phone-bir-aim');
    // aim at the yellow, then drag the power bar down with a touch pointer
    const t0 = await page.evaluate(() => { const g = window.__biliardo.game, m = g.match, c = m.balls.find((b) => b.id === m.turn), y = m.balls.find((b) => b.id === 1 - m.turn); g.aimA = Math.atan2(y.z - c.z, y.x - c.x); g.updateAim(); return m.turn; });
    await page.evaluate(() => {
      const el = document.querySelector('.bl-power'), r = el.getBoundingClientRect(), x = r.left + r.width / 2;
      const ev = (type, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 7, isPrimary: true }));
      const wev = (type, y) => window.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 7, isPrimary: true }));
      ev('pointerdown', r.top + 4); wev('pointermove', r.top + r.height * 0.3); wev('pointermove', r.top + r.height * 0.55);
      window.__pw = window.__biliardo.state().power;
      wev('pointerup', r.top + r.height * 0.55);
    });
    s = await steps(page, 0.3);
    check(s.phase === 'roll' && (await page.evaluate(() => window.__pw)) > 0.4, `phone: dragging the power bar shoots (${s.phase})`);
    await shot(page, 'phone-bir-roll');
    s = await until(page, () => { const s = window.__biliardo.state(); return s.shotN >= 1 && s.phase !== 'roll' && s.phase !== 'settle'; });
    check(s.shotN === 1 && s.turn === 1 - t0, `phone: 5 birilli alternates turns (${s.msg})`);
    await shot(page, 'phone-bir-after');
    // view toggle and pause on touch
    await page.tap('[data-bl=cam]'); s = await steps(page, 1.2); await shot(page, 'phone-bir-other-view');
    await page.tap('[data-bl=pause]'); await page.waitForSelector('.bl-pause');
    await page.screenshot({ path: `${OUT}/phone-pause.png` });
    await page.tap('.bl-pause [data-bl=quit]'); await page.waitForSelector('.bl-menu');
    // Palla 9 vs CPU on the phone: shot with the fine buttons + power bar
    await page.click('[data-a=bl-mode][data-id=p9]'); await page.click('[data-a=bl-opp][data-v=cpu]');
    await page.click('.bl-go [data-a=bl-play]');
    await waitGame(page); s = await steps(page, 2);
    await page.tap('.bl-placebtn'); s = await steps(page, 1.2);
    await shot(page, 'phone-p9-aim');
    const a0 = s.aimA; await page.tap('[data-bl=right]'); s = await steps(page, 0.1);
    check(s.aimA > a0, 'phone: fine aim buttons');
    await page.evaluate(() => document.querySelector('[data-bl=right]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    const a1 = (await steps(page, 1)).aimA; await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup')));
    const a2 = (await steps(page, 0.5)).aimA;
    check(a1 - s.aimA > 0.02 && a2 === a1, `phone: holding a fine button keeps turning, releasing stops (${(a1 - s.aimA).toFixed(3)}, ${(a2 - a1).toFixed(3)})`);
    await page.evaluate(() => window.__biliardo.game.shoot(0.95));
    s = await until(page, () => { const s = window.__biliardo.state(); return s.shotN >= 1 && s.phase !== 'roll' && s.phase !== 'settle'; });
    await shot(page, 'phone-p9-after');
    await page.evaluate(() => { const g = window.__biliardo.game; g.match.winner = 1; g.match.msg = '9 in buca!'; g.end(); });
    await page.waitForSelector('#bl-res .bl-card'); await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/phone-results.png` });
    check(await overflow(page) <= 2, 'phone: results do not overflow');
  }
  await ctx.close();
}

// ── online over BroadcastChannel: two pages of the same browser context ("Stesso computer")
if (!only || only.split(',').includes('online')) {
  const C = { name: 'online', vp: [1200, 800], tier: 'med' };
  const { ctx, page: host } = await newCtx(C);
  const guest = await ctx.newPage();
  guest.on('pageerror', (e) => issues.push(`guest pageerror: ${e.message} @ ${(e.stack || '').split('\n').slice(1, 4).join(' | ')}`));
  guest.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`guest console: ${m.text()}`); });
  await host.goto(BASE + '?game=biliardo'); await host.waitForSelector('.bl-menu');
  await host.click('[data-a=bl-opp][data-v=online]');
  await host.click('[data-a=bl-net-host]');
  await host.waitForSelector('.nl-code', { timeout: 10000 });
  const code = await host.evaluate(() => document.querySelector('.nl-code').dataset.code);
  await guest.goto(BASE + `?join=${code}&g=biliardo&local=1`);
  await host.waitForFunction(() => !document.getElementById('nl-start')?.disabled, null, { timeout: 20000 }).catch(() => issues.push('online: guest never seated'));
  await host.screenshot({ path: `${OUT}/online-lobby.png` });
  await host.click('#nl-start');
  await host.waitForFunction(() => window.__biliardo?.game?.match, null, { timeout: 30000 });
  await guest.waitForFunction(() => window.__biliardo?.game?.match, null, { timeout: 30000 }).catch(() => issues.push('online: guest never got the table'));
  const both = async (sec) => { for (const p of [host, guest]) await steps(p, sec); };
  await both(2);
  const hs = await host.evaluate(() => window.__biliardo.state()), first = hs.turn;
  const shooter = first === 0 ? host : guest, other = first === 0 ? guest : host;
  await shooter.evaluate(() => { const g = window.__biliardo.game; if (g.phase === 'place') g.confirmPlace(); g.aimA = 0.002; g.updateAim(); });
  await both(0.4);
  await shot(other, "online-opponent-aim");
  await shooter.evaluate(() => window.__biliardo.game.shoot(0.92));
  for (let k = 0; k < 25; k++) { await both(1); const a = await host.evaluate(() => window.__biliardo.state()), b = await guest.evaluate(() => window.__biliardo.state()); if (a.shotN === 1 && b.shotN === 1 && a.phase !== 'roll' && b.phase !== 'roll' && a.phase !== 'settle' && b.phase !== 'settle') break; }
  const tables = await Promise.all([host, guest].map((p) => p.evaluate(() => JSON.stringify(window.__biliardo.match.balls))));
  check(tables[0] === tables[1], 'online: host and guest see the same table after the break');
  const st2 = await Promise.all([host, guest].map((p) => p.evaluate(() => window.__biliardo.state())));
  check(st2[0].shotN === 1 && st2[1].shotN === 1 && st2[0].turn === st2[1].turn, `online: same turn on both sides (${st2[0].turn}/${st2[1].turn})`);
  await shot(host, "online-host"); await shot(guest, "online-guest");
  await ctx.close();
}

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('biliardo e2e: all checks passed');
