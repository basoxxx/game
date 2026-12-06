// Tavolo Baso · Backgammon browser test (Playwright): plays WHOLE games through the UI (taps on the board cells):
// 1) desktop vs the computer (Principiante, cube on) to the end, 2) hot-seat two players (phone portrait) a few
// turns, 3) online over the "Stesso computer" backend: host and guest play a full game to the result dialog.
// Screenshots in the out dir. Needs a running preview:
//   npx vite build && npx vite preview --port 4699 --strictPort
//   node tools/tavolo-backgammon-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4699/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'tavolo-backgammon-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);
const browser = await pw.chromium.launch();
const T = (p) => p.evaluate(() => window.__tavolo?.state?.());
const abs = (p, r) => (p === 1 ? r : 25 - r);
function cells(s, tok) { const m = /^(b|\d+)>(o|\d+)\//.exec(tok), p = s.turn; return [m[1] === 'b' ? `bar${p}` : String(abs(p, +m[1])), m[2] === 'o' ? `off${p}` : String(abs(p, +m[2]))]; }
async function tap(p, id) { const sel = `.tv-cell[data-id="${id}"]`; await p.waitForSelector(sel); await p.click(sel, { force: true }); }
// one action for the player on turn on `page` (returns false when it is not its turn / nothing to do)
async function act(page, pickOffer = 't') {
  const s = await T(page); if (!s || s.over || s.busy) return false;
  const mine = s.online ? s.myTurn : true; if (!mine) return false;
  if (s.phase === 'offer') { const b = await page.$(`.tv-dcard [data-tv=${pickOffer === 't' ? 'take' : 'drop'}]`); if (!b) return false; await b.click(); return true; }
  if (s.phase === 'pre') { await tap(page, 'dice'); return true; }
  if (s.phase === 'move') {
    const [a, b] = cells(s, s.legal[0]); await tap(page, a);
    // the lone legal step may have played itself meanwhile
    const t = await T(page); if (t.moves.length !== s.moves.length) return true;
    await tap(page, b); return true;
  }
  return false;
}
async function waitIdle(page, ms = 15000) { await page.waitForFunction(() => { const s = window.__tavolo?.state?.(); return s && !s.busy; }, null, { timeout: ms }).catch(() => fail('timeout busy')); }
async function newCtx(vp, extra = {}) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: 1, ...extra });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('bg-init')) { sessionStorage.setItem('bg-init', '1'); if (!localStorage.getItem('bg-e2e')) { localStorage.setItem('bg-e2e', '1'); localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false, reduceMotion: true })); } } });
  return ctx;
}
async function newPage(ctx, tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.tag = tag;
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  return p;
}
const setOpts = (p, o) => p.evaluate((o) => { const k = 'baso_tavolo_v1'; const d = JSON.parse(localStorage.getItem(k) || 'null') || { v: 1 }; d.opts = d.opts || {}; d.opts.backgammon = { ...(d.opts.backgammon || {}), ...o }; localStorage.setItem(k, JSON.stringify(d)); }, o);

// ───────── 1. desktop vs computer, to the end
console.log('▸ Backgammon contro il computer (desktop)');
{
  const ctx = await newCtx([1440, 900]), page = await newPage(ctx, 'cpu');
  await page.goto(BASE + '?game=tavolo'); await page.waitForSelector('.tv-game');
  await page.screenshot({ path: `${OUT}/home.png` });
  await setOpts(page, { mode: 'cpu', level: 0, cube: true });
  await page.evaluate(() => window.__apex.App.go('tavolo', { page: 'backgammon' }));
  await page.waitForSelector('[data-a=tv-start]'); await page.screenshot({ path: `${OUT}/setup.png` });
  await page.click('[data-a=tv-start]');
  await page.waitForFunction(() => window.__tavolo?.view && window.__tavolo?.overlay && window.__tavolo.state?.(), null, { timeout: 30000 });
  await page.waitForTimeout(800); await page.screenshot({ path: `${OUT}/cpu-start.png` });
  const t0 = Date.now(); let n = 0, shot = false, sawDouble = false;
  while (Date.now() - t0 < 420000) {
    const s = await T(page); if (!s) break;
    if (s.over) break;
    if (s.moves.length > 40 && !shot) { shot = true; await page.screenshot({ path: `${OUT}/cpu-mid.png` }); }
    if (s.phase === 'offer') sawDouble = true;
    if (s.busy || !s.myTurn) { await page.waitForTimeout(150); continue; }
    if (!(await act(page, n % 2 ? 'p' : 't'))) await page.waitForTimeout(150); else { n++; await waitIdle(page); }
  }
  const s = await T(page);
  if (!s?.over) fail(`cpu: la partita non è finita (${s?.moves.length} token)`); else step(`finita in ${s.moves.length} token, ${s.over.kind}, ${s.over.pts} punti, cubo ${s.cube}${sawDouble ? ' (raddoppio visto)' : ''}`);
  await page.waitForSelector('.tv-dcard h2', { timeout: 10000 }).catch(() => fail('cpu: nessun risultato'));
  await page.screenshot({ path: `${OUT}/cpu-end.png` });
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('baso_tavolo_v1')).stats.backgammon);
  if (st.played !== 1) fail(`statistiche: ${JSON.stringify(st)}`);
  await ctx.close();
}

// ───────── 2. hot-seat on a phone (portrait)
console.log('▸ Backgammon a due (telefono verticale)');
{
  const ctx = await newCtx([390, 844], { hasTouch: true, isMobile: true }), page = await newPage(ctx, '2p');
  await page.goto(BASE + '?game=tavolo'); await page.waitForSelector('.tv-game');
  await setOpts(page, { mode: '2p', cube: true });
  await page.evaluate(() => window.__apex.App.go('tavolo', { page: 'backgammon' }));
  await page.waitForSelector('[data-a=tv-start]'); await page.click('[data-a=tv-start]');
  await page.waitForFunction(() => window.__tavolo?.view && window.__tavolo?.overlay && window.__tavolo.state?.(), null, { timeout: 30000 });
  await page.waitForTimeout(800); await page.screenshot({ path: `${OUT}/2p-phone-start.png` });
  const first = (await T(page)).turn; let done = 0;
  for (let i = 0; i < 40 && done < 14; i++) { if (await act(page)) { done++; await waitIdle(page); } else await page.waitForTimeout(200); }
  const s = await T(page);
  if (s.moves.length < 10) fail(`2p: poche mosse (${s.moves.length})`);
  if (!s.moves.some((t, i) => i && t === 'r')) fail('2p: nessun tiro');
  step(`${s.moves.length} token, il turno è passato (${first} -> ${s.turn})`);
  await page.screenshot({ path: `${OUT}/2p-phone-mid.png` });
  // undo of the last step of the turn when there is one
  const before = (await T(page)).moves.length; await page.keyboard.press('u').catch(() => {}); await page.waitForTimeout(200);
  void before;
  await ctx.close();
}

// ───────── 3. online, host + guest, a whole game
console.log('▸ Backgammon online');
{
  const ctx = await newCtx([1280, 800]); const A = await newPage(ctx, 'host'), B = await newPage(ctx, 'ospite');
  await A.goto(BASE + '?game=tavolo'); await A.waitForSelector('.tv-game'); await B.goto(BASE + '?game=tavolo'); await B.waitForSelector('.tv-game');
  await setOpts(A, { mode: 'online', cube: true });
  await A.evaluate(() => window.__apex.App.go('tavolo', { page: 'backgammon' }));
  await A.click('[data-a=tv-net-host]'); await A.waitForSelector('.nl-code[data-code]');
  const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
  await B.click('[data-a=tv-net-join]'); await B.waitForSelector('#nl-code');
  await B.fill('#nl-code', code); await B.check('#nl-local'); await B.fill('#nl-name', 'Bruno'); await B.click('[data-a=nl-join]');
  await B.waitForSelector('.nl-seat.me', { timeout: 20000 });
  await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 }); await A.click('#nl-start');
  for (const p of [A, B]) await p.waitForFunction(() => { const s = window.__tavolo?.state?.(); return s?.online && s.moves.length >= 1 && window.__tavolo.overlay; }, null, { timeout: 30000 });
  await A.waitForTimeout(500);
  const [a0, b0] = [await T(A), await T(B)];
  if (a0.moves[0] !== b0.moves[0]) fail('seme diverso tra host e ospite'); if (a0.me === b0.me) fail('stesso colore');
  await A.screenshot({ path: `${OUT}/net-host.png` }); await B.screenshot({ path: `${OUT}/net-guest.png` });
  const t0 = Date.now(); let n = 0;
  while (Date.now() - t0 < 420000) {
    const [a, b] = [await T(A), await T(B)];
    if (a?.over && b?.over) break;
    let did = false;
    for (const p of [A, B]) { if (await act(p, n % 3 ? 't' : 'p')) { did = true; n++; await waitIdle(p); break; } }
    if (!did) await A.waitForTimeout(200);
  }
  await A.waitForTimeout(800);
  const [a, b] = [await T(A), await T(B)];
  if (!a?.over || !b?.over) fail(`online: partita non finita (${a?.moves.length}/${b?.moves.length})`);
  else {
    if (JSON.stringify(a.moves) !== JSON.stringify(b.moves)) fail('online: liste di mosse diverse'); if (a.over.winner !== b.over.winner) fail('online: vincitori diversi');
    step(`finita in ${a.moves.length} token, vince ${a.over.winner}, ${a.over.kind}`);
    await A.waitForSelector('.tv-dcard h2'); await B.waitForSelector('.tv-dcard h2');
    const titles = [await A.$eval('.tv-dcard h2', (e) => e.textContent), await B.$eval('.tv-dcard h2', (e) => e.textContent)];
    if (!(/vinto/i.test(titles[0]) && /Hai vinto/i.test(titles[0])) !== !(a.me === a.over.winner)) fail(`titoli: ${titles}`);
    await A.screenshot({ path: `${OUT}/net-host-end.png` });
  }
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log(`PROBLEMI (${issues.length}):\n - ${issues.join('\n - ')}`); process.exit(1); }
console.log('tavolo-backgammon e2e: tutto ok');
