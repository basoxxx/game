// Apex co-op browser test (Playwright): two pages of the same browser context (BroadcastChannel, "Stesso
// computer") play Apex Dynasty together.
//   1. lobby: the host opens «Gioca in co-op» from the Apex menu, the guest joins from ?coop=local with a name;
//      both see each other and the seats; the guest gets the full state
//   2. quick race (solo gara): the guest sees the strategy screen, changes its start tyre (patch), then the live
//      race on its pit wall: box on its own car works, box on the host's car is refused, the host cannot command
//      the guest's car, speed = the lowest wish, pause attribution, a decision on the guest's car is answered by
//      the guest (and refused on the host), guest reload keeps the seat, the race ends and the guest gets results
//   3. career: management edits from the guest reach the host (rev++), a host edit reaches the guest, a staged
//      simultaneous edit is rejected and resynced, "continue" on the guest is only "Pronto"
//   4. the guest never writes a save slot; the host closes its window -> "Host disconnesso" -> the guest saves
//      a copy and plays alone (valid save)
//   QA cases: the guest's hub never makes up state (no refused patch, B1); a decision answered on one screen
//   closes on the other (B3); two "go on" presses / Enter keep «Pronto» on (B2); the host is asked before going on
//   without the partner (A7); a guest back from a new tab (new id) keeps its car (A1); «Scambia le auto» skips a
//   guest who left, who can be removed (A2); the co-op bar stays out of the Baso Hub (A3)
//   npx vite build && npx vite preview --port 4650 --strictPort
//   node tools/coop-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4650/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'coop-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL|GL_INVALID|Automatic fallback|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|Failed to load resource/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const ok = (c, m) => { if (c) console.log('  ok', m); else fail(m); return c; };
const step = (m) => console.log(`· ${m}`);

const browser = await pw.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  if (!sessionStorage.getItem('coop-init')) {
    sessionStorage.setItem('coop-init', '1');
    if (!localStorage.getItem('coop-e2e')) { localStorage.clear(); localStorage.setItem('coop-e2e', '1'); }
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ view3d: false, sound: false, music: false, engineSound: false, raceSpeed: 8, decMode: 'pause', tourDone: true }));
    localStorage.setItem('apexdynasty_intro', '1');
  }
  // every save-slot write of this window is recorded (the guest must never write one)
  window.__writes = [];
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { if (this === window.localStorage) window.__writes.push(k); return orig.call(this, k, v); };
});
async function newPage(tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.tag = tag;
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  return p;
}
const cur = (p) => p.evaluate(() => window.__apex?.App?.cur);
const waitCur = (p, id, timeout = 30000) => p.waitForFunction((i) => window.__apex?.App?.cur === i, id, { timeout });
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` }).catch(() => {});
const noOverlays = (p) => p.evaluate(() => { document.querySelector('.tour-mask')?.remove(); document.querySelector('.coach')?.remove(); });
const toastHas = (p, re) => p.evaluate((src) => [...document.querySelectorAll('.toast')].some((t) => new RegExp(src).test(t.textContent)), re.source);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a co-op round trip: host state == guest mirror (per-window keys aside)
const SKIP = ['_toast', '_levelUp', 'slot', 'savedAt', 'pressPending', '_chDone'];
async function same(A, B) {
  const strip = (s) => { if (!s) return s; const o = { ...s }; for (const k of SKIP) delete o[k]; return JSON.stringify(o); };
  const a = await A.evaluate(() => JSON.stringify(window.__apex.S())); const b = await B.evaluate(() => JSON.stringify(window.__apex.S()));
  return strip(JSON.parse(a)) === strip(JSON.parse(b));
}
async function eventually(fn, ms = 8000, every = 200) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(every); } return false; }

const A = await newPage('host');
await A.goto(BASE + '?nointro&game=apex');
await waitCur(A, 'menu'); await A.waitForTimeout(600);

// ---------------- 1. lobby ----------------
step('lobby: host opens «Gioca in co-op» from the Apex menu');
await A.click('.menu-item[data-a="coop"]');
await A.click('[data-a="cc-host"]');
await A.waitForSelector('.cpn');
await A.fill('#cp-name', 'Marco'); await A.press('#cp-name', 'Tab');
await shot(A, '01-host-lobby-empty');
let B = await newPage('guest');
await B.goto(BASE + '?coop=local');
await waitCur(B, 'coop');
await B.waitForSelector('.coop-join');
await shot(B, '02-guest-join');
await B.fill('#coop-name', 'Giulia');
await B.click('[data-a="coop-local"]');
ok(await eventually(() => A.evaluate(() => [...window.__apexCoop.host.guests.values()].some((g) => g.online && g.name === 'Giulia'))), 'host sees the guest Giulia');
ok(await eventually(() => B.evaluate(() => window.__apexCoop.guest.meta?.coop?.names && Object.values(window.__apexCoop.guest.meta.coop.names).includes('Marco'))), 'guest sees the host Marco');
await A.waitForTimeout(800);
ok(await A.evaluate(() => document.querySelectorAll('.cpn .cp-player').length === 2), 'lobby lists two players');
await shot(A, '03-host-lobby-2p'); await shot(B, '04-guest-wait');
ok(await B.evaluate(() => /host/i.test(document.querySelector('.coop-wait')?.textContent || '')), 'guest waiting room is up');
await A.evaluate(() => window.__apex.App.closeModal());

// ---------------- 2. quick race ----------------
step('quick race: solo gara, formula, short');
await A.evaluate(() => window.__apex.App.go('quickrace'));
await waitCur(A, 'quickrace'); await noOverlays(A);
ok(await A.evaluate(() => /Co-op attiva/.test(document.querySelector('.qr-coop')?.textContent || '')), 'quick race shows «Co-op attiva»');
await A.click('[data-a="cat"][data-c="formula"]').catch(() => {});
await A.click('[data-a="opt"][data-k="skip"][data-v="true"]');
await A.click('[data-a="opt"][data-k="len"][data-v="short"]');
await A.click('[data-a="opt"][data-k="weather"][data-v="dry"]');
await A.click('.qr-go [data-a="go"]');
await waitCur(A, 'weekend'); await noOverlays(A);
ok(await eventually(() => B.evaluate(() => window.__apex.App.cur === 'weekend' && !!document.querySelector('.wk-screen')), 10000), 'guest follows to the strategy screen');
const pt = await A.evaluate(() => window.__apex.S().playerTeam);
ok(await B.evaluate((t) => window.__apex.S()?.playerTeam === t, pt), `guest mirror has the same player team (${pt})`);
const own = await A.evaluate(() => window.__apexCoop.ownMap());
const gPid = await B.evaluate(() => window.__apexCoop.guest.pid);
const hPid = await A.evaluate(() => window.__apexCoop.host.me);
const gKey = Object.keys(own).find((k) => own[k] === gPid), hKey = Object.keys(own).find((k) => own[k] === hPid);
ok(gKey && hKey && gKey !== hKey, `seats: host ${hKey}, guest ${gKey}`);
// the guest changes its start tyre on the strategy screen (a management patch in a quick race)
await B.waitForSelector(`[data-a="pl-comp"][data-key="${gKey}"][data-i="0"]`, { timeout: 15000 }).catch(() => {});
await noOverlays(B);
const cur0 = await A.evaluate((k) => window.__apex.S().weekend.startTyre?.[k] || window.__apex.S().weekend.plans?.[k]?.[0]?.c, gKey);
const tyreC = await B.evaluate(([k, c0]) => [...document.querySelectorAll(`[data-a="pl-comp"][data-key="${k}"][data-i="0"]`)].map((b) => b.dataset.c).find((c) => c !== c0), [gKey, cur0]);
if (tyreC) {
  const rev0 = await A.evaluate(() => window.__apexCoop.host.rev);
  await B.click(`[data-a="pl-comp"][data-key="${gKey}"][data-i="0"][data-c="${tyreC}"]`);
  ok(await eventually(() => A.evaluate(([k, c]) => window.__apex.S().weekend.startTyre?.[k] === c, [gKey, tyreC])), `guest start tyre ${tyreC} reached the host`);
  ok(await A.evaluate((r) => window.__apexCoop.host.rev > r, rev0), 'host revision went up');
} else fail('no stint compound buttons for the guest car');
// ...but not the host's car
const hostPlan = await A.evaluate((k) => JSON.stringify(window.__apex.S().weekend.plans?.[k]), hKey);
await B.evaluate((k) => document.querySelector(`[data-a="pl-stops"][data-key="${k}"]:not(.active), [data-a="pl-comp"][data-key="${k}"]`)?.click(), hKey);
await B.waitForTimeout(600);
ok(await A.evaluate(([k, p]) => JSON.stringify(window.__apex.S().weekend.plans?.[k]) === p, [hKey, hostPlan]) && await toastHas(B, /Auto di Marco/), 'guest cannot edit the host car plan');
await shot(B, '05-guest-plan');
// the guest's "to the race" is only "Pronto"
await B.evaluate(() => { const b = document.querySelector('[data-a="to-race"]'); b?.click(); });
ok(await eventually(() => A.evaluate(() => Object.values(window.__apexCoop.host.ready).some(Boolean))), 'guest «Pronto» reaches the host (Compagno pronto)');
ok(await B.evaluate(() => window.__apex.App.cur === 'weekend' && !window.__race?.sim), 'guest did not start the race itself');
await shot(A, '06-host-plan-ready');

step('live race');
await A.click('[data-a="to-race"]');
await A.waitForFunction(() => window.__race?.sim && window.__race.raf, null, { timeout: 30000 });
ok(await eventually(() => B.evaluate(() => window.__apex.App.cur === 'pitwall' && !!document.querySelector('.pw-screen')), 12000), 'guest is on the co-op pit wall');
// wait the start lights out
await A.waitForFunction(() => window.__race && !window.__race.paused, null, { timeout: 20000 }).catch(() => {});
await A.evaluate(() => { window.__race.speed = 4; });
await B.waitForFunction(() => document.querySelector('.pw-tower tr.me, .pw-tower tr'), null, { timeout: 15000 }).catch(() => {});
await B.waitForTimeout(1200);
ok(await B.evaluate(() => !!document.querySelector('.pw-coop .pw-cchip')), 'guest pit wall shows the co-op chip');
await B.click('.pw-tab[data-t="strat"]');
await B.waitForTimeout(700);
await shot(B, '07-guest-pitwall-strat');
ok(await B.evaluate((k) => !!document.querySelector(`[data-cmd="pit"][data-key="${k}"]`), gKey), 'guest has box buttons for its own car');
ok(await B.evaluate((k) => !document.querySelector(`[data-cmd="pit"][data-key="${k}"]`), hKey), 'no box buttons for the host car on the guest');
ok(await B.evaluate(() => /Auto di/.test(document.querySelector('.pw-matecard')?.textContent || '')), 'guest sees «Auto di Marco» read-only card');
// box on its own car
await B.click(`[data-cmd="pit"][data-key="${gKey}"][data-when="this"]`);
ok(await eventually(() => A.evaluate((k) => !!window.__race.sim.cars.find((c) => c.key === k)?.pitReq, gKey)), 'guest box call sets pitReq on its car');
// box on the host's car through the link: refused
await B.evaluate((k) => window.__apexCoop.guest.link.send({ a: 'pit', d: { key: k, when: 'this' } }), hKey);
ok(await eventually(() => toastHas(B, /Comando non eseguito/)), 'guest box on the host car is refused');
ok(await A.evaluate((k) => !window.__race.sim.cars.find((c) => c.key === k)?.pitReq, hKey), 'host car has no pit request');
// the host cannot command the guest's car
const m0 = await A.evaluate((k) => window.__race.sim.cars.find((c) => c.key === k).mode, gKey);
await A.evaluate((k) => { const b = document.createElement('button'); b.dataset.a = 'mode'; b.dataset.key = k; b.dataset.m = 'push'; document.body.appendChild(b); b.click(); b.remove(); }, gKey);
ok(await A.evaluate(([k, m]) => window.__race.sim.cars.find((c) => c.key === k).mode === m, [gKey, m0]) && await toastHas(A, /Auto di Giulia/), 'host click on the guest car is blocked («Auto di Giulia»)');
await A.waitForTimeout(800);
ok(await A.evaluate((k) => [...document.querySelectorAll('#side .ctrl-card.coop-mate[data-mate]')].some((c) => c.querySelector(`[data-key="${k}"]`)) && ![...document.querySelectorAll('#side .ctrl-card.coop-mate')].some((c) => c.querySelector('[data-a="mode"]') && !c.querySelector(`[data-key="${k}"]`)), gKey), 'host race screen marks the partner car (and only it)');
await shot(A, '08-host-race');
// speed: the lowest wish wins
await B.click('#pw-speed [data-v="2"]');
await A.waitForTimeout(500);
await A.waitForSelector('#speedbtns [data-v="8"]', { state: 'attached' }); await A.evaluate(() => document.querySelector('#speedbtns [data-v="8"]').click());
await A.waitForTimeout(300);
ok(await A.evaluate(() => window.__race.speed === 2), 'guest 2x + host 8x -> race at 2x');
// pause from the guest
await B.click('#pw-speed [data-cmd="pause"]');
ok(await eventually(() => A.evaluate(() => window.__race.paused)), 'guest pause pauses the host race');
ok(await eventually(() => toastHas(A, /Pausa: Giulia/)), 'host sees «Pausa: Giulia»');
ok(await eventually(() => B.evaluate(() => /Pausa: Giulia/.test(document.getElementById('pw-coop')?.textContent || ''))), 'guest sees «Pausa: Giulia»');
await shot(B, '09-guest-paused');
await A.waitForSelector('#speedbtns [data-v="8"]', { state: 'attached' }); await A.evaluate(() => document.querySelector('#speedbtns [data-v="8"]').click());
await B.click('#pw-speed [data-v="8"]');
ok(await eventually(() => A.evaluate(() => !window.__race.paused && window.__race.speed === 8)), 'resumed at 8x when both ask 8x');

step('decision on the guest car');
await A.evaluate((k) => { window.__race.sim.forceEvent('issue', { key: k, issue: 'brakes' }); }, gKey);
// step the sim a little so the moment reaches the decision hub
const decId = await eventually(() => A.evaluate((k) => { const R = window.__race; if (!R.paused) R.sim.step(0.2); return R.hub?.items?.some((x) => x.focus === k); }, gKey), 12000, 150);
ok(decId, 'a decision for the guest car is open on the host');
if (decId) {
  const id = await A.evaluate((k) => String(window.__race.hub.items.find((x) => x.focus === k).id), gKey);
  // the host cannot answer it
  await A.evaluate((id) => window.__race.hub.answer(id, 0), id);
  ok(await A.evaluate((id) => window.__race.hub.items.some((x) => String(x.id) === id), id), 'host cannot answer the guest’s call');
  ok(await A.evaluate(() => /Decide Giulia/.test(document.body.textContent)), 'host shows «Decide Giulia»');
  await shot(A, '10-host-decide-giulia');
  await B.waitForSelector(`.pw-dcard [data-a="pw-dec"][data-id="${id}"]`, { timeout: 10000 }).catch(() => {});
  await shot(B, '11-guest-decision');
  await B.click(`.pw-dcard [data-a="pw-dec"][data-id="${id}"][data-i="0"]`).catch((e) => fail('guest decision click ' + e.message));
  ok(await eventually(() => A.evaluate((id) => !window.__race.hub.items.some((x) => String(x.id) === id), id)), 'guest answered its decision');
}
await A.evaluate(() => { const R = window.__race; R.paused = false; R.speed = 8; });

step('guest reload mid-race keeps its seat');
await B.reload();
ok(await eventually(() => B.evaluate(() => window.__apex?.App?.cur === 'pitwall' && !!document.querySelector('.pw-screen')), 20000), 'guest is back on the pit wall after reload');
ok(await B.evaluate(() => window.__apexCoop.guest.pid) === gPid, 'same co-op id after reload');
ok(await eventually(() => A.evaluate(([k, p]) => window.__apexCoop.ownMap()[k] === p, [gKey, gPid])), 'same car after reload');
ok(await B.evaluate(() => !!window.__apexCoop.guest.meta?.live), 'guest mirror knows the race is live');

step('race end -> results on the guest');
await A.evaluate(() => { const R = window.__race; R.sim.runToEnd(); });
await A.waitForFunction(() => document.querySelector('[data-a="finish-race"]'), null, { timeout: 20000 });
await A.waitForTimeout(400);
await A.click('[data-a="finish-race"]');
await waitCur(A, 'results');
ok(await eventually(() => B.evaluate(() => window.__apex.App.cur === 'results'), 10000), 'guest lands on the results');
await B.waitForTimeout(800);
await shot(B, '12-guest-results'); await shot(A, '13-host-results');
ok(await B.evaluate(() => !!document.querySelector('.res-hero, .full-screen h1')), 'guest results screen drawn');

// ---------------- 3. career ----------------
step('career: host starts a new career, the guest follows into management');
await A.evaluate(() => window.__apex.App.go('newgame'));
await waitCur(A, 'newgame'); await A.waitForTimeout(500);
ok(await eventually(() => B.evaluate(() => window.__apex.App.cur === 'coop')), 'guest waits while the host creates the career');
await A.click('[data-a="next"]'); await A.waitForTimeout(400);
await A.locator('[data-a="pick-team"]').first().click(); await A.waitForTimeout(400);
await A.click('[data-a="next"]'); await A.waitForTimeout(400);
await A.click('[data-a="start"]');
await waitCur(A, 'hub'); await A.waitForTimeout(800); await noOverlays(A);
ok(await eventually(() => B.evaluate(() => window.__apex.App.cur === 'hub'), 10000), 'guest is on the management hub');
await noOverlays(B);
ok(await eventually(() => same(A, B)), 'guest mirror equals the host career');
await shot(B, '14-guest-hub'); await shot(A, '15-host-hub');
// B1: the guest's hub runs on the mirror and must not make up state of its own
await B.waitForTimeout(2500);
ok(!(await toastHas(B, /Azione non applicata/)), 'B1: no «Azione non applicata» on the guest without an action');
ok(await B.evaluate(() => !window.__apexCoop.guest.pending.size), 'B1: the guest sent no patch of its own');
ok(await eventually(() => same(A, B)), 'B1: still equal after the guest hub mount');
// guest edit: staff -> upgrade a facility
await B.evaluate(() => window.__apex.App.go('staff')); await waitCur(B, 'staff'); await noOverlays(B);
const revA = await A.evaluate(() => window.__apexCoop.host.rev);
const up = await B.$('[data-a="upgrade"]:not([disabled])');
if (up) {
  await up.click();
  ok(await eventually(() => A.evaluate((r) => window.__apexCoop.host.rev > r, revA)), 'guest facility upgrade: host rev++');
  ok(await eventually(() => same(A, B)), 'host and guest equal after the guest edit');
} else fail('no facility upgrade button on the guest');
await shot(B, '16-guest-staff');
// host edit reaches the guest and re-renders
await A.evaluate(() => window.__apex.App.go('car')); await waitCur(A, 'car'); await noOverlays(A);
const polBefore = await B.evaluate(() => JSON.stringify(window.__apex.S().dp?.pol || null));
const pol = await A.evaluate(() => { const tabs = [...document.querySelectorAll('[data-a="tab"]')]; for (const t of tabs) { t.click(); const b = document.querySelector('[data-a="pol"]'); if (b) { b.click(); return true; } } return false; });
if (pol) {
  ok(await eventually(() => B.evaluate((p) => JSON.stringify(window.__apex.S().dp?.pol || null) !== p, polBefore)), 'host policy change reached the guest');
  ok(await eventually(() => same(A, B)), 'equal after the host edit');
} else console.log('  (no policy toggle found: host edit via state)');
// a host edit while the guest is on the same screen re-renders the guest
await B.evaluate(() => window.__apex.App.go('finance')); await waitCur(B, 'finance');
await A.evaluate(() => { window.__apex.S().teams[window.__apex.S().playerTeam].money += 1234567; });
await A.evaluate(() => window.__apexCoop.publish());
ok(await eventually(() => same(A, B)), 'host money change mirrored');

step('conflict: simultaneous edit of the same team');
await B.evaluate(() => { window.__apexCoop.guest.hold = true; });
await A.evaluate(() => { const s = window.__apex.S(); s.teams[s.playerTeam].money += 111; window.__apexCoop.publish(); });
await B.evaluate(() => { const s = window.__apex.S(); s.teams[s.playerTeam].money -= 999; window.__apexCoop.guest.acted = true; window.__apexCoop.flush(); });
await sleep(600);
await B.evaluate(() => window.__apexCoop.releaseHeld());
ok(await eventually(() => toastHas(B, /Azione non applicata/)), 'guest is told the edit was not applied');
ok(await eventually(() => same(A, B)), 'resynced: host and guest equal after the conflict');

step('B3: a decision answered on one screen closes on the other');
const DECQ = '.modal-wrap .modal.dec-tech, .modal-wrap .modal.dec-event, .modal-wrap .modal.dec-dyn';
await B.evaluate(() => window.__apex.App.go('hub')); await waitCur(B, 'hub');
await A.evaluate(() => window.__apex.App.go('hub')); await waitCur(A, 'hub'); await noOverlays(A);
if (await eventually(() => A.evaluate((q) => !!document.querySelector(q), DECQ), 3000)) {
  ok(await eventually(() => B.evaluate((q) => !!document.querySelector(q), DECQ)), 'the guest sees the same decision');
  ok(await B.evaluate(() => /La vede anche Marco/.test(document.querySelector('.modal-wrap')?.textContent || '')), 'the guest is told the host sees it too');
  await shot(B, '16c-guest-decision');
  const decCls = await A.evaluate((q) => [...document.querySelector(q).classList].find((c) => c.startsWith('dec-')), DECQ);
  await B.click('.modal-wrap [data-a="choose"][data-i="0"]');
  ok(await eventually(() => toastHas(A, /Giulia ha scelto/)), 'the host is told «Giulia ha scelto»');
  ok(await eventually(() => A.evaluate((c) => !document.querySelector(`.modal-wrap .modal.${c}`), decCls)), `the host ${decCls} window closed by itself`);
  ok(await eventually(() => same(A, B)), 'equal after the decision');
} else console.log('  (no decision pending on the host hub)');
await A.evaluate(() => window.__apex.App.closeModal());

step('guest «continue» is only «Pronto»');
await B.evaluate(() => window.__apex.App.go('hub')); await waitCur(B, 'hub'); await noOverlays(B);
await A.evaluate(() => { window.__apexCoop.host.ready = {}; });
const bm = await B.evaluate(() => document.querySelector('.modal-wrap')?.textContent?.replace(/\s+/g, ' ').slice(0, 160));
if (bm) { console.log('  (guest modal open: ' + bm + ')'); await shot(B, '16b-guest-modal'); await B.evaluate(() => window.__apex.App.closeModal()); }
await B.click('.continue-btn');
ok(await eventually(() => A.evaluate(() => Object.values(window.__apexCoop.host.ready).some(Boolean))), 'host sees «Compagno pronto»');
await B.waitForTimeout(400);
ok(await B.evaluate(() => window.__apex.App.cur === 'hub' && !window.__apex.S().weekend), 'guest continue did not start a weekend');
await A.waitForTimeout(500);
await shot(A, '17-host-compagno-pronto');

step('B2: «Pronto» from two host-led steps stays on');
await noOverlays(B); await B.evaluate(() => window.__apex.App.closeModal());
await B.click('.continue-btn');
await B.waitForTimeout(800);
ok(await A.evaluate(() => Object.values(window.__apexCoop.host.ready).some(Boolean)), 'a second «continue» keeps the guest ready');
await B.evaluate(() => document.activeElement?.blur?.());
await B.keyboard.press('Enter'); await B.waitForTimeout(800);
ok(await A.evaluate(() => Object.values(window.__apexCoop.host.ready).some(Boolean)), 'Enter on the guest does not flip «Pronto»');
ok(!(await toastHas(B, /Non più pronto/)), 'the guest is never told «Non più pronto»');
ok(await B.evaluate(() => window.__apex.App.cur === 'hub' && !window.__apex.S().weekend), 'still no weekend');

step('A7: the host is asked before going on without the partner');
await A.evaluate(() => { window.__apexCoop.host.ready = {}; window.__apex.App.closeModal(); });
await noOverlays(A);
await A.click('.continue-btn');
ok(await eventually(() => A.evaluate(() => /non è ancora pronto/.test(document.querySelector('.modal-wrap')?.textContent || ''))), 'host asked «Giulia non è ancora pronto/a»');
await A.click('.modal-wrap [data-a="close-modal"]');
await A.waitForTimeout(300);
ok(await A.evaluate(() => window.__apex.App.cur === 'hub' && !window.__apex.S().weekend), '«Annulla» keeps the host on the hub');

step('saves: only the host writes');
const gw = await B.evaluate(() => window.__writes.filter((k) => k.startsWith('apexdynasty_save_')));
ok(gw.length === 0, `guest wrote no save slot (${gw.join(',') || 'none'})`);
const hostSlot = await A.evaluate(() => window.__apex.S().slot);
const slotJson = await A.evaluate((s) => localStorage.getItem('apexdynasty_save_' + s), hostSlot);
ok(!!slotJson, `host career saved in slot ${hostSlot}`);

step('A1: the guest comes back from a new tab (a new id) and keeps its car');
const seatBefore = await A.evaluate((p) => window.__apexCoop.host.seats[p], gPid);
ok(seatBefore >= 0, `guest drives car ${seatBefore + 1}`);
await B.close();
ok(await eventually(() => A.evaluate(() => ![...window.__apexCoop.host.guests.values()].some((g) => g.online)), 30000, 500), 'the host sees the guest gone');
B = await newPage('guest2');
await B.goto(BASE + '?coop=local');
await waitCur(B, 'coop'); await B.waitForSelector('.coop-join');
await B.fill('#coop-name', 'Giulia');
await B.click('[data-a="coop-local"]');
const nPid = await B.evaluate(() => window.__apexCoop.guest.pid);
ok(nPid && nPid !== gPid, 'the new tab has a new co-op id');
ok(await eventually(() => A.evaluate(([p, s]) => window.__apexCoop.host.guests.get(p)?.online && window.__apexCoop.host.seats[p] === s, [nPid, seatBefore])), `the new tab drives car ${seatBefore + 1} again`);
ok(!(await toastHas(A, /spettatore/)), 'no «guarda da spettatore» on the host');
ok(await A.evaluate((p) => !window.__apexCoop.host.guests.has(p) && window.__apexCoop.host.seats[p] == null, gPid), 'the old id left the list');
ok(await eventually(() => B.evaluate(() => window.__apex.App.cur === 'hub'), 10000), 'the guest is back on the hub');

step('A2: «Scambia le auto» skips a guest who left, who can be removed');
await A.evaluate(() => { const H = window.__apexCoop.host; H.guests.set('ghost001', { pid: 'ghost001', name: 'Vecchio', online: false, offSince: Date.now() }); H.seats.ghost001 = 1; });
await A.evaluate(() => window.__apex.App.closeModal()); await noOverlays(A);
await A.click('.tb-coop');
await A.waitForSelector('.cpn');
const s0 = await A.evaluate(() => ({ ...window.__apexCoop.host.seats }));
await A.click('.cpn [data-a="cp-swap"]');
const s1 = await A.evaluate(() => ({ ...window.__apexCoop.host.seats }));
const hp = await A.evaluate(() => window.__apexCoop.host.me);
ok(s1[hp] === s0[nPid] && s1[nPid] === s0[hp] && s1.ghost001 === 1, `host and the online guest swapped (host ${s0[hp]}→${s1[hp]}, guest ${s0[nPid]}→${s1[nPid]})`);
ok(await A.evaluate(() => !!document.querySelector('.cpn [data-a="cp-remove"][data-pid="ghost001"]')), 'the offline row has «Rimuovi»');
await shot(A, '20-host-lobby-career');
await A.click('.cpn [data-a="cp-remove"][data-pid="ghost001"]');
ok(await A.evaluate(() => !window.__apexCoop.host.guests.has('ghost001') && window.__apexCoop.host.seats.ghost001 == null), '«Rimuovi» drops the guest who left');
await A.click('.cpn [data-a="cp-swap"]');
ok(await A.evaluate(([p, s]) => window.__apexCoop.host.seats[p] === s, [nPid, s0[nPid]]), 'swapped back');
ok(await A.evaluate(() => { const f = document.querySelector('.cpn-foot [data-a="close-modal"]'); if (!f) return false; const r = f.getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; }), 'lobby footer («Fatto») in view');
await A.click('.cpn-foot [data-a="close-modal"]');

step('A3: the co-op bar stays in Apex');
ok(await eventually(() => A.evaluate(() => { const b = document.getElementById('coop-bar'); return !!b && !b.hidden; })), 'bar on the Apex hub');
await A.evaluate(() => window.__apex.App.go('launcher')); await waitCur(A, 'launcher');
await A.waitForTimeout(1000);
ok(await A.evaluate(() => { const b = document.getElementById('coop-bar'); return !b || b.hidden || getComputedStyle(b).display === 'none'; }), 'no co-op bar on the Baso Hub launcher');
ok(await eventually(() => A.evaluate(() => /Co-op ancora attiva/.test(document.querySelector('.modal-wrap')?.textContent || ''))), 'the host is offered to end the co-op');
await shot(A, '21-host-launcher');
await A.click('.modal-wrap [data-a="close-modal"]');
ok(await A.evaluate(() => window.__apexCoop.host.on), 'co-op still on after «Annulla»');
await A.evaluate(() => window.__apex.App.go('hub')); await waitCur(A, 'hub');
ok(await eventually(() => A.evaluate(() => { const b = document.getElementById('coop-bar'); return !!b && !b.hidden; })), 'bar back on the Apex hub');
ok(await eventually(() => B.evaluate(() => window.__apex.App.cur === 'hub'), 10000), 'the guest follows back into management');

// ---------------- 4. host drop ----------------
step('host drop: the guest gets «Host disconnesso» and saves a copy');
await A.close();
ok(await eventually(() => B.evaluate(() => !!document.querySelector('.coop-drop')), 20000, 500), 'guest shows «Host disconnesso» within 20 s');
await shot(B, '18-guest-host-dropped');
await B.click('[data-a="cd-copy"]');
await B.waitForSelector('[data-a="cd-slot"]');
const slot = hostSlot === 5 ? 4 : 5;
await B.click(`[data-a="cd-slot"][data-slot="${slot}"]`);
await waitCur(B, 'hub');
ok(await B.evaluate((s) => { try { const x = JSON.parse(localStorage.getItem('apexdynasty_save_' + s)); return !!(x && x.teams && x.drivers && x.teams[x.playerTeam]?.car && Array.isArray(x.calendar) && x.category); } catch { return false; } }, slot), `guest copy is a valid save in slot ${slot}`);
ok(await B.evaluate(() => !document.getElementById('coop-bar')), 'guest is playing alone');
await shot(B, '19-guest-alone');

await browser.close();
console.log(issues.length ? `\n${issues.length} problemi` : '\ncoop-e2e: tutto ok');
process.exit(issues.length ? 1 : 0);
