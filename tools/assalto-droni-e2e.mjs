// Assalto Baso — drone package browser test (Playwright). Part 1 (desktop): the menu (Guerra di droni and Pilota di
// droni cards, the course picker), a team match with gadgets: the recon drone (first-person camera, HUD, marks an
// enemy for the team), the FPV strike on a target, the EMP puck; Guerra di droni with bots (relays, fleet HUD);
// a Pilota di droni run (countdown, rings, finish, medal and the saved record, the results card). Part 2 (phone
// landscape): the touch gadget buttons. Part 3: online on two pages ("Stesso computer") with the guest flying a
// recon drone that the host sees. Zero console errors. The loop is held and the test drives window.__assalto.step(dt).
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4877 --strictPort
//   node tools/assalto-droni-e2e.mjs [baseUrl] [outDir]          ONLY=desktop,phone,online
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4877/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-droni-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::|pointer ?lock/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const check = (c, m) => { if (!c) fail(m); else console.log(`  · ok ${m}`); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const only = process.env.ONLY;
const want = (n) => !only || only.split(',').includes(n);
const KEY = 'baso_assalto_v1';

async function setup(ctx, tag, store) {
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await page.addInitScript(([key, st, t]) => {
    if (localStorage.getItem('as-dr-e2e')) return;
    localStorage.setItem('as-dr-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: t, gfx: t === 'low' ? 'low' : 'high', sound: false, music: false }));
    localStorage.setItem(key, JSON.stringify(st));
  }, [KEY, store, tag === 'desktop' ? 'high' : 'low']);
  return page;
}
const waitGame = (page) => page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim && window.__assalto.game.view?.plugins?.length, null, { timeout: 90000 });
const hold = (page) => page.evaluate(() => { window.__assalto.hold = true; });
const step = (page, sec, dt = 1 / 30) => page.evaluate(([s, d]) => { const h = window.__assalto; for (let i = 0; i < s / d && !h.game.over; i++) h.step(d); h.render(); return h.game.over; }, [sec, dt]);
const virt = (page, v) => page.evaluate((x) => { window.__assalto.game.input.virt = x; }, v);

if (want('desktop')) {
  console.log('▸ Droni · desktop');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await setup(ctx, 'desktop', { mode: 'squadre', diff: 'veterano', xp: 300, bots: 3 });
  const st = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const menu = async () => { await page.goto(BASE + '?game=assalto'); await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 }); };
  await menu();
  check(!!(await page.$('[data-a=as-mode][data-id=droni]')) && !!(await page.$('[data-a=as-mode][data-id=pilota]')), 'menu: the Guerra di droni and Pilota di droni cards');
  await page.click('[data-a=as-mode][data-id=droni]');
  await page.waitForSelector('.as-detail h2');
  check(/ripetitori/i.test(await page.$eval('.as-detail h2', (e) => e.textContent)), 'menu: the Guerra di droni panel');
  await page.screenshot({ path: `${OUT}/menu-droni.png` });
  await page.click('[data-a=as-mode][data-id=pilota]');
  await page.waitForSelector('.as-course button');
  check((await page.$$('.as-course button')).length >= 3, 'menu: at least three courses');
  await page.click('.as-course button:nth-child(2)');
  check((await st()).drone?.course === 'porto-gru', 'menu: the chosen course is saved');
  await page.screenshot({ path: `${OUT}/menu-pilota.png` });
  check(!!(await page.$('[data-a=as-gadgets]')), 'menu: the gadget option');

  // ── team match with gadgets
  await page.click('[data-a=as-mode][data-id=squadre]');
  await page.click('[data-a=as-play]');
  await waitGame(page); await hold(page);
  await step(page, 3.5);
  const info = await page.evaluate(() => { const S = window.__assalto.sim; return { g: !!S.drones, mode: S.mode, n: S.players.length }; });
  check(info.g && info.mode === 'squadre', `squadre: drone layer present (${JSON.stringify(info)})`);
  // park the enemy bots in the open in front of the player, so the recon can see them
  await page.evaluate(() => {
    const S = window.__assalto.sim, me = S.players[window.__assalto.game.me];
    let op = null;
    for (let x = 4; x < S.map.W - 16 && !op; x += 2) for (let z = 4; z < S.map.D - 4 && !op; z += 2) if (S.world.clear(x + 12, 1.4, z, x, 1.0, z, 0.4) && S.world.clear(x + 20, 0.6, z, x, 0.6, z, 0.6) && S.world.clear(x, 0.2, z, x, 3, z, 0.4) && S.world.overlaps(x + 11.7, 1.1, z - 0.3, x + 12.3, 1.7, z + 0.3, 1) < 0 && S.world.overlaps(x - 0.6, 0, z - 0.6, x + 0.6, 2, z + 0.6, 1) < 0) op = [x, z];
    if (!op) op = S.map.ffa[0];
    window.__op = op;
    for (const p of S.players) { if (p.team !== me.team) { p.x = op[0]; p.z = op[1]; p.y = 0; p.vx = p.vz = 0; p.hp = p.maxHp = 100; p.inv = 0; p.bot = false; p.brain = null; } }
    me.x = op[0] + 18; me.z = op[1]; me.y = 0; me.inv = 1e9;
    S.players.forEach((p) => { if (p.team === me.team && p !== me) { p.x = op[0] + 20; p.z = op[1] + 2; p.inv = 1e9; p.bot = false; p.brain = null; } });
  });
  await step(page, 0.5);
  await virt(page, { gad: true }); await step(page, 0.1); await virt(page, null);
  await step(page, 0.4);
  const rc = await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me], e = S.drones.set.get(p.pilot); return { pilot: p.pilot, kind: e?.cfg.id, hud: !!document.querySelector('.as-dhud'), cam: !!g.cs?.drone || true }; });
  check(rc.pilot > 0 && rc.kind === 'recon', `recon: launched (${JSON.stringify(rc)})`);
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.as-dhud .dh-fly')).display !== 'none'), 'recon: the piloting overlay is visible');
  // fly toward the enemies
  await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me], e = S.drones.set.get(p.pilot); e.x = p.x - 4; e.y = 5; e.z = p.z; g.yaw = Math.PI / 2; g.pitch = -0.1; });
  await virt(page, { mz: 1 }); await step(page, 1.2); await virt(page, null);
  await step(page, 0.8);
  const mk = await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, me = S.players[g.me]; return S.players.filter((q) => q.team !== me.team && S.drones.marked(q, S.drones.sideOf(me))).length; });
  check(mk > 0, `recon: marks the enemy for the team (${mk})`);
  await page.screenshot({ path: `${OUT}/recon-view.png` });
  // recall (F), then the FPV gadget and a strike
  await virt(page, { gad: true }); await step(page, 0.1); await virt(page, null); await step(page, 0.3);
  check(await page.evaluate(() => window.__assalto.sim.players[window.__assalto.game.me].pilot) === 0, 'recon: F gives the body back');
  await page.evaluate(() => { const S = window.__assalto.sim, me = S.players[window.__assalto.game.me]; me.gad = 1; });
  await virt(page, { gad: true }); await step(page, 0.1); await virt(page, null); await step(page, 0.2);
  const fp = await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me], e = S.drones.set.get(p.pilot); return { kind: e?.cfg.id, hp: S.players.filter((q) => q.team !== p.team).map((q) => q.hp) }; });
  check(fp.kind === 'fpv', `fpv: launched (${JSON.stringify(fp)})`);
  await page.evaluate(() => {
    const g = window.__assalto.game, S = g.sim, p = S.players[g.me], e = S.drones.set.get(p.pilot), op = window.__op;
    e.x = op[0] + 12; e.y = op[1] > -1 ? 1.4 : 1.4; e.z = op[1]; e.age = 3; e.arm = 0;
    g.yaw = Math.PI / 2; g.pitch = 0;
  });
  await virt(page, { mz: 1 });
  for (let k = 0; k < 5; k++) { await step(page, 0.3); if (process.env.DBG) console.log(await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me], e = S.drones.set.get(p.pilot); return JSON.stringify([S.state, e && [e.x, e.y, e.z, e.vx, e.vy, e.vz, e.yaw, e.pitch, e.c.mz, e.c.my, e.c.live].map((v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v)]); })); }
  await virt(page, null);
  const after = await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me], fe = S.drones.set.list.find((e) => e.cfg.id === 'fpv' && e.alive); return { fe: fe && [fe.x, fe.y, fe.z, fe.yaw, fe.pitch, fe.vx, fe.vz, fe.bat, fe.link].map((v) => Math.round(v * 10) / 10), op: window.__op, gy: g.yaw, pilot: p.pilot, hp: S.players.filter((q) => q.team !== p.team).map((q) => Math.round(q.hp)), left: S.drones.set.list.filter((e) => e.alive && e.cfg.id === 'fpv').length }; });
  check(after.pilot === 0 && after.hp.some((h) => h < 100) && after.left === 0, `fpv: detonated on the enemy (${JSON.stringify(after)})`);
  await page.screenshot({ path: `${OUT}/fpv-strike.png` });
  // the EMP puck
  await page.evaluate(() => { const S = window.__assalto.sim, me = S.players[window.__assalto.game.me]; me.gad = 2; });
  await virt(page, { gad: true }); await step(page, 0.1); await virt(page, null); await step(page, 0.6);
  check(await page.evaluate(() => window.__assalto.sim.drones.set.list.some((e) => e.alive && e.cfg.id === 'jammer')), 'emp: the puck is thrown');
  await page.screenshot({ path: `${OUT}/emp.png` });
  await page.evaluate(() => window.__assalto.game.destroy?.());

  // ── Guerra di droni with bots
  await menu();
  await page.click('[data-a=as-mode][data-id=droni]'); await page.click('[data-a=as-play]');
  await waitGame(page); await hold(page);
  await step(page, 5);
  const dr = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, relays: S.drones.set.list.filter((e) => e.cfg.id === 'relay').length, drones: S.drones.set.list.filter((e) => e.alive && e.cfg.id !== 'relay').length, n: S.players.length }; });
  check(dr.mode === 'droni' && dr.relays === 6 && dr.n >= 4, `droni: relays and bots (${JSON.stringify(dr)})`);
  await step(page, 40);
  const dr2 = await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me]; return { fleet: S.drones.set.list.filter((e) => e.alive && e.cfg.id !== 'relay' && e.cfg.id !== 'jammer').length, pilot: p.pilot, hud: !!document.querySelector('.as-dhud') }; });
  check(dr2.hud, `droni: the drone HUD exists (${JSON.stringify(dr2)})`);
  await page.screenshot({ path: `${OUT}/droni-war.png` });
  // the player flies: tap 2 (the armed drone) and look through it
  await virt(page, { slot: 1, once: true }); await step(page, 0.2); await virt(page, null); await step(page, 0.8);
  await page.screenshot({ path: `${OUT}/droni-fly.png` });
  await page.evaluate(() => { for (const e of window.__assalto.sim.drones.set.list) if (e.cfg.id === 'relay' && e.team === 1) { e.hp = 1; } });
  await page.evaluate(() => { const S = window.__assalto.sim; for (const e of S.drones.set.list) if (e.cfg.id === 'relay' && e.team === 1) e.damage(50, S.players[0], 'x'); });
  await step(page, 1);
  check(await page.evaluate(() => window.__assalto.sim.drones.set.list.filter((e) => e.cfg.id === 'relay' && e.team === 1 && e.alive).length) === 0, 'droni: enemy relays can be destroyed');
  await step(page, 6);
  const ov = await page.waitForSelector('.as-res', { timeout: 20000 }).then(() => true).catch(() => false);
  check(ov, 'droni: results after the last relay');
  if (ov) await page.screenshot({ path: `${OUT}/droni-res.png` });
  await page.evaluate(() => window.__assalto?.game?.destroy?.());

  // ── Pilota di droni
  await menu();
  await page.click('[data-a=as-mode][data-id=pilota]');
  await page.click('.as-course button:nth-child(1)');
  await page.click('[data-a=as-play]');
  await waitGame(page); await hold(page);
  const c0 = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, rings: S.course.rings.length, state: S.state, idx: S.course.idx }; });
  check(c0.mode === 'pilota' && c0.rings >= 8 && c0.state === 'warm', `pilota: the course is ready (${JSON.stringify(c0)})`);
  await page.screenshot({ path: `${OUT}/pilota-start.png` });
  await step(page, 3.4);
  check(await page.evaluate(() => window.__assalto.sim.state) === 'live', 'pilota: the start countdown ends');
  // fly the first rings for real: look at the next ring, push forward
  const aim = () => page.evaluate(() => { const g = window.__assalto.game, S = g.sim, e = S.drones.set.get(S.pl.id), r = S.course.rings[Math.min(S.course.idx, S.course.rings.length - 1)]; const dx = r.x - e.x, dy = r.y - e.y, dz = r.z - e.z; g.yaw = Math.atan2(-dx, -dz); g.pitch = Math.atan2(dy, Math.hypot(dx, dz)); return S.course.idx; });
  await virt(page, { mz: 1 });
  for (let i = 0; i < 40 && await page.evaluate(() => window.__assalto.sim.course.idx < 2); i++) { await aim(); await step(page, 0.15); }
  await virt(page, null);
  const idx = await page.evaluate(() => window.__assalto.sim.course.idx);
  check(idx >= 1, `pilota: flying the real controls passes rings (${idx})`);
  await page.screenshot({ path: `${OUT}/pilota-fly.png` });
  // finish: carry the drone through the remaining rings
  const done = await page.evaluate(() => {
    const h = window.__assalto, S = h.sim, C = S.course;
    for (let g = 0; g < 400 && S.state === 'live'; g++) {
      const e = S.drones.set.get(S.pl.id), r = C.rings[C.idx]; if (!r) break;
      e.x = r.x - r.nx * 1.0; e.y = r.y - r.ny * 1.0; e.z = r.z - r.nz * 1.0; e.vx = e.vy = e.vz = 0; h.step(1 / 60);
      e.x = r.x + r.nx * 0.6; e.y = r.y + r.ny * 0.6; e.z = r.z + r.nz * 0.6; h.step(1 / 60);
    }
    return { idx: C.idx, done: C.done, medal: C.medal, time: C.time, state: S.state };
  });
  check(done.done && done.medal >= 1, `pilota: the run finishes with a medal (${JSON.stringify(done)})`);
  await step(page, 6);
  const res = await page.waitForSelector('.as-res', { timeout: 20000 }).then(() => true).catch(() => false);
  check(res, 'pilota: the results card');
  if (res) { await page.screenshot({ path: `${OUT}/pilota-res.png` }); check(/\d:\d\d/.test(await page.$eval('.as-res h2', (e) => e.textContent)), 'pilota: the time is shown'); }
  const s2 = await st();
  check(s2.drone?.best?.['porto-giro'] > 0 && s2.drone?.medals?.['porto-giro'] >= 1, `pilota: record and medal saved (${JSON.stringify(s2.drone)})`);
  await ctx.close();
}

if (want('phone')) {
  console.log('▸ Droni · phone landscape');
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await setup(ctx, 'phone', { mode: 'squadre', diff: 'veterano', xp: 300, bots: 3 });
  await page.goto(BASE + '?game=assalto&touch');
  await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 });
  await page.click('[data-a=as-play]');
  await waitGame(page); await hold(page); await step(page, 3.5);
  const tb = await page.evaluate(() => { const q = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, vis: getComputedStyle(e).display !== 'none' && r.width > 0 }; }; return { gad: q('[data-k=gad], .as-tb-gad, [data-b=gad]'), root: document.querySelector('.as-root')?.className }; });
  check(/as-drones/.test(tb.root || ''), `phone: the stage has the drone UI class (${tb.root})`);
  check(!!tb.gad?.vis, `phone: the gadget touch button is visible (${JSON.stringify(tb.gad)})`);
  await page.evaluate(() => { const S = window.__assalto.sim, g = window.__assalto.game, me = S.players[g.me]; g.input.touch.st.gad = true; });
  await step(page, 0.4);
  check(await page.evaluate(() => window.__assalto.sim.players[window.__assalto.game.me].pilot) > 0, 'phone: the touch gadget button launches the drone');
  await page.screenshot({ path: `${OUT}/phone-recon.png` });
  await ctx.close();
}

if (want('online')) {
  console.log('▸ Droni · online, a guest flies');
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const mk = async (tag) => {
    const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
    await p.addInitScript(() => {
      if (localStorage.getItem('as-dn-e2e')) return;
      localStorage.setItem('as-dn-e2e', '1');
      localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
      localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', diff: 'veterano', online: { bots: true, mode: 'squadre' } }));
    });
    return p;
  };
  const A = await mk('host'), B = await mk('ospite');
  await A.goto(BASE + '?game=assalto');
  await A.waitForSelector('.as-menu [data-a=as-net-host]');
  await A.evaluate(() => localStorage.setItem('baso_net_name', 'Anna'));
  await A.click('[data-a=as-net-host]');
  await A.waitForSelector('.nl-code[data-code]');
  const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
  await B.evaluate(() => localStorage.setItem('baso_net_name', 'Bruno')).catch(() => {});
  await B.goto(BASE + `?join=${code}&g=assalto&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
  await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
  await A.click('#nl-start');
  const ready = (p) => p.waitForFunction(() => { const r = window.__assalto; return r?.game?.raf && r.game.net && r.sim && r.game.view?.plugins?.length; }, null, { timeout: 60000 });
  await Promise.all([ready(A), ready(B)]);
  await B.waitForFunction(() => window.__assalto.sim.state === 'live', null, { timeout: 30000 });
  const inf = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__assalto.sim; return { g: !!S.drones, me: window.__assalto.game.me }; })));
  check(inf.every((x) => x.g) && inf[1].me === 1, `online: both pages have the drone layer (${JSON.stringify(inf)})`);
  await B.evaluate(() => { const g = window.__assalto.game; g.input.virt = { gad: true }; });
  await B.waitForTimeout(150); await B.evaluate(() => { window.__assalto.game.input.virt = null; });
  await B.waitForTimeout(700);
  const pi = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__assalto.sim, q = S.players[1]; return { pilot: q.pilot, kind: S.drones.set.get(q.pilot)?.cfg.id || null }; })));
  check(pi[0].pilot > 0 && pi[0].kind === 'recon' && pi[1].pilot === pi[0].pilot, `online: the guest's drone exists on both pages (${JSON.stringify(pi)})`);
  const p0 = await A.evaluate(() => { const S = window.__assalto.sim, e = S.drones.set.get(S.players[1].pilot); return { x: e.x, y: e.y, z: e.z }; });
  await B.evaluate(() => { window.__assalto.game.input.virt = { mz: 1, my: 0 }; });
  await B.waitForTimeout(1500); await B.evaluate(() => { window.__assalto.game.input.virt = null; });
  await B.waitForTimeout(800);
  const pos = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__assalto.sim, e = S.drones.set.get(S.players[1].pilot); return e ? { x: e.x, y: e.y, z: e.z } : null; })));
  const moved = Math.hypot(pos[0].x - p0.x, pos[0].z - p0.z), gap = Math.hypot(pos[0].x - pos[1].x, pos[0].y - pos[1].y, pos[0].z - pos[1].z);
  check(moved > 3, `online: the guest's inputs fly the drone on the host (${moved.toFixed(1)} m)`);
  check(gap < 4, `online: guest and host agree on the drone position (${gap.toFixed(2)} m)`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-host.png` }), B.screenshot({ path: `${OUT}/online-guest.png` })]);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-droni-e2e: all good');
