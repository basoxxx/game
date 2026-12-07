// Assalto Baso online browser test (Playwright): two pages of the same browser context play over the "Stesso
// computer" BroadcastChannel backend. The host creates a room from the menu (empty seats filled by bots), the
// guest opens the ?join=CODE&g=assalto&local=1 link, the host starts. Asserts: both pages run the same 8-player
// match, the bots on the guest follow the host, the guest's movement reaches the host, a guest's shots are
// registered by the host, the scores match, the results reach both pages, the host's rematch restarts both,
// the guest is told when the host leaves, zero console errors.
//   npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port 4791 --strictPort
//   node tools/assalto-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4791/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'assalto-net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::|pointer ?lock/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);
const check = (c, m) => { if (!c) fail(m); else step(`ok ${m}`); };

const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
async function newPage(tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}${process.env.DBG ? e.stack : ''}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('as-net-e2e')) return;
    localStorage.setItem('as-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
    localStorage.setItem('baso_assalto_v1', JSON.stringify({ mode: 'online', map: 'porto', diff: 'recluta', online: { bots: true, mode: 'squadre' } }));
  });
  return p;
}
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Assalto online: stanza');
await A.goto(BASE + '?game=assalto');
await A.waitForSelector('.as-menu [data-a=as-net-host]');
await setName(A, 'Anna');
await A.screenshot({ path: `${OUT}/online-menu.png` });
await A.click('[data-a=as-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await setName(A, 'Bruno');
await B.goto(BASE + `?join=${code}&g=assalto&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.screenshot({ path: `${OUT}/lobby-host.png` });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const r = window.__assalto; return r?.game?.raf && r.game.net && r.sim; }, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__assalto.game; return { role: g.online.role, me: g.me, n: g.sim.players.length, names: g.online.names, map: g.sim.map.id, seed: g.seed, bots: g.sim.players.filter((q) => q.bot).length }; })));
check(info[0].role === 'host' && info[1].role === 'guest' && info[0].me === 0 && info[1].me === 1, `ruoli: ${JSON.stringify(info.map((x) => [x.role, x.me]))}`);
check(info[0].n === 8 && info[1].n === 8 && info[0].bots === 6, `otto giocatori su entrambe le pagine, sei bot: ${info[0].n}/${info[1].n}/${info[0].bots}`);
check(info[0].names[0] === 'Anna' && info[1].names[1] === 'Bruno' && info[0].map === info[1].map && info[0].seed === info[1].seed, `stessa partita: ${JSON.stringify(info.map((x) => [x.names.slice(0, 2), x.map]))}`);

console.log('▸ il mondo segue l’host');
await A.waitForFunction(() => window.__assalto.sim.state === 'live', null, { timeout: 20000 });
await A.waitForTimeout(2500);
let near = 0, tot = 0;
for (let k = 0; k < 6; k++) {
  const [h, g] = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.sim.players.map((q) => [q.x, q.z, q.alive]))));
  for (let i = 2; i < 8; i++) { if (!h[i][2] || !g[i][2]) continue; tot++; if (Math.hypot(h[i][0] - g[i][0], h[i][1] - g[i][1]) < 1.5) near++; }
  await A.waitForTimeout(300);
}
check(tot >= 12 && near / tot >= 0.8, `i bot dell’host sono nello stesso punto sull’ospite (${near}/${tot})`);
await Promise.all([A.screenshot({ path: `${OUT}/play-host.png` }), B.screenshot({ path: `${OUT}/play-guest.png` })]);

console.log('▸ comandi dell’ospite');
// on the host the guest is invulnerable and the bots are moved far away, so the guest can act undisturbed
await A.evaluate(() => { window.__freeze = setInterval(() => { const S = window.__assalto.sim; S.players[1].inv = 9; for (let i = 2; i < 8; i++) { S.players[i].x = 60; S.players[i].z = 2 + i * 4; } }, 30); });
const hostP1 = () => A.evaluate(() => { const p = window.__assalto.sim.players[1]; return { x: p.x, z: p.z, alive: p.alive, shots: p.shots, hits: p.hits }; });
const virt = (r) => B.evaluate((r) => { window.__assalto.game.input.virt = r; }, r);
await B.waitForFunction(() => window.__assalto.sim.players[1].alive, null, { timeout: 8000 }).catch(() => {});
const s0 = await hostP1();
await virt({ mz: 1 });
await B.waitForTimeout(900);
await virt(null);
await B.waitForTimeout(500);
const s1 = await hostP1();
check(Math.hypot(s1.x - s0.x, s1.z - s0.z) > 1.5, `l’ospite si muove sull’host (${Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(2)} m)`);
const pe = await B.evaluate(() => { const p = window.__assalto.sim.players[1]; return [p.x, p.z]; });
check(Math.hypot(pe[0] - s1.x, pe[1] - s1.z) < 0.6, `la posizione prevista dall’ospite coincide (${Math.hypot(pe[0] - s1.x, pe[1] - s1.z).toFixed(2)} m)`);
// the host's own player stands 7 m in front of the guest; the guest aims and fires
await A.evaluate(() => { window.__target = setInterval(() => { const S = window.__assalto.sim, g = S.players[1], h = S.players[0]; h.x = g.x; h.z = g.z - 7; h.y = g.y; h.inv = 0; h.hp = Math.max(h.hp, 1); }, 30); });
await B.evaluate(() => { const g = window.__assalto.game; g.yaw = 0; g.pitch = -0.08; });
await A.waitForTimeout(400);
await virt({ fire: true });
await B.waitForTimeout(1200);
await virt(null);
await A.waitForTimeout(500);
const s2 = await hostP1();
check(s2.shots > s1.shots && s2.hits > s1.hits, `l’host registra i colpi dell’ospite (${s2.shots - s1.shots} colpi, ${s2.hits - s1.hits} a segno)`);
await Promise.all([A.screenshot({ path: `${OUT}/shoot-host.png` }), B.screenshot({ path: `${OUT}/shoot-guest.png` })]);
await A.evaluate(() => { clearInterval(window.__freeze); clearInterval(window.__target); });
await A.waitForTimeout(1500);
const sc = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__assalto.sim; return JSON.stringify([S.score, S.players.map((q) => q.kills)]); })));
check(sc[0] === sc[1], `stesso punteggio: ${sc[0]} / ${sc[1]}`);

console.log('▸ fine della partita');
await A.evaluate(() => window.__assalto.sim.finish());
await Promise.all([A.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.as-res', { timeout: 20000 }).catch(() => fail('ospite: niente risultati'))]);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
const subs = await Promise.all([A, B].map((p) => p.$eval('.as-res-sub', (e) => e.textContent).catch(() => '')));
check(subs[0] && subs[0] === subs[1], `stesso risultato: ${JSON.stringify(subs)}`);
check(!!(await A.$('[data-a=as-net-again]')) && !(await B.$('[data-a=as-net-again]')), 'solo l’host può avviare la rivincita');

console.log('▸ rivincita');
const seed0 = info[0].seed;
await A.click('[data-a=as-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__assalto?.game; return g?.raf && g.seed !== s && !document.querySelector('.as-res'); }, seed0, { timeout: 30000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
const seeds = await Promise.all([A, B].map((p) => p.evaluate(() => window.__assalto.game.seed)));
check(seeds[0] === seeds[1], 'rivincita con lo stesso seme');
await A.waitForTimeout(1500);
await Promise.all([A.screenshot({ path: `${OUT}/rematch-host.png` }), B.screenshot({ path: `${OUT}/rematch-guest.png` })]);

console.log('▸ l’host esce');
await A.evaluate(() => window.__assalto.game.togglePause(true));
await A.click('[data-a=as-net-leave]');
await B.waitForSelector('.as-pause h2', { timeout: 20000 }).then(async () => check(/interrotta/i.test(await B.textContent('.as-pause h2')), 'l’ospite viene avvisato')).catch(() => fail('l’ospite non viene avvisato della chiusura'));
await B.screenshot({ path: `${OUT}/closed-guest.png` });

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('assalto-net-e2e: all good');
