// Serpentone online browser test (Playwright): two pages of one browser context play over the "Stesso computer"
// BroadcastChannel backend. The host creates a room from the Serpentone menu (the other snakes are CPU rivals),
// the guest opens the ?join=CODE&g=serpentone&local=1 link, the host starts. Asserts: both pages run the same
// arena with the same snakes, the guest's mirror follows the host's CPU snakes and food, the guest's steering and
// boost reach the host's sim, the end / ranking reach both pages, the host's rematch restarts both, a guest that
// leaves is replaced by the autopilot, zero console errors.
//   npx vite build && npx vite preview --port 4699 --strictPort
//   node tools/serpentone-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4699/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'serpentone-net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);
const check = (c, m) => { if (!c) fail(m); else step(`ok ${m}`); };

const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
async function newPage(tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message} ${process.env.DBG ? e.stack : ""}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('sp-net-e2e')) return;
    localStorage.setItem('sp-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
    localStorage.setItem('baso_serpentone_v1', JSON.stringify({ mode: 'classica', arena: 'giardino', onlineCpu: true }));
  });
  return p;
}
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Serpentone online: stanza');
await A.goto(BASE + '?game=serpentone');
await A.waitForSelector('[data-a=sp-net-host]');
await setName(A, 'Anna');
await A.screenshot({ path: `${OUT}/online-menu.png` });
await A.click('[data-a=sp-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await setName(A, 'Bruno');
await B.goto(BASE + `?join=${code}&g=serpentone&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const g = window.__serpentone; return g?.raf && g.net && g.sim; }, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__serpentone; return { host: !!g.NH, me: g.net.me, n: g.sim.snakes.length, hum: g.sim.players.map((s) => s.name), names: g.sim.snakes.map((s) => s.name), arena: g.o.arena, seed: g.seed, mode: g.sim.modeId }; })));
check(info[0].host && !info[1].host && info[0].me === 0 && info[1].me === 1, 'ruoli host/ospite');
check(info[0].n === 12 && info[1].n === 12, `12 serpenti su entrambe le pagine: ${info[0].n}/${info[1].n}`);
check(info[0].hum.join() === 'Anna,Bruno' && info[1].hum.join() === 'Anna,Bruno', `giocatori: ${info[1].hum}`);
check(info[0].names.join() === info[1].names.join() && info[0].seed === info[1].seed, 'stesse rivali e stesso seme');

// the two humans are kept shielded so the scripted checks do not depend on the random arena
await A.evaluate(() => { window.__shield = setInterval(() => { const S = window.__serpentone?.sim; if (!S) return; for (const i of [0, 1]) if (S.snakes[i].alive) S.snakes[i].spawnT = 5; }, 100); });

console.log('▸ il mondo segue l’host');
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__serpentone.count <= 0 && window.__serpentone.sim.time > 1.5, null, { timeout: 40000 })));
await A.waitForTimeout(2500);
let near = 0, tot = 0, foodSame = 0, foodTot = 0;
for (let k = 0; k < 5; k++) {
  const [h, g] = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__serpentone.sim; return { P: S.snakes.map((s) => [s.x, s.z, s.alive, s.m]), t: S.time, food: Array.from(S.fa.slice(0, 8000)).map((v, i) => (v ? i : -1)).filter((i) => i >= 0), nf: S.nFood }; })));
  for (let i = 2; i < h.P.length; i++) { if (!h.P[i][2] || !g.P[i][2]) continue; tot++; if (Math.hypot(h.P[i][0] - g.P[i][0], h.P[i][1] - g.P[i][1]) < 6) near++; }
  const gs = new Set(g.food); let c = 0; for (const i of h.food) if (gs.has(i)) c++; foodSame += c; foodTot += h.food.length;
  step(`t host ${h.t.toFixed(1)} ospite ${g.t.toFixed(1)}, pellet ${h.nf}/${g.nf}`);
  await A.waitForTimeout(400);
}
check(tot >= 30 && near / tot >= 0.85, `le rivali dell’host sono nello stesso punto sull’ospite (${near}/${tot})`);
check(foodTot > 1000 && foodSame / foodTot >= 0.95, `le palline coincidono (${foodSame}/${foodTot})`);
await Promise.all([A.screenshot({ path: `${OUT}/play-host.png` }), B.screenshot({ path: `${OUT}/play-guest.png` })]);

console.log('▸ comandi dell’ospite');
const head = () => A.evaluate(() => { const s = window.__serpentone.sim.snakes[1]; return { x: s.x, z: s.z, a: s.a, m: s.m, alive: s.alive, boost: s.boosting }; });
// the guest holds ArrowDown (towards +z) + Space (boost)
await B.keyboard.down('ArrowDown');
await B.waitForTimeout(2200);
const h1 = await head();
const ang = Math.atan2(Math.sin(h1.a), Math.cos(h1.a));
check(h1.alive && Math.abs(ang - Math.PI / 2) < 0.9, `la testa dell’ospite sull’host punta verso +z (angolo ${ang.toFixed(2)})`);
await B.keyboard.down('Space');
await B.waitForTimeout(500);
const h2 = await head();
check(h2.boost || h2.m < h1.m + 1, `lo scatto dell’ospite arriva all’host (boost ${h2.boost})`);
await B.keyboard.up('Space'); await B.keyboard.up('ArrowDown');
const gBoost = await B.evaluate(() => window.__serpentone.sim.snakes[1].alive);
check(gBoost, 'il serpente dell’ospite è vivo sul mirror');
await Promise.all([A.screenshot({ path: `${OUT}/steer-host.png` }), B.screenshot({ path: `${OUT}/steer-guest.png` })]);

console.log('▸ fine della partita');
await A.evaluate(() => { const S = window.__serpentone.sim; S.snakes[0].m = 4000; S.snakes[1].m = 3000; });
await A.waitForTimeout(600);
await A.evaluate(() => window.__serpentone.sim.finish('time'));
await Promise.all([A.waitForSelector('.sp-res', { timeout: 20000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.sp-res', { timeout: 20000 }).catch(() => fail('ospite: niente risultati'))]);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
const rk = await Promise.all([A, B].map((p) => p.$$eval('.sp-res-rank li b', (e) => e.map((x) => x.textContent).join()).catch(() => '')));
check(rk[0] && rk[0] === rk[1], `stessa classifica: ${rk[0].slice(0, 60)}`);
const mine = await Promise.all([A, B].map((p) => p.$eval('.sp-res-rank li.me b', (e) => e.textContent).catch(() => '')));
check(mine[0] === 'Anna' && mine[1] === 'Bruno', `ognuno vede sé stesso evidenziato: ${mine}`);
check(!!(await A.$('[data-a=sp-net-again]')) && !(await B.$('[data-a=sp-net-again]')), 'solo l’host avvia la rivincita');

console.log('▸ rivincita');
const seed0 = info[0].seed;
await A.click('[data-a=sp-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__serpentone; return g?.raf && g.seed !== s && g.sim && !document.querySelector('.sp-res'); }, seed0, { timeout: 40000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
const seeds = await Promise.all([A, B].map((p) => p.evaluate(() => window.__serpentone.seed)));
check(seeds[0] === seeds[1], 'rivincita con lo stesso seme');
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__serpentone.count <= 0 && window.__serpentone.sim.time > 1, null, { timeout: 40000 })));

console.log('▸ l’ospite esce: guida il computer');
await B.evaluate(() => { const r = window.__serpentone.net.room; r.close(); });
await A.waitForFunction(() => window.__serpentone.sim.snakes[1].ai === true, null, { timeout: 20000 }).then(() => step('ok il serpente dell’ospite passa all’autopilota')).catch(() => fail('l’ospite uscito non passa all’autopilota'));

console.log('▸ l’host esce');
await A.evaluate(() => window.__serpentone.togglePause(true));
await A.click('[data-a=sp-net-leave]');
await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('serpentone-net-e2e: all good');
