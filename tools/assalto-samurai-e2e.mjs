// Assalto Baso — Samurai browser test (Playwright). Part 1, desktop and phone landscape: the Samurai card and
// panel, the honour duel (stance panel, a round to the score), Assedio al castello (the gate struck and broken, the
// keep, the results and the record), Ronin (wave 1 from the bamboo, the end, the record), Samurai contro ninja.
// Part 2: Ronin online on two pages of one browser ("Stesso computer"): the same run, the bandits in the same
// places, the guest's blows count on the host, the results on both. Zero console errors. The loop is held in
// part 1 and the test drives window.__assalto.step(dt).
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4731 --strictPort
//   node tools/assalto-samurai-e2e.mjs [baseUrl] [outDir]          ONLY=desktop,phone-landscape,online
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4731/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-samurai-shots';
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
  console.log(`▸ Samurai · ${tag}`);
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
    for (let i = 0; i < s / d && !h.game.over; i++) { h.step(d); if (g) for (const p of h.sim.players) if (p.team === h.sim.players[h.game.me].team && p.alive) p.hp = p.maxHp; }
    h.render(); return h.game.over;
  }, [sec, god, dt]);
  const pick = (m) => page.click(`[data-a=as-pk][data-k="samurai.mode"][data-id="${m}"]`);
  const open = async (m) => { await page.click('[data-a=as-mode][data-id=samurai]'); await page.waitForSelector('[data-a=as-pk][data-k="samurai.mode"]'); await pick(m); };
  const play = async () => { await page.click('[data-a=as-play]'); await waitGame(); await hold(); };
  const quit = async () => {
    await page.evaluate(() => window.__assalto.game.togglePause(true));
    await page.click('[data-a=as-quit]');
    await page.waitForSelector('.as-menu', { timeout: 10000 }).catch(() => fail(`${tag}: quit did not return to the menu`));
  };
  const results = async (what) => {
    await page.waitForSelector('.as-res', { timeout: 15000 }).catch(() => fail(`${tag}: no ${what} results`));
    return page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  };

  // ── the card and the panel
  await menu();
  check(await page.$('[data-a=as-mode][data-id=samurai]') != null && await page.$('[data-a=as-mode][data-id=ninja]') != null, `${tag}: the Samurai card is in the menu, next to Ninja`);
  await open('assedio');
  await page.click('[data-a=as-pk][data-k="samurai.size"][data-id="6"]');
  { const s = await store(); check(s.mode === 'samurai' && s.pk?.['samurai.mode'] === 'assedio' && s.pk['samurai.size'] === 6, `${tag}: samurai menu choices saved ${JSON.stringify(s.pk)}`); }
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(ov <= 2, `${tag}: samurai panel fits (${ov})`);
  await page.screenshot({ path: `${OUT}/${tag}-menu.png`, fullPage: tag === 'desktop' });

  // ── Assedio al castello
  await play();
  const info = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, n: S.players.length, t0: S.players.filter((p) => p.team === 0).length, phase: S.sg.phase, plug: window.__assalto.game.view.plugins.length }; });
  check(info.mode === 'assedio' && info.map === 'castello' && info.n === 6 && info.t0 === 3 && info.phase === 0 && info.plug >= 1, `${tag}: the siege, three against three ${JSON.stringify(info)}`);
  await step(4, true);
  await page.screenshot({ path: `${OUT}/${tag}-assedio-start.png` });
  // at the gate: strike it
  const atGate = () => page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me], G = S.map.siege.gates[0]; for (const q of S.players) if (q !== p) { q.x = q.team ? 50 : 14; q.z = q.team ? 30 : 62; q.y = 0; } S.mel.proj.length = 0; p.x = 32; p.z = G.z1 + 0.9; p.y = 0; p.vx = p.vz = 0; g.yaw = 0; g.pitch = 0.05; });
  await atGate();
  const hp0 = await page.evaluate(() => window.__assalto.sim.sg.hp[0]);
  for (let k = 0; k < 6; k++) {
    await atGate();
    if (C.touch) await page.evaluate(() => { window.__assalto.game.input.touch.st.fire = true; }); else await page.mouse.down();
    await step(0.1, true);
    if (C.touch) await page.evaluate(() => { window.__assalto.game.input.touch.st.fire = false; }); else await page.mouse.up();
    await step(0.6, true);
  }
  const hp1 = await page.evaluate(() => window.__assalto.sim.sg.hp[0]);
  check(hp1 < hp0, `${tag}: blows dent the outer gate (${hp0} → ${Math.round(hp1)})`);
  await page.screenshot({ path: `${OUT}/${tag}-assedio-gate.png` });
  await page.evaluate(() => { const S = window.__assalto.sim; S.hittables[0].damage(0, 1e4, S.players[window.__assalto.game.me], 'katana'); });
  await step(1.2, true);
  check(await page.evaluate(() => window.__assalto.sim.sg.phase === 1), `${tag}: the outer gate breaks`);
  const top = await page.$eval('.as-top', (e) => e.textContent).catch(() => '');
  check(/Porta interna/.test(top), `${tag}: the top bar points at the inner gate ("${top.slice(0, 70)}")`);
  await page.screenshot({ path: `${OUT}/${tag}-assedio-broken.png` });
  // the keep: inside the hall
  await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, p = S.players[g.me], K = S.map.siege.keep; S.hittables[0].damage(1, 1e4, p, 'katana'); for (const q of S.players) if (q.team === 1) { q.x = 50; q.z = 40; q.y = 0; } p.x = K.x; p.z = K.z + 1; p.y = K.y; g.yaw = Math.PI; });
  await step(3, true);
  check(await page.evaluate(() => window.__assalto.sim.sg.cap > 0.05), `${tag}: the keep is being taken`);
  await page.screenshot({ path: `${OUT}/${tag}-assedio-keep.png` });
  await page.evaluate(() => { window.__assalto.sim.sg.cap = 0.99; });
  await step(2, true); await step(4);
  const t1 = await results('siege');
  check(/Castello conquistato/.test(t1), `${tag}: siege results "${t1}"`);
  await page.screenshot({ path: `${OUT}/${tag}-assedio-results.png` });
  { const s = await store(); check(s.samurai?.sieges >= 1, `${tag}: siege record ${JSON.stringify(s.samurai)}`); }

  // ── the honour duel
  await menu(); await open('duello'); await play();
  await step(3.2, true);
  const du = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, round: S.round, kit: S.players[0].m.kit, state: S.state }; });
  check(du.mode === 'duello' && du.map === 'tempio' && du.kit === 'duellante' && du.round === 1 && du.state === 'live', `${tag}: the duel at the temple ${JSON.stringify(du)}`);
  await page.evaluate(() => { const g = window.__assalto.game, S = g.sim, [a, b] = S.players; a.x = 24; a.z = 30; b.x = 24; b.z = 23; b.yaw = Math.PI; g.yaw = 0; g.pitch = 0; });
  await step(0.3);
  const sp = await page.$eval('.mel-stance', (e) => e.textContent).catch(() => '');
  check(/Guardia/.test(sp) && /Musashi/.test(sp), `${tag}: the stance panel reads both stances ("${sp}")`);
  await page.screenshot({ path: `${OUT}/${tag}-duello.png` });
  if (!C.touch) { await page.keyboard.press('KeyT'); await step(0.5); await page.screenshot({ path: `${OUT}/${tag}-duello-third.png` }); await page.keyboard.press('KeyT'); }
  await page.evaluate(() => { const S = window.__assalto.sim; S.kill(S.players[1], S.players[0], 'katana'); });
  await step(0.5);
  check(await page.evaluate(() => window.__assalto.sim.score.join() === '1,0'), `${tag}: a clean strike takes the round`);
  await page.screenshot({ path: `${OUT}/${tag}-duello-round.png` });
  await quit();

  // ── Ronin
  await open('ronin');
  await page.click('[data-a=as-pk][data-k="samurai.allies"][data-id="1"]');
  await play();
  const rn = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, heroes: S.players.filter((p) => p.team === 0).length, pool: S.players.filter((p) => p.team === 1).length }; });
  check(rn.mode === 'ronin' && rn.map === 'bambu' && rn.heroes === 2 && rn.pool === 8, `${tag}: Ronin in the bamboo ${JSON.stringify(rn)}`);
  await page.evaluate(() => window.__assalto.game.autopilot(true));
  await step(9, true);
  const w = await page.evaluate(() => ({ wave: window.__assalto.sim.rn.wave, out: window.__assalto.sim.players.filter((p) => p.team === 1 && p.alive).length }));
  check(w.wave === 1 && w.out >= 1, `${tag}: wave 1 comes out of the bamboo ${JSON.stringify(w)}`);
  await page.screenshot({ path: `${OUT}/${tag}-ronin.png` });
  let k1 = 0; for (let k = 0; k < 10 && k1 < 2; k++) { await step(3, true); k1 = await page.evaluate(() => window.__assalto.sim.rn.kills); }
  check(k1 >= 1, `${tag}: bandits fall (${k1})`);
  await page.screenshot({ path: `${OUT}/${tag}-ronin-fight.png` });
  await page.evaluate(() => { for (const p of window.__assalto.sim.players) if (p.team === 0) window.__assalto.sim.kill(p, null, 'katana'); });
  await step(4);
  const t2 = await results('Ronin');
  check(/Ondata|foresta/.test(t2), `${tag}: Ronin results "${t2}"`);
  await page.screenshot({ path: `${OUT}/${tag}-ronin-results.png` });

  // ── Samurai contro ninja in the bamboo
  await menu(); await open('samurai-ninja');
  await page.click('[data-a=as-pk][data-k="samurai.map"][data-id="bambu"]');
  await page.click('[data-a=as-pk][data-k="samurai.size"][data-id="4"]');
  await play();
  await page.evaluate(() => window.__assalto.game.autopilot(true));
  let sco = [0, 0];
  for (let k = 0; k < 20; k++) { await step(3, true); sco = await page.evaluate(() => window.__assalto.sim.score.slice()); if (sco[0] + sco[1] >= 1) break; }
  const sv = await page.evaluate(() => { const S = window.__assalto.sim; return { map: S.map.id, kits: S.players.map((p) => p.m.kit).join() }; });
  check(sv.map === 'bambu' && /samurai/.test(sv.kits) && /ninja/.test(sv.kits) && sco[0] + sco[1] >= 1, `${tag}: samurai against ninja score ${JSON.stringify(sv)} ${sco}`);
  await page.screenshot({ path: `${OUT}/${tag}-samurai-ninja.png` });
  await quit();
  await ctx.close();
}

// ───── Ronin online on two pages
if (!only || only.split(',').includes('online')) {
  console.log('▸ Samurai · Ronin online');
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const newPage = async (tag) => {
    const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
    await p.addInitScript(() => {
      if (localStorage.getItem('as-sm-e2e')) return;
      localStorage.setItem('as-sm-e2e', '1');
      localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
      localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', diff: 'recluta', online: { bots: false, mode: 'ronin' } }));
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
  const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__assalto.game, S = g.sim; return { role: g.online.role, me: g.me, mode: S.mode, map: S.map.id, n: S.players.length, heroes: S.players.filter((q) => q.team === 0).length, seed: g.seed }; })));
  check(info[0].role === 'host' && info[1].role === 'guest' && info.every((x) => x.mode === 'ronin' && x.map === 'bambu' && x.n === 10 && x.heroes === 2) && info[0].seed === info[1].seed, `online: the same Ronin run on both pages ${JSON.stringify(info)}`);
  await A.evaluate(() => { window.__god = setInterval(() => { for (const p of window.__assalto.sim.players) if (p.team === 0 && p.alive) p.hp = p.maxHp; }, 50); });
  await A.waitForFunction(() => window.__assalto.sim.rn.wave >= 1 && window.__assalto.sim.players.filter((p) => p.team === 1 && p.alive).length >= 2, null, { timeout: 30000 });
  await B.waitForFunction(() => window.__assalto.sim.rn.wave >= 1, null, { timeout: 15000 }).catch(() => fail('online: the guest does not see the wave'));
  await A.waitForTimeout(800);
  const bb = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.sim.players.filter((q) => q.team === 1 && q.alive).map((q) => [q.i, q.x, q.z]))));
  let same = 0; for (const [i, x, z] of bb[0]) { const o = bb[1].find((q) => q[0] === i); if (o && Math.hypot(o[1] - x, o[2] - z) < 1.5) same++; }
  check(bb[0].length > 0 && same >= bb[0].length - 1, `online: the bandits are in the same places (${same}/${bb[0].length})`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-host.png` }), B.screenshot({ path: `${OUT}/online-guest.png` })]);
  // the guest strikes a bandit held in front of it (on the host)
  await A.evaluate(() => {
    window.__hold = setInterval(() => {
      const S = window.__assalto.sim, g = S.players[1]; let z = S.players[window.__bid];
      if (!z || !z.alive) { z = S.players.find((q) => q.team === 1 && q.alive); if (!z) return; window.__bid = z.i; z.maxHp = z.hp = 5000; }
      z.x = g.x; z.z = g.z - 1.3; z.y = g.y; z.vx = z.vz = 0; z.yaw = 0; if (z.m) { z.m.act = 0; z.m.blk = 0; z.m.stance = (S.players[1].m.stance + 1) % 3; z.m.stT = 9; }
    }, 16);
  });
  await A.waitForTimeout(500);
  const before = await A.evaluate(() => window.__assalto.sim.players[window.__bid]?.hp ?? 0);
  await B.evaluate(() => { const g = window.__assalto.game; g.yaw = 0; g.pitch = 0; });
  for (let k = 0; k < 6; k++) { await B.evaluate(() => { window.__assalto.game.input.virt = { fire: true }; }); await B.waitForTimeout(100); await B.evaluate(() => { window.__assalto.game.input.virt = null; }); await B.waitForTimeout(450); }
  await A.waitForTimeout(400);
  const after = await A.evaluate(() => window.__assalto.sim.players[window.__bid]?.hp ?? 0);
  check(after < before, `online: the guest's blows land on the host (${before} → ${Math.round(after)})`);
  await A.evaluate(() => clearInterval(window.__hold));
  await Promise.all([A.screenshot({ path: `${OUT}/online-strike-host.png` }), B.screenshot({ path: `${OUT}/online-strike-guest.png` })]);
  // the end reaches both
  await A.evaluate(() => { clearInterval(window.__god); const S = window.__assalto.sim; for (const p of S.players) if (p.team === 0) S.kill(p, null, 'katana'); });
  await Promise.all([A.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('online: host has no results')), B.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('online: guest has no results'))]);
  const tt = await Promise.all([A, B].map((p) => p.$eval('.as-res h2', (e) => e.textContent).catch(() => '')));
  check(/^Ondata/.test(tt[0]) && tt[0] === tt[1], `online: same results "${tt}"`);
  await Promise.all([A.screenshot({ path: `${OUT}/online-res-host.png` }), B.screenshot({ path: `${OUT}/online-res-guest.png` })]);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-samurai-e2e: all good');
