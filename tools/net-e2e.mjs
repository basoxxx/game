// Baso Hub online browser test (Playwright): two pages of the same browser context play Tavolo Baso online
// through the "Stesso computer" BroadcastChannel backend: create a room, join it (lobby UI and ?join= link),
// Quattro in fila to the end + rematch + host leaving, chess with a guest reload (reconnect keeps the seat)
// and a resignation, a few moves of Dama, Battaglia navale (hidden fleets, a whole battle), Reversi (rematch, resignation) and Mulino (a mill with its capture), then the Muretto box link (regression: it now runs on
// src/net/transport.js). Asserts both boards match after every move and zero console errors.
//   npx vite build && npx vite preview --port 4683 --strictPort
//   node tools/net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4683/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);

const browser = await pw.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const pages = [];
async function newPage(tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.tag = tag;
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => { if (!sessionStorage.getItem('net-init')) { sessionStorage.setItem('net-init', '1'); if (!localStorage.getItem('net-e2e')) { localStorage.clear(); localStorage.setItem('net-e2e', '1'); localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false })); } } });
  pages.push(p); return p;
}
const A = await newPage('host'), B = await newPage('ospite');
await A.goto(BASE + '?game=tavolo'); await A.waitForSelector('.tv-game');
await B.goto(BASE + '?game=tavolo'); await B.waitForSelector('.tv-game');
const T = (p) => p.evaluate(() => window.__tavolo?.state?.());
const setOpts = (p, g, o) => p.evaluate(([g, o]) => { const k = 'baso_tavolo_v1'; const d = JSON.parse(localStorage.getItem(k) || 'null') || { v: 1 }; d.opts = d.opts || {}; d.opts[g] = { ...(d.opts[g] || {}), ...o }; d.opts.view = '2d'; localStorage.setItem(k, JSON.stringify(d)); }, [g, o]);
async function hostRoom(game, opts) {
  await setOpts(A, game, { mode: 'online', ...opts });
  await A.evaluate((g) => window.__apex.App.go('tavolo', { page: g }), game);
  await A.click('[data-a=tv-net-host]');
  await A.waitForSelector('.nl-code[data-code]');
  return A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
}
async function startBoth(game) {
  await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
  await A.screenshot({ path: `${OUT}/${game}-lobby-host.png` });
  await B.screenshot({ path: `${OUT}/${game}-lobby-guest.png` });
  await A.click('#nl-start');
  for (const p of [A, B]) await p.waitForFunction((g) => window.__tavolo?.state?.()?.online && window.__tavolo.cfg.game === g && window.__tavolo.overlay, game, { timeout: 30000 });
  await A.waitForTimeout(400);
}
async function tap(p, id) { const s = `.tv-cell[data-id="${id}"]`; await p.waitForSelector(s); await p.click(s); }
async function same(key, n, what) {
  try { for (const p of [A, B]) await p.waitForFunction(([k, n]) => { const s = window.__tavolo?.state?.(); return s && (s[k].length ?? s[k]) === n && !s.busy; }, [key, n], { timeout: 15000 }); }
  catch { fail(`${what}: le mosse non arrivano (${JSON.stringify((await T(A))?.[key])} / ${JSON.stringify((await T(B))?.[key])})`); return; }
  const [a, b] = [await T(A), await T(B)];
  if (JSON.stringify(a[key]) !== JSON.stringify(b[key]) || (a.fen && a.fen !== b.fen)) fail(`${what}: tavole diverse ${JSON.stringify(a[key])} / ${JSON.stringify(b[key])}`);
}

// ───────── Quattro in fila: lobby UI on both sides
console.log('▸ Quattro in fila online');
{
  const code = await hostRoom('four', { first: 1 });
  step(`stanza ${code}`);
  await B.click('[data-a=tv-net-join]');
  await B.waitForSelector('#nl-code');
  await B.fill('#nl-code', code); await B.check('#nl-local'); await B.fill('#nl-name', 'Bruno');
  await B.click('[data-a=nl-join]');
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('four');
  let s = [await T(A), await T(B)];
  if (s[0].me !== 1 || s[1].me !== 2) fail(`colori: host ${s[0].me}, ospite ${s[1].me}`);
  // the guest cannot move on the host's turn
  await tap(B, '0'); await B.waitForTimeout(500);
  if ((await T(A)).moves.length) fail('l’ospite ha mosso fuori turno');
  const seq = [[A, 3], [B, 3], [A, 4], [B, 4], [A, 5], [B, 5], [A, 6]];
  for (let i = 0; i < seq.length; i++) { const [p, c] = seq[i]; await tap(p, String(c)); await same('moves', i + 1, `quattro mossa ${i + 1}`); }
  s = [await T(A), await T(B)];
  if (!s[0].over || !s[1].over || s[0].over.winner !== 1 || s[1].over.winner !== 1) fail(`fine partita: ${JSON.stringify(s.map((x) => x.over))}`);
  await A.waitForSelector('.tv-dcard [data-tv=again]'); await B.waitForSelector('.tv-dcard [data-tv=again]');
  const titles = [await A.$eval('.tv-dcard h2', (e) => e.textContent), await B.$eval('.tv-dcard h2', (e) => e.textContent)];
  if (!/vinto/i.test(titles[0]) || !/Ha vinto/i.test(titles[1])) fail(`titoli: ${titles}`);
  await A.screenshot({ path: `${OUT}/four-host-end.png` }); await B.screenshot({ path: `${OUT}/four-guest-end.png` });
  step('vittoria dell’host, titoli giusti');
  // rematch asked by the guest: colours swap, the guest starts
  await B.click('.tv-dcard [data-tv=again]');
  for (const p of [A, B]) await p.waitForFunction(() => { const s = window.__tavolo?.state?.(); return s?.online && s.moves.length === 0 && !s.over && window.__tavolo.overlay; }, null, { timeout: 20000 });
  s = [await T(A), await T(B)];
  if (s[0].me !== 2 || s[1].me !== 1) fail(`rivincita: colori non invertiti (${s[0].me}/${s[1].me})`);
  await B.waitForTimeout(300);
  await tap(B, '2'); await same('moves', 1, 'rivincita mossa 1');
  await tap(A, '2'); await same('moves', 2, 'rivincita mossa 2');
  step('rivincita a colori invertiti');
  // the host leaves: the guest is told
  await A.keyboard.press('Escape'); await A.waitForSelector('.tv-dcard [data-tv=menu]'); await A.click('.tv-dcard [data-tv=menu]');
  await B.waitForFunction(() => /interrotta/i.test(document.querySelector('.tv-dcard h2')?.textContent || ''), null, { timeout: 15000 }).catch(() => fail('l’ospite non viene avvisato dell’uscita dell’host'));
  await B.screenshot({ path: `${OUT}/four-guest-host-left.png` });
  await B.click('.tv-dcard [data-tv=menu]');
  await B.waitForSelector('.tv-menu', { timeout: 10000 });
  step('uscita dell’host gestita');
}

// ───────── Scacchi: guest by ?join= link, reload = reconnect, resignation
console.log('▸ Scacchi online');
{
  const code = await hostRoom('chess', { color: 'w' });
  step(`stanza ${code}`);
  await B.goto(`${BASE}?join=${code}&g=tavolo&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('chess');
  const s0 = [await T(A), await T(B)];
  if (s0[0].me !== 0 || s0[1].me !== 1) fail(`colori scacchi: ${s0[0].me}/${s0[1].me}`);
  const id = (sq) => `${sq.charCodeAt(0) - 97},${+sq[1] - 1}`;
  const mv = [[A, 'e2e4'], [B, 'e7e5'], [A, 'g1f3'], [B, 'b8c6']];
  for (let i = 0; i < mv.length; i++) { const [p, u] = mv[i]; await tap(p, id(u.slice(0, 2))); await tap(p, id(u.slice(2, 4))); await same('moves', i + 1, `scacchi ${u}`); }
  const m = (await T(A)).moves; if (m.join(' ') !== 'e2e4 e7e5 g1f3 b8c6') fail(`scacchi mosse: ${m}`);
  step('quattro mosse uguali sui due lati');
  // an illegal move does nothing
  await tap(A, id('f1')); await tap(A, id('f5')); await A.waitForTimeout(400);
  if ((await T(A)).moves.length !== 4) fail('mossa illegale accettata');
  // the guest reloads the page: same seat, same game
  await B.reload();
  await B.waitForFunction(() => { const s = window.__tavolo?.state?.(); return s?.online && s.moves.length === 4 && window.__tavolo.overlay; }, null, { timeout: 30000 }).catch(() => fail('ricaricando la pagina l’ospite non ritrova la partita'));
  if ((await T(B))?.me !== 1) fail('dopo il ricaricamento l’ospite non ha più il Nero');
  await tap(A, id('f1')); await tap(A, id('c4')); await same('moves', 5, 'dopo il ricaricamento');
  await tap(B, id('g8')); await tap(B, id('f6')); await same('moves', 6, 'mossa dell’ospite ricollegato');
  await A.screenshot({ path: `${OUT}/chess-host.png` }); await B.screenshot({ path: `${OUT}/chess-guest.png` });
  step('ricollegamento con lo stesso posto');
  // the guest resigns
  await B.keyboard.press('Escape'); await B.waitForSelector('.tv-dcard [data-tv=resign]'); await B.click('.tv-dcard [data-tv=resign]');
  for (const p of [A, B]) await p.waitForFunction(() => window.__tavolo?.state?.()?.over?.why === 'abbandono', null, { timeout: 15000 }).catch(() => fail(`${p.tag}: abbandono non visto`));
  const r = [await T(A), await T(B)];
  if (r[0].over?.result !== '1-0' || r[1].over?.result !== '1-0') fail(`abbandono: ${r.map((x) => x?.over?.result)}`);
  await A.waitForSelector('.tv-dcard h2'); const t = await A.$eval('.tv-dcard h2', (e) => e.textContent);
  if (!/abbandona/i.test(t)) fail(`titolo abbandono host: ${t}`);
  await A.screenshot({ path: `${OUT}/chess-host-resign.png` });
  step('abbandono');
  // the guest leaves for good: the host is told
  await B.click('.tv-dcard [data-tv=menu]');
  await A.waitForFunction(() => /interrotta/i.test(document.querySelector('.tv-dcard h2')?.textContent || ''), null, { timeout: 15000 }).catch(() => fail('l’host non viene avvisato dell’uscita dell’ospite'));
  step('uscita dell’ospite gestita');
}

// ───────── Dama: a few moves picked from the legal list of the side to move
console.log('▸ Dama online');
{
  const code = await hostRoom('dama', { color: 'w' });
  await B.goto(`${BASE}?join=${code}&g=tavolo&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('dama');
  const sq = (s) => `${s & 7},${s >> 3}`;
  for (let i = 0; i < 4; i++) {
    const p = i % 2 ? B : A;
    const m = (await T(p)).legal[0];
    if (!m) { fail(`dama: nessuna mossa per ${p.tag}`); break; }
    await tap(p, sq(m.from)); await tap(p, sq(m.to)); await same('keys', i + 1, `dama mossa ${i + 1}`);
  }
  const [a, b] = [await T(A), await T(B)];
  if (JSON.stringify(a.b) !== JSON.stringify(b.b)) fail('dama: damiere diverse');
  step('quattro mosse uguali sui due lati');
  await A.keyboard.press('Escape'); await A.waitForSelector('.tv-dcard [data-tv=menu]'); await A.click('.tv-dcard [data-tv=menu]');
  await B.waitForSelector('.tv-dcard [data-tv=menu]', { timeout: 15000 }).catch(() => fail('dama: l’ospite non viene avvisato'));
}

// ───────── Battaglia navale: hidden fleets on the host, placement + shots sent, no handover screens
console.log('▸ Battaglia navale online');
{
  const code = await hostRoom('navale', { first: 1, noTouch: true, again: false });
  await B.goto(`${BASE}?join=${code}&g=tavolo&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('navale');
  const N = (p) => p.evaluate(() => window.__tavolo?.state?.());
  let s = [await N(A), await N(B)];
  if (s[0].phase !== 'place' || s[1].phase !== 'place') fail(`navale: fasi ${s.map((x) => x.phase)}`);
  if (s[0].me !== 0 || s[1].me !== 1) fail(`navale: chi spara per primo ${s[0].me}/${s[1].me}`);
  await A.click('.tv-tool[data-tv=ready]');
  await A.waitForFunction(() => window.__tavolo.state().placed, null, { timeout: 5000 }).catch(() => fail('navale: flotta dell’host non schierata'));
  if ((await N(A)).phase !== 'place') fail('navale: battaglia iniziata con una sola flotta');
  await B.click('.tv-tool[data-tv=ready]');
  for (const p of [A, B]) await p.waitForFunction(() => window.__tavolo.state().phase === 'battle', null, { timeout: 15000 }).catch(() => fail(`navale: ${p.tag} non entra in battaglia`));
  if (await A.evaluate(() => !!document.querySelector('.tv-shell.hide-all, .hide-all'))) fail('navale: schermo nascosto online');
  // the guest holds its own fleet and nothing of the host's
  const g = await B.evaluate(() => { const v = window.__tavolo.net.T.state; return { keys: Object.keys(v), enemy: v.enemy.ships.length, fleets: 'fleets' in v || 'seas' in v, mine: v.mine.ships.length }; });
  if (g.fleets || g.enemy !== 0 || g.mine !== 5) fail(`navale: lo stato dell’ospite contiene troppo ${JSON.stringify(g)}`);
  // targets for the host: the guest's ships (known to the host state only)
  const cells = await A.evaluate(() => window.__tavolo.net.T.state.fleets[1].flatMap((s) => Array.from({ length: s.len }, (_, k) => (s.dir ? [s.x, s.y + k] : [s.x + k, s.y]))));
  // the guest cannot fire on the host's turn
  await tap(B, '1:0,0'); await B.waitForTimeout(400);
  if ((await N(A)).shots[1]) fail('navale: l’ospite ha sparato fuori turno');
  const waitN = async (n, what) => { for (const p of [A, B]) await p.waitForFunction((n) => { const s = window.__tavolo.state(); return s.n >= n && !s.busy; }, n, { timeout: 15000 }).catch(() => fail(`navale ${what}: colpo non arrivato a ${p.tag}`)); };
  let n = (await N(A)).n, gi = 0;
  for (let i = 0; i < cells.length; i++) {
    const [x, y] = cells[i];
    await tap(A, `1:${x},${y}`); await waitN(++n, `host ${i + 1}`);
    if (i === cells.length - 1) break;
    // the guest fires at the far corner rows, sequentially (it cannot win in 16 shots)
    let gx, gy; do { gx = gi % 10; gy = 9 - Math.floor(gi / 10); gi++; } while (false);
    await tap(B, `1:${gx},${gy}`); await waitN(++n, `ospite ${i + 1}`);
    if (i === 3) { const [a, b] = [await N(A), await N(B)]; if (JSON.stringify(a.enemyShots) !== JSON.stringify(await B.evaluate(() => window.__tavolo.players[0].sea.shots))) fail('navale: i colpi sul mare dell’ospite non coincidono'); void b; }
  }
  s = [await N(A), await N(B)];
  if (!s[0].over || !s[1].over) fail(`navale: fine partita ${s.map((x) => x.over)}`);
  await A.waitForSelector('.tv-dcard h2'); await B.waitForSelector('.tv-dcard h2');
  const titles = [await A.$eval('.tv-dcard h2', (e) => e.textContent), await B.$eval('.tv-dcard h2', (e) => e.textContent)];
  if (!/Vittoria/i.test(titles[0]) || !/Ha vinto/i.test(titles[1])) fail(`navale titoli: ${titles}`);
  if ((await B.evaluate(() => window.__tavolo.net.T.state.enemy.ships.length)) !== 5) fail('navale: a fine partita l’ospite non vede la flotta dell’host');
  await A.screenshot({ path: `${OUT}/navale-host-end.png` }); await B.screenshot({ path: `${OUT}/navale-guest-end.png` });
  step(`flotta dell’ospite affondata in ${cells.length} colpi, mari uguali sui due lati`);
  await A.click('.tv-dcard [data-tv=menu]');
  await B.waitForFunction(() => /interrotta/i.test(document.querySelector('.tv-dcard h2')?.textContent || ''), null, { timeout: 15000 }).catch(() => fail('navale: l’ospite non viene avvisato'));
}

// ───────── Reversi: legal squares picked from the side to move, boards equal after every move, rematch, resignation
console.log('▸ Reversi online');
{
  const code = await hostRoom('reversi', { first: 1, dots: true });
  await B.goto(`${BASE}?join=${code}&g=tavolo&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('reversi');
  let s = [await T(A), await T(B)];
  if (s[0].me !== 1 || s[1].me !== 2) fail(`reversi: colori ${s[0].me}/${s[1].me}`);
  const id = (sq) => `${sq & 7},${sq >> 3}`;
  // the guest cannot move on the host's turn, an illegal square does nothing
  await tap(B, id(s[1].legal[0])); await B.waitForTimeout(400);
  if ((await T(A)).moves.length) fail('reversi: l’ospite ha mosso fuori turno');
  await tap(A, '0,0'); await A.waitForTimeout(300);
  if ((await T(A)).moves.length) fail('reversi: mossa illegale accettata');
  for (let i = 0; i < 6; i++) {
    const p = i % 2 ? B : A, st = await T(p);
    if (!st.legal.length) break;
    await tap(p, id(st.legal[i % st.legal.length])); await same('moves', i + 1, `reversi mossa ${i + 1}`);
  }
  const [a, b] = [await T(A), await T(B)];
  if (JSON.stringify(a.b) !== JSON.stringify(b.b)) fail('reversi: scacchiere diverse');
  if (a.count[0] + a.count[1] !== 4 + a.moves.length) fail(`reversi: dischi ${a.count} dopo ${a.moves.length} mosse`);
  await A.screenshot({ path: `${OUT}/reversi-host.png` }); await B.screenshot({ path: `${OUT}/reversi-guest.png` });
  step('sei mosse uguali sui due lati (dischi ribaltati)');
  // the guest resigns: both sides see it, the host wins
  await B.keyboard.press('Escape'); await B.waitForSelector('.tv-dcard [data-tv=resign]'); await B.click('.tv-dcard [data-tv=resign]');
  for (const p of [A, B]) await p.waitForFunction(() => window.__tavolo?.state?.()?.over?.why === 'abbandono', null, { timeout: 15000 }).catch(() => fail(`reversi ${p.tag}: abbandono non visto`));
  await A.waitForSelector('.tv-dcard h2'); const rt = await A.$eval('.tv-dcard h2', (e) => e.textContent);
  if (!/abbandona/i.test(rt)) fail(`reversi: titolo abbandono ${rt}`);
  await A.screenshot({ path: `${OUT}/reversi-host-end.png` });
  // rematch asked by the host: colours swap
  await A.click('.tv-dcard [data-tv=again]');
  for (const p of [A, B]) await p.waitForFunction(() => { const s = window.__tavolo?.state?.(); return s?.online && s.moves.length === 0 && !s.over && window.__tavolo.overlay; }, null, { timeout: 20000 }).catch(() => fail(`reversi ${p.tag}: rivincita non partita`));
  s = [await T(A), await T(B)];
  if (s[0].me !== 2 || s[1].me !== 1) fail(`reversi rivincita: colori ${s[0].me}/${s[1].me}`);
  await B.waitForTimeout(300);
  await tap(B, id(s[1].legal[0])); await same('moves', 1, 'reversi rivincita mossa 1');
  step('rivincita a colori invertiti');
  await A.keyboard.press('Escape'); await A.waitForSelector('.tv-dcard [data-tv=menu]'); await A.click('.tv-dcard [data-tv=menu]');
  await B.waitForFunction(() => /interrotta/i.test(document.querySelector('.tv-dcard h2')?.textContent || ''), null, { timeout: 15000 }).catch(() => fail('reversi: l’ospite non viene avvisato'));
}

// ───────── Mulino: placement with a mill (the removal is part of the move) and a resignation
console.log('▸ Mulino online');
{
  const code = await hostRoom('mulino', { first: 1 });
  await B.goto(`${BASE}?join=${code}&g=tavolo&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('mulino');
  const seq = [[A, 'p0'], [B, 'p8'], [A, 'p1'], [B, 'p9']];
  for (let i = 0; i < seq.length; i++) { const [p, k] = seq[i]; await tap(p, k.slice(1)); await same('moves', i + 1, `mulino mossa ${i + 1}`); }
  // host closes the mill on 2, then picks the man to take
  await tap(A, '2'); await A.waitForFunction(() => { const s = window.__tavolo.state(); return s.pending && !s.busy; }, null, { timeout: 8000 }).catch(() => fail('mulino: nessuna richiesta di presa'));
  await A.screenshot({ path: `${OUT}/mulino-host-take.png` });
  await tap(A, '9'); await same('moves', 5, 'mulino presa');
  const [a, b] = [await T(A), await T(B)];
  if (a.moves[4] !== 'p2x9' || JSON.stringify(a.pts) !== JSON.stringify(b.pts) || a.pts[9] !== 0) fail(`mulino: ${a.moves[4]} / ${a.pts[9]}`);
  // the guest cannot touch the host's man, the other turn rules hold
  await tap(B, '3'); await same('moves', 6, 'mulino mossa dell’ospite');
  await A.screenshot({ path: `${OUT}/mulino-host.png` }); await B.screenshot({ path: `${OUT}/mulino-guest.png` });
  step('mulino con presa uguale sui due lati');
  await A.keyboard.press('Escape'); await A.waitForSelector('.tv-dcard [data-tv=resign]'); await A.click('.tv-dcard [data-tv=resign]');
  for (const p of [A, B]) await p.waitForFunction(() => window.__tavolo?.state?.()?.over?.why === 'abbandono', null, { timeout: 15000 }).catch(() => fail(`mulino ${p.tag}: abbandono non visto`));
  await A.click('.tv-dcard [data-tv=menu]');
  await B.waitForFunction(() => /interrotta/i.test(document.querySelector('.tv-dcard h2')?.textContent || ''), null, { timeout: 15000 }).catch(() => fail('mulino: l’ospite non viene avvisato'));
}

// ───────── regression: the Muretto box (pit wall) link now runs on src/net/transport.js
console.log('▸ Muretto box (regressione del link)');
{
  const C = await newPage('muretto');
  await C.goto(BASE + '?pitwall=local');
  // the open game windows answer the pit wall over BroadcastChannel (src/main.js starts the host on hello)
  await C.waitForFunction(() => /Collegato/.test(document.getElementById('pw-conn')?.textContent || ''), null, { timeout: 20000 })
    .then(() => step('muretto box collegato sulla stessa macchina'), () => fail('il muretto box non si collega'));
  await C.screenshot({ path: `${OUT}/pitwall-local.png` });
}

for (const p of pages) if (await p.evaluate(() => !!document.querySelector('.modal-wrap .crash'))) fail(`${p.tag}: finestra di errore`);
await browser.close();
console.log(issues.length ? `\n✗ ${issues.length} problemi` : '\n✓ e2e online ok');
process.exit(issues.length ? 1 : 0);
