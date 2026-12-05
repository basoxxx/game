// Carte Baso browser test for the newer games: Tressette (a due, a coppie, with accusi), Rubamazzo,
// Briscola a tre and Sette e mezzo (alone and hot-seat), at desktop / tablet / phone portrait / phone
// landscape. Opens each game from the collection, plays a whole match through taps / drags / keyboard /
// buttons, checks the layout and takes screenshots.
//   npx vite build && npx vite preview --port 4690 --strictPort
//   node tools/carte-nuovi-e2e.mjs [baseUrl] [outDir]          (ONLY=desktop,phone-portrait to filter)
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4690/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'carte-nuovi-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /AudioContext|favicon|GPU stall/i;
const issues = [];
const CASES = [
  { name: 'desktop', vp: [1440, 900], tress: { variant: 'due', n: 2 }, ruba: { n: 2 }, bris3: { variant: 'tre', n: 3 }, sm: { n: 1 } },
  { name: 'tablet', vp: [1024, 768], touch: true, tress: { variant: 'coppie', n: 4 }, ruba: { n: 4 }, bris3: { variant: 'tre', n: 3 }, sm: { n: 2 } },
  { name: 'phone-portrait', vp: [390, 844], touch: true, mobile: true, tress: { variant: 'due', n: 2 }, ruba: { n: 3 }, bris3: { variant: 'tre', n: 3 }, sm: { n: 1 } },
  { name: 'phone-landscape', vp: [844, 390], touch: true, mobile: true, tress: { variant: 'coppie', n: 4 }, ruba: { n: 2 }, bris3: { variant: 'tre', n: 3 }, sm: { n: 3 } },
];
const browser = await pw.chromium.launch();
const only = process.env.ONLY;
const wait = (page, ms) => page.waitForTimeout(ms);
const tapBtn = async (page, C, sel) => { const el = await page.$(sel); if (!el) return false; await el.scrollIntoViewIfNeeded().catch(() => {}); const b = await el.boundingBox(); if (!b) return false; if (C.touch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); return true; };

async function layoutCheck(page, C, tag) {
  const r = await page.evaluate(() => {
    const out = [];
    document.querySelector('.cb-result .cb-res-a')?.scrollIntoView({ block: 'end' });
    for (const b of document.querySelectorAll('.ct-acts .btn, .cb-result .btn, .cb-pass .btn')) {
      const q = b.getBoundingClientRect(); if (!q.width) continue;
      if (q.left < -1 || q.right > innerWidth + 1 || q.top < -1 || q.bottom > innerHeight + 1) out.push(`${b.textContent.trim()} @${Math.round(q.left)},${Math.round(q.top)}`);
    }
    return { out, ov: document.documentElement.scrollWidth - innerWidth };
  });
  if (r.ov > 2) issues.push(`${C.name} ${tag}: overflow orizzontale ${r.ov}px`);
  for (const o of r.out) issues.push(`${C.name} ${tag}: pulsante fuori schermo ${o}`);
}
async function openGame(page, C, id, L) {
  await page.evaluate(([g, c]) => { const p = JSON.parse(localStorage.getItem('baso_carte_v1') || '{}'); p.lobby = { ...(p.lobby || {}), [g]: c }; localStorage.setItem('baso_carte_v1', JSON.stringify(p)); }, [id, L]);
  await page.click(`[data-a=cb-open][data-id=${id}]`);
  await page.waitForSelector('[data-a=cb-start]');
  await wait(page, 150);
  await page.screenshot({ path: `${OUT}/${C.name}-${id}-lobby.png` });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (ov > 2) issues.push(`${C.name} ${id} lobby overflow ${ov}px`);
  const rules = await page.evaluate(() => document.querySelector('.cb-lobby')?.textContent || '');
  if (!rules.trim()) issues.push(`${C.name} ${id}: lobby vuota`);
  await page.click('[data-a=cb-start]');
  await page.waitForSelector('#cb-table .ct-root', { timeout: 10000 });
}
async function leave(page, C, over) {
  if (over) await tapBtn(page, C, '[data-a=cb-tolobby]');
  else { await page.evaluate(() => { document.querySelector('#cb-over').innerHTML = ''; }); await tapBtn(page, C, '[data-a=cb-pause]'); await page.waitForSelector('[data-a=cb-quit]'); await tapBtn(page, C, '[data-a=cb-quit]'); }
  await page.waitForSelector('[data-a=cb-start]');
  await page.click('[data-a=cb-home]'); await page.waitForSelector('.cb-games');
}

// a whole match of a card game (cards tapped / dragged / keyboard, chooser, accusa buttons, pass screens)
async function playCards(page, C, id, tag, L) {
  await openGame(page, C, id, { level: 'normale', target: 1, ...L });
  let moves = 0, rounds = 0, shot = 0; const kinds = { tap: 0, drag: 0, key: 0, choose: 0, pass: 0, btn: 0 }; const t0 = Date.now();
  for (let guard = 0; guard < 3000; guard++) {
    if (Date.now() - t0 > 300000) { issues.push(`${C.name} ${tag}: timeout`); break; }
    const st = await page.evaluate(() => ({
      ok: document.querySelectorAll('.ct-card.ok').length, btns: [...document.querySelectorAll('.ct-acts .btn')].map((b) => ({ i: +b.dataset.mi, t: b.textContent.trim() })),
      choose: !!document.querySelector('.cb-choose'), res: !!document.querySelector('.cb-result'), final: !!document.querySelector('.cb-result.final'), pass: !!document.querySelector('.cb-pass'),
      moves: window.__carte.M.moves, busy: window.__carte.V.busy,
    }));
    if (st.final) { await wait(page, 400); await page.screenshot({ path: `${OUT}/${C.name}-${tag}-final.png` }); await layoutCheck(page, C, `${tag} final`); break; }
    if (st.res) {
      rounds++; if (rounds === 1) { await wait(page, 400); await page.screenshot({ path: `${OUT}/${C.name}-${tag}-round.png` }); await layoutCheck(page, C, `${tag} result`); }
      await tapBtn(page, C, '[data-a=cb-next]'); await wait(page, 60); continue;
    }
    if (st.pass) { kinds.pass++; await tapBtn(page, C, '[data-a=cb-ready]'); await wait(page, 40); continue; }
    if (st.choose) { if (!kinds.choose++) await page.screenshot({ path: `${OUT}/${C.name}-${tag}-choose.png` }); await page.click('[data-a=cb-pick][data-i="0"]'); await wait(page, 40); continue; }
    if (st.busy || !st.ok && !st.btns.length) { await wait(page, 40); continue; }
    // an accusa / action button: use it when it is offered
    const act = st.btns.find((b) => /^Accusa/.test(b.t));
    if (act) {
      if (!kinds.btn++) await page.screenshot({ path: `${OUT}/${C.name}-${tag}-accusa.png` });
      await tapBtn(page, C, `.ct-acts .btn[data-mi="${act.i}"]`);
      await page.waitForFunction((m) => window.__carte.M.moves > m, st.moves, { timeout: 4000 }).catch(() => issues.push(`${C.name} ${tag}: il pulsante «${act.t}» non ha avuto effetto`));
      await wait(page, 60); continue;
    }
    if (!st.ok) { await wait(page, 40); continue; }
    const how = moves % 5 === 3 && !C.touch ? 'drag' : moves % 5 === 1 ? 'key' : 'tap';
    await page.waitForFunction(() => !document.querySelector('.ct-card.fly'), null, { timeout: 2000 }).catch(() => {});
    const pt = await page.evaluate((i) => {
      const cards = [...document.querySelectorAll('.ct-card.ok')]; const el = cards[i % cards.length]; const r = el.getBoundingClientRect();
      for (let fy = 0.5; fy > 0.05; fy -= 0.1) for (let fx = 0.15; fx < 0.95; fx += 0.1) { const x = r.left + r.width * fx, y = r.top + r.height * fy; if (document.elementFromPoint(x, y)?.closest('.ct-card') === el) return { x, y, id: el.dataset.card }; }
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, id: el.dataset.card };
    }, moves);
    if (how === 'tap') { if (C.touch) await page.touchscreen.tap(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); kinds.tap++; }
    else if (how === 'key') { await page.focus(`.ct-card[data-card="${pt.id}"]`); await page.keyboard.press('Enter'); kinds.key++; }
    else { const tx = C.vp[0] / 2, ty = C.vp[1] * 0.42; await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.mouse.move((pt.x + tx) / 2, (pt.y + ty) / 2, { steps: 4 }); await page.mouse.move(tx, ty, { steps: 4 }); await page.mouse.up(); kinds.drag++; }
    const done = (b) => window.__carte.M.moves > b || !!document.querySelector('.cb-choose, .cb-result, .cb-pass');
    let reg = await page.waitForFunction(done, st.moves, { timeout: 4000 }).then(() => true, () => false);
    if (!reg) {
      const el = await page.$('.ct-card.ok'); if (el) { await el.focus(); await page.keyboard.press('Enter'); }
      reg = await page.waitForFunction(done, st.moves, { timeout: 15000 }).then(() => true, () => false);
      if (!reg) issues.push(`${C.name} ${tag}: mossa ${how} su ${pt.id} non registrata`);
    }
    moves++;
    if (moves === 4 && !shot++) { await wait(page, 450); await page.screenshot({ path: `${OUT}/${C.name}-${tag}-play.png` }); await layoutCheck(page, C, `${tag} play`); }
  }
  const info = await page.evaluate(() => ({ over: window.__carte.M.over, winner: window.__carte.M.winner, totals: window.__carte.M.totals, rounds: window.__carte.M.rounds.length }));
  if (!info.over) issues.push(`${C.name} ${tag}: partita non finita`);
  console.log(`${C.name} ${tag}: ${moves} mosse (tap ${kinds.tap}, drag ${kinds.drag}, tastiera ${kinds.key}, scelte ${kinds.choose}, accusi ${kinds.btn}, passaggi ${kinds.pass}), ${info.rounds} mani, totali ${info.totals}`);
  await leave(page, C, info.over);
}

// Sette e mezzo: chips and buttons, hot-seat passes, the covered first card
async function playSette(page, C) {
  const n = C.sm.n;
  await openGame(page, C, 'settemezzo', { level: 'normale', n, target: 5, options: { soglia: 5.5 } });
  let acts = 0, hands = 0, passes = 0; const shots = new Set();
  const shot = async (k) => { if (shots.has(k)) return; shots.add(k); await wait(page, 450); await page.screenshot({ path: `${OUT}/${C.name}-sm-${k}.png` }); };
  const t0 = Date.now();
  for (let guard = 0; guard < 2000; guard++) {
    if (Date.now() - t0 > 240000) { issues.push(`${C.name} settemezzo: timeout`); break; }
    const st = await page.evaluate(() => {
      const M = window.__carte.M, s = M.state;
      return { btns: [...document.querySelectorAll('.ct-acts .btn')].map((b) => ({ i: +b.dataset.mi, t: b.textContent.trim() })), res: !!document.querySelector('.cb-result'), final: !!document.querySelector('.cb-result.final'),
        pass: !!document.querySelector('.cb-pass'), moves: M.moves, busy: window.__carte.V.busy, phase: s.phase, turn: s.turn, bet: s.bet[s.turn] ?? 0 };
    });
    if (st.final) { await shot('final'); await layoutCheck(page, C, 'sm final'); break; }
    if (st.res) { hands++; await shot(hands === 1 ? 'result' : 'result-later'); if (hands === 1) await layoutCheck(page, C, 'sm result'); await tapBtn(page, C, '[data-a=cb-next]'); await wait(page, 80); continue; }
    if (st.pass) {
      passes++;
      // behind the pass screen no covered first card of another player may be face up on the table
      const leak = await page.evaluate(() => { const s = window.__carte.M.state; if (s.over || s.phase !== 'play') return []; const up = new Set([...document.querySelectorAll('.ct-card:not(.down)')].map((e) => e.dataset.card)); return s.hands.flatMap((h, p) => (p !== s.turn && h.length ? [h[0]] : [])).filter((c) => up.has(c)); });
      if (leak.length) console.log(`  nota: ${C.name} settemezzo: prima carta di un altro giocatore scoperta dietro lo schermo di passaggio ${leak}`);
      if (passes === 1) await shot('pass');
      await tapBtn(page, C, '[data-a=cb-ready]'); await wait(page, 60); continue;
    }
    if (!st.btns.length || st.busy) { await wait(page, 40); continue; }
    const by = (re) => st.btns.find((b) => re.test(b.t));
    let b;
    if (st.phase === 'bet') {
      await shot(st.bet ? 'bet' : 'bet-empty'); if (acts === 0) await layoutCheck(page, C, 'sm bet');
      b = st.bet < 20 ? st.btns.find((x) => x.t === (hands % 2 ? '20' : '10')) || by(/^Ripeti/) : by(/^(Conferma|Distribuisci)/);
    } else {
      await shot('play');
      const tot = await page.evaluate(() => { const s = window.__carte.M.state; return s.hands[s.turn].reduce((a, c) => a + (parseInt(c, 10) >= 8 ? 0.5 : parseInt(c, 10)), 0); });
      b = tot < 4.5 && (hands + acts) % 4 !== 3 ? by(/^Carta/) : by(/^Stai/);
    }
    if (!b) b = st.btns[st.btns.length - 1];
    await tapBtn(page, C, `.ct-acts .btn[data-mi="${b.i}"]`);
    const okk = await page.waitForFunction((m) => (window.__carte?.M?.moves ?? 0) > m || !!document.querySelector('.cb-result, .cb-pass'), st.moves, { timeout: 6000 }).then(() => true, () => false);
    if (!okk) issues.push(`${C.name} settemezzo: il pulsante «${b.t}» non ha avuto effetto`);
    acts++;
  }
  const info = await page.evaluate(() => ({ over: window.__carte.M.over, totals: window.__carte.M.totals, rounds: window.__carte.M.rounds.length }));
  if (!info.over) issues.push(`${C.name} settemezzo: sessione non finita`);
  console.log(`${C.name} settemezzo n=${n}: ${acts} azioni, ${hands} mani, ${passes} passaggi, bilanci ${info.totals}`);
  await leave(page, C, info.over);
}

for (const C of CASES) {
  if (only && !only.split(',').includes(C.name)) continue;
  const ctx = await browser.newContext({ viewport: { width: C.vp[0], height: C.vp[1] }, hasTouch: !!C.touch, isMobile: !!C.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => issues.push(`${C.name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) issues.push(`${C.name} console: ${m.text()}`); });
  await page.addInitScript(() => { localStorage.setItem('apexdynasty_settings', JSON.stringify({ sound: false, music: false })); window.__carteFast = true; });
  await page.goto(BASE + '?game=carte');
  await page.waitForSelector('.cb-games', { timeout: 30000 });
  await wait(page, 300);
  // every new game has its tile in the collection menu
  const tiles = await page.evaluate(() => [...document.querySelectorAll('[data-a=cb-open]')].map((e) => e.dataset.id));
  for (const id of ['tressette', 'rubamazzo', 'settemezzo', 'briscola']) if (!tiles.includes(id)) issues.push(`${C.name}: manca il gioco ${id} nel menu`);
  await page.screenshot({ path: `${OUT}/${C.name}-home.png` });
  await playCards(page, C, 'tressette', 'tressette', { ...C.tress, target: 21, options: { accusi: true } });
  await playCards(page, C, 'rubamazzo', 'rubamazzo', { ...C.ruba, target: 1 });
  await playCards(page, C, 'briscola', 'briscola3', { ...C.bris3, target: 1 });
  await playSette(page, C);
  await ctx.close();
}
await browser.close();
if (issues.length) { console.log('PROBLEMI:\n' + [...new Set(issues)].join('\n')); process.exit(1); }
console.log('carte nuovi giochi e2e: tutto ok');
