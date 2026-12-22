// Apex Dynasty, the first Grand Prix of a new player on a phone held sideways: the hub opens with one introduction only
// (the guided tour, not a dialog and then the tour), engineer's tips fit the screen, and the race stands still, lights
// included, until the race tour is over. Usage: node tools/apex-firstrace.mjs [baseURL]   (serve a build with "vite preview" first)
import { createRequire } from 'node:module';
const BASE = (process.argv[2] || 'http://127.0.0.1:4650/').replace(/\/?$/, '/');
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
let fails = 0; const errors = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => localStorage.setItem('apexdynasty_settings', JSON.stringify({ view3d: false, sound: false, music: false, engineSound: false, gfxTier: 'low', raceSpeed: 8 })));
const cur = (id) => page.waitForFunction((x) => window.__apex?.App?.cur === x, id, { timeout: 60000 });
const click = (s) => page.evaluate((s) => { const e = [...document.querySelectorAll(s)].find((x) => x.offsetParent && !x.disabled); e?.click(); return !!e; }, s);
const T = (f) => page.evaluate(f);
await page.goto(`${BASE}?nointro&game=apex`); await cur('menu');
await click('[data-a="nav"][data-to="newgame"]'); await cur('newgame');
for (const s of ['[data-a="next"]', '[data-a="pick-team"]', '[data-a="next"]', '[data-a="start"]']) { await page.waitForFunction((x) => [...document.querySelectorAll(x)].some((e) => e.offsetParent && !e.disabled), s); await click(s); await page.waitForTimeout(300); }
await cur('hub');
await page.waitForSelector('.tour-mask', { timeout: 20000 });
ok(!(await page.$('.modal-wrap')), 'hub: the tour opens at once, no dialog before it');
await click('.tour-card [data-t="skip"]'); await page.waitForTimeout(400);
// to the race: simulate practice and qualifying
await T(() => window.__apex.App.go('weekend', {}));
for (let i = 0; i < 40; i++) {
  if (await T(() => !!window.__race?.sim)) break;
  await T(() => { document.querySelector('.coach')?.remove(); for (const a of ['yes', 'ss-simq', 'ss-next', 'ss-simulate', 'to-quali', 'to-race']) { const b = [...document.querySelectorAll(`[data-a="${a}"]`)].find((x) => x.offsetParent && !x.disabled); if (b) { b.click(); return; } } });
  await page.waitForTimeout(700);
}
ok(await T(() => !!window.__race.sim), 'race reached');
await page.waitForSelector('.tour-mask.passive', { timeout: 20000 });
await page.waitForTimeout(6000);
const held = await T(() => ({ t: window.__race.sim.time, lights: !!document.getElementById('lights') }));
ok(held.t === 0 && !held.lights, `the race waits for its tour (sim time ${held.t}, lights ${held.lights})`);
for (let i = 0; i < 8 && await page.$('.tour-mask.passive:not(.out)'); i++) { await click('.tour-card [data-t="next"]'); await page.waitForTimeout(350); }
await page.waitForFunction(() => window.__race.sim.time > 0, null, { timeout: 30000 });
ok(await T(() => document.querySelector('.race-top').getBoundingClientRect().top >= 0), 'then the lights go out, with the page back at the top');
await page.setViewportSize({ width: 390, height: 844 });
const c = await T(() => { document.querySelector('.coach')?.remove(); const d = document.createElement('div'); d.className = 'coach'; d.style.animation = 'none'; document.body.append(d); const r = d.getBoundingClientRect(); d.remove(); return [r.left, r.right, innerWidth]; });
ok(c[0] >= 0 && c[1] <= c[2], `portrait: the tip card fits (${c.map(Math.round)})`);
// a race mounted under a dialog (the Grand Prix after a sprint) waits for the dialog
await T(() => { const A = window.__apex.App; A.go('hub', {}); A.closeModal?.(); });
await cur('hub'); await page.waitForTimeout(500);
await T(() => { const A = window.__apex.App; A.closeModal?.(); A.go('weekend', {}); A.modal('<h2>Sprint conclusa</h2><button class="btn" data-a="close-modal">Vai</button>'); }); // same tick, as finishRace does
await cur('weekend');
await page.waitForTimeout(7000);
const under = await T(() => ({ t: window.__race.sim.time, lights: !!document.getElementById('lights') }));
ok(under.t === 0 && !under.lights, `a dialog over the grid holds the start (sim time ${under.t}, lights ${under.lights})`);
await T(() => window.__apex.App.closeModal());
ok(await page.waitForFunction(() => window.__race.sim.time > 0, null, { timeout: 30000 }).then(() => true, () => false), 'and the race starts once it is closed');
if (fails) console.log(await T(() => JSON.stringify({ cur: window.__apex.App.cur, phase: window.__apex.S().weekend?.phase, sim: window.__race.sim?.time, paused: window.__race.paused, tour: !!document.querySelector('.tour-mask'), modal: document.querySelector('.modal-wrap')?.textContent.slice(0, 80), lights: !!document.getElementById('lights'), ov: !!document.getElementById('finish-overlay') })));
ok(!errors.length, `no page errors ${errors.slice(0, 3)}`);
await browser.close();
console.log(fails ? `${fails} FAILURES` : 'ALL OK');
process.exit(fails ? 1 : 0);
