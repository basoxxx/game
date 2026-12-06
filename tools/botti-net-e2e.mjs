// Botti online browser test (Playwright): two pages of the same browser context play over the "Stesso computer"
// BroadcastChannel backend. The host creates a room from the Botti menu (empty seats filled by CPUs), the guest
// opens the ?join=CODE&g=botti&local=1 link, the host starts. Asserts: both pages run the same 4-player match,
// the guest's arena and CPU positions follow the host, the guest's movement and bombs reach the host's sim,
// the results reach both pages, the host's rematch restarts both, zero console errors.
//   npx vite build && npx vite preview --port 4697 --strictPort
//   node tools/botti-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4697/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'botti-net-shots';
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
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}${process.env.DBG ? e.stack : ""}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('bt-net-e2e')) return;
    localStorage.setItem('bt-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
    localStorage.setItem('baso_botti_v1', JSON.stringify({ mode: 'online', arena: 'aperta', target: 1, roundTime: 90, online: { cpu: true } }));
  });
  return p;
}
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Botti online: stanza');
await A.goto(BASE + '?game=botti');
await A.waitForSelector('.bt-menu [data-a=bt-net-host]');
await setName(A, 'Anna');
await A.screenshot({ path: `${OUT}/online-menu.png` });
await A.click('[data-a=bt-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await setName(A, 'Bruno');
await B.goto(BASE + `?join=${code}&g=botti&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.screenshot({ path: `${OUT}/lobby-host.png` });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const r = window.__botti; return r?.game?.raf && r.game.net && r.sim; }, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__botti.game; return { role: g.online.role, me: g.me, n: g.sim.players.length, names: g.seatInfo.map((s) => s.name), arena: g.sim.name, seed: g.seed }; })));
check(info[0].role === 'host' && info[1].role === 'guest' && info[0].me === 0 && info[1].me === 1, `ruoli: ${JSON.stringify(info.map((x) => [x.role, x.me]))}`);
check(info[0].n === 4 && info[1].n === 4, `quattro Botti su entrambe le pagine (due CPU): ${info[0].n}/${info[1].n}`);
check(info[0].names[0] === 'Anna' && info[1].names[1] === 'Bruno' && info[0].arena === info[1].arena && info[0].seed === info[1].seed, `stessa partita: ${JSON.stringify(info.map((x) => [x.names, x.arena]))}`);

console.log('▸ il mondo segue l’host');
await A.waitForFunction(() => window.__botti.sim.state === 'play', null, { timeout: 20000 });
await A.waitForTimeout(3500);
let near = 0, tot = 0, same = 0;
for (let k = 0; k < 6; k++) {
  const [h, g] = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__botti.sim; return { P: S.players.map((q) => [q.x, q.y, q.alive]), c: Array.from(S.cells).join('') }; })));
  for (const i of [2, 3]) { if (!h.P[i][2]) continue; tot++; if (Math.hypot(h.P[i][0] - g.P[i][0], h.P[i][1] - g.P[i][1]) < 1.2) near++; }
  let d = 0; for (let j = 0; j < h.c.length; j++) if (h.c[j] !== g.c[j]) d++; if (d <= 3) same++;
  await A.waitForTimeout(300);
}
check(tot >= 6 && near / tot >= 0.8, `le CPU dell’host sono nello stesso punto sull’ospite (${near}/${tot})`);
check(same >= 5, `le casse distrutte coincidono (${same}/6)`);
await Promise.all([A.screenshot({ path: `${OUT}/play-host.png` }), B.screenshot({ path: `${OUT}/play-guest.png` })]);

console.log('▸ comandi dell’ospite');
// host: the CPUs are frozen far away so the guest can move safely
await A.evaluate(() => { window.__freeze = setInterval(() => { const S = window.__botti.sim; for (const i of [0, 2, 3]) { S.players[i].inv = 9; } }, 50); });
const hostP1 = () => A.evaluate(() => { const p = window.__botti.sim.players[1]; return { x: p.x, y: p.y, bombs: window.__botti.sim.bombs.filter((b) => b.owner === 1).length, alive: p.alive }; });
const virt = (r) => B.evaluate((r) => { window.__botti.game.input.virt[1] = r; }, r);
const s0 = await hostP1();
const dir = await A.evaluate(() => { const S = window.__botti.sim, p = S.players[1], cx = Math.floor(p.x), cy = Math.floor(p.y); for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (S.cells[(cy + dy) * 15 + cx + dx] === 0) return [dx, dy]; return [0, 0]; });
await virt({ mx: dir[0], my: dir[1], bomb: false, act: false });
await B.waitForTimeout(700);
await virt({ mx: 0, my: 0, bomb: false, act: false });
await B.waitForTimeout(400);
const s1 = await hostP1();
check(Math.hypot(s1.x - s0.x, s1.y - s0.y) > 0.5, `il Botto dell’ospite si muove sull’host (${Math.hypot(s1.x - s0.x, s1.y - s0.y).toFixed(2)})`);
await virt({ mx: 0, my: 0, bomb: true, act: false });
await B.waitForTimeout(200);
await virt({ mx: 0, my: 0, bomb: false, act: false });
await A.waitForTimeout(300);
const s2 = await hostP1();
check(s2.bombs >= 1, `la bomba dell’ospite arriva all’host (${s2.bombs})`);
await B.waitForFunction(() => window.__botti.sim.bombs.length > 0, null, { timeout: 3000 }).catch(() => fail('l’ospite non vede la bomba'));
await B.screenshot({ path: `${OUT}/bomb-guest.png` });

console.log('▸ fine della partita');
await A.evaluate(() => { clearInterval(window.__freeze); const S = window.__botti.sim; for (let i = 1; i < 4; i++) { S.players[i].inv = 0; S.players[i].shield = false; if (S.players[i].alive) S.hurtPlayer(S.players[i], -3); } });
await Promise.all([A.waitForSelector('.bt-res', { timeout: 20000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.bt-res', { timeout: 20000 }).catch(() => fail('ospite: niente risultati'))]);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
const titles = await Promise.all([A, B].map((p) => p.$eval('.bt-res h2', (e) => e.textContent).catch(() => '')));
check(titles[0] === titles[1] && /Anna/.test(titles[0]), `stesso risultato: ${JSON.stringify(titles)}`);
check(!!(await A.$('[data-a=bt-net-again]')) && !(await B.$('[data-a=bt-net-again]')), 'solo l’host può avviare la rivincita');

console.log('▸ rivincita');
const seed0 = info[0].seed;
await A.click('[data-a=bt-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__botti?.game; return g?.raf && g.seed !== s && !document.querySelector('.bt-res'); }, seed0, { timeout: 30000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
const seeds = await Promise.all([A, B].map((p) => p.evaluate(() => window.__botti.game.seed)));
check(seeds[0] === seeds[1], 'rivincita con lo stesso seme');
await A.waitForTimeout(1500);
await Promise.all([A.screenshot({ path: `${OUT}/rematch-host.png` }), B.screenshot({ path: `${OUT}/rematch-guest.png` })]);

console.log('▸ l’host esce');
await A.evaluate(() => window.__botti.game.togglePause(true));
await A.click('[data-a=bt-net-leave]');
await B.waitForSelector('.bt-pause h2', { timeout: 20000 }).then(async () => check(/interrotta/i.test(await B.textContent('.bt-pause h2')), 'l’ospite viene avvisato')).catch(() => fail('l’ospite non viene avvisato della chiusura'));
await B.screenshot({ path: `${OUT}/closed-guest.png` });

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('botti-net-e2e: all good');
