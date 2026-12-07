// Assalto Baso — Ultimo in Piedi browser test (Playwright). Part 1, desktop and phone landscape: the menu card and
// panel (participants, solo/duo), a 16-player match on the Isola accelerated by the test (the zone timers run
// 4-6 times faster): the plane and its view plugin, the big map (M or the Mappa button) and a landing mark, the
// drop, the parachute and the landing, the loot and the inventory panel, the zone and its wall, then the match
// on autopilot to the end (desktop) or out early with "Vedi il risultato" (phone); results and the saved record.
// Part 2: online on two pages of one browser ("Stesso computer"), 2 humans + bots to 16: the same match on
// both, per-guest snapshots (interest management: far players are not sent), the guest drops and lands, the zone
// and the taken loot agree, the end reaches both. Zero console errors. The loop is held in part 1 and the test
// drives window.__assalto.step(dt).
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4827 --strictPort
//   node tools/assalto-royale-e2e.mjs [baseUrl] [outDir]          ONLY=desktop,phone-landscape,online
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4827/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-royale-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::|pointer ?lock/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const check = (c, m) => { if (!c) fail(m); else console.log(`  · ok ${m}`); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const only = process.env.ONLY;
const KEY = 'baso_assalto_v1';
const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: process.env.TIER || 'med', full: true },
  { name: 'phone-landscape', vp: [844, 390], tier: 'low', touch: true, mobile: true },
];

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const tag = C.name;
  console.log(`▸ Ultimo in Piedi · ${tag}`);
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await page.addInitScript(([c, key]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: 'squadre', diff: 'veterano', xp: 300, opt: { tier: c.tier } }));
  }, [C, KEY]);
  const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  await page.goto(BASE + '?game=assalto');
  await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 });
  await page.click('[data-a=as-mode][data-id=royale]');
  await page.waitForSelector('[data-a=br-n]');
  await page.click('[data-a=br-n][data-id="20"]');
  await page.click('[data-a=br-duo][data-id="1"]');
  { const s = await store(); check(s.mode === 'royale' && s.br?.n === 20 && s.br.duo === true, `${tag}: royale menu choices saved ${JSON.stringify(s.br)}`); }
  await page.click('[data-a=br-n][data-id="16"]');
  await page.click('[data-a=br-duo][data-id="0"]');
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(ov <= 2, `${tag}: royale panel fits (${ov})`);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png`, fullPage: tag === 'desktop' });
  await page.click('[data-a=as-play]');
  await page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim && window.__assalto.game.view?.plugins?.length >= 2, null, { timeout: 90000 });
  await page.evaluate(() => { window.__assalto.hold = true; });
  const step = (sec, dt = 1 / 30) => page.evaluate(([s, d]) => {
    const h = window.__assalto;
    for (let i = 0; i < s / d && !h.game.over; i++) h.step(d);
    h.render(); return h.game.over;
  }, [sec, dt]);
  const st = () => page.evaluate(() => {
    const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me], B = S.br, Z = B.zone;
    return { state: S.state, ph: p.brPh, alive: p.alive, y: Math.round(p.y), guns: p.guns.slice(0, 3).filter(Boolean).length, zone: Z.st, zph: Z.ph, r: Math.round(Z.r), left: S.players.filter((q) => q.alive).length, win: B.win, loot: B.loot.count(), over: g.over };
  });
  const info = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, n: S.players.length, bots: S.players.filter((p) => p.bot).length, plug: window.__assalto.game.view.plugins.length, duo: S.br.duo }; });
  check(info.mode === 'royale' && info.map === 'isola' && info.n === 16 && info.bots === 15 && !info.duo, `${tag}: a 16-player solo match on the Isola ${JSON.stringify(info)}`);
  // the test runs the match faster (plane, zone timers and damage)
  await page.evaluate((k) => { window.__assalto.sim.br.k = k; }, C.full ? 4 : 6);
  await step(1.2);
  let s = await st();
  check(s.state === 'warm' && s.ph === 0, `${tag}: everyone on the plane while it lines up ${JSON.stringify(s)}`);
  await page.screenshot({ path: `${OUT}/${tag}-plane.png` });
  // the big map and a landing mark
  if (C.touch) await page.click('.br-mapbtn'); else await page.keyboard.press('KeyM');
  await page.waitForSelector('.br-map canvas', { timeout: 5000 }).catch(() => fail(`${tag}: the big map did not open`));
  await step(0.3);
  const target = await page.evaluate(() => { const S = window.__assalto.sim, P = S.map.places.find((q) => /paese|borgo|town/i.test(q.id + q.name)) || S.map.places[0]; return { x: P.x, z: P.z, name: P.name }; });
  const cv = await page.$('.br-map canvas');
  const bb = await cv.boundingBox();
  const W = await page.evaluate(() => window.__assalto.sim.map.W);
  await page.mouse.click(bb.x + target.x / W * bb.width, bb.y + target.z / W * bb.height);
  await step(0.2);
  const mark = await page.evaluate(() => window.__assalto.sim.players[window.__assalto.game.me].brMark);
  check(mark && Math.hypot(mark[0] - target.x, mark[1] - target.z) < 30, `${tag}: a landing mark near ${target.name} (${mark})`);
  await page.screenshot({ path: `${OUT}/${tag}-map.png` });
  if (C.touch) await page.click('.br-map-x'); else await page.keyboard.press('KeyM');
  check(!(await page.$('.br-map')), `${tag}: the big map closes`);
  // to the drop: on the plane until the mark, then the fall and the parachute
  let sawFall = false, sawChute = false;
  for (let k = 0; k < 120; k++) {
    await step(0.5);
    s = await st();
    if (s.ph === 1 && !sawFall) { sawFall = true; await page.screenshot({ path: `${OUT}/${tag}-fall.png` }); }
    if (s.ph === 2 && !sawChute) { sawChute = true; await step(0.6); await page.screenshot({ path: `${OUT}/${tag}-chute.png` }); }
    if (s.ph === 3) break;
  }
  check(sawFall && sawChute && s.ph === 3 && s.state === 'live', `${tag}: dropped at the mark, fell, opened the parachute and landed ${JSON.stringify(s)}`);
  // without steering the drop is from the point of the line nearest the mark: land within that distance (+ drift)
  const land = await page.evaluate(([tx, tz]) => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me], P = S.br.plane; const off = Math.abs((tx - P.ax) * P.dz - (tz - P.az) * P.dx); return [p.x, p.z, off]; }, [target.x, target.z]);
  check(Math.hypot(land[0] - target.x, land[1] - target.z) < land[2] + 80, `${tag}: landed near the mark (${land.slice(0, 2).map(Math.round)} vs ${target.x},${target.z}, ${Math.round(land[2])} m off the line)`);
  await step(0.5);
  await page.screenshot({ path: `${OUT}/${tag}-landed.png` });
  const panel = await page.$eval('.as-mpanel', (e) => e.textContent).catch(() => '');
  check(/—/.test(panel) && /Kit/.test(panel), `${tag}: the inventory panel ("${panel.slice(0, 60)}")`);
  // the loot around: drawn by the view plugin, a gun picked up by walking onto it and pressing E
  const gun = await page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; let best = null, bd = 1e9; S.br.loot.near(p.x, p.z, 120, (it, d2) => { if (it.k === 'g' && d2 < bd) { bd = d2; best = it; } }); if (!best) return null; p.x = best.x + 0.6; p.z = best.z; p.y = best.y; p.vx = p.vz = 0; return { id: best.id, w: best.w }; });
  check(!!gun, `${tag}: a gun on the floor nearby (${gun?.w})`);
  await step(0.3);
  await page.screenshot({ path: `${OUT}/${tag}-loot.png` });
  const pr = await page.$eval('.as-prompt', (e) => (e.classList.contains('on') ? e.textContent : '')).catch(() => '');
  check(/Prendi|E/.test(pr), `${tag}: the pick-up prompt ("${pr}")`);
  if (C.touch) { await page.evaluate(() => { window.__assalto.game.input.touch.st.use = true; }); await step(0.1); await page.evaluate(() => { window.__assalto.game.input.touch.st.use = false; }); }
  else { await page.keyboard.down('KeyE'); await step(0.1); await page.keyboard.up('KeyE'); }
  await step(0.3);
  s = await st();
  check(s.guns >= 1, `${tag}: picked up a gun ${JSON.stringify(s)}`);
  const vis = await page.evaluate(() => { let n = 0; window.__assalto.game.view.scene.traverse((o) => { if (o.isInstancedMesh && o.visible && o.count > 0) n++; }); return n; });
  check(vis > 5, `${tag}: instanced drawables in the scene (${vis})`);
  if (C.full) {
    // the rest of the match on autopilot, faster: it must end with one winner
    await page.evaluate(() => { window.__assalto.game.autopilot(true); });
    let zoneShot = false, specShot = false;
    for (let k = 0; k < 200; k++) {
      const over = await step(3);
      s = await st();
      if (!zoneShot && s.zone === 'shrink') { zoneShot = true; await page.screenshot({ path: `${OUT}/${tag}-zone.png` }); const top = await page.$eval('.as-top', (e) => e.textContent).catch(() => ''); check(/zona|stringe/i.test(top), `${tag}: the top bar tells about the zone ("${top.slice(0, 80)}")`); }
      if (!s.alive && !specShot) { specShot = true; await step(1); await page.screenshot({ path: `${OUT}/${tag}-spectate.png` }); const out = await page.$eval('.br-out', (e) => e.textContent).catch(() => ''); check(/posto/.test(out), `${tag}: out of the match, spectating ("${out.slice(0, 50)}")`); }
      if (over || s.state === 'over') break;
    }
    check(s.state === 'over' && s.win >= 0 && s.left >= 1, `${tag}: the accelerated match ends with one winner ${JSON.stringify(s)}`);
    await step(3.5);
    check(zoneShot, `${tag}: the zone shrank during the match`);
  } else {
    // out early: the out card and "Vedi il risultato"
    await page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; p.hp = 1; p.armour = 0; p.x = S.br.zone.x + S.br.zone.r + 60; });
    await page.evaluate(() => { window.__assalto.sim.br.zone.st = 'wait'; });
    for (let k = 0; k < 30; k++) { await step(0.5); s = await st(); if (!s.alive) break; }
    if (s.alive) await page.evaluate(() => { const S = window.__assalto.sim, g = window.__assalto.game; S.kill(S.players[g.me], null, 'zona'); });
    await step(1.5);
    s = await st();
    check(!s.alive, `${tag}: out of the match ${JSON.stringify(s)}`);
    await page.waitForSelector('[data-br=result]', { timeout: 5000 }).catch(() => fail(`${tag}: no "Vedi il risultato" button`));
    await page.screenshot({ path: `${OUT}/${tag}-out.png` });
    await page.click('[data-br=result]').catch(() => fail(`${tag}: could not press "Vedi il risultato"`));
    await step(0.3);
  }
  await page.waitForSelector('.as-res', { timeout: 15000 }).catch(() => fail(`${tag}: no results`));
  const title = await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  check(/posto|piedi/i.test(title), `${tag}: results "${title}"`);
  await page.screenshot({ path: `${OUT}/${tag}-results.png` });
  { const s2 = await store(); check(s2.br?.games === 1 && s2.br.best >= 1 && s2.xp > 300, `${tag}: record and XP saved ${JSON.stringify(s2.br)} xp ${s2.xp}`); }
  await page.click('[data-a=as-back]');
  await page.waitForSelector('.as-menu', { timeout: 10000 }).catch(() => fail(`${tag}: back to the menu`));
  await ctx.close();
}

// ───── online on two pages
if (!only || only.split(',').includes('online')) {
  console.log('▸ Ultimo in Piedi · online');
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const newPage = async (tag) => {
    const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
    await p.addInitScript(() => {
      if (localStorage.getItem('as-br-e2e')) return;
      localStorage.setItem('as-br-e2e', '1');
      localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
      localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', diff: 'veterano', online: { bots: true, mode: 'royale' }, opt: { tier: 'low' } }));
    });
    return p;
  };
  const A = await newPage('host'), B = await newPage('ospite');
  await A.goto(BASE + '?game=assalto');
  await A.waitForSelector('.as-menu [data-a=as-net-host]');
  const hint = await A.$eval('.as-panel .as-hint', (e) => e.textContent).catch(() => '');
  check(/Isola/.test(hint), `online: the royale room hint ("${hint.slice(0, 60)}")`);
  await A.evaluate(() => localStorage.setItem('baso_net_name', 'Anna'));
  await A.click('[data-a=as-net-host]');
  await A.waitForSelector('.nl-code[data-code]');
  const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
  await A.evaluate(() => localStorage.setItem('baso_net_name', 'Bruno'));
  await B.goto(BASE + `?join=${code}&g=assalto&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
  await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
  await A.click('#nl-start');
  const ready = (p) => p.waitForFunction(() => { const r = window.__assalto; return r?.game?.raf && r.game.net && r.sim && r.game.view?.plugins?.length >= 2; }, null, { timeout: 90000 });
  await Promise.all([ready(A), ready(B)]);
  const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__assalto.game, S = g.sim; return { role: g.online.role, me: g.me, mode: S.mode, map: S.map.id, n: S.players.length, bots: S.players.filter((q) => q.bot).length, loot: S.br.loot.sig() }; })));
  check(info[0].role === 'host' && info[1].role === 'guest' && info.every((x) => x.mode === 'royale' && x.map === 'isola' && x.n === 16 && x.bots === 14) && info[0].loot === info[1].loot, `online: the same match and loot on both pages ${JSON.stringify(info)}`);
  // faster on both (the plane is drawn locally from the clock)
  await Promise.all([A, B].map((p) => p.evaluate(() => { window.__assalto.sim.br.k = 4; })));
  await A.waitForFunction(() => window.__assalto.sim.state === 'live', null, { timeout: 20000 });
  // the guest drops with a jump
  await B.waitForTimeout(1500);
  await B.evaluate(() => { window.__assalto.game.input.virt = { jump: true }; }); await B.waitForTimeout(200); await B.evaluate(() => { window.__assalto.game.input.virt = null; });
  await A.waitForFunction(() => window.__assalto.sim.players[1].brPh >= 1, null, { timeout: 10000 }).catch(() => fail('online: the guest did not jump'));
  await A.evaluate(() => { const g = window.__assalto.game; g.autopilot(true); });
  await B.waitForFunction(() => window.__assalto.sim.players[window.__assalto.game.me].brPh === 3, null, { timeout: 60000 }).catch(() => fail('online: the guest did not land'));
  await A.waitForFunction(() => window.__assalto.sim.players[0].brPh === 3, null, { timeout: 60000 }).catch(() => fail('online: the host did not land'));
  await Promise.all([A.screenshot({ path: `${OUT}/online-host.png` }), B.screenshot({ path: `${OUT}/online-guest.png` })]);
  // interest management: the host sends each guest only what is near it
  const net = await A.evaluate(() => { const S = window.__assalto.sim, me = S.players[1]; let far = 0; for (const q of S.players) if (q.alive && Math.hypot(q.x - me.x, q.z - me.z) > 320) far++; return { far }; });
  const gview = await B.evaluate(() => { const S = window.__assalto.sim; return { far: S.players.filter((q) => q.brFar).length }; });
  check(net.far === 0 || gview.far > 0, `online: far players are left out of the guest's snapshot (${net.far} far on the host, ${gview.far} marked far on the guest)`);
  // the zone and the taken loot agree
  await A.waitForFunction(() => window.__assalto.sim.br.zone.st !== 'idle', null, { timeout: 40000 }).catch(() => fail('online: the zone did not start'));
  await B.waitForTimeout(1200);
  const zz = await Promise.all([A, B].map((p) => p.evaluate(() => { const Z = window.__assalto.sim.br.zone, L = window.__assalto.sim.br.loot; return { ph: Z.ph, st: Z.st, x: Math.round(Z.nx), z: Math.round(Z.nz), nr: Math.round(Z.nr), taken: L.n0 - L.it.slice(0, L.n0).filter(Boolean).length }; })));
  check(zz[0].ph === zz[1].ph && Math.abs(zz[0].x - zz[1].x) <= 2 && Math.abs(zz[0].z - zz[1].z) <= 2 && Math.abs(zz[0].nr - zz[1].nr) <= 2, `online: the same zone on both pages ${JSON.stringify(zz)}`);
  check(zz[0].taken > 0 && Math.abs(zz[0].taken - zz[1].taken) <= 3, `online: the taken loot agrees (${zz[0].taken} / ${zz[1].taken})`);
  const pan = await B.$eval('.as-top', (e) => e.textContent).catch(() => '');
  check(/in gioco|vivi|\d/.test(pan), `online: the guest's top bar ("${pan.slice(0, 60)}")`);
  // the end reaches both: the host leaves only the guest standing
  await A.evaluate(() => { const S = window.__assalto.sim; for (const q of S.players) if (q.i !== 1 && q.alive) S.kill(q, null, 'zona'); });
  await Promise.all([A.waitForSelector('.as-res', { timeout: 25000 }).catch(() => fail('online: host has no results')), B.waitForSelector('.as-res', { timeout: 25000 }).catch(() => fail('online: guest has no results'))]);
  const tt = await Promise.all([A, B].map((p) => p.$eval('.as-res h2', (e) => e.textContent).catch(() => '')));
  check(/posto|piedi/i.test(tt[0]) && /piedi/i.test(tt[1]), `online: results on both ("${tt[0]}" / "${tt[1]}")`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-res-host.png` }), B.screenshot({ path: `${OUT}/online-res-guest.png` })]);
  await ctx.close();
}
await browser.close();
console.log(issues.length ? `\n${issues.length} problemi` : '\nTutto ok');
process.exit(issues.length ? 1 : 0);
