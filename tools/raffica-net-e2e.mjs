// Raffica online co-op browser test (Playwright): two pages of the same browser context play over the
// "Stesso computer" BroadcastChannel backend. The host creates a room from the Raffica menu (survival), the
// guest opens the ?join=CODE&g=raffica&local=1 link, the host starts; both are driven with virtual input
// (game.input.virt). Asserts: the guest draws the host's enemies near the host's positions, the guest's
// movement shows up in the host's simulation, a level-up is picked by both (cards clicked on each page,
// the other player's column not clickable), the results reach both pages, zero console errors.
//   npx vite build && npx vite preview --port 4695 --strictPort
//   node tools/raffica-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4695/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'raffica-net-shots';
mkdirSync(OUT, { recursive: true });
const IGNORE = /GPU stall|AudioContext|favicon|ReadPixels|WebGL: CONTEXT_LOST|WebGL: INVALID|GL_INVALID|GL_CLOSE_PATH|Automatic fallback to software|GL Driver|peerjs|0\.peerjs\.com|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL|ERR_PROXY|WebSocket|net::/i;
const issues = [];
const fail = (m) => { issues.push(m); console.log('  FAIL', m); };
const step = (m) => console.log(`  · ${m}`);
const check = (c, m) => { if (!c) fail(m); else step(`ok ${m}`); };

const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
async function newPage(tag) {
  const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.tag = tag;
  p.on('pageerror', (e) => fail(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) fail(`${tag} console: ${m.text().slice(0, 300)}`); });
  await p.addInitScript(() => {
    if (localStorage.getItem('rf-net-e2e')) return;
    localStorage.setItem('rf-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
  });
  return p;
}
// both pages share localStorage (same origin, same context: BroadcastChannel needs that), so each side's
// save and name are put in place right before that side reads them
const useSave = (p, name, st) => p.evaluate(([n, s]) => { localStorage.setItem('baso_net_name', n); localStorage.setItem('baso_raffica_v1', JSON.stringify(s)); }, [name, st]);
const save = (shell, weapon) => ({ gettoni: 500, stars: { 1: 3, 2: 3, 3: 3, 4: 3 }, kills: 50, shell, weapon, owned: { shell: ['arancio', 'menta', 'cobalto'] }, online: { mode: 'sopravvivenza' }, arena: 'serra' });
const A = await newPage('host'), B = await newPage('ospite');
const SA = save('arancio', 'chiodi'), SB = save('cobalto', 'spargi');

// ───────── host: the online page and a room
console.log('▸ Raffica online: stanza');
await A.goto(BASE + '?game=raffica');
await A.waitForSelector('.rf-menu');
await useSave(A, 'Anna', SA);
await A.evaluate(() => window.__apex.App.refresh());
await A.waitForSelector('.rf-menu [data-a=rf-mode][data-id=online]');
await A.click('.rf-menu [data-a=rf-mode][data-id=online]');
await A.waitForSelector('[data-a=rf-net-host]');
await A.screenshot({ path: `${OUT}/online-menu.png` });
await A.click('[data-a=rf-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
// guest: the share link (same computer), with its own save
await useSave(A, 'Bruno', SB);
await B.goto(BASE + `?join=${code}&g=raffica&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.waitForTimeout(500); // the guest's look arrives
await useSave(A, 'Anna', SA);
await A.screenshot({ path: `${OUT}/lobby-host.png` });
await B.screenshot({ path: `${OUT}/lobby-guest.png` });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const r = window.__raffica; return r?.game?.view && r.game.net && r.sim; }, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const info = await Promise.all([A, B].map((p) => p.evaluate(() => { const g = window.__raffica.game; return { role: g.online.role, me: g.me, n: g.sim.players.length, names: g.online.names, shells: g.o.seats.map((s) => s.shell), weapons: g.o.seats.map((s) => s.weapon) }; })));
check(info[0].role === 'host' && info[1].role === 'guest' && info[0].me === 0 && info[1].me === 1, `ruoli: ${JSON.stringify(info.map((x) => [x.role, x.me]))}`);
check(info[0].n === 2 && info[1].n === 2, 'due robot su entrambe le pagine');
check(JSON.stringify(info[0].names) === JSON.stringify(['Anna', 'Bruno']) && JSON.stringify(info[1].names) === JSON.stringify(['Anna', 'Bruno']), `nomi: ${JSON.stringify(info[1].names)}`);
check(info[1].shells[1] === 'cobalto' && info[0].shells[1] === 'cobalto' && info[0].shells[0] === 'arancio', `ognuno con la sua scocca: ${JSON.stringify(info[0].shells)}`);
check(info[0].weapons[1] === 'spargi', `l’ospite porta la sua arma: ${JSON.stringify(info[0].weapons)}`);

// both driven by virtual input; the host keeps everybody alive (the test is about the network)
await A.evaluate(() => { window.__heal = setInterval(() => { const S = window.__raffica?.sim; if (S) for (const p of S.players) { p.hp = p.maxHp; if (p.down) p.down = 0; } }, 100); });
const virt = (p, i, r) => p.evaluate(([i, r]) => { window.__raffica.game.input.virt[i] = r; }, [i, r]);
await virt(A, 0, { auto: true });
await virt(B, 1, { auto: true });
// natural level-ups: both pick the first card while we wait (the forced one later is clicked)
const autoPick = (p, i) => p.evaluate((i) => { window.__autoPick = setInterval(() => { const g = window.__raffica?.game; if (g && g.sim.state === 'choose' && g.hud.cardsOpen && window.__autoPickOn !== false) g.pickCard(i, 0); }, 300); }, i);
await autoPick(A, 0); await autoPick(B, 1);

console.log('▸ nemici');
await A.waitForFunction(() => window.__raffica.sim.ne >= 4 && window.__raffica.sim.state === 'play', null, { timeout: 30000 });
await B.waitForFunction(() => window.__raffica.sim.ne >= 4, null, { timeout: 30000 });
let close = 0, seen = 0;
for (let k = 0; k < 8; k++) {
  const [h, g] = await Promise.all([A, B].map((p) => p.evaluate(() => window.__raffica.sim.E.filter((e) => e.alive && e.spawnT <= 0).map((e) => [e.i, e.id & 1023, e.x, e.y]))));
  for (const e of g) { const o = h.find((x) => x[0] === e[0] && x[1] === e[1]); if (!o) continue; seen++; if (Math.hypot(o[2] - e[2], o[3] - e[3]) < 2) close++; }
  await A.waitForTimeout(250);
}
check(seen >= 8 && close / seen >= 0.85, `l’ospite vede i nemici vicino alle posizioni dell’host (${close}/${seen})`);
await Promise.all([A.screenshot({ path: `${OUT}/play-host.png` }), B.screenshot({ path: `${OUT}/play-guest.png` })]);

console.log('▸ movimento dell’ospite');
const hostP1 = () => A.evaluate(() => { const S = window.__raffica.sim; return { x: S.players[1].x, y: S.players[1].y, st: S.state }; });
await A.waitForFunction(() => window.__raffica.sim.state === 'play' || window.__raffica.sim.state === 'boss');
const s0 = await hostP1(), dir = s0.x > 0 ? -1 : 1;
await virt(B, 1, { mx: dir, auto: true });
await B.waitForTimeout(1200);
await virt(B, 1, { auto: true });
await B.waitForTimeout(500);
const s1 = await hostP1();
check((s1.x - s0.x) * dir > 2, `il robot dell’ospite si muove sull’host (${((s1.x - s0.x) * dir).toFixed(2)})`);
const gp = await B.evaluate(() => { const S = window.__raffica.sim; return { x: S.players[1].x, y: S.players[1].y, err: window.__raffica.game.net.err }; });
const s2 = await hostP1();
check(Math.hypot(gp.x - s2.x, gp.y - s2.y) < 1.5, `posizione prevista dall’ospite vicina a quella dell’host (${Math.hypot(gp.x - s2.x, gp.y - s2.y).toFixed(2)})`);

console.log('▸ livello: scelgono entrambi');
await Promise.all([A, B].map((p) => p.evaluate(() => { window.__autoPickOn = false; })));
await A.waitForFunction(() => window.__raffica.sim.state !== 'choose', null, { timeout: 20000 });
const cardsBefore = await A.evaluate(() => window.__raffica.sim.players.map((p) => Object.values(p.cards).reduce((a, b) => a + b, 0)));
await A.evaluate(() => { const S = window.__raffica.sim; S.level++; S.pending = 1; });
await A.waitForSelector('.rf-cards.on .rf-col[data-p="0"] .rf-card', { timeout: 10000 });
await B.waitForSelector('.rf-cards.on .rf-col[data-p="1"] .rf-card', { timeout: 10000 });
await A.waitForTimeout(900);
await Promise.all([A.screenshot({ path: `${OUT}/cards-host.png` }), B.screenshot({ path: `${OUT}/cards-guest.png` })]);
check(await A.$eval('.rf-col[data-p="1"]', (e) => e.classList.contains('other')) && await B.$eval('.rf-col[data-p="0"]', (e) => e.classList.contains('other')), 'la colonna dell’altro giocatore non si può cliccare');
await B.click('.rf-col[data-p="1"] .rf-card');
await B.waitForSelector('.rf-col[data-p="1"].done', { timeout: 5000 });
check(await A.evaluate(() => window.__raffica.sim.state === 'choose'), 'l’host aspetta la scelta dell’host stesso');
await A.click('.rf-col[data-p="0"] .rf-card');
await A.waitForFunction(() => window.__raffica.sim.state !== 'choose', null, { timeout: 10000 });
const cardsAfter = await A.evaluate(() => window.__raffica.sim.players.map((p) => Object.values(p.cards).reduce((a, b) => a + b, 0)));
check(cardsAfter[0] === cardsBefore[0] + 1 && cardsAfter[1] === cardsBefore[1] + 1, `carte scelte da entrambi (${cardsBefore} → ${cardsAfter})`);
await B.waitForFunction(() => !window.__raffica.game.hud.cardsOpen, null, { timeout: 5000 });
const gCards = await B.evaluate(() => Object.values(window.__raffica.sim.players[1].cards).reduce((a, b) => a + b, 0));
check(gCards === cardsAfter[1], `l’ospite vede la sua carta (${gCards})`);
await Promise.all([A, B].map((p) => p.evaluate(() => { window.__autoPickOn = true; })));

console.log('▸ fine partita');
await A.evaluate(() => { clearInterval(window.__heal); window.__raffica.sim.finish(true); });
await Promise.all([A.waitForSelector('.rf-res', { timeout: 15000 }), B.waitForSelector('.rf-res', { timeout: 15000 })]);
await A.waitForTimeout(600);
await Promise.all([A.screenshot({ path: `${OUT}/results-host.png` }), B.screenshot({ path: `${OUT}/results-guest.png` })]);
const res = await Promise.all([A, B].map((p) => p.evaluate(() => ({ text: document.querySelector('.rf-res')?.innerText || '', again: !!document.querySelector('[data-a=rf-net-again]'), leave: !!document.querySelector('[data-a=rf-net-leave]') }))));
check(res[0].text.includes('Bruno') && res[1].text.includes('Anna'), 'risultati condivisi con i nomi');
check(res[0].again && !res[1].again && res[1].leave, 'rivincita solo dall’host');
// rematch: the host restarts everybody
await A.click('[data-a=rf-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction(() => { const r = window.__raffica; return r?.game?.view && r.sim.state === 'intro' && !document.querySelector('.rf-res'); }, null, { timeout: 30000 })));
step('rivincita partita su entrambe le pagine');
await B.waitForFunction(() => window.__raffica.game.net?.ready, null, { timeout: 15000 });
check(true, 'l’ospite riceve di nuovo il mondo');
// the host closes the room: the guest is told
await A.evaluate(() => window.__raffica.game.togglePause(true));
await A.waitForSelector('.rf-pause [data-a=rf-net-leave]');
await A.click('.rf-pause [data-a=rf-net-leave]');
await B.waitForSelector('.rf-pause [data-a=rf-net-leave]', { timeout: 40000 });
check(/host/i.test(await B.$eval('.rf-pause', (e) => e.innerText)), 'l’ospite sa che l’host ha chiuso');
await B.click('.rf-pause [data-a=rf-net-leave]');
await B.waitForSelector('.rf-menu');

await browser.close();
console.log(issues.length ? `\n✗ ${issues.length} problemi` : '\n✓ Raffica online ok');
process.exit(issues.length ? 1 : 0);
