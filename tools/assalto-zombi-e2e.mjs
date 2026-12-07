// Assalto Baso — Zombi browser test (Playwright). Part 1, desktop and phone landscape: the menu card and panel,
// a run with one bot ally (the horde is drawn by the view plugin, a wall weapon is bought with E / the touch
// action button, points and the HUD panel), a few waves on autopilot with health topped up through the test
// hooks, pause, the end of the run, results and the saved record, the daily variant. Part 2: online co-op on
// two pages of one browser ("Stesso computer"): both run the same horde, the guest's shots score on the host,
// the guest buys from a wall, the results reach both. Zero console errors. The loop is held in part 1 and
// the test drives window.__assalto.step(dt).
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4791 --strictPort
//   node tools/assalto-zombi-e2e.mjs [baseUrl] [outDir]          ONLY=desktop,phone-landscape,online
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4791/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-zombi-shots';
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
  { name: 'phone-landscape', vp: [844, 390], tier: 'med', touch: true, mobile: true },
];

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const tag = C.name;
  console.log(`▸ Zombi · ${tag}`);
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await page.addInitScript(([c, key]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: 'squadre', diff: 'veterano', xp: 300 }));
  }, [C, KEY]);
  const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const setStore = (patch) => page.evaluate(([k, p]) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...s, ...p })); }, [KEY, patch]);
  const menu = async () => { await page.goto(BASE + '?game=assalto'); await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 }); };
  const waitGame = () => page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim && window.__assalto.game.view?.plugins?.length, null, { timeout: 90000 });
  const hold = () => page.evaluate(() => { window.__assalto.hold = true; });
  // step with health topped up (god) or not
  const step = (sec, god = false, dt = 1 / 30) => page.evaluate(([s, g, d]) => {
    const h = window.__assalto;
    for (let i = 0; i < s / d && !h.game.over; i++) { h.step(d); if (g) for (const p of h.sim.players) { if (p.down) { p.down = false; p.alive = true; } if (p.alive) p.hp = Math.max(p.hp, 70); } }
    h.render(); return h.game.over;
  }, [sec, god, dt]);
  const zb = () => page.evaluate(() => { const S = window.__assalto.sim, z = S.zb, p = S.players[window.__assalto.game.me]; return { wave: z.wave, state: z.state, left: z.left, n: z.Z.length, kills: z.kills, pts: Math.floor(p.pts), gun: p.guns[0]?.id || null, alive: p.alive, chase: z.Z.filter((q) => q.ph === 'chase').length }; });

  await menu();
  await page.click('[data-a=as-mode][data-id=zombi]');
  await page.waitForSelector('[data-a=as-zbots]');
  await page.click('[data-a=as-zbots][data-id="1"]');
  await page.click('[data-a=as-zdaily][data-id="0"]');
  { const s = await store(); check(s.mode === 'zombi' && s.zbots === 1 && s.zdaily === false, `${tag}: zombie menu choices saved`); }
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(ov <= 2, `${tag}: zombie panel fits (${ov})`);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png`, fullPage: tag === 'desktop' });
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const info = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, n: S.players.length, bots: S.players.filter((p) => p.bot).length, plug: window.__assalto.game.view.plugins.length }; });
  check(info.mode === 'zombi' && info.map === 'lunapark' && info.n === 2 && info.bots === 1 && info.plug === 1, `${tag}: run with one bot ally and the zombie view plugin ${JSON.stringify(info)}`);
  await step(6.5, true);
  let z = await zb();
  check(z.wave === 1 && z.state === 'ondata', `${tag}: wave 1 starts ${JSON.stringify(z)}`);
  await page.screenshot({ path: `${OUT}/${tag}-wave1.png` });
  // a wall weapon: stand at the chalk outline, the prompt shows, E buys it
  await page.evaluate(() => { const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me], b = S.map.zombi.wallbuys.find((q) => q.w === 'zanzara'); p.x = b.x; p.z = b.z; p.y = 0; p.pts = 4000; g.yaw = -Math.PI / 2; g.pitch = 0.05; });
  await step(0.3, true);
  const pr = await page.$eval('.as-prompt', (e) => (e.classList.contains('on') ? e.textContent : '')).catch(() => '');
  check(/Zanzara/.test(pr), `${tag}: the wall weapon prompt shows ("${pr}")`);
  if (C.touch) {
    const vis = await page.$eval('.as-tb.use', (e) => e.classList.contains('show') && e.textContent).catch(() => '');
    check(vis === 'Compra', `${tag}: the touch action button reads "${vis}"`);
    await page.evaluate(() => { window.__assalto.game.input.touch.st.use = true; }); await step(0.15, true); await page.evaluate(() => { window.__assalto.game.input.touch.st.use = false; });
  } else { await page.keyboard.down('KeyE'); await step(0.15, true); await page.keyboard.up('KeyE'); }
  await step(0.6, true);
  await page.screenshot({ path: `${OUT}/${tag}-wallbuy.png` });
  z = await zb();
  check(z.gun === 'zanzara' && z.pts <= 3000, `${tag}: bought the Zanzara from the wall ${JSON.stringify(z)}`);
  // a few waves on autopilot (health topped up by the test)
  await page.evaluate(() => { window.__assalto.game.autopilot(true); });
  let shot = false;
  for (let k = 0; k < 90; k++) {
    await step(4, true);
    z = await zb();
    if (!shot && z.chase >= 3) { shot = true; await page.screenshot({ path: `${OUT}/${tag}-horde.png` }); }
    if (z.wave >= 3 && z.state === 'ondata') break;
  }
  check(z.wave >= 3 && z.kills >= 20, `${tag}: waves go by on autopilot ${JSON.stringify(z)}`);
  const pan = await page.$eval('.as-top', (e) => e.textContent).catch(() => '');
  check(/ondata/i.test(pan), `${tag}: the top bar shows the wave ("${pan.slice(0, 60)}")`);
  if (!shot) await page.screenshot({ path: `${OUT}/${tag}-horde.png` });
  // pause and resume
  if (C.touch) await page.click('.as-pausebtn'); else await page.keyboard.press('Escape');
  await page.waitForSelector('.as-pause', { timeout: 5000 }).catch(() => fail(`${tag}: pause did not open`));
  await page.click('[data-a=as-resume]').catch(() => {});
  // the end: nobody standing
  await page.evaluate(() => { for (const p of window.__assalto.sim.players) { p.alive = false; p.down = false; p.respawnT = 1e9; } });
  await step(4);
  await page.waitForSelector('.as-res', { timeout: 10000 }).catch(() => fail(`${tag}: no results`));
  const title = await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  check(/^Ondata \d+/.test(title), `${tag}: results "${title}"`);
  await page.screenshot({ path: `${OUT}/${tag}-results.png` });
  { const s = await store(); check(s.zombi?.best >= 3 && s.zombi.kills >= 3, `${tag}: record saved ${JSON.stringify(s.zombi)}`); }
  // the daily variant
  await setStore({ zdaily: true });
  await menu();
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const tw = await page.evaluate(() => window.__assalto.sim.twist);
  check(!!tw, `${tag}: the daily zombie run has today's twist (${tw})`);
  await step(1);
  await page.screenshot({ path: `${OUT}/${tag}-daily.png` });
  await page.evaluate(() => window.__assalto.game.togglePause(true));
  await page.click('[data-a=as-quit]');
  await page.waitForSelector('.as-menu', { timeout: 10000 }).catch(() => fail(`${tag}: quit did not return to the menu`));
  await ctx.close();
}

// ───── online co-op on two pages
if (!only || only.split(',').includes('online')) {
  console.log('▸ Zombi · online co-op');
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const newPage = async (tag) => {
    const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
    await p.addInitScript(() => {
      if (localStorage.getItem('as-zn-e2e')) return;
      localStorage.setItem('as-zn-e2e', '1');
      localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
      localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', diff: 'veterano', online: { bots: true, mode: 'zombi' } }));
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
  const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__assalto.game, S = g.sim; return { role: g.online.role, me: g.me, mode: S.mode, map: S.map.id, n: S.players.length, bots: S.players.filter((q) => q.bot).length, seed: g.seed }; })));
  check(info[0].role === 'host' && info[1].role === 'guest' && info.every((x) => x.mode === 'zombi' && x.map === 'lunapark' && x.n === 4 && x.bots === 2) && info[0].seed === info[1].seed, `co-op: same zombie run on both pages ${JSON.stringify(info)}`);
  // health topped up on the host
  await A.evaluate(() => { window.__god = setInterval(() => { for (const p of window.__assalto.sim.players) { if (p.down) { p.down = false; p.alive = true; } if (p.alive) p.hp = Math.max(p.hp, 70); } }, 50); });
  await A.waitForFunction(() => window.__assalto.sim.zb.wave >= 1 && window.__assalto.sim.zb.Z.length >= 2, null, { timeout: 30000 });
  await B.waitForFunction(() => window.__assalto.sim.zb.wave >= 1 && window.__assalto.sim.zb.Z.length >= 1, null, { timeout: 15000 }).catch(() => fail('co-op: the guest does not see the horde'));
  await A.waitForTimeout(800);
  const zz = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.sim.zb.Z.map((z) => [z.id, z.x, z.z]))));
  let same = 0; for (const [id, x, zq] of zz[0]) { const o = zz[1].find((q) => q[0] === id); if (o && Math.hypot(o[1] - x, o[2] - zq) < 1.5) same++; }
  check(zz[0].length > 0 && same >= zz[0].length * 0.7, `co-op: the horde is in the same places (${same}/${zz[0].length})`);
  await Promise.all([A.screenshot({ path: `${OUT}/coop-host.png` }), B.screenshot({ path: `${OUT}/coop-guest.png` })]);
  // the guest shoots a zombie held in front of it (on the host)
  await A.evaluate(() => {
    window.__hold = setInterval(() => {
      const S = window.__assalto.sim, g = S.players[1]; let z = S.zb.Z.find((q) => q.id === window.__zid);
      if (!z) { z = S.zb.Z.find((q) => q.ph === 'chase' || q.ph === 'win'); if (!z) return; window.__zid = z.id; z.hp = z.max = 5000; }
      z.ph = 'chase'; z.x = g.x; z.z = g.z - 6; z.y = g.y; z.spd = 0; z.vx = z.vz = 0; z.cd = 9; z.stuck = 0;
    }, 20);
  });
  await A.waitForTimeout(600);
  const before = await A.evaluate(() => { const S = window.__assalto.sim; return { pts: S.players[1].pts, hits: S.players[1].hits }; });
  await B.evaluate(() => { const g = window.__assalto.game; g.yaw = 0; g.pitch = Math.atan2(1.0 - 1.62, 6); });
  for (let k = 0; k < 6; k++) { await B.evaluate(() => { window.__assalto.game.input.virt = { fire: true }; }); await B.waitForTimeout(120); await B.evaluate(() => { window.__assalto.game.input.virt = null; }); await B.waitForTimeout(250); }
  await A.waitForTimeout(500);
  const after = await A.evaluate(() => { const S = window.__assalto.sim; return { pts: S.players[1].pts, hits: S.players[1].hits }; });
  check(after.hits > before.hits && after.pts > before.pts, `co-op: the guest's shots score on the host (${before.hits}→${after.hits} hits, ${Math.floor(before.pts)}→${Math.floor(after.pts)} points)`);
  await A.evaluate(() => clearInterval(window.__hold));
  await Promise.all([A.screenshot({ path: `${OUT}/coop-shoot-host.png` }), B.screenshot({ path: `${OUT}/coop-shoot-guest.png` })]);
  // the guest buys a wall weapon (the host moves it there and gives it the points)
  await A.evaluate(() => { const S = window.__assalto.sim, g = S.players[1], b = S.map.zombi.wallbuys.find((q) => q.w === 'zanzara'); g.x = b.x; g.z = b.z; g.y = 0; g.pts = 5000; });
  await B.waitForTimeout(700);
  const gpr = await B.$eval('.as-prompt', (e) => (e.classList.contains('on') ? e.textContent : '')).catch(() => '');
  check(/Zanzara/.test(gpr), `co-op: the guest sees the wall prompt ("${gpr}")`);
  await B.evaluate(() => { window.__assalto.game.input.virt = { use: true }; }); await B.waitForTimeout(250); await B.evaluate(() => { window.__assalto.game.input.virt = null; });
  await B.waitForTimeout(800);
  const bought = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.sim.players[1].guns[0]?.id || null)));
  check(bought[0] === 'zanzara' && bought[1] === 'zanzara', `co-op: the guest's purchase on both pages (${bought})`);
  // the end reaches both
  await A.evaluate(() => { clearInterval(window.__god); for (const p of window.__assalto.sim.players) { p.alive = false; p.down = false; p.respawnT = 1e9; } });
  await Promise.all([A.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('co-op: host has no results')), B.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('co-op: guest has no results'))]);
  const tt = await Promise.all([A, B].map((p) => p.$eval('.as-res h2', (e) => e.textContent).catch(() => '')));
  check(/^Ondata/.test(tt[0]) && tt[0] === tt[1], `co-op: same results "${tt}"`);
  await Promise.all([A.screenshot({ path: `${OUT}/coop-res-host.png` }), B.screenshot({ path: `${OUT}/coop-res-guest.png` })]);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-zombi-e2e: all good');
