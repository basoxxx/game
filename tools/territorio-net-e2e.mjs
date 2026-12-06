// Territorio online browser test (Playwright): two pages of one browser context play over the "Stesso computer"
// BroadcastChannel backend. The host creates a room from the 2-4 giocatori tab (the empty seats are CPU rivals),
// the guest opens the ?join=CODE&g=territorio&local=1 link, the host starts. Asserts: both pages run the same
// arena and players, the guest's mirror follows the host's rivals and land, the guest's heading reaches the
// host's sim, the end / ranking reach both pages, the host's rematch restarts both, a guest that leaves is
// replaced by the autopilot, zero console errors.
//   npx vite build && npx vite preview --port 4700 --strictPort
//   node tools/territorio-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4700/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'territorio-net-shots';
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
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message} ${process.env.DBG ? e.stack : ''}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('tr-net-e2e')) return;
    localStorage.setItem('tr-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
  });
  return p;
}
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Territorio online: stanza');
await A.goto(BASE + '?game=territorio');
await A.waitForSelector('[data-a=tr-tab][data-id=multi]');
await A.click('[data-a=tr-tab][data-id=multi]');
await A.waitForSelector('[data-a=tr-net-host]');
await setName(A, 'Anna');
await A.screenshot({ path: `${OUT}/online-menu.png` });
await A.click('[data-a=tr-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await B.addInitScript(() => localStorage.setItem('baso_net_name', 'Bruno'));
await B.goto(BASE + `?join=${code}&g=territorio&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const g = window.__territorio; return g?.raf && g.net && g.sim; }, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__territorio; return { host: !!g.NH, me: g.net.me, meName: g.me.name, n: g.sim.players.length, hum: g.sim.players.filter((q) => q.human).map((q) => q.name), names: g.sim.players.map((q) => q.name), W: g.sim.W, seed: g.seed }; })));
check(info[0].host && !info[1].host && info[0].me === 0 && info[1].me === 1 && info[1].meName === 'Bruno', 'ruoli host/ospite');
check(info[0].n === info[1].n && info[0].n >= 3, `stessi giocatori su entrambe le pagine: ${info[0].n}/${info[1].n}`);
check(info[0].hum.join() === 'Anna,Bruno' && info[1].hum.join() === 'Anna,Bruno', `giocatori umani: ${info[1].hum}`);
check(info[0].names.join() === info[1].names.join() && info[0].seed === info[1].seed && info[0].W === info[1].W, 'stesse rivali, stessa arena, stesso seme');
await A.evaluate(() => { window.__shield = setInterval(() => { const S = window.__territorio?.sim; if (!S) return; for (const p of S.players.filter((q) => q.human)) if (p.alive) p.shield = Math.max(p.shield || 0, 5); }, 100); });

console.log('▸ il mondo segue l’host');
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__territorio.count <= 0 && window.__territorio.sim.t > 1.5, null, { timeout: 40000 })));
await A.waitForTimeout(3000);
const snap = (p) => p.evaluate(() => { const S = window.__territorio.sim; return { P: S.players.map((q) => [q.x, q.y, q.alive]), own: Array.from(S.own).join(','), t: S.t }; });
let near = 0, tot = 0;
for (let k = 0; k < 5; k++) {
  const [h, g] = await Promise.all([snap(A), snap(B)]);
  for (let i = 2; i < h.P.length; i++) { if (!h.P[i][2] || !g.P[i][2]) continue; tot++; if (Math.hypot(h.P[i][0] - g.P[i][0], h.P[i][1] - g.P[i][1]) < 4) near++; }
  await A.waitForTimeout(400);
}
check(tot >= 5 && near / tot >= 0.8, `i rivali dell’host sono nello stesso punto sull’ospite (${near}/${tot})`);
await A.evaluate(() => { const S = window.__territorio.sim, p = S.players[0], W = S.W; for (let j = 40; j < 52; j++) for (let i = 40; i < 52; i++) { const c = j * W + i; if (S.own[c] !== 255) S.setOwn(c, p.id ?? 0); } });
await A.waitForTimeout(1000);
const [h, g] = await Promise.all([snap(A), snap(B)]);
const ha = h.own.split(','), ga = g.own.split(',');
let diff = 0; for (let c = 0; c < ha.length; c++) if (ha[c] !== ga[c]) diff++;
check(diff <= 20, `il terreno coincide sulle due pagine (${diff} celle diverse su ${ha.length})`);
await Promise.all([A.screenshot({ path: `${OUT}/play-host.png` }), B.screenshot({ path: `${OUT}/play-guest.png` })]);

console.log('▸ comandi dell’ospite');
const pos1 = () => A.evaluate(() => { const p = window.__territorio.sim.players[1]; return { x: p.x, y: p.y, want: p.want, alive: p.alive }; });
const p0 = await pos1();
await B.keyboard.down('ArrowDown');
await B.waitForTimeout(1500);
const p1 = await pos1();
const wa = Math.atan2(Math.sin(p1.want), Math.cos(p1.want));
check(p1.alive && Math.abs(wa - Math.PI / 2) < 0.3, `la direzione dell’ospite arriva all’host (${wa.toFixed(2)})`);
check(Math.hypot(p1.x - p0.x, p1.y - p0.y) > 2, `il veicolo dell’ospite si muove sull’host (${Math.hypot(p1.x - p0.x, p1.y - p0.y).toFixed(1)})`);
await B.keyboard.up('ArrowDown');

console.log('▸ fine della partita');
await A.evaluate(() => { clearInterval(window.__shield); window.__territorio.sim.finish('time'); });
await Promise.all([A.waitForSelector('.tr-res', { timeout: 20000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.tr-res', { timeout: 20000 }).catch(() => fail('ospite: niente risultati'))]);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
check(!!(await A.$('[data-a=tr-net-again]')) && !(await B.$('[data-a=tr-net-again]')), 'solo l’host avvia la rivincita');
check(!!(await B.$('[data-a=tr-net-leave]')), 'l’ospite può uscire');

console.log('▸ rivincita');
const seed0 = info[0].seed;
await A.click('[data-a=tr-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__territorio; return g?.raf && g.seed !== s && g.sim && !document.querySelector('.tr-res'); }, seed0, { timeout: 40000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__territorio.count <= 0 && window.__territorio.sim.t > 1, null, { timeout: 40000 }))).catch(() => fail('la rivincita non parte'));

console.log('▸ l’ospite esce: guida il computer');
await B.evaluate(() => { window.__territorio.net.room.close(); });
await A.waitForFunction(() => window.__territorio.sim.players[1].auto === true, null, { timeout: 20000 }).then(() => step('ok il veicolo dell’ospite passa all’autopilota')).catch(() => fail('l’ospite uscito non passa all’autopilota'));

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('territorio-net-e2e: all good');
