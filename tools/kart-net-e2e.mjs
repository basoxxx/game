// Kart Baso online browser test (Playwright): two pages of the same browser context race over the "Stesso computer"
// BroadcastChannel backend. The host creates a room from Kart → Online (single race, 1 lap), the guest opens the
// ?join=CODE&g=kart&local=1 link with another garage kart, the host starts. Asserts: both pages run the same 8-kart
// race (2 players + 6 CPUs, same field and seed), the guest's CPUs follow the host, the guest's own kart moves at
// once on the guest (prediction) and on the host (its inputs), the finish order and results match on both pages,
// the host's rematch restarts both (as a battle, set by the host), a guest leaving hands its kart to the CPU,
// zero console errors.
//   npx vite build && npx vite preview --port 4761 --strictPort
//   node tools/kart-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4761/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'kart-net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);
const check = (c, m) => { if (!c) fail(m); else step(`ok ${m}`); };

const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 });
async function newPage(tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(60000);
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}${process.env.DBG ? e.stack : ''}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('kt-net-e2e')) return;
    localStorage.setItem('kt-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
    localStorage.setItem('sala_kart_v1', JSON.stringify({ sel: { char: 'baso', body: 'classico', wheels: 'standard', paint: 'auto' }, net: { mode: 'race', track: 'prato', laps: 1, cls: 'normale' } }));
  });
  return p;
}
// both pages share localStorage: the garage pick is swapped while the guest joins (it is sent on join)
const setSel = (p, char) => p.evaluate((c) => { const d = JSON.parse(localStorage.getItem('sala_kart_v1')); d.sel.char = c; localStorage.setItem('sala_kart_v1', JSON.stringify(d)); }, char);
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Kart online: stanza');
await A.goto(BASE + '?game=kart');
await A.waitForSelector('.kt-menu .kt-mode[data-id=online]');
await A.click('.kt-mode[data-id=online]');
await A.waitForSelector('[data-a=kt-net-host]');
await A.screenshot({ path: `${OUT}/online-menu.png` });
await setName(A, 'Anna');
await A.click('[data-a=kt-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await setName(A, 'Bruno'); await setSel(A, 'lella');
await B.goto(BASE + `?join=${code}&g=kart&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await B.waitForTimeout(400);
await setSel(A, 'baso');
await A.screenshot({ path: `${OUT}/lobby-host.png` });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const r = window.__kart; return r?.game?.raf && r.net && r.sim; }, null, { timeout: 90000 });
await Promise.all([ready(A), ready(B)]);
const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__kart.game, S = g.sim; return { guest: !!g.guest, me: g.o.net.me, my: g.players[0].kart, n: S.karts.length, field: S.karts.map((k) => `${k.char}:${k.human}:${k.name}`), seed: g.o.seed, track: g.o.track }; })));
check(!info[0].guest && info[1].guest && info[0].me === 0 && info[1].me === 1, `ruoli: ${JSON.stringify(info.map((x) => [x.guest, x.me]))}`);
check(info[0].n === 8 && info[1].n === 8, `otto kart su entrambe le pagine (sei CPU): ${info[0].n}/${info[1].n}`);
check(info[0].field.join() === info[1].field.join() && info[0].seed === info[1].seed && info[0].track === info[1].track, 'stesso schieramento, seme e pista');
check(/^baso:0:Anna$/.test(info[0].field[info[0].my]) && /^lella:1:Bruno$/.test(info[1].field[info[1].my]), `ognuno con il suo kart e nome: ${info[0].field[info[0].my]} / ${info[1].field[info[1].my]}`);
const myB = info[1].my;

console.log('▸ partenza');
// headless WebGL is slow: the host skips the countdown in fixed steps, the guest follows its snapshots
await A.evaluate(() => window.__kart.game.step(240));
await B.waitForFunction(() => window.__kart.sim.state === 'race', null, { timeout: 30000 }).catch(() => fail('l’ospite non vede il via'));
await A.waitForTimeout(2500);
let near = 0, tot = 0;
for (let k = 0; k < 6; k++) {
  const [h, g] = await Promise.all([A, B].map((p) => p.evaluate(() => window.__kart.sim.karts.map((q) => [q.x, q.z, q.human]))));
  for (let i = 0; i < h.length; i++) { if (h[i][2] >= 0) continue; tot++; if (Math.hypot(h[i][0] - g[i][0], h[i][1] - g[i][1]) < 6) near++; }
  await A.waitForTimeout(250);
}
check(tot >= 30 && near / tot >= 0.8, `le CPU dell’host sono nello stesso punto sull’ospite (${near}/${tot})`);
await Promise.all([A.screenshot({ path: `${OUT}/race-host.png` }), B.screenshot({ path: `${OUT}/race-guest.png` })]);

console.log('▸ comandi dell’ospite');
const hostKart = (i) => A.evaluate((i) => { const k = window.__kart.sim.karts[i]; return { x: k.x, z: k.z, dist: k.dist, fwd: k.fwd }; }, i);
const guestKart = () => B.evaluate((i) => { const k = window.__kart.sim.karts[i]; return { x: k.x, z: k.z, dist: k.dist, fwd: k.fwd, pred: window.__kart.net.predicting, got: window.__kart.net.got }; }, myB);
const h0 = await hostKart(myB), g0 = await guestKart();
check(Math.abs(h0.fwd) < 1 && Math.abs(g0.fwd) < 1, `senza gas il kart dell’ospite è fermo (${h0.fwd.toFixed(1)} / ${g0.fwd.toFixed(1)})`);
await B.evaluate(() => { window.__kart.game.inputs.virt[0] = { steer: 0, thr: 1, brk: 0, drift: 0, item: 0, back: 0 }; });
await B.waitForFunction(() => { const k = window.__kart.sim.karts[window.__kart.game.players[0].kart]; return k.fwd > 3; }, null, { timeout: 20000 }).catch(() => fail('il kart dell’ospite non parte sull’ospite'));
const g1 = await guestKart();
check(g1.pred, 'l’ospite prevede il suo kart');
await A.waitForFunction((i) => window.__kart.sim.karts[i].fwd > 3, myB, { timeout: 20000 }).catch(() => fail('il gas dell’ospite non arriva all’host'));
await B.waitForTimeout(2500);
const h1 = await hostKart(myB), g2 = await guestKart();
check(h1.dist - h0.dist > 5, `il kart dell’ospite avanza sull’host (${(h1.dist - h0.dist).toFixed(1)} m)`);
check(Math.hypot(h1.x - g2.x, h1.z - g2.z) < 12, `posizione prevista vicina a quella dell’host (${Math.hypot(h1.x - g2.x, h1.z - g2.z).toFixed(1)} m)`);
await B.evaluate(() => { window.__kart.game.inputs.virt[0] = { steer: 0, thr: 0, brk: 0, drift: 0, item: 0, back: 0 }; });
await Promise.all([A.screenshot({ path: `${OUT}/drive-host.png` }), B.screenshot({ path: `${OUT}/drive-guest.png` })]);

console.log('▸ arrivo');
await A.evaluate(() => { const g = window.__kart.game; for (const k of g.sim.karts) if (k.human >= 0) k.auto = true; let n = 0; while (!g.over && n < 60 * 400) { g.step(300); n += 300; } });
await Promise.all([A.waitForSelector('.kt-res', { timeout: 30000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.kt-res', { timeout: 30000 }).catch(() => fail('ospite: niente risultati'))]);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
const ranks = await Promise.all([A, B].map((p) => p.$$eval('.kt-res-rank li', (l) => l.map((e) => `${e.querySelector('span')?.textContent}|${e.querySelector('b')?.textContent}|${e.querySelector('em')?.textContent}`))));
check(ranks[0].length === 8 && ranks[0].join() === ranks[1].join(), `stesso ordine d’arrivo e tempi: ${ranks[0].map((r) => r.split('|')[1]).join(', ')}`);
const places = await Promise.all([A, B].map((p) => p.evaluate(() => window.__kart.sim.karts.map((k) => k.place).join())));
check(places[0] === places[1], 'stesse posizioni nelle due simulazioni');
check(!!(await A.$('[data-a=kt-net-again]')) && !(await B.$('[data-a=kt-net-again]')), 'solo l’host avvia la rivincita');

console.log('▸ rivincita (in battaglia)');
await A.evaluate(() => { const d = JSON.parse(localStorage.getItem('sala_kart_v1')); d.net.mode = 'battle'; d.net.arena = 'cortile'; localStorage.setItem('sala_kart_v1', JSON.stringify(d)); });
const seed0 = info[0].seed;
await A.click('[data-a=kt-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__kart?.game; return g?.raf && g.o.seed !== s && !document.querySelector('.kt-res'); }, seed0, { timeout: 60000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
const re = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__kart.game; return { seed: g.o.seed, battle: g.sim.battle, n: g.sim.karts.length, field: g.sim.karts.map((k) => k.char).join() }; })));
check(re[0].seed === re[1].seed && re[0].battle && re[1].battle && re[0].n === 6 && re[0].field === re[1].field, `rivincita: stessa battaglia a 6 kart (${JSON.stringify(re.map((r) => [r.battle, r.n]))})`);
await A.evaluate(() => window.__kart.game.step(240));
await B.waitForFunction(() => window.__kart.sim.state === 'race', null, { timeout: 30000 }).catch(() => fail('battaglia: l’ospite non vede il via'));
await A.waitForTimeout(1500);
await Promise.all([A.screenshot({ path: `${OUT}/battle-host.png` }), B.screenshot({ path: `${OUT}/battle-guest.png` })]);
const bal = await Promise.all([A, B].map((p) => p.evaluate(() => window.__kart.sim.karts.map((k) => k.balloons).join())));
check(bal[0] === bal[1], `palloncini uguali: ${bal[0]}`);
await A.evaluate(() => { const g = window.__kart.game; for (const k of g.sim.karts) if (k.human >= 0) k.auto = true; let n = 0; while (!g.over && n < 60 * 200) { g.step(300); n += 300; } });
await Promise.all([A, B].map((p) => p.waitForSelector('.kt-res', { timeout: 30000 }))).catch(() => fail('battaglia: niente risultati'));
const branks = await Promise.all([A, B].map((p) => p.$$eval('.kt-res-rank li', (l) => l.map((e) => e.textContent).join('/'))));
check(branks[0] && branks[0] === branks[1], 'battaglia: stessa classifica sulle due pagine');
await B.screenshot({ path: `${OUT}/battle-res-guest.png` });

console.log('▸ Gran Premio online');
await A.evaluate(() => { const d = JSON.parse(localStorage.getItem('sala_kart_v1')); d.net.mode = 'gp'; d.net.cup = 'basilico'; localStorage.setItem('sala_kart_v1', JSON.stringify(d)); });
const seed1 = re[0].seed;
await A.click('[data-a=kt-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__kart?.game; return g?.raf && g.o.seed !== s && !document.querySelector('.kt-res'); }, seed1, { timeout: 60000 }))).catch(() => fail('il GP non parte su entrambe le pagine'));
const gp1 = await Promise.all([A, B].map((p) => p.evaluate(() => window.__kart.game.o.track)));
check(gp1[0] === gp1[1] && !gp1[0].includes('cortile'), `GP gara 1 sulla stessa pista (${gp1[0]})`);
await A.evaluate(() => { const g = window.__kart.game; for (const k of g.sim.karts) if (k.human >= 0) k.auto = true; let n = 0; while (!g.over && n < 60 * 600) { g.step(300); n += 300; } });
await Promise.all([A, B].map((p) => p.waitForSelector('.kt-res-rank.gp', { timeout: 30000 }))).catch(() => fail('GP: niente classifica'));
const st = await Promise.all([A, B].map((p) => p.$$eval('.kt-res-rank.gp li', (l) => l.map((e) => e.textContent).join('/'))));
check(st[0] && st[0] === st[1], 'GP: stessa classifica a punti sulle due pagine');
const nextBtn = await A.$eval('[data-a=kt-net-again]', (e) => e.textContent).catch(() => '');
check(/Gara 2\/4/.test(nextBtn), `l’host ha il pulsante della gara 2 (${nextBtn.trim()})`);
await Promise.all([A.screenshot({ path: `${OUT}/gp-res-host.png` }), B.screenshot({ path: `${OUT}/gp-res-guest.png` })]);
await A.click('[data-a=kt-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((t) => { const g = window.__kart?.game; return g?.raf && g.o.track !== t && !document.querySelector('.kt-res'); }, gp1[0], { timeout: 60000 }))).catch(() => fail('GP: la gara 2 non parte su entrambe le pagine'));
const gp2 = await Promise.all([A, B].map((p) => p.evaluate(() => [window.__kart.game.o.track, window.__kart.sim.karts.map((k) => k.char).join()])));
check(gp2[0][0] === gp2[1][0] && gp2[0][1] === gp2[1][1], `GP gara 2: stessa pista e griglia (${gp2[0][0]})`);
await A.evaluate(() => window.__kart.game.step(240));
await B.waitForFunction(() => window.__kart.sim.state === 'race', null, { timeout: 30000 }).catch(() => fail('GP gara 2: l’ospite non vede il via'));

console.log('▸ l’ospite esce: guida la CPU');
const myB2 = await B.evaluate(() => window.__kart.game.players[0].kart);
await A.waitForTimeout(800);
await B.evaluate(() => window.__kart.game.togglePause(true));
await B.waitForSelector('.kt-pause [data-a=kt-net-leave]');
await B.screenshot({ path: `${OUT}/pause-guest.png` });
await A.waitForFunction((i) => window.__kart.sim.karts[i].auto, myB2, { timeout: 10000 }).then(() => step('ok in pausa il kart dell’ospite lo guida la CPU')).catch(() => fail('pausa dell’ospite: la CPU non guida'));
await B.click('.kt-pause [data-a=kt-net-leave]');
await B.waitForSelector('.kt-menu', { timeout: 20000 }).catch(() => fail('l’ospite non torna al menu'));
await A.waitForTimeout(1500);
const auto = await A.evaluate((i) => { const k = window.__kart.sim.karts[i]; return k.auto; }, myB2);
check(auto, 'dopo l’uscita il kart dell’ospite resta alla CPU');
await A.screenshot({ path: `${OUT}/left-host.png` });

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('kart-net-e2e: all good');
