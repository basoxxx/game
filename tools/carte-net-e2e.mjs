// Carte Baso online browser test (Playwright): two pages of the same browser context play over the
// "Stesso computer" BroadcastChannel backend. Briscola 1v1 (host room from the Carte setup, guest by the
// ?join=CODE&g=carte link) to the end of the match + a rematch asked by the guest + the host leaving;
// Scopa for three (host, guest and a CPU seat) for a whole round + the next deal + the guest leaving (the
// CPU takes the seat). Moves are made through the table UI (clicks on the playable cards). Checks: totals
// equal on both sides, every screen sent to the guest is free of the ids of cards hidden from its seat
// (opponents' hands, deck order), zero console errors.
//   npx vite build && npx vite preview --port 4686 --strictPort
//   node tools/carte-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4686/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'carte-net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::/i;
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
  await p.addInitScript(() => {
    window.__carteFast = true;
    // the two pages share one localStorage: count what THIS page adds to its match statistics
    const set = Storage.prototype.setItem, played = (x) => { try { return JSON.parse(x)?.stats?.briscola?.played || 0; } catch { return 0; } };
    window.__played = 0;
    Storage.prototype.setItem = function (k, v) { if (this === localStorage && k === 'baso_carte_v1') window.__played += Math.max(0, played(v) - played(this.getItem(k))); return set.call(this, k, v); };
    if (!sessionStorage.getItem('cn-init')) { sessionStorage.setItem('cn-init', '1'); if (!localStorage.getItem('cn-e2e')) { localStorage.clear(); localStorage.setItem('cn-e2e', '1'); localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false })); } }
  });
  pages.push(p); return p;
}
const A = await newPage('host'), B = await newPage('ospite');
await A.goto(BASE + '?game=carte'); await A.waitForSelector('.cb-games');
await B.goto(BASE + '?game=carte'); await B.waitForSelector('.cb-games');

const setLobby = (p, g, o) => p.evaluate(([g, o]) => { const k = 'baso_carte_v1'; const d = JSON.parse(localStorage.getItem(k) || '{}'); d.lobby = { ...(d.lobby || {}), [g]: o }; localStorage.setItem(k, JSON.stringify(d)); }, [g, o]);
// host side: every screen leaving for a guest must not name a card hidden from that guest's seat
const watchLeaks = (p) => p.evaluate(() => {
  const N = window.__carte?.net, g = window.__carte?.game; if (!N || N.leakHook) return;
  N.leakHook = true; window.__leaks = window.__leaks || []; window.__sent = 0;
  const ids = (v, up) => { const o = new Set(); for (const pl of v.piles || []) for (const c of pl.cards || []) { const it = typeof c === 'string' ? { id: c } : c; if (!!(it.up ?? pl.up ?? true) === up) o.add(it.id); } return o; };
  const room = N.room, send0 = room.sendTo.bind(room);
  room.sendTo = (seat, k, d) => {
    if (k === 'state' && N.T.state?.M) {
      window.__sent++;
      const S = N.T.state, M = S.M, sc = d.state, cx = { seats: M.cfg.seats, n: M.cfg.n, partnerOf: () => -1 };
      const views = [g.view(M.state, sc.me, cx), ...(sc.anim.steps.length ? (S.last?.steps || []).map((x) => g.view(x, sc.me, cx)) : [])];
      const vis = new Set(views.flatMap((v) => [...ids(v, true)]));
      const txt = JSON.stringify([sc.view, sc.anim.steps.map((x) => x.view), sc.legal.map((m) => [m.card, m.show])]);
      for (const c of ids(views[0], false)) if (!vis.has(c) && txt.includes(`"${c}"`)) { window.__leaks.push(c); break; }
    }
    return send0(seat, k, d);
  };
});
// guest side: the opponents' hands of the host's real state never appear in what the guest holds
async function guestHandCheck(what) {
  const hands = await A.evaluate(() => { const M = window.__carte?.M; return M?.state?.hands ? { hands: M.state.hands, deck: M.state.deck || M.state.stock || [] } : null; });
  const sc = await B.evaluate(() => { const s = window.__carte?.screen; return s ? { me: s.me, txt: JSON.stringify([s.view, s.legal]) } : null; });
  if (!hands || !sc) return;
  const secret = [...hands.hands.flatMap((h, p) => (p === sc.me ? [] : h)), ...hands.deck.slice(what === 'briscola' ? 1 : 0)];
  const seen = secret.filter((c) => sc.txt.includes(`"${c}"`));
  // a card can be legitimately visible in the guest's latest screen only if it was just played (state moved on)
  if (seen.length > 1) fail(`${what}: l’ospite vede carte nascoste ${seen.slice(0, 4)}`);
}
async function hostRoom(game, lobby) {
  await setLobby(A, game, lobby);
  await A.evaluate((g) => window.__apex.App.go('carte', { game: g }), game);
  await A.waitForSelector('[data-a=cb-net-host]');
  await A.screenshot({ path: `${OUT}/${game}-setup.png` });
  await A.click('[data-a=cb-net-host]');
  await A.waitForSelector('.nl-code[data-code]');
  return A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
}
async function startBoth(game) {
  await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
  await A.screenshot({ path: `${OUT}/${game}-lobby-host.png` }); await B.screenshot({ path: `${OUT}/${game}-lobby-guest.png` });
  await A.click('#nl-start');
  await A.waitForFunction(() => window.__carte?.net && window.__carte.M && document.querySelector('.ct-card'), null, { timeout: 20000 });
  await B.waitForFunction(() => window.__carte?.net && window.__carte.screen && document.querySelector('.ct-card'), null, { timeout: 20000 });
  await watchLeaks(A);
}
// one UI action on a page if it has something to do: returns what it did
async function act(p) {
  return p.evaluate(() => {
    const ov = document.querySelector('#cb-over');
    if (ov.querySelector('.cb-result.final')) return 'final';
    if (ov.querySelector('.cb-result')) return 'result';
    const ch = ov.querySelector('[data-a=cb-pick][data-i="0"]'); if (ch) { ch.click(); return 'pick'; }
    if (window.__carte?.V?.busy || document.querySelector('.ct-card.fly')) return 'busy';
    const c = document.querySelector('.ct-card.ok');
    if (c) { c.click(); return 'card'; }
    const btn = document.querySelector('.ct-acts [data-mi]'); if (btn) { btn.click(); return 'button'; }
    return 'idle';
  });
}
async function playUntil(cond, what, max = 1500) {
  for (let i = 0; i < max; i++) {
    if (await cond()) return true;
    const a = await act(A), b = await act(B);
    if (b === 'card' && i % 5 === 0) await guestHandCheck(what);
    if (a === 'idle' && b === 'idle' || a === 'busy' || b === 'busy' || a === 'wait' || b === 'wait') await A.waitForTimeout(25);
  }
  fail(`${what}: la partita non arriva in fondo`);
  return false;
}
const totals = async () => [await A.evaluate(() => window.__carte.M.totals), await B.evaluate(() => window.__carte.screen?.totals)];

// ───────── Briscola a due: setup → stanza → link ?join= → partita intera → rivincita → l’host esce
console.log('▸ Briscola online (1 contro 1)');
{
  const code = await hostRoom('briscola', { variant: 'due', n: 2, level: 'facile', target: 1 });
  step(`stanza ${code}`);
  await B.goto(`${BASE}?join=${code}&g=carte&local=1`);
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('briscola');
  const me = await B.evaluate(() => window.__carte.screen.me);
  if (me !== 1) fail(`l’ospite non è il giocatore 2 (${me})`);
  const hand = await B.evaluate(() => window.__carte.screen.view.piles.find((p) => p.id === 'hand0').cards.map((c) => c.id || c));
  if (hand.some((c) => !String(c).startsWith('?'))) fail(`l’ospite vede la mano dell’host: ${hand}`);
  await A.screenshot({ path: `${OUT}/briscola-host.png` }); await B.screenshot({ path: `${OUT}/briscola-guest.png` });
  // the guest cannot play on the host's turn
  const turn = await A.evaluate(() => window.__carte.M.state.turn);
  if (turn === 0 && await B.evaluate(() => document.querySelectorAll('.ct-card.ok').length)) fail('l’ospite può giocare nel turno dell’host');
  await playUntil(async () => (await A.$('.cb-result.final')) && (await B.$('.cb-result.final')), 'briscola');
  const [ta, tb] = await totals();
  if (JSON.stringify(ta) !== JSON.stringify(tb)) fail(`totali diversi: host ${ta} / ospite ${tb}`);
  else step(`fine partita, totali ${ta.join('–')} uguali sui due lati`);
  const t = [await A.$eval('.cb-result h2', (e) => e.textContent), await B.$eval('.cb-result h2', (e) => e.textContent)];
  if (ta[0] !== ta[1] && !(/Hai vinto/.test(t[0]) !== /Hai vinto/.test(t[1]))) fail(`titoli: ${t}`);
  await A.screenshot({ path: `${OUT}/briscola-host-end.png` }); await B.screenshot({ path: `${OUT}/briscola-guest-end.png` });
  const lk = await A.evaluate(() => [window.__leaks, window.__sent]);
  if (lk[0].length) fail(`briscola: carte nascoste inviate all’ospite: ${lk[0]}`); else step(`${lk[1]} schermate inviate, nessuna carta nascosta`);
  const stats = await Promise.all([A, B].map((p) => p.evaluate(() => window.__played)));
  if (stats[0] !== 1 || stats[1] !== 1) fail(`statistiche host / ospite: ${stats}`);
  // rematch asked by the guest
  const mid = await B.evaluate(() => window.__carte.screen.mid);
  await B.click('.cb-result [data-a=cb-again]');
  await B.waitForFunction((m) => window.__carte?.screen && window.__carte.screen.mid !== m && !document.querySelector('.cb-result'), mid, { timeout: 15000 }).catch(() => fail('rivincita: nuova partita non ricevuta'));
  await A.waitForFunction(() => window.__carte?.M?.moves === 0 || window.__carte?.M?.moves > 0, null, { timeout: 5000 });
  await watchLeaks(A);
  await playUntil(async () => (await A.evaluate(() => window.__carte.M.moves)) >= 4, 'briscola rivincita', 300);
  step('rivincita chiesta dall’ospite');
  // the host leaves: the guest is told
  await A.click('[data-a=cb-pause]'); await A.waitForSelector('.cb-pause [data-a=cb-net-quit]'); await A.click('.cb-pause [data-a=cb-net-quit]');
  await B.waitForFunction(() => /interrotta/i.test(document.querySelector('#cb-over h2')?.textContent || ''), null, { timeout: 15000 }).catch(() => fail('l’ospite non viene avvisato dell’uscita dell’host'));
  await B.screenshot({ path: `${OUT}/briscola-guest-host-left.png` });
  await B.click('#cb-over [data-a=cb-net-quit]');
  await B.waitForSelector('.cb-menu', { timeout: 10000 });
  step('uscita dell’host gestita');
}

// ───────── Scopa in tre: host + ospite + CPU, una smazzata intera, la successiva, l’ospite esce
console.log('▸ Scopa online (2 persone + CPU)');
{
  const code = await hostRoom('scopa', { variant: 'classica', n: 3, level: 'facile', target: 11 });
  step(`stanza ${code}`);
  await B.evaluate(() => window.__apex.App.go('carte', { page: 'giochi' }));
  await B.click('[data-a=cb-net-join]');
  await B.waitForSelector('#nl-code');
  await B.fill('#nl-code', code); await B.check('#nl-local'); await B.fill('#nl-name', 'Bruno');
  await B.click('[data-a=nl-join]');
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await startBoth('scopa');
  const kinds = await B.evaluate(() => window.__carte.screen.kinds);
  if (JSON.stringify(kinds) !== '["human","me","cpu"]') fail(`posti: ${kinds}`);
  await playUntil(async () => (await A.$('.cb-result')) && (await B.$('.cb-result')), 'scopa');
  const [ta, tb] = await totals();
  if (JSON.stringify(ta) !== JSON.stringify(tb)) fail(`scopa: totali diversi ${ta} / ${tb}`); else step(`smazzata finita, totali ${ta.join('–')} uguali`);
  await A.screenshot({ path: `${OUT}/scopa-host-round.png` }); await B.screenshot({ path: `${OUT}/scopa-guest-round.png` });
  // next deal only when both are ready
  if (!(await B.$('.cb-result.final'))) {
    await B.click('.cb-result [data-a=cb-next]');
    await B.waitForTimeout(300);
    if ((await B.evaluate(() => window.__carte.screen.round)) !== 0) fail('si riparte senza l’host');
    const wait = await B.$eval('#cb-wait', (e) => e.textContent).catch(() => '');
    if (!/attesa/i.test(wait)) fail(`riga di attesa: «${wait}»`);
    await A.click('.cb-result [data-a=cb-next]');
    await B.waitForFunction(() => window.__carte.screen?.round === 1 && !document.querySelector('.cb-result'), null, { timeout: 10000 }).catch(() => fail('seconda smazzata non partita'));
    step('seconda smazzata dopo «pronto» di tutti e due');
  }
  const lk = await A.evaluate(() => [window.__leaks, window.__sent]);
  if (lk[0].length) fail(`scopa: carte nascoste inviate all’ospite: ${lk[0]}`); else step(`${lk[1]} schermate inviate, nessuna carta nascosta`);
  // the guest leaves: the CPU sits in and the game goes on
  await B.click('[data-a=cb-pause]'); await B.waitForSelector('.cb-pause [data-a=cb-net-quit]'); await B.click('.cb-pause [data-a=cb-net-quit]');
  await A.waitForFunction(() => window.__carte.M.cfg.seats[1].kind === 'cpu', null, { timeout: 15000 }).catch(() => fail('la CPU non prende il posto dell’ospite'));
  const m0 = await A.evaluate(() => window.__carte.M.moves);
  for (let i = 0; i < 200 && (await A.evaluate(() => window.__carte.M.moves)) < m0 + 4; i++) { await act(A); await A.waitForTimeout(25); }
  if ((await A.evaluate(() => window.__carte.M.moves)) < m0 + 4) fail('dopo l’uscita dell’ospite la partita non va avanti');
  else step('l’ospite esce: la CPU prende il suo posto');
  await A.screenshot({ path: `${OUT}/scopa-host-after-leave.png` });
}

for (const p of pages) if (await p.evaluate(() => !!document.querySelector('.modal-wrap .crash'))) fail(`${p.tag}: finestra di errore`);
await browser.close();
console.log(issues.length ? `\n✗ ${issues.length} problemi` : '\n✓ e2e Carte online ok');
process.exit(issues.length ? 1 : 0);
