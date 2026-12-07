// Assalto Baso — Ninja browser test (Playwright). Part 1, desktop and phone landscape: the Ninja card and panel,
// Infiltrazione (the guards' cones, a scroll taken by walking on it, the HUD list, spotted under a lantern and the
// gong, the escape, the results and the saved record), Ombre with bots (clans, points), the dojo duel and the
// lessons. Part 2: Infiltrazione online on two pages of one browser ("Stesso computer"): the same mission on
// both, a scroll taken by the guest, the results on both. Zero console errors. The loop is held in part 1 and
// the test drives window.__assalto.step(dt).
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4731 --strictPort
//   node tools/assalto-ninja-e2e.mjs [baseUrl] [outDir]          ONLY=desktop,phone-landscape,online
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4731/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-ninja-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::|pointer ?lock/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const check = (c, m) => { if (!c) fail(m); else console.log(`  · ok ${m}`); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const only = process.env.ONLY;
const KEY = 'baso_assalto_v1';
const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high' },
  { name: 'phone-landscape', vp: [844, 390], tier: 'low', touch: true, mobile: true },
];

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const tag = C.name;
  console.log(`▸ Ninja · ${tag}`);
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await page.addInitScript(([c, key]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: 'squadre', diff: 'veterano', xp: 300 }));
  }, [C, KEY]);
  const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const menu = async () => { await page.goto(BASE + '?game=assalto'); await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 }); };
  const waitGame = () => page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim && window.__assalto.game.view?.plugins?.length, null, { timeout: 90000 });
  const hold = () => page.evaluate(() => { window.__assalto.hold = true; });
  const step = (sec, god = false, dt = 1 / 30) => page.evaluate(([s, g, d]) => {
    const h = window.__assalto;
    for (let i = 0; i < s / d && !h.game.over; i++) { h.step(d); if (g) { const p = h.sim.players[h.game.me]; if (p.alive) p.hp = p.maxHp; } }
    h.render(); return h.game.over;
  }, [sec, god, dt]);
  const pick = async (m) => { await page.click(`[data-a=as-pk][data-k="ninja.mode"][data-id="${m}"]`); await page.waitForSelector(`[data-a=as-pk][data-k="ninja.mode"][data-id="${m}"].on, [data-a=as-pk][data-k="ninja.mode"][data-id="${m}"][aria-pressed=true]`, { timeout: 5000 }).catch(() => {}); };
  const quit = async () => {
    await page.evaluate(() => window.__assalto.game.togglePause(true));
    await page.click('[data-a=as-quit]');
    await page.waitForSelector('.as-menu', { timeout: 10000 }).catch(() => fail(`${tag}: quit did not return to the menu`));
  };

  // ── the card and the panel
  await menu();
  check(await page.$('[data-a=as-mode][data-id=ninja]') != null, `${tag}: the Ninja card is in the menu`);
  await page.click('[data-a=as-mode][data-id=ninja]');
  await page.waitForSelector('[data-a=as-pk][data-k="ninja.mode"]');
  await pick('infiltrazione');
  await page.click('[data-a=as-pk][data-k="ninja.allies"][data-id="1"]');
  { const s = await store(); check(s.mode === 'ninja' && s.pk?.['ninja.mode'] === 'infiltrazione' && s.pk['ninja.allies'] === 1, `${tag}: ninja menu choices saved ${JSON.stringify(s.pk)}`); }
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(ov <= 2, `${tag}: ninja panel fits (${ov})`);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png`, fullPage: tag === 'desktop' });

  // ── Infiltrazione
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const info = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, n: S.players.length, guards: S.players.filter((p) => p.team === 1).length, allies: S.players.filter((p) => p.team === 0 && p.bot).length, plug: window.__assalto.game.view.plugins.length }; });
  check(info.mode === 'infiltrazione' && info.map === 'villaggio' && info.guards === 9 && info.allies === 1 && info.plug >= 1, `${tag}: the mission with one ally and nine guards ${JSON.stringify(info)}`);
  await step(4, true);
  check(await page.evaluate(() => window.__assalto.sim.state === 'live'), `${tag}: the mission starts`);
  await page.screenshot({ path: `${OUT}/${tag}-inf-start.png` });
  // a guard in view with its cone: look at the square from the gate
  await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me]; p.x = 33; p.z = 40; p.y = 0; g.yaw = 0; g.pitch = -0.05; });
  await step(1.5, true);
  await page.screenshot({ path: `${OUT}/${tag}-inf-street.png` });
  // a scroll, walked over (the guards moved away)
  await page.evaluate(() => {
    const g = window.__assalto.game, S = g.sim, p = S.players[g.me], s = S.map.inf.scrolls[0];
    for (const q of S.players) if (q.team === 1 || q.bot) { q.x = 62; q.z = 52; q.y = 0; }
    p.x = s.x + 0.3; p.z = s.z; p.y = 0; g.yaw = Math.PI / 2;
  });
  await step(0.4, true);
  const sc = await page.evaluate(() => window.__assalto.sim.inf.sc.slice());
  check(sc[0] === await page.evaluate(() => window.__assalto.game.me), `${tag}: walking onto a scroll takes it (${sc})`);
  const pan = await page.$eval('.mel-list', (e) => e.textContent).catch(() => '');
  check(/✓ Rotolo del Vento/.test(pan), `${tag}: the HUD list ticks the scroll ("${pan.slice(0, 40)}")`);
  await page.screenshot({ path: `${OUT}/${tag}-inf-scroll.png` });
  // spotted under a lantern: a guard calls, the gong sounds
  await page.evaluate(() => {
    const g = window.__assalto.game, S = g.sim, p = S.players[g.me], L = S.map.lights[0], q = S.players.find((x) => x.team === 1 && x.alive);
    p.x = L[0] + 0.5; p.z = L[2]; p.y = 0; g.yaw = -Math.PI / 2;
    q.x = L[0] + 6; q.z = L[2]; q.y = 0; q.yaw = Math.PI / 2;
  });
  for (let k = 0; k < 10 && !(await page.evaluate(() => window.__assalto.sim.inf.alarm > 0)); k++) await step(0.5, true);
  const al = await page.evaluate(() => ({ alarm: window.__assalto.sim.inf.alarm, alarms: window.__assalto.sim.inf.alarms }));
  check(al.alarm > 0 && al.alarms === 1, `${tag}: seen under a lantern, the gong sounds ${JSON.stringify(al)}`);
  await page.screenshot({ path: `${OUT}/${tag}-inf-alarm.png` });
  // every scroll, then out of the gate
  await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me]; S.inf.sc = S.inf.sc.map(() => g.me); for (const q of S.players) if (q.team === 1) { q.x = 62; q.z = 3; } p.x = 33; p.z = 56; p.y = 0; });
  await step(1, true);
  check(await page.evaluate(() => window.__assalto.sim.inf.done === 1), `${tag}: out of the gate with every scroll`);
  await step(4);
  await page.waitForSelector('.as-res', { timeout: 15000 }).catch(() => fail(`${tag}: no mission results`));
  const title = await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  check(/Missione compiuta/.test(title), `${tag}: results "${title}"`);
  await page.screenshot({ path: `${OUT}/${tag}-inf-results.png` });
  { const s = await store(); check(s.ninja?.missions >= 1 && s.ninja.stars >= 1, `${tag}: record saved ${JSON.stringify(s.ninja)}`); }

  // ── Ombre: clans with bots
  await menu();
  await page.click('[data-a=as-mode][data-id=ninja]');
  await page.waitForSelector('[data-a=as-pk][data-k="ninja.mode"]');
  await pick('ombre');
  await page.click('[data-a=as-pk][data-k="ninja.size"][data-id="4"]');
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const om = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, n: S.players.length, t0: S.players.filter((p) => p.team === 0).length }; });
  check(om.mode === 'ombre' && om.n === 4 && om.t0 === 2, `${tag}: Ombre two against two ${JSON.stringify(om)}`);
  await page.evaluate(() => window.__assalto.game.autopilot(true));
  let sco = [0, 0];
  for (let k = 0; k < 20; k++) { await step(3, true); sco = await page.evaluate(() => window.__assalto.sim.score.slice()); if (sco[0] + sco[1] >= 1) break; }
  check(sco[0] + sco[1] >= 1, `${tag}: the clans score (${sco})`);
  await page.screenshot({ path: `${OUT}/${tag}-ombre.png` });
  const top = await page.$eval('.as-top', (e) => e.textContent).catch(() => '');
  check(/Luna|Vento/.test(top), `${tag}: the top bar names the clans ("${top.slice(0, 60)}")`);
  await quit();

  // ── the dojo duel
  await page.click('[data-a=as-mode][data-id=ninja]');
  await page.waitForSelector('[data-a=as-pk][data-k="ninja.mode"]');
  await pick('dojo');
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  await page.evaluate(() => { const g = window.__assalto.game; g.autopilot(true); });
  await step(5, true);
  const du = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, round: S.round, n: S.players.length }; });
  check(du.mode === 'dojo' && du.map === 'dojo' && du.n === 2 && du.round >= 1, `${tag}: the duel on the tatami ${JSON.stringify(du)}`);
  await page.screenshot({ path: `${OUT}/${tag}-dojo.png` });
  // the third-person melee view (T)
  if (!C.touch) { await page.keyboard.press('KeyT'); await step(0.5, true); await page.screenshot({ path: `${OUT}/${tag}-dojo-third.png` }); }
  await quit();

  // ── the lessons
  await page.click('[data-a=as-mode][data-id=ninja]');
  await page.waitForSelector('[data-a=as-pk][data-k="ninja.mode"]');
  await pick('dojo-lezioni');
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  await step(4, true);
  const les = await page.$eval('.mel-list.les', (e) => e.textContent).catch(() => '');
  check(/Colpi leggeri|colpo|Colpo/.test(les), `${tag}: the lesson list shows ("${les.slice(0, 50)}")`);
  await page.screenshot({ path: `${OUT}/${tag}-lezioni.png` });
  await quit();
  await ctx.close();
}

// ───── Infiltrazione online on two pages
if (!only || only.split(',').includes('online')) {
  console.log('▸ Ninja · Infiltrazione online');
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const newPage = async (tag) => {
    const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
    await p.addInitScript(() => {
      if (localStorage.getItem('as-nj-e2e')) return;
      localStorage.setItem('as-nj-e2e', '1');
      localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
      localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', diff: 'recluta', online: { bots: false, mode: 'infiltrazione' } }));
    });
    return p;
  };
  const A = await newPage('host'), B = await newPage('ospite');
  await A.goto(BASE + '?game=assalto');
  await A.waitForSelector('.as-menu [data-a=as-net-host]');
  await A.evaluate(() => localStorage.setItem('baso_net_name', 'Anna'));
  await A.click('[data-a=as-net-host]');
  await A.waitForSelector('.nl-code[data-code]');
  const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
  await A.evaluate(() => localStorage.setItem('baso_net_name', 'Bruno'));
  await B.goto(BASE + `?join=${code}&g=assalto&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
  await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
  await A.click('#nl-start');
  const ready = (p) => p.waitForFunction(() => { const r = window.__assalto; return r?.game?.raf && r.game.net && r.sim && r.game.view?.plugins?.length; }, null, { timeout: 60000 });
  await Promise.all([ready(A), ready(B)]);
  const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__assalto.game, S = g.sim; return { role: g.online.role, me: g.me, mode: S.mode, map: S.map.id, n: S.players.length, guards: S.players.filter((q) => q.team === 1).length, seed: g.seed }; })));
  check(info[0].role === 'host' && info[1].role === 'guest' && info.every((x) => x.mode === 'infiltrazione' && x.map === 'villaggio' && x.n === 9 && x.guards === 7) && info[0].seed === info[1].seed, `online: the same mission on both pages ${JSON.stringify(info)}`);
  await A.waitForFunction(() => window.__assalto.sim.state === 'live', null, { timeout: 20000 });
  await A.waitForTimeout(1500);
  // the guards are in the same places on both pages
  const gg = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.sim.players.filter((q) => q.team === 1).map((q) => [q.i, q.x, q.z]))));
  let same = 0; for (const [i, x, z] of gg[0]) { const o = gg[1].find((q) => q[0] === i); if (o && Math.hypot(o[1] - x, o[2] - z) < 1.5) same++; }
  check(same >= gg[0].length - 1, `online: the guards walk the same rounds (${same}/${gg[0].length})`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-host.png` }), B.screenshot({ path: `${OUT}/online-guest.png` })]);
  // the guest walks onto a scroll (moved there by the host; the guards sent away)
  await A.evaluate(() => {
    window.__away = setInterval(() => { for (const q of window.__assalto.sim.players) if (q.team === 1) { q.x = 62; q.z = 3; q.vx = q.vz = 0; } }, 50);
    const S = window.__assalto.sim, g = S.players[1], s = S.map.inf.scrolls[2]; g.x = s.x + 0.3; g.z = s.z; g.y = 0;
  });
  await A.waitForTimeout(800);
  const sc = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.sim.inf.sc[2])));
  check(sc[0] === 1 && sc[1] === 1, `online: the guest's scroll on both pages (${sc})`);
  await B.waitForTimeout(300);
  const pan = await B.$eval('.mel-list', (e) => e.textContent).catch(() => '');
  check(/✓ Rotolo del Fuoco/.test(pan), `online: the guest's HUD ticks it ("${pan.slice(0, 60)}")`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-scroll-host.png` }), B.screenshot({ path: `${OUT}/online-scroll-guest.png` })]);
  // the end reaches both: every scroll, the host at the gate
  await A.evaluate(() => { const S = window.__assalto.sim, p = S.players[0]; S.inf.sc = S.inf.sc.map((h) => (h < 0 ? 0 : h)); p.x = 33; p.z = 56; p.y = 0; });
  await Promise.all([A.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('online: host has no results')), B.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('online: guest has no results'))]);
  await A.evaluate(() => clearInterval(window.__away));
  const tt = await Promise.all([A, B].map((p) => p.$eval('.as-res h2', (e) => e.textContent).catch(() => '')));
  check(/Missione compiuta/.test(tt[0]) && tt[0] === tt[1], `online: same results "${tt}"`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-res-host.png` }), B.screenshot({ path: `${OUT}/online-res-guest.png` })]);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-ninja-e2e: all good');
