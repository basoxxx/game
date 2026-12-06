// Festa Baso — phones as controllers, browser test (Playwright). One browser context: the TV page hosts the
// room and two "phone" pages join it through the BroadcastChannel backend (?join=CODE&g=festa&local=1):
// join with a name, automatic seats (G1 / G2), character change from the phone, dice rolled from each phone,
// a minigame (Mini voragine) where the phone's stick moves its player, a mash (press counter) check,
// an item picked with the phone's stick and used with A, the «come si gioca» ready-up from the phones,
// a phone reload and a phone leaving and coming back (seat kept), portrait and landscape screenshots,
// zero console errors on every page. The TV's loop is held and stepped by the test (headless WebGL crawls).
//   npx vite build && npx vite preview --port 4672 --strictPort      (or: cd dist && python3 -m http.server 4672)
//   node tools/festa-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4672/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'festa-net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);
const check = (ok, m) => { if (!ok) fail(m); else step(`ok: ${m}`); };

const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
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
  if (sessionStorage.getItem('fn-init')) return; sessionStorage.setItem('fn-init', '1');
  localStorage.clear();
  localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
  const seats = ['baso', 'lella', 'pina', 'tito'].map((c, i) => ({ char: c, hat: 'nessuno', dev: 'cpu' }));
  localStorage.setItem('baso_festa_v1', JSON.stringify({ v: 1, coins: 0, owned: { chars: ['baso', 'lella', 'pina', 'tito'], hats: ['nessuno', 'festa'] }, seats, opts: { n: 2, rounds: 5, target: 3, diff: 1, flat: false, minis: ['voragine'] }, stats: {} }));
});
await TV.goto(BASE + '?game=festa');
await TV.waitForFunction(() => window.__apex?.App);
await TV.evaluate(() => window.__apex.App.go('festa', { page: 'board' }));
await TV.waitForSelector('[data-a=fz-net-open]');
await TV.click('[data-a=fz-net-open]');
await TV.waitForSelector('.fz-ncode[data-code]');
const code = await TV.$eval('.fz-ncode[data-code]', (e) => e.dataset.code);
await TV.waitForSelector('#fz-nqr svg', { timeout: 10000 }).catch(() => fail('QR non disegnato'));
step(`stanza ${code}`);

const seats = () => TV.evaluate(() => JSON.parse(localStorage.getItem('baso_festa_v1')).seats.map((s) => s.dev));

// ───────── two phones join (portrait and landscape)
const P1 = await newPage('tel1', { width: 390, height: 844 });
const P2 = await newPage('tel2', { width: 844, height: 390 });
async function join(p, name) {
  await p.goto(BASE + `?join=${code}&g=festa&local=1`);
  await p.waitForSelector('#fp-name');
  await p.fill('#fp-name', name);
  await p.click('[data-fp=go]');
  await p.waitForSelector('.fp-tag', { timeout: 20000 });
}
await join(P1, 'Anna');
await P1.waitForFunction(() => document.querySelector('.fp-tag')?.textContent === 'G1', null, { timeout: 10000 }).catch(() => {});
await join(P2, 'Bruno');
await P2.waitForFunction(() => document.querySelector('.fp-tag')?.textContent === 'G2', null, { timeout: 10000 }).catch(() => {});
check((await P1.textContent('.fp-tag')) === 'G1' && (await P2.textContent('.fp-tag')) === 'G2', `posti automatici G1 / G2 (${await P1.textContent('.fp-tag')} / ${await P2.textContent('.fp-tag')})`);
const sd = await seats();
check(sd[0] === 'net0' && sd[1] === 'net1', `dispositivi dei posti: ${sd.join(',')}`);
await TV.waitForFunction(() => document.querySelectorAll('.fz-nslot.on').length === 2, null, { timeout: 10000 }).catch(() => fail('la TV non mostra 2 telefoni collegati'));
await TV.screenshot({ path: `${OUT}/tv-setup.png` });
await P1.screenshot({ path: `${OUT}/tel1-lobby-portrait.png` });
await P2.screenshot({ path: `${OUT}/tel2-lobby-landscape.png` });

// character change from the phone
const ch0 = await TV.evaluate(() => JSON.parse(localStorage.getItem('baso_festa_v1')).seats[0].char);
await P1.click('[data-fp=char][data-d="1"]');
await TV.waitForFunction((c) => JSON.parse(localStorage.getItem('baso_festa_v1')).seats[0].char !== c, ch0, { timeout: 8000 }).catch(() => {});
const ch1 = await TV.evaluate(() => JSON.parse(localStorage.getItem('baso_festa_v1')).seats[0].char);
check(ch1 !== ch0, `personaggio cambiato dal telefono (${ch0} → ${ch1})`);
await P1.waitForFunction(() => /Sei G1/.test(document.querySelector('.fp-info h2')?.textContent || ''), null, { timeout: 8000 }).catch(() => fail('il telefono non mostra il posto G1'));

// ───────── start the party on the TV
await TV.click('[data-a=fz-start]');
await TV.waitForFunction(() => window.__festa?.state?.()?.ph === 'board', null, { timeout: 30000 });
await TV.evaluate(() => { window.__festa.hold = true; });
const S = () => TV.evaluate(() => window.__festa.state());
const run = (sec) => TV.evaluate((s) => window.__festa.run(s), sec);
const names = await TV.evaluate(() => window.__festa.players.map((p) => p.name));
check(/Anna/.test(names[0]) && /Bruno/.test(names[1]), `nomi dei telefoni nella festa: ${names.join(' / ')}`);

// press A on a phone: a real pointer on the big button
async function tapA(p) { const b = await p.$('[data-fz-in=A]'); const r = await b.boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down(); await p.waitForTimeout(80); await p.mouse.up(); }
async function rollFrom(p, i) {
  await p.waitForFunction(() => document.querySelector('.fp-info h2')?.textContent === 'Tocca a te!', null, { timeout: 15000 }).catch(() => fail(`${p.tag}: niente «Tocca a te!»`));
  const before = (await S()).board;
  check(before.phase === 'roll' && before.turn === i, `turno di G${i + 1} (${JSON.stringify(before)})`);
  await tapA(p);
  for (let k = 0; k < 40; k++) { await run(0.05); await TV.waitForTimeout(25); const s = await S(); if (s.board.phase !== 'roll' || s.board.turn !== i) break; }
  const dice = await TV.evaluate(() => window.__festa.B.dice);
  const s = await S();
  check(dice > 0 && (s.board.phase !== 'roll' || s.board.turn !== i), `G${i + 1} tira il dado dal telefono (dado ${dice})`);
}
await P1.screenshot({ path: `${OUT}/tel1-turn.png` });
await rollFrom(P1, 0);
for (let k = 0; k < 80; k++) { const s = await S(); if (s.board.turn === 1 && s.board.phase === 'roll' && !(await TV.evaluate(() => window.__festa.rolling || window.__festa.busy))) break; if (s.menu?.owner === 0) await TV.evaluate(() => window.__festa.menuPick(window.__festa.menu.opts.length - 1)); await run(0.25); await TV.waitForTimeout(10); }
await run(0.2); await TV.waitForTimeout(300); await run(0.2);
// an item from the phone: G2 has the thief's glove, moves the menu with the stick (keys on the phone page) and uses it with A
{
  await TV.evaluate(() => { const f = window.__festa; f.B.players[1].items = ['ladro']; f.B.players[0].coins = 25; f.B.players[1].coins = 3; f.menu = null; f.boardTurn(); });
  for (let k = 0; k < 20 && !(await P2.evaluate(() => /Guanto/.test(document.querySelector('.fp-hint')?.textContent || ''))); k++) { await TV.waitForTimeout(160); await TV.evaluate(() => window.__festa.step(0, false)); }
  check(/Guanto del ladro/.test(await P2.textContent('.fp-hint')), `menu degli oggetti sul telefono: «${await P2.textContent('.fp-hint')}»`);
  await P2.screenshot({ path: `${OUT}/tel2-items.png` });
  await P2.keyboard.down('KeyD');
  for (let k = 0; k < 30 && (await TV.evaluate(() => window.__festa.menu?.k)) !== 1; k++) { await run(0.05); await TV.waitForTimeout(25); }
  await P2.keyboard.up('KeyD');
  check((await TV.evaluate(() => window.__festa.menu?.k)) === 1, 'la levetta del telefono sposta il cursore del menu');
  for (let k = 0; k < 20 && !(await P2.evaluate(() => /Guanto/.test(document.querySelector('[data-fz-in=A] span')?.textContent || ''))); k++) { await TV.waitForTimeout(160); await TV.evaluate(() => window.__festa.step(0, false)); }
  check(/Guanto/.test(await P2.textContent('[data-fz-in=A] span')), `tasto A del telefono = oggetto scelto («${await P2.textContent('[data-fz-in=A] span')}»)`);
  await tapA(P2);
  for (let k = 0; k < 20 && !(await TV.evaluate(() => window.__festa.B.used)); k++) { await run(0.05); await TV.waitForTimeout(25); }
  const co = await TV.evaluate(() => window.__festa.B.players.map((p) => p.coins));
  check(co[0] === 17 && co[1] === 11, `guanto del ladro dal telefono: monete ${co}`);
  await run(1.5); await TV.waitForTimeout(200); await run(0.1);
}
await rollFrom(P2, 1);

// ───────── the minigame: Mini voragine, phone 1's stick pushes its hole to the right
for (let k = 0; k < 120; k++) { const s = await S(); if (s.ph === 'mini') break; if (s.menu) await TV.evaluate(() => window.__festa.menuPick(window.__festa.menu.opts.length - 1)); await run(0.25); await TV.waitForTimeout(10); }
// «come si gioca»: the phones ask to ready up, the countdown starts as soon as both pressed A
{
  await run(0.8);
  for (let k = 0; k < 20 && !(await P1.evaluate(() => /Pronto/.test(document.querySelector('[data-fz-in=A] span')?.textContent || ''))); k++) { await TV.waitForTimeout(160); await TV.evaluate(() => window.__festa.step(0, false)); }
  check(/Pronto/.test(await P1.textContent('[data-fz-in=A] span')), `il telefono chiede «Pronto!» (${await P1.textContent('[data-fz-in=A] span')})`);
  await TV.evaluate(() => window.__festa.step(0, true)); await TV.screenshot({ path: `${OUT}/tv-intro.png` });
  await P1.screenshot({ path: `${OUT}/tel1-ready.png` });
  const s0 = await S();
  check(s0.mph === 'intro' && !s0.counting, `la TV aspetta i giocatori (${JSON.stringify(s0.ready)})`);
  await tapA(P1); await tapA(P2);
  for (let k = 0; k < 20 && !(await S()).counting; k++) { await run(0.05); await TV.waitForTimeout(25); }
  const s1 = await S();
  check(s1.counting && s1.ready.every(Boolean), `pronti dai telefoni: conto alla rovescia (${JSON.stringify(s1.ready)})`);
}
for (let k = 0; k < 120; k++) { const s = await S(); if (s.ph === 'mini' && s.mph === 'play') break; await run(0.25); await TV.waitForTimeout(10); }
let s = await S();
check(s.ph === 'mini' && s.mini === 'voragine' && s.mph === 'play', `minigioco in corso (${s.mini} ${s.mph})`);
await P1.waitForFunction(() => /Mini voragine/i.test(document.querySelector('.fp-info h2')?.textContent || ''), null, { timeout: 8000 }).catch(() => fail('il telefono non mostra il minigioco'));
const hint = await P1.textContent('.fp-hint');
check(/Levetta/.test(hint), `suggerimento sul telefono: «${hint}»`);
const x0 = await TV.evaluate(() => window.__festa.sim.h.map((h) => h.x));
{
  const z = await P1.$('.fp-stick'); const r = await z.boundingBox();
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  await P1.mouse.move(cx, cy); await P1.mouse.down(); await P1.mouse.move(cx + 40, cy, { steps: 3 }); await P1.mouse.move(cx + 90, cy, { steps: 3 });
  await TV.waitForFunction(() => window.__festa.input.virt[0].x > 0.5, null, { timeout: 5000 }).catch(() => fail('la levetta del telefono non arriva alla TV'));
  for (let k = 0; k < 8; k++) { await run(0.2); await TV.waitForTimeout(30); }
  await P1.screenshot({ path: `${OUT}/tel1-stick.png` });
  await P1.mouse.up();
}
await TV.evaluate(() => window.__festa.step(0, true)); await TV.screenshot({ path: `${OUT}/tv-mini.png` });
const x1 = await TV.evaluate(() => window.__festa.sim.h.map((h) => h.x));
check(x1[0] - x0[0] > 3, `il telefono muove il giocatore: G1 x ${x0[0].toFixed(1)} → ${x1[0].toFixed(1)} (G2 ${x0[1].toFixed(1)} → ${x1[1].toFixed(1)})`);
await TV.waitForFunction(() => window.__festa.input.virt[0].x === 0, null, { timeout: 5000 }).catch(() => fail('levetta rilasciata ma la TV la vede ancora'));

// mash: presses faster than the TV's frames are still counted (press counter)
{
  const n0 = await TV.evaluate(() => window.__festa.input.virt[1].n || 0);
  for (let k = 0; k < 6; k++) { await P2.keyboard.down('Space'); await P2.keyboard.up('Space'); await P2.keyboard.down('KeyK'); await P2.keyboard.up('KeyK'); }
  await TV.waitForFunction((n) => (window.__festa.input.virt[1].n || 0) >= n + 12, n0, { timeout: 5000 }).catch(() => {});
  const n1 = await TV.evaluate(() => window.__festa.input.virt[1].n || 0);
  check(n1 - n0 === 12, `12 pressioni rapide A/B contate (${n1 - n0})`);
  const edges = await TV.evaluate(() => { const f = window.__festa, out = { x: 0, y: 0, a: false, ap: false }; f.input.prevN[1] = f.input.virt[1].n - 3; f.input.read(1, out); return out.ap; });
  check(edges, 'una raffica tra due frame dà comunque il fronte di pressione');
}

// ───────── a phone reloads mid-game: same seat back
await P2.reload();
await P2.waitForFunction(() => document.querySelector('.fp-tag')?.textContent === 'G2', null, { timeout: 20000 }).catch(() => fail('dopo il ricaricamento il telefono 2 non torna G2'));
let pads = await TV.evaluate(() => (window.__festa.net.pads || []).map((p) => p && { name: p.name, connected: p.connected }));
check(pads.filter(Boolean).length === 2 && pads[1]?.connected && pads[1]?.name === 'Bruno', `ricaricamento: posto mantenuto ${JSON.stringify(pads)}`);

// ───────── a phone leaves (Esci) and comes back with the link
await P2.click('[data-fp=exit]');
await TV.waitForFunction(() => window.__festa.net.pads[1] && !window.__festa.net.pads[1].connected, null, { timeout: 15000 }).catch(() => fail('l’uscita del telefono 2 non arriva alla TV'));
await run(0.3); await TV.waitForTimeout(200); await run(0.1);
const warn = await TV.$eval('.fz-netwarn', (e) => (e.hidden ? '' : e.textContent));
check(/G2/.test(warn) && warn.includes(code.slice(0, 3)), `avviso sulla TV: «${warn}»`);
await TV.evaluate(() => window.__festa.step(0, true)); await TV.screenshot({ path: `${OUT}/tv-phone-off.png` });
await P2.goto(BASE + `?join=${code}&g=festa&local=1`);
await P2.waitForSelector('#fp-name'); await P2.click('[data-fp=go]');
await P2.waitForFunction(() => document.querySelector('.fp-tag')?.textContent === 'G2', null, { timeout: 20000 }).catch(() => fail('rientrando il telefono 2 non torna G2'));
pads = await TV.evaluate(() => (window.__festa.net.pads || []).map((p) => p && { name: p.name, connected: p.connected }));
check(pads.filter(Boolean).length === 2 && pads[1]?.connected, `rientro: posto mantenuto ${JSON.stringify(pads)}`);
await run(0.3); await TV.waitForTimeout(200); await run(0.1);
check(await TV.$eval('.fz-netwarn', (e) => e.hidden), 'avviso sparito al rientro');

// ───────── to the results: «Continua» from a phone
for (let k = 0; k < 200; k++) { s = await S(); if (s.ph === 'result' && s.waiting) break; await run(0.5); await TV.waitForTimeout(5); }
s = await S();
check(s.ph === 'result', `risultati del minigioco (${s.ph})`);
// the TV's loop is held: give it a frame now and then so it sends the phones their screen
for (let k = 0; k < 30 && !(await P1.evaluate(() => /posto/.test(document.querySelector('.fp-info h2')?.textContent || ''))); k++) { await TV.waitForTimeout(160); await TV.evaluate(() => window.__festa.step(0, false)); }
check(/posto/.test(await P1.textContent('.fp-info h2')), `piazzamento sul telefono: «${await P1.textContent('.fp-info h2')}» · ${await P1.textContent('.fp-hint')}`);
await P1.screenshot({ path: `${OUT}/tel1-result.png` });
await tapA(P1);
for (let k = 0; k < 20; k++) { await run(0.05); await TV.waitForTimeout(20); s = await S(); if (s.ph === 'board') break; }
check(s.ph === 'board' && s.board.round === 2, `«Continua» dal telefono: di nuovo sul tabellone, turno ${s.board?.round}`);

// pause from the phone
await P1.click('[data-fp=pause]');
await TV.waitForFunction(() => window.__festa.paused, null, { timeout: 5000 }).catch(() => fail('pausa dal telefono non arriva'));
await run(0.3); await TV.waitForTimeout(200); await run(0.1);
await P1.waitForFunction(() => document.querySelector('[data-fp=pause]')?.textContent === 'Riprendi', null, { timeout: 5000 }).catch(() => fail('il telefono non mostra «Riprendi»'));
await P1.click('[data-fp=pause]');
await TV.waitForFunction(() => !window.__festa.paused, null, { timeout: 5000 }).catch(() => fail('ripresa dal telefono non arriva'));

// leaving the festa closes the room: the phones are told
await TV.evaluate(() => window.__festa.hooks.onExit('hub'));
await P1.waitForSelector('[data-fp=retry]', { timeout: 15000 }).catch(() => fail('il telefono non si accorge che la TV ha chiuso'));
await P1.screenshot({ path: `${OUT}/tel1-closed.png` });

await browser.close();
console.log(issues.length ? `\n${issues.length} problemi:\n${issues.join('\n')}` : '\nOK: nessun problema');
process.exit(issues.length ? 1 : 0);
