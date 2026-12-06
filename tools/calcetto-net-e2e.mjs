// Calcetto Baso online browser test (Playwright): two pages of the same browser context play an online Amichevole
// over the "Stesso computer" BroadcastChannel backend. The host creates a room from the Online page, the guest opens
// the ?join=CODE&g=calcetto&local=1 link, the host starts (1 contro 1, CPU team-mates). Asserts: both pages run the
// same match, the guest's players and ball follow the host, the guest's stick and a tapped pass reach the host's
// sim, the golden goal reaches both, the results match on both pages (win for one, loss for the other), the host's
// rematch restarts both, the guest is told when the host closes the room, zero console errors.
//   npx vite build && npx vite preview --port 4792 --strictPort
//   node tools/calcetto-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4792/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'calcetto-net-shots';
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
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}${process.env.DBG ? e.stack : ''}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('cc-net-e2e')) return;
    localStorage.setItem('cc-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
    localStorage.setItem('baso_calcetto_v1', JSON.stringify({ team: 'stelle', opp: 'pomodori', time: 120, diff: 'normale' }));
  });
  return p;
}
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Calcetto online: stanza');
await A.goto(BASE + '?game=calcetto');
await A.waitForSelector('.cc-mode[data-id=online]');
await A.click('.cc-mode[data-id=online]');
await A.waitForSelector('.cc-setup[data-page=online] [data-a=cc-net-host]');
await setName(A, 'Anna');
await A.waitForTimeout(500);
await A.screenshot({ path: `${OUT}/online-page.png` });
await A.click('[data-a=cc-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await setName(A, 'Bruno');
await B.goto(BASE + `?join=${code}&g=calcetto&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const r = window.__calcetto; return r?.game?.raf && r.game.net && r.sim && r.game.view; }, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const about = (p) => p.evaluate(() => { const g = window.__calcetto.game; return { role: g.online.role, me: g.me, seats: g.sim.seats.map((s) => s.team), n: g.sim.players.length, names: g.seatInfo.map((s) => s.name), teams: g.o.teams, seed: g.seed }; });
const info = await Promise.all([A, B].map(about));
check(info[0].role === 'host' && info[1].role === 'guest' && info[0].me === 0 && info[1].me === 1, `ruoli: ${JSON.stringify(info.map((x) => [x.role, x.me]))}`);
check(JSON.stringify(info[0].seats) === '[0,1]' && JSON.stringify(info[1].seats) === '[0,1]' && info[0].n === 8 && info[1].n === 8, `1 contro 1 con compagni CPU: ${JSON.stringify(info.map((x) => [x.seats, x.n]))}`);
check(info[0].names.join() === 'Anna,Bruno' && info[1].names.join() === 'Anna,Bruno' && info[0].seed === info[1].seed && info[0].teams.join() === info[1].teams.join(), `stessa partita: ${JSON.stringify(info.map((x) => [x.names, x.teams]))}`);

console.log('▸ il campo segue l’host');
await A.waitForFunction(() => window.__calcetto.sim.phase === 'play', null, { timeout: 20000 });
await A.waitForTimeout(2000);
let near = 0, tot = 0, ballNear = 0;
for (let k = 0; k < 6; k++) {
  const [h, g] = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__calcetto.sim; return { P: S.players.map((q) => [q.x, q.y]), b: [S.ball.x, S.ball.y], s: S.score.join() }; })));
  for (let i = 0; i < h.P.length; i++) { tot++; if (Math.hypot(h.P[i][0] - g.P[i][0], h.P[i][1] - g.P[i][1]) < 2.5) near++; }
  if (Math.hypot(h.b[0] - g.b[0], h.b[1] - g.b[1]) < 4) ballNear++;
  await A.waitForTimeout(250);
}
check(near / tot >= 0.85, `i giocatori sono nello stesso punto sull’ospite (${near}/${tot})`);
check(ballNear >= 4, `il pallone segue l’host (${ballNear}/6)`);
await Promise.all([A.screenshot({ path: `${OUT}/play-host.png` }), B.screenshot({ path: `${OUT}/play-guest.png` })]);

console.log('▸ comandi dell’ospite');
const virt = (r) => B.evaluate((r) => { Object.assign(window.__calcetto.game.input.virt[1], { x: 0, y: 0, a: false, b: false, ...r }); }, r);
// host: a fresh kick-off for the guest's side, the host's team parked in a corner so nothing interrupts
await A.evaluate(() => { const S = window.__calcetto.sim; S.reset(1); window.__park = setInterval(() => { for (const o of S.players) if (o.team === 0) { o.x = -24; o.y = 15; o.vx = o.vy = 0; } }, 16); });
await A.waitForFunction(() => window.__calcetto.sim.phase === 'play', null, { timeout: 8000 });
await virt({ x: -1, y: 0 });
await B.waitForTimeout(300);
const seen = await A.evaluate(async () => { const S = window.__calcetto.sim; let vx = 0, x = 0; for (let k = 0; k < 8; k++) { const p = S.players[S.seats[1].ctrl]; vx = Math.min(vx, p?.vx ?? 0); x = Math.min(x, S.seatIn[1].x); await new Promise((r) => setTimeout(r, 60)); } return { x, vx }; });
check(seen.x < -0.5, `lo stick dell’ospite arriva al sim dell’host (x ${seen.x})`);
check(seen.vx < -2, `il giocatore dell’ospite corre verso sinistra sull’host (vx ${seen.vx.toFixed(1)})`);
await virt({});
await B.waitForTimeout(400);
// the host puts the ball at the feet of the guest's player, the guest taps A: a pass
const before = await A.evaluate(() => { const S = window.__calcetto.sim, p = S.players[S.seats[1].ctrl], b = S.ball; b.x = p.x + p.fx * 2.2; b.y = p.y + p.fy * 2.2; b.vx = b.vy = 0; b.owner = -1; window.__hold = setInterval(() => { const q = S.players[S.seats[1].ctrl]; for (const o of S.players) if (o.team === 0) { o.x = -20; o.y = 14; } if (S.ball.owner < 0 && Math.hypot(S.ball.vx, S.ball.vy) < 1) { S.ball.x = q.x + q.fx * 2.2; S.ball.y = q.y + q.fy * 2.2; } }, 16); return S.stats[1].passes + S.stats[1].shots; });
await B.waitForTimeout(300);
await virt({ a: true });
await B.waitForTimeout(60);
await virt({});
await A.waitForFunction((n) => { const S = window.__calcetto.sim; return S.stats[1].passes + S.stats[1].shots > n; }, before, { timeout: 4000 }).then(() => step('ok il passaggio dell’ospite arriva all’host')).catch(() => fail('il passaggio dell’ospite non arriva all’host'));
await A.evaluate(() => { clearInterval(window.__hold); clearInterval(window.__park); });

console.log('▸ gol d’oro e fine');
await A.evaluate(() => { const S = window.__calcetto.sim; S.score = [1, 1]; S.clock = 0.3; });
await B.waitForFunction(() => window.__calcetto.sim.golden && /oro/i.test(document.getElementById('cc-tag')?.textContent || ''), null, { timeout: 8000 }).then(() => step('ok l’ospite vede il gol d’oro')).catch(() => fail('l’ospite non vede il gol d’oro'));
await B.screenshot({ path: `${OUT}/golden-guest.png` });
await A.evaluate(() => { const S = window.__calcetto.sim, b = S.ball; b.owner = -1; b.x = S.cfg.W / 2 - 1; b.y = 0; b.vx = 30; b.vy = 0; });
await Promise.all([A.waitForSelector('.cc-res', { timeout: 25000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.cc-res', { timeout: 25000 }).catch(() => fail('ospite: niente risultati'))]);
await A.waitForTimeout(300);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
const res = await Promise.all([A, B].map((p) => p.evaluate(() => ({ h: document.querySelector('.cc-res h2')?.textContent, s: document.querySelector('.cc-rscore strong')?.textContent, sub: [...document.querySelectorAll('.cc-rsub')].map((e) => e.textContent).join('|') }))));
check(res[0].s === res[1].s && res[0].s === '2 – 1' && res[0].sub === res[1].sub && /oro/.test(res[0].sub), `stesso risultato: ${JSON.stringify(res)}`);
check(res[0].h === 'Vittoria!' && res[1].h === 'Sconfitta', `vittoria per l’host, sconfitta per l’ospite (${res[0].h} / ${res[1].h})`);
check(!!(await A.$('[data-a=cc-net-again]')) && !(await B.$('[data-a=cc-net-again]')), 'solo l’host può avviare la rivincita');
// both pages share one localStorage here (same context), so only check that the match was recorded
const st = await A.evaluate(() => JSON.parse(localStorage.getItem('baso_calcetto_v1')));
check(st.games >= 1 && st.goalsFor >= 1, `partita registrata (${st.games} partite, ${st.goalsFor} gol)`);

console.log('▸ rivincita');
await A.click('[data-a=cc-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__calcetto?.game; return g?.raf && g.net && g.seed !== s && !document.querySelector('.cc-res'); }, info[0].seed, { timeout: 30000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
const info2 = await Promise.all([A, B].map(about));
check(info2[0].seed === info2[1].seed, 'rivincita con lo stesso seme');
await A.waitForTimeout(1200);
await Promise.all([A.screenshot({ path: `${OUT}/rematch-host.png` }), B.screenshot({ path: `${OUT}/rematch-guest.png` })]);

console.log('▸ l’host esce');
await A.evaluate(() => window.__calcetto.game.togglePause(true));
await A.click('[data-a=cc-net-leave]');
await B.waitForSelector('.cc-pause h2', { timeout: 20000 }).then(async () => check(/interrotta/i.test(await B.textContent('.cc-pause h2')), 'l’ospite viene avvisato')).catch(() => fail('l’ospite non viene avvisato della chiusura'));
await B.screenshot({ path: `${OUT}/closed-guest.png` });

console.log('▸ 2 contro 2 con quattro pagine');
const C = await newPage('ospite 2'), D = await newPage('ospite 3');
await A.waitForSelector('[data-a=cc-net-host]', { timeout: 15000 });
await setName(A, 'Anna');
await A.click('[data-a=cc-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code2 = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
for (const [p, n] of [[B, 'Bruno'], [C, 'Carla'], [D, 'Dario']]) {
  await setName(A, n);
  await p.goto(BASE + `?join=${code2}&g=calcetto&local=1`);
  await p.waitForSelector('.nl-seat.me', { timeout: 30000 });
}
await A.waitForFunction(() => document.querySelectorAll('.nl-seat:not(.empty)').length === 4 && !document.getElementById('nl-start')?.disabled, null, { timeout: 20000 });
await A.click('#nl-start');
const all = [A, B, C, D];
await Promise.all(all.map(ready));
const info4 = await Promise.all(all.map(about));
check(info4.every((x, i) => x.me === i && JSON.stringify(x.seats) === '[0,1,0,1]' && x.seed === info4[0].seed), `2 contro 2: ${JSON.stringify(info4.map((x) => [x.me, x.seats]))}`);
check(info4[0].names.join() === 'Anna,Bruno,Carla,Dario', `nomi: ${info4[0].names.join()}`);
await A.waitForFunction(() => window.__calcetto.sim.phase === 'play', null, { timeout: 20000 });
for (const [p, i, x] of [[C, 2, 1], [D, 3, -1]]) await p.evaluate(([i, x]) => { Object.assign(window.__calcetto.game.input.virt[i], { x, y: 0.5, a: false, b: false }); }, [i, x]);
await A.waitForTimeout(600);
const si = await A.evaluate(() => window.__calcetto.sim.seatIn.map((s) => [s.x, s.y]));
check(si[2][0] > 0.5 && si[3][0] < -0.5 && si[2][1] > 0.3, `ogni ospite guida il suo posto sull’host: ${JSON.stringify(si)}`);
const ctl = await A.evaluate(() => { const S = window.__calcetto.sim; return S.seats.map((s) => [s.team, S.players[s.ctrl]?.team, S.players[s.ctrl]?.role]); });
check(ctl.every(([t, pt, r]) => t === pt && r === 'f') && new Set(await A.evaluate(() => window.__calcetto.sim.seats.map((s) => s.ctrl))).size === 4, `ognuno controlla un giocatore diverso della sua squadra: ${JSON.stringify(ctl)}`);
await Promise.all(all.map((p, i) => p.screenshot({ path: `${OUT}/duo-${i}.png` })));

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('calcetto-net-e2e: all good');
