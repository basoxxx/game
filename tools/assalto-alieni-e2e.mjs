// Assalto Baso — Alieni browser test (Playwright). Part 1, desktop and phone landscape: the Alieni card and panel
// (three sub-modes), a wave run at the Isolato Sette with one bot ally (aliens drawn by the view plugin, the HUD),
// a few waves on autopilot, the astronave scenario in low gravity, a campaign mission (defend, won, saved, the next
// mission unlocks), Umani contro alieni as an alien (cloak, jetpack, a result). Part 2: online co-op on two pages of
// one browser ("Stesso computer"): both run the same invasion, the guest's shots hurt the aliens on the host, the
// results reach both. Zero console errors. The loop is held and the test drives window.__assalto.step(dt).
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4781 --strictPort
//   node tools/assalto-alieni-e2e.mjs [baseUrl] [outDir]          ONLY=desktop,phone-landscape,online
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4781/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-alieni-shots';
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
  console.log(`▸ Alieni · ${tag}`);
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
  const step = (sec, god = false, dt = 1 / 30) => page.evaluate(([s, g, d]) => {
    const h = window.__assalto;
    for (let i = 0; i < s / d && !h.game.over; i++) { h.step(d); if (g) for (const p of h.sim.players) { if (p.alive) p.hp = Math.max(p.hp, 70); } }
    h.render(); return h.game.over;
  }, [sec, god, dt]);
  const al = () => page.evaluate(() => { const S = window.__assalto.sim, a = S.al, p = S.players[window.__assalto.game.me]; return { wave: a.wave, state: a.state, n: a.A.length, kills: a.kills, chase: a.A.filter((q) => q.ph === 'chase').length, alive: p.alive, hp: Math.round(p.hp), gun: p.guns[0]?.id || null, grav: S.grav, types: [...new Set(a.A.map((q) => q.type))].join(',') }; });

  // ── the menu: one Alieni card, three sub-modes
  await menu();
  await page.click('[data-a=as-mode][data-id=alieni]');
  await page.waitForSelector('[data-a=as-al-sub]');
  const subs = await page.$$eval('[data-a=as-al-sub]', (els) => els.map((e) => e.dataset.id));
  check(subs.join() === 'alieni,invasione,umani', `${tag}: three sub-modes ${subs}`);
  check(await page.$eval('.as-mode[data-id=alieni]', (e) => e.classList.contains('on')), `${tag}: the Alieni card is lit`);
  await page.screenshot({ path: `${OUT}/${tag}-menu-ondate.png`, fullPage: tag === 'desktop' });
  await page.click('[data-a=as-al-sub][data-id=invasione]');
  await page.waitForSelector('.as-al-m');
  const miss = await page.$$eval('.as-al-m', (els) => els.map((e) => e.classList.contains('locked')));
  check(miss.length === 6 && !miss[0] && miss.slice(1).every(Boolean), `${tag}: six missions, only the first open ${miss}`);
  check(await page.$eval('.as-mode[data-id=alieni]', (e) => e.classList.contains('on')), `${tag}: the card stays lit on Invasione`);
  await page.screenshot({ path: `${OUT}/${tag}-menu-invasione.png`, fullPage: tag === 'desktop' });
  await page.click('[data-a=as-al-sub][data-id=umani]');
  await page.waitForSelector('[data-a=as-al-side]');
  await page.screenshot({ path: `${OUT}/${tag}-menu-umani.png`, fullPage: tag === 'desktop' });
  { const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(ov <= 2, `${tag}: the panels fit (${ov})`); }
  // ── waves at the Isolato Sette with a bot ally
  await page.click('[data-a=as-al-sub][data-id=alieni]');
  await page.click('[data-a=as-al-map][data-id=cittadella]');
  await page.click('[data-a=as-al-bots][data-id="1"]');
  { const s = await store(); check(s.mode === 'alieni' && s.al?.map === 'cittadella' && s.al?.bots === 1, `${tag}: choices saved ${JSON.stringify(s.al)}`); }
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const info = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, map: S.map.id, n: S.players.length, bots: S.players.filter((p) => p.bot).length, plug: window.__assalto.game.view.plugins.length, g: S.grav }; });
  check(info.mode === 'alieni' && info.map === 'cittadella' && info.n === 2 && info.bots === 1 && info.plug >= 1, `${tag}: run with one bot ally and the alien view plugin ${JSON.stringify(info)}`);
  await step(9, true);
  let z = await al();
  check(z.wave === 1 && z.state === 'ondata' && z.n > 0, `${tag}: wave 1 is on ${JSON.stringify(z)}`);
  await page.screenshot({ path: `${OUT}/${tag}-wave1.png` });
  await page.evaluate(() => { window.__assalto.game.autopilot(true); });
  let shot = false;
  for (let k = 0; k < 120; k++) {
    await step(4, true); z = await al();
    if (!shot && z.chase >= 4) { shot = true; await page.screenshot({ path: `${OUT}/${tag}-horde.png` }); }
    if (z.wave >= 3 && z.kills >= 15) break;
  }
  check(z.wave >= 3 && z.kills >= 15, `${tag}: waves go by on autopilot ${JSON.stringify(z)}`);
  if (!shot) await page.screenshot({ path: `${OUT}/${tag}-horde.png` });
  const top = await page.$eval('.as-top', (e) => e.textContent).catch(() => '');
  check(/ondata/i.test(top), `${tag}: the top bar shows the wave ("${top.slice(0, 70)}")`);
  // a gravity grenade and a plasma rifle in the player's hands (the view draws wells and energy shots)
  await page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; window.__assalto.game.autopilot(false); p.frags = 2; S.rules.fragBoom(S, { x: p.x + Math.sin(p.yaw) * -3, y: p.y, z: p.z - Math.cos(p.yaw) * 3 }, p); });
  await step(1.0, true);
  await page.screenshot({ path: `${OUT}/${tag}-well.png` });
  check((await page.evaluate(() => window.__assalto.sim.al.W.length)) === 1, `${tag}: a gravity well is open`);
  const viewOk = await page.evaluate(() => { const v = window.__assalto.game.view; return !!v && v.plugins.length >= 1; });
  check(viewOk, `${tag}: view plugin alive`);
  // pause, resume
  if (C.touch) await page.click('.as-pausebtn'); else await page.keyboard.press('Escape');
  await page.waitForSelector('.as-pause', { timeout: 5000 }).catch(() => fail(`${tag}: pause did not open`));
  await page.click('[data-a=as-resume]').catch(() => {});
  // the end: nobody standing
  await page.evaluate(() => { for (const p of window.__assalto.sim.players) { p.alive = false; p.hp = 0; p.alT = 0; } });
  await step(3);
  await page.waitForSelector('.as-res', { timeout: 10000 }).catch(() => fail(`${tag}: no results`));
  const title = await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  check(/^Ondata \d+/.test(title), `${tag}: results "${title}"`);
  await page.screenshot({ path: `${OUT}/${tag}-results.png` });
  { const s = await store(); check(s.al?.best >= 2 && s.al.kills >= 10, `${tag}: record saved ${JSON.stringify(s.al)}`); }

  // ── the ship in low gravity (waves)
  await menu();
  await page.click('[data-a=as-mode][data-id=alieni]'); await page.waitForSelector('[data-a=as-al-map]');
  await page.click('[data-a=as-al-map][data-id=astronave]');
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  await step(10, true); z = await al();
  check(z.grav === 8 && z.wave === 1, `${tag}: aboard the ship, low gravity ${JSON.stringify(z)}`);
  const lowg = await page.evaluate(() => { const S = window.__assalto.sim; return { g: S.grav, id: S.map.id }; });
  check(lowg.id === 'astronave' && lowg.g > 0, `${tag}: ship map ${JSON.stringify(lowg)}`);
  await page.evaluate(() => { window.__assalto.game.autopilot(true); });
  await step(25, true);
  await page.screenshot({ path: `${OUT}/${tag}-ship.png` });
  await page.evaluate(() => window.__assalto.game.togglePause(true));
  await page.click('[data-a=as-quit]');
  await page.waitForSelector('.as-menu', { timeout: 10000 }).catch(() => fail(`${tag}: quit did not return to the menu`));

  // ── a campaign mission: defend the generator; win it; the next mission opens
  await setStore({ mode: 'invasione' });
  await menu();
  await page.waitForSelector('.as-al-m');
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const mi = await page.evaluate(() => { const S = window.__assalto.sim; return { mode: S.mode, m: S.al.mission?.id, obj: S.al.obj.length, bots: S.players.filter((p) => p.bot).length }; });
  check(mi.mode === 'invasione' && mi.m === 'blocco' && mi.obj === 1, `${tag}: mission 1 starts ${JSON.stringify(mi)}`);
  await step(20, true);
  await page.screenshot({ path: `${OUT}/${tag}-mission.png` });
  const hud = await page.$eval('.as-top', (e) => e.textContent).catch(() => '');
  check(/gener|difesa|Blocco/i.test(hud + (await page.$eval('body', (b) => b.textContent.slice(0, 4000)))), `${tag}: the mission HUD names the objective ("${hud.slice(0, 60)}")`);
  await page.evaluate(() => { window.__assalto.sim.al.time = 0.3; });
  await step(6);
  await page.waitForSelector('.as-res', { timeout: 10000 }).catch(() => fail(`${tag}: no mission results`));
  const mt = await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  check(/compiuta/i.test(mt), `${tag}: mission results "${mt}"`);
  await page.screenshot({ path: `${OUT}/${tag}-mission-results.png` });
  { const s = await store(); check(s.al?.done === 1 && s.al.mi === 1, `${tag}: the campaign advanced ${JSON.stringify(s.al)}`); }
  await menu();
  await page.waitForSelector('.as-al-m');
  { const m2 = await page.$$eval('.as-al-m', (els) => els.map((e) => e.classList.contains('locked'))); check(!m2[0] && !m2[1] && m2.slice(2).every(Boolean), `${tag}: the second mission is open ${m2}`); }
  // the second mission on the ship (low gravity), a quick look
  await page.click('[data-a=as-al-mi][data-id="1"]');
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const m1 = await page.evaluate(() => { const S = window.__assalto.sim; return { m: S.al.mission.id, cores: S.al.obj.length, map: S.map.id }; });
  check(m1.m === 'imbarco' && m1.cores === 3 && m1.map === 'astronave', `${tag}: mission 2 aboard the ship ${JSON.stringify(m1)}`);
  await step(12, true);
  await page.screenshot({ path: `${OUT}/${tag}-mission-ship.png` });
  await page.evaluate(() => { for (const o of window.__assalto.sim.al.obj) o.hp = 0; });
  await step(6);
  await page.waitForSelector('.as-res', { timeout: 10000 }).catch(() => fail(`${tag}: no ship mission results`));
  check(/compiuta/i.test(await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '')), `${tag}: destroying the cores wins`);
  { const s = await store(); check(s.al?.done === 2, `${tag}: two missions done`); }

  // ── Umani contro alieni as an alien: cloak and jetpack
  await setStore({ mode: 'umani' });
  await page.evaluate(([k]) => { const s = JSON.parse(localStorage.getItem(k)); s.al = { ...(s.al || {}), side: 1, bots: 3, map: 'cittadella' }; localStorage.setItem(k, JSON.stringify(s)); }, [KEY]);
  await menu();
  await page.waitForSelector('[data-a=as-al-side]');
  await page.click('[data-a=as-play]');
  await waitGame(); await hold();
  const pv = await page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; return { mode: S.mode, team: p.team, gun: p.guns[0].id, hp: p.maxHp, n: S.players.length }; });
  check(pv.mode === 'umani' && pv.team === 1 && pv.gun === 'plasma' && pv.hp === 125 && pv.n === 4, `${tag}: playing the aliens ${JSON.stringify(pv)}`);
  await step(10, true);
  await page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; p.inv = 99; });
  if (C.touch) await page.evaluate(() => { window.__assalto.game.input.touch.autoFire = false; });
  if (C.touch) { await page.evaluate(() => { window.__assalto.game.input.touch.st.use = true; }); await step(0.15); await page.evaluate(() => { window.__assalto.game.input.touch.st.use = false; }); }
  else { await page.keyboard.down('KeyE'); await step(0.15); await page.keyboard.up('KeyE'); }
  await step(0.3);
  const cl = await page.evaluate(() => { const p = window.__assalto.sim.players[window.__assalto.game.me]; return { on: p.cloakOn, e: p.cloakE }; });
  check(cl.on === 1, `${tag}: E cloaks the alien ${JSON.stringify(cl)}`);
  await page.screenshot({ path: `${OUT}/${tag}-umani-cloak.png` });
  const abl = await page.$eval('.as-alab', (e) => e.textContent).catch(() => '');
  check(/Mimetismo/.test(abl) && /Jetpack/.test(abl), `${tag}: the ability bars show ("${abl.slice(0, 60)}")`);
  // jetpack: hold jump in the air
  await page.evaluate(() => { const S = window.__assalto.sim, p = S.players[window.__assalto.game.me]; window.__y0 = p.y; window.__f0 = p.fuel; const inp = window.__assalto.game.input; if (inp.touch) inp.touch.st.jump = true; else inp.virt = { jump: true }; });
  await step(2.2);
  const jt = await page.evaluate(() => { const p = window.__assalto.sim.players[window.__assalto.game.me]; return { dy: p.y - window.__y0, fuel: p.fuel, f0: window.__f0 }; });
  await page.screenshot({ path: `${OUT}/${tag}-umani-jet.png` });
  await page.evaluate(() => { const inp = window.__assalto.game.input; if (inp.touch) inp.touch.st.jump = false; inp.virt = null; });
  check(jt.dy > 3 && jt.fuel < jt.f0, `${tag}: the jetpack lifts and burns fuel ${JSON.stringify(jt)}`);
  // end: the aliens win by score
  await page.evaluate(() => { const S = window.__assalto.sim; S.score[1] = S.target; });
  await step(4);
  await page.waitForSelector('.as-res', { timeout: 10000 }).catch(() => fail(`${tag}: no PvP results`));
  const ut = await page.$eval('.as-res h2', (e) => e.textContent).catch(() => '');
  check(/Vittoria/.test(ut), `${tag}: PvP result "${ut}"`);
  await page.screenshot({ path: `${OUT}/${tag}-umani-results.png` });
  { const s = await store(); check(s.al?.pvp === 1, `${tag}: PvP win saved`); }
  await ctx.close();
}

// ───── online co-op on two pages
if (!only || only.split(',').includes('online')) {
  console.log('▸ Alieni · online co-op');
  const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const newPage = async (tag) => {
    const p = await ctx.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
    await p.addInitScript(() => {
      if (localStorage.getItem('as-al-e2e')) return;
      localStorage.setItem('as-al-e2e', '1');
      localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
      localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', diff: 'veterano', online: { bots: true, mode: 'alieni' }, al: { map: 'astronave' } }));
    });
    return p;
  };
  const A = await newPage('host'), B = await newPage('ospite');
  await A.goto(BASE + '?game=assalto');
  await A.waitForSelector('.as-menu [data-a=as-net-host]');
  await A.screenshot({ path: `${OUT}/online-menu.png` });
  await A.evaluate(() => localStorage.setItem('baso_net_name', 'Anna'));
  await A.click('[data-a=as-net-host]');
  await A.waitForSelector('.nl-code[data-code]');
  const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
  await A.evaluate(() => localStorage.setItem('baso_net_name', 'Bruno'));
  await B.goto(BASE + `?join=${code}&g=assalto&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
  await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
  await A.click('#nl-start');
  const ready = (p) => p.waitForFunction(() => { const r = window.__assalto; return r?.game?.raf && r.game.net && r.sim && r.game.view?.plugins?.length; }, null, { timeout: 90000 });
  await Promise.all([ready(A), ready(B)]);
  const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__assalto.game, S = g.sim; return { role: g.online.role, me: g.me, mode: S.mode, map: S.map.id, n: S.players.length, bots: S.players.filter((q) => q.bot).length, seed: g.seed, team: S.players[g.me].team, grav: S.grav }; })));
  check(info[0].role === 'host' && info[1].role === 'guest' && info.every((x) => x.mode === 'alieni' && x.map === 'astronave' && x.n === 4 && x.bots === 2 && x.team === 0) && info[0].seed === info[1].seed && info[0].grav === info[1].grav, `co-op: same alien run on both pages ${JSON.stringify(info)}`);
  await A.evaluate(() => { window.__god = setInterval(() => { for (const p of window.__assalto.sim.players) { if (p.alive) p.hp = Math.max(p.hp, 70); } }, 50); });
  await A.waitForFunction(() => window.__assalto.sim.al.wave >= 1 && window.__assalto.sim.al.A.length >= 3, null, { timeout: 40000 });
  await B.waitForFunction(() => window.__assalto.sim.al.wave >= 1 && window.__assalto.sim.al.A.length >= 1, null, { timeout: 20000 }).catch(() => fail('co-op: the guest does not see the aliens'));
  await A.waitForTimeout(800);
  const zz = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.sim.al.A.map((z) => [z.id, z.x, z.z]))));
  let same = 0; for (const [id, x, zq] of zz[0]) { const o = zz[1].find((q) => q[0] === id); if (o && Math.hypot(o[1] - x, o[2] - zq) < 1.8) same++; }
  check(zz[0].length > 0 && same >= zz[0].length * 0.7, `co-op: the aliens are in the same places (${same}/${zz[0].length})`);
  await Promise.all([A.screenshot({ path: `${OUT}/coop-host.png` }), B.screenshot({ path: `${OUT}/coop-guest.png` })]);
  // the guest shoots an alien held in front of it (on the host)
  await A.evaluate(() => {
    window.__hold = setInterval(() => {
      const S = window.__assalto.sim, g = S.players[1]; let z = S.al.A.find((q) => q.id === window.__zid);
      if (!z) { z = S.al.A.find((q) => q.ph === 'chase' && q.type === 'sciame'); if (!z) return; window.__zid = z.id; z.hp = z.max = 5000; }
      z.ph = 'chase'; z.x = g.x; z.z = g.z - 6; z.y = g.y; z.spd = 0; z.vx = z.vz = 0; z.cd = 9; z.stuck = 0; z.lift = 0; z.lx = z.x; z.lz = z.z; z.chk = 0;
    }, 20);
  });
  await A.waitForTimeout(600);
  const before = await A.evaluate(() => { const S = window.__assalto.sim, z = S.al.A.find((q) => q.id === window.__zid); return { hp: z ? z.hp : 0, hits: S.players[1].hits }; });
  await B.evaluate(() => { const g = window.__assalto.game; g.yaw = 0; g.pitch = Math.atan2(0.9 - 1.62, 6); });
  for (let k = 0; k < 8; k++) { await B.evaluate(() => { window.__assalto.game.input.virt = { fire: true }; }); await B.waitForTimeout(150); await B.evaluate(() => { window.__assalto.game.input.virt = null; }); await B.waitForTimeout(200); }
  await A.waitForTimeout(500);
  const after = await A.evaluate(() => { const S = window.__assalto.sim, z = S.al.A.find((q) => q.id === window.__zid); return { hp: z ? z.hp : 0, hits: S.players[1].hits }; });
  check(after.hits > before.hits && after.hp < before.hp, `co-op: the guest's shots hurt the alien on the host (${before.hits}→${after.hits} hits, hp ${Math.round(before.hp)}→${Math.round(after.hp)})`);
  await A.evaluate(() => clearInterval(window.__hold));
  await Promise.all([A.screenshot({ path: `${OUT}/coop-shoot-host.png` }), B.screenshot({ path: `${OUT}/coop-shoot-guest.png` })]);
  // the end reaches both
  await A.evaluate(() => { clearInterval(window.__god); for (const p of window.__assalto.sim.players) { p.alive = false; p.hp = 0; p.alT = 0; } });
  await Promise.all([A.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('co-op: host has no results')), B.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('co-op: guest has no results'))]);
  const tt = await Promise.all([A, B].map((p) => p.$eval('.as-res h2', (e) => e.textContent).catch(() => '')));
  check(/^Ondata/.test(tt[0]) && tt[0] === tt[1], `co-op: same results "${tt}"`);
  await Promise.all([A.screenshot({ path: `${OUT}/coop-res-host.png` }), B.screenshot({ path: `${OUT}/coop-res-guest.png` })]);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-alieni-e2e: all good');
