// Cingoli online browser test (Playwright): two pages of the same browser context play over the "Stesso computer"
// BroadcastChannel backend. The host creates a Battaglia room from the Cingoli menu (empty seats filled by CPUs),
// the guest opens the ?join=CODE&g=cingoli&local=1 link, the host starts. Asserts: both pages run the same 4-tank
// match, the guest's arena and CPU positions follow the host, the guest's driving, shots and mines reach the host's
// sim, the results reach both pages, the host's rematch (switched to Squadre 2 contro 2) restarts both,
// the guest is told when the host closes the room, zero console errors.
//   npx vite build && npx vite preview --port 4791 --strictPort
//   node tools/cingoli-net-e2e.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4791/').replace(/\/?$/, '/');
const OUT = process.argv[3] || 'cingoli-net-shots';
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
    if (localStorage.getItem('cg-net-e2e')) return;
    localStorage.setItem('cg-net-e2e', '1');
    localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfxTier: 'low', gfx: 'low', sound: false, music: false }));
    localStorage.setItem('baso_cingoli_v1', JSON.stringify({ mode: 'online', arena: 0, target: 2, online: { kind: 'battaglia', cpu: true, sides: 'contro' } }));
  });
  return p;
}
const setName = (p, n) => p.evaluate((n) => localStorage.setItem('baso_net_name', n), n);
const A = await newPage('host'), B = await newPage('ospite');

console.log('▸ Cingoli online: stanza');
await A.goto(BASE + '?game=cingoli');
await A.waitForSelector('.cg-menu [data-a=cg-net-host]');
await setName(A, 'Anna');
await A.waitForTimeout(700);
await A.screenshot({ path: `${OUT}/online-menu.png` });
await A.click('[data-a=cg-net-host]');
await A.waitForSelector('.nl-code[data-code]');
const code = await A.$eval('.nl-code[data-code]', (e) => e.dataset.code);
step(`stanza ${code}`);
await setName(A, 'Bruno');
await B.goto(BASE + `?join=${code}&g=cingoli&local=1`);
await B.waitForSelector('.nl-seat.me', { timeout: 30000 });
await A.waitForSelector('#nl-start:not([disabled])', { timeout: 20000 });
await A.screenshot({ path: `${OUT}/lobby-host.png` });
await A.click('#nl-start');
const ready = (p) => p.waitForFunction(() => { const r = window.__cingoli; return r?.game?.raf && r.game.net && r.sim; }, null, { timeout: 60000 });
await Promise.all([ready(A), ready(B)]);
const about = (p) => p.evaluate(() => { const g = window.__cingoli.game; return { role: g.online.role, me: g.me, n: g.sim.tanks.length, names: g.seatInfo.map((s) => s.name), teams: g.seatInfo.map((s) => s.team), arena: g.sim.name, seed: g.seed, mode: g.o.mode }; });
const info = await Promise.all([A, B].map(about));
check(info[0].role === 'host' && info[1].role === 'guest' && info[0].me === 0 && info[1].me === 1, `ruoli: ${JSON.stringify(info.map((x) => [x.role, x.me]))}`);
check(info[0].n === 4 && info[1].n === 4, `quattro carri su entrambe le pagine (due CPU): ${info[0].n}/${info[1].n}`);
check(info[0].names[0] === 'Anna' && info[1].names[1] === 'Bruno' && info[0].arena === info[1].arena && info[0].seed === info[1].seed, `stessa partita: ${JSON.stringify(info.map((x) => [x.names, x.arena]))}`);

console.log('▸ il mondo segue l’host');
await A.waitForFunction(() => window.__cingoli.sim.state === 'play', null, { timeout: 20000 });
await A.waitForTimeout(2500);
let near = 0, tot = 0, same = 0;
for (let k = 0; k < 6; k++) {
  const [h, g] = await Promise.all([A, B].map((p) => p.evaluate(() => { const S = window.__cingoli.sim; return { P: S.tanks.map((q) => [q.x, q.y, q.alive]), c: Array.from(S.cells).join('') }; })));
  for (const i of [2, 3]) { if (!h.P[i][2] || !g.P[i][2]) continue; tot++; if (Math.hypot(h.P[i][0] - g.P[i][0], h.P[i][1] - g.P[i][1]) < 1.2) near++; }
  let d = 0; for (let j = 0; j < h.c.length; j++) if (h.c[j] !== g.c[j]) d++; if (d <= 3) same++;
  await A.waitForTimeout(300);
}
check(tot >= 4 && near / tot >= 0.8, `le CPU dell’host sono nello stesso punto sull’ospite (${near}/${tot})`);
check(same >= 5, `le casse distrutte coincidono (${same}/6)`);
await Promise.all([A.screenshot({ path: `${OUT}/play-host.png` }), B.screenshot({ path: `${OUT}/play-guest.png` })]);

console.log('▸ comandi dell’ospite');
// host: nobody can be hit, the CPUs stay where they are, so the guest drives and shoots safely
await A.evaluate(() => {
  const S = window.__cingoli.sim;
  for (const t of S.tanks) if (!t.alive) { t.alive = true; t.hp = 1; }
  window.__freeze = setInterval(() => { for (const t of S.tanks) { t.inv = 9; if (t.pi >= 2) { t.cd = 9; t.mineCd = 9; } } }, 30);
});
await A.waitForTimeout(300);
const hostP1 = () => A.evaluate(() => { const S = window.__cingoli.sim, t = S.tanks[1]; return { x: t.x, y: t.y, shells: S.shells.filter((s) => s.owner === 1).length, shots: t.shots, mines: S.mines.filter((m) => m.owner === 1).length, alive: t.alive }; });
const virt = (r) => B.evaluate((r) => { window.__cingoli.game.input.virt[1] = r ? { mx: 0, my: 0, ax: 0, ay: 0, tr: 0, fire: false, mine: false, ...r } : null; }, r);
const s0 = await hostP1();
const dir = await A.evaluate(() => { const S = window.__cingoli.sim, t = S.tanks[1]; let best = [1, 0], bl = -1; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { let l = 0; while (l < 6 && !S.solid(t.x + dx * (l + 0.6), t.y + dy * (l + 0.6))) l++; if (l > bl) { bl = l; best = [dx, dy]; } } return best; });
await virt({ mx: dir[0], my: dir[1] });
await B.waitForTimeout(900);
await virt({});
await B.waitForTimeout(400);
const s1 = await hostP1();
check(Math.hypot(s1.x - s0.x, s1.y - s0.y) > 0.5, `il carro dell’ospite si muove sull’host (${Math.hypot(s1.x - s0.x, s1.y - s0.y).toFixed(2)})`);
await virt({ ax: dir[0], ay: dir[1], fire: true });
await B.waitForTimeout(120);
await virt({ ax: dir[0], ay: dir[1] });
await A.waitForTimeout(400);
const s2 = await hostP1();
check(s2.shots > s1.shots, `il colpo dell’ospite arriva all’host (${s1.shots} → ${s2.shots})`);
await A.evaluate(() => { window.__cingoli.sim.tanks[1].mines = 2; });
await A.waitForTimeout(200);
await virt({ mine: true });
await B.waitForTimeout(150);
await virt({});
await A.waitForTimeout(300);
const s3 = await hostP1();
check(s3.mines >= 1, `la mina dell’ospite arriva all’host (${s3.mines})`);
await B.waitForFunction(() => window.__cingoli.sim.mines.some((m) => m.owner === 1), null, { timeout: 3000 }).then(() => step('ok l’ospite vede la sua mina')).catch(() => fail('l’ospite non vede la mina'));
await B.screenshot({ path: `${OUT}/mine-guest.png` });
await virt(null);

console.log('▸ fine della partita');
await A.evaluate(() => {
  clearInterval(window.__freeze); const S = window.__cingoli.sim;
  S.mines.length = 0; S.wins[0] = S.o.rounds - 1;
  for (const t of S.tanks) { t.inv = 0; t.shield = 0; }
  for (let i = 1; i < 4; i++) if (S.tanks[i].alive) { S.tanks[i].hp = 1; S.hitTank(S.tanks[i], 0, S.tanks[i].x, S.tanks[i].y); }
});
await Promise.all([A.waitForSelector('.cg-res', { timeout: 20000 }).catch(() => fail('host: niente risultati')), B.waitForSelector('.cg-res', { timeout: 20000 }).catch(() => fail('ospite: niente risultati'))]);
await Promise.all([A.screenshot({ path: `${OUT}/res-host.png` }), B.screenshot({ path: `${OUT}/res-guest.png` })]);
const res = await Promise.all([A, B].map((p) => p.evaluate(() => ({ h: document.querySelector('.cg-res h2')?.textContent, rows: [...document.querySelectorAll('.cg-rank li')].map((e) => e.textContent).join('|') }))));
check(res[0].h === res[1].h && /Anna/.test(res[0].h) && res[0].rows === res[1].rows, `stesso risultato: ${JSON.stringify(res)}`);
check(!!(await A.$('[data-a=cg-net-again]')) && !(await B.$('[data-a=cg-net-again]')), 'solo l’host può avviare la rivincita');
// both pages share one localStorage here (same context), so only check that the match was recorded
const stB = await B.evaluate(() => JSON.parse(localStorage.getItem('baso_cingoli_v1')));
check(stB.games >= 1 && stB.rounds >= 1, `partita registrata (${stB.games} partite, ${stB.rounds} round)`);

console.log('▸ rivincita a squadre');
const seed0 = info[0].seed;
await A.evaluate(() => { const p = JSON.parse(localStorage.getItem('baso_cingoli_v1')); p.online.kind = 'squadre'; p.online.sides = 'contro'; localStorage.setItem('baso_cingoli_v1', JSON.stringify(p)); });
await A.click('[data-a=cg-net-again]');
await Promise.all([A, B].map((p) => p.waitForFunction((s) => { const g = window.__cingoli?.game; return g?.raf && g.net && g.seed !== s && !document.querySelector('.cg-res'); }, seed0, { timeout: 30000 }))).catch(() => fail('la rivincita non riparte su entrambe le pagine'));
const info2 = await Promise.all([A, B].map(about));
check(info2[0].seed === info2[1].seed && info2[0].mode === 'squadre' && info2[1].mode === 'squadre', `rivincita a squadre con lo stesso seme: ${JSON.stringify(info2.map((x) => [x.mode, x.seed]))}`);
check(info2[1].me === 2 && info2[1].teams[2] === 1 && info2[0].teams[0] === 0 && info2[0].names[2] === 'Bruno', `squadre divise: Anna nei Blu, Bruno nei Rossi (${JSON.stringify(info2[0].names)})`);
await A.waitForFunction(() => window.__cingoli.sim.state === 'play', null, { timeout: 20000 });
// the host records how far tank 3 gets from where it started while the guest drives it (down, then up)
await A.evaluate(() => { const t = window.__cingoli.sim.tanks[2], x0 = t.x, y0 = t.y; window.__far = 0; window.__farT = setInterval(() => { window.__far = Math.max(window.__far, Math.hypot(t.x - x0, t.y - y0)); window.__dead = !t.alive; }, 20); });
await B.evaluate(() => { window.__cingoli.game.input.virt[2] = { mx: 0, my: 1, ax: 0, ay: 0, tr: 0, fire: false, mine: false }; });
await B.waitForTimeout(700);
await B.evaluate(() => { window.__cingoli.game.input.virt[2] = { mx: 0, my: -1, ax: 0, ay: 0, tr: 0, fire: false, mine: false }; });
await B.waitForTimeout(700);
await B.evaluate(() => { window.__cingoli.game.input.virt[2] = null; });
const far = await A.evaluate(() => { clearInterval(window.__farT); return [window.__far, window.__dead]; });
check(far[1] || far[0] > 0.5, `in squadre l’ospite guida il carro 3 (${far[0].toFixed(2)})`);
await Promise.all([A.screenshot({ path: `${OUT}/rematch-host.png` }), B.screenshot({ path: `${OUT}/rematch-guest.png` })]);

console.log('▸ l’host esce');
await A.evaluate(() => window.__cingoli.game.togglePause(true));
await A.click('[data-a=cg-net-leave]');
await B.waitForSelector('.cg-pause h2', { timeout: 20000 }).then(async () => check(/interrotta/i.test(await B.textContent('.cg-pause h2')), 'l’ospite viene avvisato')).catch(() => fail('l’ospite non viene avvisato della chiusura'));
await B.screenshot({ path: `${OUT}/closed-guest.png` });

await browser.close();
if (issues.length) { console.log('ISSUES:\n' + issues.join('\n')); process.exit(1); }
console.log('cingoli-net-e2e: all good');
