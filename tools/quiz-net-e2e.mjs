// Quiz e Parole — phones as answer pads, browser test (Playwright). One browser context: the TV page hosts the room
// and "phone" pages join it through the BroadcastChannel backend (?join=CODE&g=quiz&local=1):
// join with a name, a Quiz party (3 rounds of 3 questions) answered from the phones, who is first by the host's
// receive time, the verdict + score on every phone, a phone reload mid-question (seat and score kept), a phone that
// leaves and comes back, a late phone joining, the scoreboard between rounds, the final podium, scores of the
// TV equal to the scores on the phones, portrait and landscape screenshots, zero console errors on every page.
//   npx vite build && (cd dist && python3 -m http.server 4701)        (or: npx vite preview --port 4701 --strictPort)
//   node tools/quiz-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4701/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'quiz-net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|WebGL|GL_INVALID|Automatic fallback to software|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|ERR_CONNECTION|WebSocket|net::/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);
const check = (ok, m) => { if (!ok) fail(m); else step(`ok: ${m}`); };

const browser = await pw.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
async function newPage(tag, vp) {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.tag = tag;
  if (vp) await p.setViewportSize(vp);
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  return p;
}
const TV = await newPage('tv');
await TV.addInitScript(() => {
  if (sessionStorage.getItem('qn-init')) return; sessionStorage.setItem('qn-init', '1');
  localStorage.clear();
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
});
await TV.goto(BASE + '?game=quiz');
await TV.waitForFunction(() => window.__quiz?.ctx, null, { timeout: 30000 });
await TV.evaluate(() => window.__quiz.ctx.go('telefoni', { mode: 'party' }));
await TV.waitForFunction(() => document.querySelector('#qn-code')?.dataset.code, null, { timeout: 15000 });
const code = await TV.$eval('#qn-code', (e) => e.dataset.code);
await TV.waitForSelector('#qn-qr svg', { timeout: 15000 }).catch(() => fail('QR non disegnato'));
step(`stanza ${code}`);
const S = () => TV.evaluate(() => window.__quiz.inst.state);

// ───────── routing: the phone link opens the pad page, not the menus
const P1 = await newPage('tel1', { width: 390, height: 844 });
const P2 = await newPage('tel2', { width: 844, height: 390 });
async function join(p, name) {
  await p.goto(BASE + `?join=${code}&g=quiz&local=1`);
  await p.waitForSelector('#qp-name');
  await p.fill('#qp-name', name);
  await p.click('[data-qp=go]');
  await p.waitForSelector('.qp-tag', { timeout: 20000 });
}
await join(P1, 'Anna');
await join(P2, 'Bruno');
check((await P1.textContent('.qp-tag')) === 'P1' && (await P2.textContent('.qp-tag')) === 'P2', `posti P1 / P2 (${await P1.textContent('.qp-tag')} / ${await P2.textContent('.qp-tag')})`);
await TV.waitForFunction(() => document.querySelectorAll('.qn-slot.on').length === 2, null, { timeout: 10000 }).catch(() => fail('la TV non mostra 2 telefoni collegati'));
check(/Sei collegato/.test(await P1.textContent('.qp-info h2')), 'il telefono mostra «Sei collegato!»');
await TV.screenshot({ path: `${OUT}/tv-lobby.png` });
await P1.screenshot({ path: `${OUT}/tel1-lobby-portrait.png` });
await P2.screenshot({ path: `${OUT}/tel2-lobby-landscape.png` });

// ───────── start a Quiz party: 3 rounds
await TV.click('[data-do=nr][data-v="3"]');
await TV.click('#qn-start');
await TV.waitForFunction(() => window.__quiz.inst.state?.ph === 'ask', null, { timeout: 30000 });
let s = await S();
check(s.total === 9 && s.round === 1 && s.mode === 'party', `partita: ${s.total} domande, round ${s.round}`);
const names = s.players.map((p) => p.name).sort().join(',');
check(names === 'Anna,Bruno', `giocatori ${names}`);

// helpers: wait for question n on a phone / the TV; answer with a real pointer on the colour button
const phoneAsk = (p, n) => p.waitForFunction((n) => new RegExp(`\\b${n}/\\d+`).test(document.querySelector('.qp-qn')?.textContent || '') && document.querySelectorAll('.qp-opt').length === 4, n, { timeout: 20000 }).catch(() => fail(`${p.tag}: la domanda ${n} non arriva sul telefono`));
const tvAnswered = (n) => TV.waitForFunction((n) => window.__quiz.inst.state.answered >= n, n, { timeout: 10000 }).catch(() => fail(`la TV non riceve ${n} risposte`));
const tap = (p, i) => p.click(`[data-qa="${i}"]`);
const score = async (p) => +(await p.textContent('.qp-sc b'));
const scoreOf = (st, name) => st.players.find((x) => x.name === name);
const waitRes = (p) => p.waitForSelector('.qp-verdict', { timeout: 12000 }).catch(() => fail(`${p.tag}: nessun verdetto`));
const advanceTv = async () => { await TV.waitForTimeout(950); await TV.evaluate(() => window.__quiz.inst.test.advance()); };

// ── Q1: Anna right first, Bruno wrong
await phoneAsk(P1, 1); await phoneAsk(P2, 1);
const sh = await P1.$$eval('.qp-opt', (b) => b.map((x) => getComputedStyle(x).getPropertyValue('--oc').trim()));
check(sh.length === 4 && new Set(sh).size === 4, `quattro pulsanti di colori diversi sul telefono (${sh.join(' ')})`);
await P1.screenshot({ path: `${OUT}/tel1-domanda-portrait.png` });
await P2.screenshot({ path: `${OUT}/tel2-domanda-landscape.png` });
await TV.screenshot({ path: `${OUT}/tv-domanda.png` });
s = await S();
await tap(P1, s.c);
await tvAnswered(1);
check((await P1.$$('.qp-opt.mine')).length === 1, 'il telefono evidenzia la risposta inviata');
await P1.screenshot({ path: `${OUT}/tel1-inviata.png` });
await tap(P2, (s.c + 1) % 4);
await waitRes(P1); await waitRes(P2);
s = await S();
check(s.ph === 'reveal', `chiusura appena rispondono tutti (${s.ph})`);
const a1 = scoreOf(s, 'Anna'), b1 = scoreOf(s, 'Bruno');
check(a1.score >= 170 && a1.score <= 250 && b1.score === 0, `punti Q1: Anna ${a1.score} (100 + velocità + 50 primo), Bruno ${b1.score}`);
check(/Giusto/.test(await P1.textContent('.qp-verdict h2')) && /Sbagliato/.test(await P2.textContent('.qp-verdict h2')), 'verdetti: Giusto! / Sbagliato');
check((await P2.textContent('.qp-verdict .qp-hint')).includes('ABCD'[s.c]), 'chi sbaglia vede la lettera giusta');
check(await score(P1) === a1.score && await score(P2) === 0, `punteggi sui telefoni = TV (${await score(P1)} / ${await score(P2)})`);
await TV.screenshot({ path: `${OUT}/tv-svelata.png` });
await P1.screenshot({ path: `${OUT}/tel1-giusto.png` });
await P2.screenshot({ path: `${OUT}/tel2-sbagliato-landscape.png` });
await advanceTv();

// ── Q2: Bruno answers right FIRST (by the host's receive time), Anna right a bit later: Bruno gets the first bonus
await phoneAsk(P1, 2); await phoneAsk(P2, 2);
s = await S(); const c2 = s.c; const before = { a: scoreOf(s, 'Anna').score, b: scoreOf(s, 'Bruno').score };
await tap(P2, c2); await tvAnswered(1);
await TV.waitForTimeout(250);
await tap(P1, c2);
await waitRes(P1); await waitRes(P2);
s = await S();
const gainA = scoreOf(s, 'Anna').score - before.a, gainB = scoreOf(s, 'Bruno').score - before.b;
check(s.firstK === scoreOf(s, 'Bruno').k, `il primo è Bruno (arrivato prima alla TV): firstK ${s.firstK}`);
check(gainB - gainA >= 45 && gainB - gainA <= 62, `bonus «primo» a Bruno: +${gainB} contro +${gainA}`);
check(/più veloce/i.test(await P2.textContent('.qp-verdict .qp-hint')), 'il telefono del più veloce lo dice');
await advanceTv();

// ── Q3: Bruno's phone reloads before answering: same seat, still in the question; Anna answers wrong
await phoneAsk(P1, 3);
s = await S();
const bBefore = scoreOf(s, 'Bruno').score;
await tap(P1, (s.c + 2) % 4);
await P2.reload();
await P2.waitForFunction(() => document.querySelector('.qp-tag')?.textContent === 'P2', null, { timeout: 25000 }).catch(() => fail('dopo il ricaricamento il telefono 2 non torna P2'));
await phoneAsk(P2, 3);
check(await score(P2) === bBefore, `ricaricamento: punti mantenuti (${await score(P2)} = ${bBefore})`);
let pads = await TV.evaluate(() => window.__quiz.inst.test.net().pads.map((p) => p && { name: p.name, connected: p.connected }));
check(pads.filter(Boolean).length === 2 && pads[1].connected && pads[1].name === 'Bruno', `ricaricamento: posto mantenuto ${JSON.stringify(pads)}`);
await tap(P2, s.c);
await waitRes(P2);
await advanceTv();

// ── round 1 is over: the scoreboard between rounds
await TV.waitForFunction(() => window.__quiz.inst.state.ph === 'between', null, { timeout: 15000 }).catch(() => fail('niente classifica tra i round'));
check((await TV.$$('.qn-between .qn-row')).length === 2, 'classifica tra i round con 2 righe');
await TV.screenshot({ path: `${OUT}/tv-classifica.png` });
await P1.waitForSelector('.ph-between', { timeout: 8000 }).catch(() => fail('il telefono non mostra la classifica'));
await P1.screenshot({ path: `${OUT}/tel1-classifica.png` });
await TV.keyboard.press('Escape'); // Esc asks before leaving: the confirmation dialog opens, then we cancel it
await TV.waitForSelector('.modal-wrap', { timeout: 5000 }).then(() => step('ok: Esc chiede conferma prima di uscire'), () => fail('Esc non apre la conferma di uscita'));
await TV.evaluate(() => window.__quiz.ctx.App.closeModal());
await TV.waitForTimeout(200);
check((await S()).ph === 'between', 'annullando, la partita resta dov’era');
await advanceTv();

// ── round 2: a late phone joins mid-game and plays
const P3 = await newPage('tel3', { width: 390, height: 844 });
await phoneAsk(P1, 4);
await join(P3, 'Carla');
check((await P3.textContent('.qp-tag')) === 'P3', 'il telefono in ritardo prende il posto P3');
await phoneAsk(P3, 4);
s = await S();
check(s.players.length === 3 && s.round === 2, `giocatori ${s.players.length}, round ${s.round}`);
await tap(P1, s.c); await tap(P2, s.c); await tap(P3, (s.c + 1) % 4);
await waitRes(P3);
await advanceTv();

// ── the rest of the party: Anna always right, Bruno right half the time, Carla never; every phone answers
while (true) {
  await TV.waitForFunction(() => ['ask', 'between', 'end'].includes(window.__quiz.inst.state.ph) && !(window.__quiz.inst.state.ph === 'ask' && window.__quiz.inst.state.answered > 0), null, { timeout: 30000 });
  s = await S();
  if (s.ph === 'end') break;
  if (s.ph === 'between') { await TV.waitForTimeout(1300); await TV.evaluate(() => window.__quiz.inst.test.advance()); continue; }
  const n = s.n + 1; await Promise.all([P1, P2, P3].map((p) => phoneAsk(p, n)));
  await tap(P1, s.c); await tap(P2, n % 2 ? s.c : (s.c + 1) % 4); await tap(P3, (s.c + 3) % 4);
  await TV.waitForFunction((n) => window.__quiz.inst.state.ph === 'reveal' && window.__quiz.inst.state.n === n - 1, n, { timeout: 15000 }).catch(() => fail(`domanda ${n} non chiusa`));
  await TV.waitForTimeout(950);
  await TV.evaluate(() => window.__quiz.inst.test.advance());
}

// ───────── the final scoreboard and podium
s = await S();
await TV.waitForSelector('.qn-podium .qz-pod', { timeout: 10000 }).catch(() => fail('niente podio'));
const pod = await TV.$$eval('.qn-podium .qz-pod', (els) => els.map((e) => ({ n: e.querySelector('.qz-pod-n').textContent, name: e.querySelector('b').textContent, pts: +e.querySelector('em').textContent.replace(/\D/g, '') })));
check(pod.length === 3 && pod[0].name === 'Anna' && pod[0].n === '1°', `podio: ${pod.map((p) => `${p.n} ${p.name} ${p.pts}`).join(' · ')}`);
const t = Object.fromEntries(s.players.map((p) => [p.name, p.score]));
check(pod.every((p) => p.pts === t[p.name]), `punti del podio = punti della TV (${JSON.stringify(t)})`);
await Promise.all([P1, P2, P3].map((p) => p.waitForSelector('.ph-end', { timeout: 8000 }).catch(() => fail(`${p.tag}: niente schermata finale`))));
const ps = [await score(P1), await score(P2), await score(P3)];
check(ps[0] === t.Anna && ps[1] === t.Bruno && ps[2] === t.Carla, `punteggi finali sui telefoni = TV (${ps.join('/')} = ${t.Anna}/${t.Bruno}/${t.Carla})`);
check(/Hai vinto/.test(await P1.textContent('.qp-info h2')) && (await P1.textContent('.qp-big')).includes('1°'), 'Anna vede «Hai vinto!» e 1°');
check(s.players.every((p) => p.rank >= 1) && scoreOf(s, 'Anna').score > scoreOf(s, 'Bruno').score && scoreOf(s, 'Bruno').score > scoreOf(s, 'Carla').score, 'classifica Anna > Bruno > Carla');
await TV.screenshot({ path: `${OUT}/tv-podio.png` });
await P1.screenshot({ path: `${OUT}/tel1-fine.png` });
await P3.screenshot({ path: `${OUT}/tel3-fine.png` });

// ───────── a phone leaves with Esci, the TV greys it out and the seat stays reserved
await P2.click('[data-qp=exit]');
await TV.waitForFunction(() => { const p = window.__quiz.inst.test.net().pads[1]; return p && !p.connected; }, null, { timeout: 15000 }).catch(() => fail('l’uscita del telefono 2 non arriva alla TV'));
check(await TV.$eval('.qn-p[data-k="1"]', (e) => e.classList.contains('off')), 'sulla TV il giocatore uscito è in grigio');
await TV.screenshot({ path: `${OUT}/tv-uscito.png` });
await P2.goto(BASE + `?join=${code}&g=quiz&local=1`);
await P2.waitForSelector('#qp-name'); await P2.click('[data-qp=go]');
await P2.waitForFunction(() => document.querySelector('.qp-tag')?.textContent === 'P2', null, { timeout: 20000 }).catch(() => fail('rientrando il telefono 2 non torna P2'));
check(await score(P2) === t.Bruno, `rientro: stesso posto e stessi punti (${await score(P2)})`);

// ───────── rematch from the TV resets the scores
await TV.click('[data-do=nagain]');
await TV.waitForFunction(() => window.__quiz.inst.state?.ph === 'ask', null, { timeout: 20000 });
s = await S();
check(s.players.length === 3 && s.players.every((p) => p.score === 0), 'rivincita: stessi giocatori, punteggi a zero');

await browser.close();
if (issues.length) { console.log(`\n${issues.length} problemi`); process.exit(1); }
console.log('\nQuiz con i telefoni: tutto ok');
