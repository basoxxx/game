// Minigolf online browser test (Playwright): two pages of one browser context play over the "Stesso computer"
// BroadcastChannel backend. The host creates a room from the Multigiocatore tab, the guest opens the
// ?join=CODE&g=minigolf&local=1 link, the host starts. Asserts: both pages run the same course with two named
// players, only the active player may shoot, a guest shot is simulated on both pages and the rest positions /
// strokes agree, turns alternate, the hole card and the next hole follow the host, the final scorecard and the
// rematch reach both pages, and zero console errors.
//   npx vite build && npx vite preview --port 4698 --strictPort
//   node tools/minigolf-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4698/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'minigolf-net-shots';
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
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('mg-net-e2e')) return;
    localStorage.setItem('mg-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
  });
  return p;
}
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const st = (p) => p.evaluate(() => window.__minigolf?.state());
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Minigolf online: stanza');
await A.goto(BASE + '?game=minigolf');
await A.waitForSelector('.mg-menu [data-a=mg-tab][data-id=multi]');
await A.click('[data-a=mg-tab][data-id=multi]');
await A.waitForSelector('[data-a=mg-net-host]');
await A.click('[data-a=mg-net-course][data-c=giardino]');
await setName(A, 'Anna');
await A.screenshot({ path: `${OUT}/online-menu.png` });
await A.click('[data-a=mg-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await setName(A, 'Bruno');
await B.goto(BASE + `?join=${code}&g=minigolf&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => window.__minigolf?.game?.raf && window.__minigolf.state().net, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const s0 = await Promise.all([A, B].map(st));
check(s0[0].net.host && !s0[1].net.host && s0[0].net.me === 0 && s0[1].net.me === 1, 'ruoli host/ospite');
check(s0[0].players.length === 2 && s0[0].players[0].name === 'Anna' && s0[1].players[1].name === 'Bruno', `due giocatori con i nomi: ${JSON.stringify(s0.map((x) => x.players.map((p) => p.name)))}`);
check(s0[0].holeId === s0[1].holeId, `stessa buca: ${s0[0].holeId}`);
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__minigolf.state().phase === 'aim', null, { timeout: 20000 })));
await Promise.all([A.screenshot({ path: `${OUT}/aim-host.png` }), B.screenshot({ path: `${OUT}/aim-guest.png` })]);

console.log('▸ solo chi è di turno tira');
check(!(await B.evaluate(() => window.__minigolf.shoot(0, 0.5))), 'l’ospite non può tirare al turno dell’host');
const ballOf = (p, i) => p.evaluate((i) => window.__minigolf.state().players[i].p, i);
const close = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.02;

// one full shot by the active page; resolves when both pages are back to 'aim' (or on the card)
async function shootBy(P, tag) {
  const n0 = (await st(A)).net.shotN;
  const ok = await P.evaluate(() => { const g = window.__minigolf.game; return window.__minigolf.shoot(g.defaultAim(g.cur.p), 0.62); });
  check(ok, `${tag}: tiro accettato`);
  await Promise.all([A, B].map((p) => p.waitForFunction((n) => window.__minigolf.state().net.shotN > n, n0, { timeout: 10000 }).catch(() => fail(`${tag}: il tiro non parte su una pagina`))));
  await Promise.all([A, B].map((p) => p.waitForFunction(() => { const s = window.__minigolf.state(); return s.phase === 'aim' || s.phase === 'card' || s.phase === 'end'; }, null, { timeout: 40000 }).catch(() => fail(`${tag}: la pallina non si ferma`))));
  await A.waitForTimeout(400);
}
console.log('▸ turni alternati');
await shootBy(A, 'host');
let t = await Promise.all([A, B].map(st));
check(t[0].net.ci === 1 && t[1].net.ci === 1, `tocca all’ospite su entrambe (${t[0].net.ci}/${t[1].net.ci})`);
check(t[0].players[0].strokes === t[1].players[0].strokes && t[0].players[0].strokes >= 1, `colpi uguali (${t[0].players[0].strokes}/${t[1].players[0].strokes})`);
check(close(t[0].players[0].p, t[1].players[0].p), 'pallina della host ferma nello stesso punto');
check(!(await A.evaluate(() => window.__minigolf.shoot(0, 0.5))), 'l’host non può tirare al turno dell’ospite');
await shootBy(B, 'ospite');
t = await Promise.all([A, B].map(st));
check(t[0].players[1].strokes >= 1 && t[0].players[1].strokes === t[1].players[1].strokes, `colpi dell’ospite uguali (${t[0].players[1].strokes}/${t[1].players[1].strokes})`);
check(close(t[0].players[1].p, t[1].players[1].p), 'pallina dell’ospite ferma nello stesso punto');
await Promise.all([A.screenshot({ path: `${OUT}/mid-host.png` }), B.screenshot({ path: `${OUT}/mid-guest.png` })]);

console.log('▸ la buca finisce');
for (let k = 0; k < 24; k++) {
  const s = await st(A);
  if (s.phase === 'card') break;
  const who = s.net.ci === 0 ? A : B;
  await shootBy(who, `colpo ${k + 3}`);
}
await Promise.all([A, B].map((p) => p.waitForSelector('.mg-card[aria-label="Fine buca"]', { timeout: 30000 }).catch(() => fail('niente scheda buca'))));
await Promise.all([A.screenshot({ path: `${OUT}/card-host.png` }), B.screenshot({ path: `${OUT}/card-guest.png` })]);
t = await Promise.all([A, B].map(st));
check(JSON.stringify(t[0].players.map((p) => p.strokes)) === JSON.stringify(t[1].players.map((p) => p.strokes)), `stessa scheda: ${JSON.stringify(t[0].players.map((p) => p.strokes))}`);
check(!!(await A.$('[data-mg=next]')) && !(await B.$('[data-mg=next]')), 'solo l’host passa alla buca dopo');
const hole0 = t[0].holeId;
// make the next hole the last one on both pages so the whole round can finish quickly
await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__minigolf.game; g.holes = g.holes.slice(0, g.hi + 2); })));
await A.click('[data-mg=next]');
await Promise.all([A, B].map((p) => p.waitForFunction((h) => { const s = window.__minigolf.state(); return s.holeId !== h && s.phase === 'aim'; }, hole0, { timeout: 30000 }).catch(() => fail('la buca successiva non parte su una pagina'))));
t = await Promise.all([A, B].map(st));
check(t[0].holeId === t[1].holeId && t[0].holeId !== hole0, `seconda buca su entrambe: ${t[0].holeId}`);
check(t[0].net.ci === 0 && t[1].net.ci === 0, 'si riparte dal primo giocatore');

console.log('▸ l’ospite esce e rientra: il computer tira per lui');
// a guest drop is simulated from the host side: the room reports the seat as gone
await A.evaluate(() => { const g = window.__minigolf.game; g.gone.add(1); });
await shootBy(A, 'host seconda buca');
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.__minigolf.state().net.ci === 1 || window.__minigolf.state().phase === 'card', null, { timeout: 20000 })));
const n1 = (await st(A)).net.shotN;
await Promise.all([A, B].map((p) => p.waitForFunction((n) => window.__minigolf.state().net.shotN > n, n1, { timeout: 15000 }).catch(() => fail('il computer non ha tirato al posto dell’assente'))));
await Promise.all([A, B].map((p) => p.waitForFunction(() => { const s = window.__minigolf.state(); return s.phase === 'aim' || s.phase === 'card'; }, null, { timeout: 40000 })));
await A.evaluate(() => { window.__minigolf.game.gone.delete(1); });
t = await Promise.all([A, B].map(st));
check(t[0].players[1].strokes >= 1 && t[0].players[1].strokes === t[1].players[1].strokes, `tiro automatico uguale su entrambe (${t[0].players[1].strokes}/${t[1].players[1].strokes})`);
// a returning seat gets the whole state
await B.evaluate(() => { const g = window.__minigolf.game; g.players[0].strokes = 99; g.shotN = 0; });
await A.evaluate(() => { const g = window.__minigolf.game; g.syncSeats.add(1); if (g.phase === 'aim') g.netTurn(); else g.later(0.1, () => g.netTurn()); });
await B.waitForFunction(() => window.__minigolf.state().players[0].strokes !== 99, null, { timeout: 15000 }).then(() => step('ok la risincronizzazione corregge l’ospite')).catch(() => fail('la risincronizzazione non è arrivata'));

console.log('▸ fine del giro');
for (let k = 0; k < 30; k++) {
  const s = await st(A);
  if (s.phase === 'card') break;
  await shootBy(s.net.ci === 0 ? A : B, `colpo ${k}`);
}
await A.waitForSelector('[data-mg=next]');
await A.click('[data-mg=next]');
await Promise.all([A.waitForSelector('.mg-res', { timeout: 20000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.mg-res', { timeout: 20000 }).catch(() => fail('ospite: niente risultati'))]);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
const tabs = await Promise.all([A, B].map((p) => p.$eval('.mg-sc', (e) => e.textContent.replace(/\s+/g, ' ')).catch(() => '')));
check(tabs[0] && tabs[0] === tabs[1] && /Anna/.test(tabs[0]) && /Bruno/.test(tabs[0]), `stesso tabellone: ${tabs[0].slice(0, 60)}`);
check(!!(await A.$('[data-a=mg-net-again]')) && !(await B.$('[data-a=mg-net-again]')), 'solo l’host avvia la rivincita');

console.log('▸ rivincita');
await A.click('[data-a=mg-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction(() => { const s = window.__minigolf?.state(); return s && s.hole === 0 && s.net && !document.querySelector('.mg-res'); }, null, { timeout: 30000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
await Promise.all([A.screenshot({ path: `${OUT}/rematch-host.png` }), B.screenshot({ path: `${OUT}/rematch-guest.png` })]);

console.log('▸ l’host esce');
await A.evaluate(() => window.__minigolf.game.togglePause(true));
await A.click('[data-mg=quit]');
await B.waitForFunction(() => !window.__minigolf?.game || document.querySelector('.mg-menu'), null, { timeout: 20000 }).then(() => step('ok l’ospite torna al menu')).catch(() => fail('l’ospite non viene avvisato della chiusura'));

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('minigolf-net-e2e: all good');
