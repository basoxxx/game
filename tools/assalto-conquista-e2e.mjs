// Assalto Baso — Conquista browser test (Playwright). Part 1, desktop and phone landscape: the menu card and
// panel (map, participants), a 16 / 12-player match on Valle with the vehicles view plugin, walking up to a
// Grillo (prompt / touch button), E to drive it and driving it (chase camera, C for the first-person view),
// shooting from the passenger seat, the Tasso turret, the Martello picked up at the base, locked on an enemy
// vehicle and fired, a flag captured, the end of the match and the results. Part 2: online on two pages of one
// browser: the same match on both, the guest drives a jeep (host-authoritative, predicted on the guest) and
// shoots from it, the results reach both. Zero console errors. The loop is held in part 1.
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4867 --strictPort
//   node tools/assalto-conquista-e2e.mjs [baseUrl] [outDir]          ONLY=desktop,phone-landscape,online
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4867/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-conquista-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::|pointer ?lock/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const check = (c, m) => { if (!c) fail(m); else console.log(`  · ok ${m}`); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const only = process.env.ONLY;
const KEY = 'baso_assalto_v1';
const VPS = [
  { name: 'desktop', vp: [1440, 900], tier: 'high', n: 16 },
  { name: 'phone-landscape', vp: [844, 390], tier: 'low', touch: true, mobile: true, n: 12 },
];

for (const C of VPS) {
  if (only && !only.split(',').includes(C.name)) continue;
  const tag = C.name;
  console.log(`▸ Conquista · ${tag}`);
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await page.addInitScript(([c, key]) => {
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: c.tier, gfx: c.tier === 'low' ? 'low' : 'high', sound: false, music: false }));
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: 'squadre', diff: 'recluta', xp: 300 }));
  }, [C, KEY]);
  const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const step = (sec, dt = 1 / 30) => page.evaluate(([s, d]) => { const h = window.__assalto; for (let i = 0; i < s / d && !h.game.over; i++) h.step(d); h.render(); return h.game.over; }, [sec, dt]);
  // human input: keyboard on desktop, the touch controls' state on the phone
  const press = async (key, st, sec = 0.15) => {
    if (C.touch) { await page.evaluate(([k]) => { window.__assalto.game.input.touch.st[k[0]] = k[1]; }, [st]); await step(sec); await page.evaluate(([k]) => { const s = window.__assalto.game.input.touch.st; s[k[0]] = typeof k[1] === 'number' ? (k[0] === 'slot' ? -1 : 0) : false; }, [st]); }
    else { await page.keyboard.down(key); await step(sec); await page.keyboard.up(key); }
  };
  const hold = (k, v) => page.evaluate(([k, v, touch]) => { const I = window.__assalto.game.input; if (touch) I.touch.st[k] = v; else { I.virt ||= {}; I.virt[k] = v; } }, [k, v, !!C.touch]);
  const me = () => page.evaluate(() => { const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me], e = S.ents.vehicleOf(p); return { ride: p.ride, kind: e?.kind, x: p.x, z: p.z, alive: p.alive, shots: p.shots, ex: e?.x, ez: e?.z, sp: e?.speed, cur: p.cur, g2: p.guns[2]?.id || null, heat: e?.guns?.[p.ride?.k]?.heat ?? 0 }; });
  // put the local player next to a vehicle of its team (the crew sent home), facing it
  const beside = (kind) => page.evaluate(([kind]) => {
    const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me];
    if (p.ride) S.ents.use(p);
    const e = S.ents.list.filter((q) => q.kind === kind && q.alive && !q.gone).sort((a, b) => a.crew().length - b.crew().length)[0];
    for (const c of e.crew()) e.leave(c);
    const x = S.cq.bases[p.team].x + (p.team ? -30 : 30), z = S.cq.bases[p.team].z + 22;
    e.reset(x, S.world.ground(x, z), z, p.team ? Math.PI / 2 : -Math.PI / 2, p.team);
    const o = e.toWorld(e.constructor.size[0] + 1, 0); p.x = o.x; p.z = o.z; p.y = S.world.ground(o.x, o.z); p.vx = p.vy = p.vz = 0; p.alive = true; p.inv = 999; p.hp = 100;
    g.yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z)); g.pitch = -0.1;
    for (const q of S.players) if (q !== p && q.team !== p.team) q.inv = 0;
    return e.id;
  }, [kind]);

  // ── menu
  await page.goto(BASE + '?game=assalto');
  await page.waitForSelector('.as-menu .as-modes', { timeout: 30000 });
  await page.click('[data-a=as-mode][data-id=conquista]');
  await page.waitForSelector('[data-a=as-cqn]');
  check(await page.$('[data-a=as-cqmap][data-id=valle]') != null, `${tag}: Valle in the Conquista map list`);
  await page.click(`[data-a=as-cqn][data-id="${C.n}"]`);
  { const s = await store(); check(s.mode === 'conquista' && s.cqn === C.n, `${tag}: Conquista menu choices saved (${s.mode}, ${s.cqn})`); }
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(ov <= 2, `${tag}: Conquista panel fits (${ov})`);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png`, fullPage: tag === 'desktop' });
  await page.click('[data-a=as-play]');
  await page.waitForFunction(() => window.__assalto?.game?.raf && window.__assalto.sim && window.__assalto.game.view?.plugins?.length, null, { timeout: 90000 });
  await page.evaluate(() => { window.__assalto.hold = true; });
  const info = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, n: S.players.length, bots: S.players.filter((p) => p.bot).length, veh: S.ents.list.length, flags: S.cq.flags.length, plug: window.__assalto.game.view.plugins.length }; });
  check(info.mode === 'conquista' && info.map === 'valle' && info.n === C.n && info.bots === C.n - 1 && info.veh === 6 && info.flags === 5 && info.plug === 1, `${tag}: match on Valle ${JSON.stringify(info)}`);
  await step(4);
  check(await page.evaluate(() => window.__assalto.sim.state === 'live'), `${tag}: the match is live`);
  await page.screenshot({ path: `${OUT}/${tag}-start.png` });

  // ── a jeep: prompt, E, drive
  await beside('jeep'); await step(0.3);
  const pr = await page.$eval('.as-prompt', (e) => (e.classList.contains('on') ? e.textContent : '')).catch(() => '');
  check(/Grillo/.test(pr), `${tag}: the vehicle prompt shows ("${pr}")`);
  if (C.touch) { const lab = await page.$eval('.as-tb.use', (e) => e.classList.contains('show') && e.textContent).catch(() => ''); check(lab === 'Sali', `${tag}: the touch action button reads "${lab}"`); }
  await press('KeyE', ['use', true]);
  let m = await me();
  check(m.ride && m.kind === 'jeep' && m.ride.k === 0, `${tag}: E takes the wheel of the Grillo ${JSON.stringify(m.ride)}`);
  const panel = await page.$eval('.as-mpanel', (e) => e.textContent).catch(() => '');
  check(/Grillo/.test(panel) && /km\/h/.test(panel), `${tag}: the vehicle panel shows (“${panel.slice(0, 60)}”)`);
  const x0 = m.ex, z0 = m.ez;
  if (C.touch) await hold('mz', 1); else await page.keyboard.down('KeyW');
  await step(3.5);
  await page.screenshot({ path: `${OUT}/${tag}-drive.png` });
  if (C.touch) await hold('mz', 0); else await page.keyboard.up('KeyW');
  m = await me();
  check(Math.hypot(m.ex - x0, m.ez - z0) > 15 && m.ride, `${tag}: drives the jeep (${Math.hypot(m.ex - x0, m.ez - z0).toFixed(1)} m, ${(m.sp * 3.6).toFixed(0)} km/h)`);
  await press('KeyC', ['crouch', true], 0.2); await step(0.3);
  const fpv = await page.evaluate(() => window.__assalto.game.vride?.mode);
  check(fpv === 'first', `${tag}: C switches to the first-person view (${fpv})`);
  await page.screenshot({ path: `${OUT}/${tag}-drive-first.png` });
  await press('KeyC', ['crouch', true], 0.2);
  if (C.touch) await hold('jump', true); else await page.keyboard.down('Space');
  await step(2);
  if (C.touch) await hold('jump', false); else await page.keyboard.up('Space');

  // ── shoot from the passenger seat
  await press('Digit2', ['slot', 1], 0.2);
  m = await me();
  check(m.ride?.k === 1, `${tag}: 2 moves to the passenger seat (${m.ride?.k})`);
  await page.evaluate(() => { const g = window.__assalto.game; g.pitch = 0.05; });
  const s0 = m.shots;
  await hold('fire', true); await step(1); await hold('fire', false);
  m = await me();
  check(m.shots > s0 && m.ride, `${tag}: the passenger shoots its own gun (${s0} → ${m.shots} shots)`);
  await page.screenshot({ path: `${OUT}/${tag}-passenger.png` });

  // ── the Tasso turret
  await beside('blindo'); await step(0.2);
  await press('KeyE', ['use', true]);
  await press('Digit2', ['slot', 1], 0.2);
  m = await me();
  check(m.ride && m.kind === 'blindo' && m.ride.k === 1, `${tag}: into the Tasso, then to its turret ${JSON.stringify(m.ride)}`);
  const vs = await page.evaluate(() => { const S = window.__assalto.sim; S.__vs = 0; return 0; });
  void vs;
  await hold('fire', true); await step(1.2); m = await me(); await hold('fire', false);
  check(m.heat > 0.1, `${tag}: the turret's Mitragliera fires (heat ${m.heat.toFixed(2)})`);
  await page.screenshot({ path: `${OUT}/${tag}-turret.png` });

  // ── the Martello: picked up at the base, locked on an enemy vehicle, fired
  await page.evaluate(() => { const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me]; if (p.ride) S.ents.use(p); const P = S.ents.pick.find((q) => q.kind === 'razzo' && Math.hypot(q.x - S.cq.bases[p.team].x, q.z - S.cq.bases[p.team].z) < 30); P.t = 0; p.x = P.x; p.z = P.z; p.y = S.world.ground(P.x, P.z); });
  await step(0.6);
  m = await me();
  check(m.g2 === 'razzo' && m.cur === 2, `${tag}: walking over the crate gives the Martello, in hand (${m.g2}, slot ${m.cur})`);
  const tgt = await page.evaluate(() => {
    const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me];
    const e = S.ents.list.find((q) => q.kind === 'jeep' && q.alive && q.home !== p.team);
    for (const c of e.crew()) e.leave(c);
    const dx = p.team ? -1 : 1, x = p.x + dx * 40, z = p.z;
    e.reset(x, S.world.ground(x, z), z, 0, 1 - p.team);
    const bot = S.players.find((q) => q.bot && q.team !== p.team); bot.x = x + 3; bot.z = z; bot.alive = true; e.enter(bot, 1); bot.inv = 0; // a passenger: the jeep stays put
    g.yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z)); g.pitch = Math.atan2(e.y + 0.9 - (p.y + 1.6), 40);
    window.__tgt = e.id; return { id: e.id, hp: e.hp, crew: e.crew().length };
  });
  await page.evaluate(() => { window.__aim = () => { const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me], e = S.ents.get(window.__tgt); g.yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z)); g.pitch = Math.atan2(e.y + 0.9 - (p.y + 1.6), Math.hypot(e.x - p.x, e.z - p.z)); }; });
  await hold('ads', true);
  for (let k = 0; k < 6; k++) { await page.evaluate(() => window.__aim()); await step(0.25); }
  const lockTxt = await page.$eval('.as-mpanel', (e) => e.textContent).catch(() => '');
  check(/Agganciato/.test(lockTxt), `${tag}: the launcher locks on the enemy jeep ("${lockTxt.slice(0, 50)}")`);
  await page.screenshot({ path: `${OUT}/${tag}-lock.png` });
  await hold('fire', true); await step(0.2); await hold('fire', false); await hold('ads', false);
  await step(3);
  const hit = await page.evaluate(() => { const e = window.__assalto.sim.ents.get(window.__tgt); return { hp: e.hp, alive: e.alive }; });
  check(hit.hp < tgt.hp, `${tag}: the rocket hits it (${Math.round(tgt.hp)} → ${Math.round(hit.hp)} hp${hit.alive ? '' : ', destroyed'})`);
  await page.screenshot({ path: `${OUT}/${tag}-rocket.png` });

  // ── a flag captured (enemies kept away), then the end
  await page.evaluate(() => { const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me], f = S.cq.flags[1]; p.x = f.x + 1; p.z = f.z + 1; p.y = S.world.ground(p.x, p.z); window.__keep = setInterval(() => {}, 1000); for (const q of S.players) if (q !== p && Math.hypot(q.x - f.x, q.z - f.z) < 30) { if (q.ride) S.ents.use(q); q.x = S.cq.bases[q.team].x; q.z = S.cq.bases[q.team].z; } });
  for (let k = 0; k < 14; k++) { await page.evaluate(() => { const S = window.__assalto.sim, g = window.__assalto.game, p = S.players[g.me], f = S.cq.flags[1]; p.alive = true; p.hp = 100; p.x = f.x + 1; p.z = f.z + 1; for (const q of S.players) if (q !== p && Math.hypot(q.x - f.x, q.z - f.z) < f.r * 1.6 + 2) { if (q.ride) S.ents.use(q); q.x = S.cq.bases[q.team].x; q.z = S.cq.bases[q.team].z; } }); await step(0.8); }
  const fl = await page.evaluate(() => { const S = window.__assalto.sim; return { own: S.cq.flags[1].own, me: S.players[window.__assalto.game.me].team }; });
  check(fl.own === fl.me, `${tag}: standing in the ring captures flag B (${JSON.stringify(fl)})`);
  await page.screenshot({ path: `${OUT}/${tag}-flag.png` });
  await page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; S.cq.T[1 - p.team] = 0; });
  await step(6);
  await page.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail(`${tag}: no results`));
  const res = await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  check(res === 'Vittoria!', `${tag}: results "${res}"`);
  await page.screenshot({ path: `${OUT}/${tag}-results.png` });
  await ctx.close();
}

// ───── online on two pages: the guest drives
if (!only || only.split(',').includes('online')) {
  console.log('▸ Conquista · online');
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const newPage = async (tag) => {
    const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
    await p.addInitScript(() => {
      if (localStorage.getItem('as-cq-e2e')) return;
      localStorage.setItem('as-cq-e2e', '1');
      localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
      localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', diff: 'recluta', online: { bots: true, mode: 'conquista' } }));
    });
    return p;
  };
  const A = await newPage('host'), B = await newPage('ospite');
  await A.goto(BASE + '?game=assalto');
  await A.waitForSelector('.as-menu [data-a=as-net-host]');
  check(await A.$('[data-a=as-cqmap][data-id=valle]') != null, 'online: the Conquista map picker in the online panel');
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
  check(info[0].role === 'host' && info[1].role === 'guest' && info.every((x) => x.mode === 'conquista' && x.map === 'valle' && x.n === 16 && x.bots === 14) && info[0].seed === info[1].seed, `online: the same Conquista match on both pages ${JSON.stringify(info)}`);
  await A.waitForFunction(() => window.__assalto.sim.state === 'live', null, { timeout: 15000 });
  await B.waitForFunction(() => window.__assalto.sim.state === 'live' && window.__assalto.sim.ents.list.length === 6, null, { timeout: 15000 }).catch(() => fail('online: the guest has no vehicles'));
  // the host puts the guest beside a free jeep of its team; the guest presses E
  const gi = info[1].me;
  const jid = await A.evaluate(([gi]) => {
    const S = window.__assalto.sim, p = S.players[gi];
    const e = S.ents.list.filter((q) => q.kind === 'jeep' && q.alive).sort((a, b) => a.crew().length - b.crew().length)[0];
    for (const c of e.crew()) e.leave(c);
    const x = S.cq.bases[p.team].x + (p.team ? -30 : 30), z = S.cq.bases[p.team].z + 22;
    e.reset(x, S.world.ground(x, z), z, p.team ? Math.PI / 2 : -Math.PI / 2, p.team);
    const o = e.toWorld(e.constructor.size[0] + 1, 0); p.x = o.x; p.z = o.z; p.y = S.world.ground(o.x, o.z); p.vx = p.vy = p.vz = 0; p.inv = 999;
    window.__god = setInterval(() => { const q = window.__assalto.sim.players[gi]; q.hp = 100; q.inv = 999; const v = window.__assalto.sim.ents.get(e.id); if (v) v.hp = v.maxHp; }, 100);
    return e.id;
  }, [gi]);
  await B.waitForTimeout(700);
  const gpr = await B.$eval('.as-prompt', (e) => (e.classList.contains('on') ? e.textContent : '')).catch(() => '');
  check(/Grillo/.test(gpr), `online: the guest sees the vehicle prompt ("${gpr}")`);
  await B.evaluate(() => { window.__assalto.game.input.virt = { use: true }; }); await B.waitForTimeout(250); await B.evaluate(() => { window.__assalto.game.input.virt = null; });
  await B.waitForTimeout(700);
  const rides = await Promise.all([A, B].map((p) => p.evaluate(([gi]) => window.__assalto.sim.players[gi].ride, [gi])));
  check(rides.every((r) => r && r.ent === jid && r.k === 0), `online: the guest at the wheel on both pages ${JSON.stringify(rides)}`);
  const p0 = await A.evaluate(([j]) => { const e = window.__assalto.sim.ents.get(j); return [e.x, e.z]; }, [jid]);
  await B.evaluate(() => { window.__assalto.game.input.virt = { mz: 1 }; });
  await B.waitForTimeout(1500);
  const mid = await Promise.all([A, B].map((p) => p.evaluate(([j]) => { const e = window.__assalto.sim.ents.get(j); return [e.x + e.err.x, e.z + e.err.z, e.speed]; }, [jid])));
  await Promise.all([A.screenshot({ path: `${OUT}/online-drive-host.png` }), B.screenshot({ path: `${OUT}/online-drive-guest.png` })]);
  await B.waitForTimeout(1500);
  await B.evaluate(() => { window.__assalto.game.input.virt = { jump: true }; });
  await B.waitForTimeout(1800);
  await B.evaluate(() => { window.__assalto.game.input.virt = null; });
  await B.waitForTimeout(600);
  const end = await Promise.all([A, B].map((p) => p.evaluate(([j]) => { const e = window.__assalto.sim.ents.get(j); return [e.x, e.z, e.speed]; }, [jid])));
  const moved = Math.hypot(end[0][0] - p0[0], end[0][1] - p0[1]), gap = Math.hypot(end[0][0] - end[1][0], end[0][1] - end[1][1]), midGap = Math.hypot(mid[0][0] - mid[1][0], mid[0][1] - mid[1][1]);
  check(moved > 15, `online: the guest's driving moves the jeep on the host (${moved.toFixed(1)} m)`);
  check(midGap < 8, `online: while driving the guest's jeep is close to the host's (${midGap.toFixed(2)} m apart, ${(mid[0][2] * 3.6).toFixed(0)} km/h)`);
  check(gap < 1, `online: stopped, the jeep is in the same place on both pages (${gap.toFixed(2)} m)`);
  // the guest moves to the passenger seat and shoots
  const sh0 = await A.evaluate(([gi]) => window.__assalto.sim.players[gi].shots, [gi]);
  await B.evaluate(() => { window.__assalto.game.input.virt = { slot: 1, once: true }; }); await B.waitForTimeout(300);
  await B.evaluate(() => { window.__assalto.game.input.virt = { fire: true }; }); await B.waitForTimeout(900); await B.evaluate(() => { window.__assalto.game.input.virt = null; });
  await A.waitForTimeout(500);
  const sh = await A.evaluate(([gi]) => { const p = window.__assalto.sim.players[gi]; return { shots: p.shots, k: p.ride?.k }; }, [gi]);
  check(sh.k === 1 && sh.shots > sh0, `online: the guest shoots from the passenger seat (seat ${sh.k}, ${sh0} → ${sh.shots} shots on the host)`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-shoot-host.png` }), B.screenshot({ path: `${OUT}/online-shoot-guest.png` })]);
  // the end reaches both
  await A.evaluate(() => { clearInterval(window.__god); window.__assalto.sim.cq.T[1] = 0.1; });
  await Promise.all([A.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('online: host has no results')), B.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('online: guest has no results'))]);
  const tt = await Promise.all([A, B].map((p) => p.$eval('.as-res-sub', (e) => e.textContent).catch(() => '')));
  check(tt[0] && tt[0] === tt[1], `online: same results "${tt}"`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-res-host.png` }), B.screenshot({ path: `${OUT}/online-res-guest.png` })]);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-conquista-e2e: all good');
