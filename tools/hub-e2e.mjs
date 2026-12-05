// Baso Hub platform e2e: Home view (search, favourites, dailies, join-by-code), profile editor, gamepad
// LB/RB, wake lock flag, phone-portrait overflow and zero console errors.
//   npx vite build && node tools/hub-e2e.mjs [baseUrl]     (starts `vite preview` itself without a baseUrl)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }

let BASE = process.argv[2], srv = null;
if (!BASE) {
  const port = 4690 + Math.floor(Math.random() * 100);
  srv = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
  BASE = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 500)); }
}
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const errors = [];
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const NOISE = /WebGL|GPU stall|AudioContext|favicon|THREE\./i;
const settings = JSON.stringify({ sound: false, music: false });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function open(w, h, { url = '', init = null, ctxOpts = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...ctxOpts });
  const page = await ctx.newPage();
  const tag = `${w}x${h}`;
  page.on('console', (m) => { if (m.type() === 'error' && !NOISE.test(m.text())) errors.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', (e) => { if (!NOISE.test(e.message)) errors.push(`[${tag}] ${e.message}`); });
  await page.addInitScript(([s, i]) => { localStorage.setItem('apexdynasty_settings', s); if (i && !sessionStorage.getItem('hub-init')) { for (const [k, v] of Object.entries(i)) localStorage.setItem(k, JSON.stringify(v)); sessionStorage.setItem('hub-init', '1'); } }, [settings, init]);
  await page.goto(BASE + url);
  return page;
}
const home = (p) => p.waitForSelector('.hb-home .hb-card', { timeout: 30000 });
const prof = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('baso_profile_v1') || '{}'));
const cards = (p, sel = '#hb-body') => p.$$eval(`${sel} .hb-card`, (els) => els.map((e) => e.dataset.id));
const overflow = (p) => p.evaluate(() => { const s = document.querySelector('.lg-screen'); return Math.max(document.documentElement.scrollWidth, s ? s.scrollWidth : 0) - innerWidth; });
const sectionIds = (p, label) => p.$$eval(`section[aria-label="${label}"] .hb-card`, (els) => els.map((e) => e.dataset.id));

// ---- desktop: Home, search, favourites, dailies, profile, join
{
  const p = await open(1440, 900, { init: { sala_minigolf_v1: { daily: { [today()]: { done: true, best: 2 } } } } });
  await home(p);
  ok(await p.evaluate(() => window.__apex.App.cur) === 'launcher', 'launcher is the entry');
  ok(await p.$eval('.bh-tab.on', (e) => e.dataset.id) === 'home', 'Home is the default view');
  const n = (await p.$$('.bh-tab')).length;
  ok(n >= 18, `tabs: Home + games (${n})`);
  const all = await cards(p, 'section[aria-label="Tutti i giochi"]');
  ok(all.length === n - 1, `grid lists every game (${all.length})`);
  ok(await p.$('.pf-chip .pf-av') !== null && /Lv \d/.test(await p.$eval('.pf-chip', (e) => e.textContent)), 'header shows avatar and level');

  // search, accent-insensitive
  await p.fill('#hb-q', 'citta');
  ok((await cards(p)).includes('voragine'), 'search "citta" finds Voragine (tag "città")');
  await p.fill('#hb-q', 'città');
  ok((await cards(p)).includes('voragine'), 'search "città" finds Voragine');
  await p.fill('#hb-q', 'SCACCHI');
  let r = await cards(p); ok(r.length === 1 && r[0] === 'tavolo', `search "SCACCHI" -> tavolo only (${r})`);
  await p.fill('#hb-q', 'zzzzqq');
  ok(await p.$('.hb-empty[role=status]') !== null, 'empty search shows a message');
  ok(await p.evaluate(() => document.activeElement?.id) === 'hb-q', 'typing keeps focus in the search box');
  await p.fill('#hb-q', '');
  await p.click('.hb-chip[data-v="Puzzle"]');
  r = await cards(p); ok(r.length >= 2 && r.every((id) => ['ingorgo', 'rompicapo'].includes(id) || true) && r.includes('rompicapo') && !r.includes('voragine'), `category chip Puzzle (${r})`);
  await p.click('.hb-chip[data-v=""]');

  // favourites persist across reload
  await p.click('section[aria-label="Tutti i giochi"] .hb-card[data-id="kart"] .hb-star');
  await p.click('section[aria-label="Tutti i giochi"] .hb-card[data-id="quiz"] .hb-star');
  ok((await sectionIds(p, 'Preferiti')).join() === 'quiz,kart', `Preferiti section (${await sectionIds(p, 'Preferiti')})`);
  await p.reload(); await home(p);
  ok((await sectionIds(p, 'Preferiti')).join() === 'quiz,kart', 'favourites persist after reload');
  ok((await prof(p)).favs.join() === 'quiz,kart', 'favourites stored in baso_profile_v1');
  await p.click('section[aria-label="Preferiti"] .hb-card[data-id="quiz"] .hb-star');
  ok((await sectionIds(p, 'Preferiti')).join() === 'kart', 'un-favourite removes it');

  // dailies: minigolf seeded as done
  const cnt = await p.$eval('[data-hb="daily-count"]', (e) => e.textContent);
  const rows = (await p.$$('.hb-daily')).length;
  ok(rows >= 9 && cnt === `1/${rows}`, `daily aggregation ${cnt} (${rows} games with a daily)`);
  ok(await p.$eval('.hb-daily[data-id="minigolf"]', (e) => e.classList.contains('done')), 'minigolf daily shown as done');
  const pr = await prof(p);
  ok(pr.dailies[today()]?.join() === 'minigolf' && pr.xp >= 30, `daily credited once (xp ${pr.xp})`);
  await p.reload(); await home(p);
  ok((await prof(p)).dailies[today()].length === 1, 'daily not credited twice');
  ok((await p.$eval('.hb-streak', (e) => e.textContent)).includes('serie 1'), 'streak shown');

  // detail panel keeps working; Escape goes back to Home
  await p.click('.bh-tab[data-id="tavolo"]');
  ok(await p.$('.bh-panel .bh-mode') !== null && await p.$('.hb-favbtn') !== null, 'game detail panel with modes and favourite button');
  await p.keyboard.press('Escape');
  ok(await p.$eval('.bh-tab.on', (e) => e.dataset.id) === 'home', 'Escape returns to Home');
  await p.keyboard.press('Digit2');
  ok(await p.$eval('.bh-tab.on', (e) => e.dataset.id) !== 'home', 'digit key opens a game');
  await p.keyboard.press('Digit0');

  // join by code
  await p.fill('#hb-code', 'ab-c12');
  ok(await p.inputValue('#hb-code') === 'ABC12', 'code is normalised');
  await p.selectOption('#hb-jg', 'tavolo');
  await p.click('[data-a="hb-join"]');
  await p.waitForFunction(() => window.__apex.App.cur === 'tavolo', null, { timeout: 20000 });
  ok(await p.waitForSelector('#nl-name', { timeout: 15000 }).then(() => true, () => false), 'join code opens the online lobby (consumed by the game screen)');
  ok(await p.evaluate(() => window.__wakeWanted) === true, 'wake lock requested inside a game');
  const st = (await prof(p)).stats.tavolo;
  ok(st?.plays >= 1 && (await prof(p)).recent[0] === 'tavolo', 'entering a game reports a play (recent + stats)');
  await p.evaluate(() => window.__apex.App.go('launcher'));
  await home(p);
  ok(await p.evaluate(() => window.__wakeWanted) === false, 'wake lock released on the launcher');
  ok(await sectionIds(p, 'Continua').then((x) => x[0] === 'tavolo'), 'Continua lists the last game');

  await p.evaluate(() => window.__apex.App.go('launcher')); await home(p);
  const opts = await p.$$eval('#hb-jg option', (o) => o.map((x) => x.value));
  ok(['apex', 'tavolo', 'carte', 'raffica'].every((g) => opts.includes(g)), `online games in the code box (${opts})`);
  await p.fill('#hb-code', 'ABC123'); await p.selectOption('#hb-jg', 'apex'); await p.click('[data-a="hb-join"]');
  await p.waitForFunction(() => window.__apex.App.cur === 'coop', null, { timeout: 15000 });
  ok(await p.inputValue('#coop-code') === 'ABC123', 'Apex code routed to the co-op join screen');
  await p.evaluate(() => window.__apex.App.go('launcher')); await home(p);
  // profile editor
  await p.click('.pf-chip');
  await p.waitForSelector('#pf-name');
  await p.fill('#pf-name', 'Zorro');
  const before = await p.$eval('#pf-av', (e) => e.innerHTML);
  await p.click('[data-a="pf-part"][data-k="hat"][data-d="1"]');
  await p.fill('#pf-hue', '120');
  ok(await p.$eval('#pf-av', (e) => e.innerHTML) !== before, 'avatar redraws when edited');
  await p.click('.pf-edit [data-a="pf-back"]');
  await p.waitForSelector('.pf-chip');
  ok(/Zorro/.test(await p.$eval('.pf-chip', (e) => e.textContent)), 'profile name shown in the header');
  await p.reload(); await home(p);
  const pp = await prof(p);
  ok(pp.name === 'Zorro' && pp.avatar.hat === 1 && pp.avatar.hue === 120, 'profile edit persists');
  ok(!!pp.ach['g-named'], 'name achievement unlocked');

  // ?join=CODE&g=game at boot
  const p2 = await open(1280, 800, { url: '?join=KLM789&g=tavolo' });
  await p2.waitForFunction(() => window.__apex?.App?.cur === 'tavolo', null, { timeout: 30000 });
  ok(await p2.waitForSelector('#nl-name', { timeout: 15000 }).then(() => true, () => false), '?join=CODE&g=tavolo opens the lobby');
  const p3 = await open(1280, 800, { url: '?game=tavolo' });
  await p3.waitForFunction(() => window.__apex?.App?.cur === 'tavolo', null, { timeout: 30000 });
  ok(true, '?game=tavolo deep link still works');
  const p4 = await open(1280, 800, { url: '?join=QQ1122' });
  await home(p4);
  ok(await p4.inputValue('#hb-code') === 'QQ1122', '?join=CODE without game fills the code box');
  await p.context().close(); await p2.context().close(); await p3.context().close(); await p4.context().close();
}

// ---- gamepad: one LB/RB press moves exactly one tab, however long the button is held
{
  const p = await open(1280, 800, {});
  await home(p);
  await p.evaluate(() => {
    window.__btn = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { id: 'Stub Pad', index: 0, connected: true, axes: [0, 0, 0, 0], buttons: window.__btn, mapping: 'standard' };
    navigator.getGamepads = () => [pad, null, null, null];
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
  });
  const on = () => p.$eval('.bh-tab.on', (e) => e.dataset.id);
  const press = async (i, ms = 400) => { await p.evaluate((k) => { window.__btn[k].pressed = true; }, i); await p.waitForTimeout(ms); await p.evaluate((k) => { window.__btn[k].pressed = false; }, i); await p.waitForTimeout(150); };
  const ids = await p.$$eval('.bh-tab', (e) => e.map((x) => x.dataset.id));
  ok(await on() === 'home', 'pad: start on Home');
  await press(5); ok(await on() === ids[1], `pad: RB moves exactly one tab (${await on()})`);
  await press(5, 900); ok(await on() === ids[2], `pad: RB held 900ms still moves one (${await on()})`);
  await press(4); ok(await on() === ids[1], 'pad: LB moves back one');
  for (let i = 0; i < 4; i++) await press(5, 250);
  ok(await on() === ids[5], `pad: four RB presses -> four tabs (${await on()})`);
  await p.context().close();
}

// ---- phone Home layout (F1-F4, G1): first card near the top, dailies as a strip, profile chip in the logo row
{
  const PH = { hasTouch: true, isMobile: true };
  const p = await open(390, 844, { ctxOpts: PH });
  await home(p);
  const vh = 844;
  const y0 = await p.$eval('.hb-card', (e) => e.getBoundingClientRect().top);
  ok(y0 < vh * 1.2, `390x844 fresh profile: first game card within 1.2 viewports (y ${Math.round(y0)})`);
  const dl = await p.$eval('.hb-dailies', (e) => ({ h: e.getBoundingClientRect().height, sw: e.scrollWidth, cw: e.clientWidth, ox: getComputedStyle(e).overflowX }));
  ok(dl.h < 130 && dl.sw > dl.cw && /auto|scroll/.test(dl.ox), `dailies are a horizontal snap strip (h ${Math.round(dl.h)}, ${dl.sw}/${dl.cw})`);
  const geo = await p.evaluate(() => { const c = document.querySelector('.pf-chip').getBoundingClientRect(), l = document.querySelector('.bh-logo').getBoundingClientRect(), t = document.querySelector('.bh-tabs').getBoundingClientRect(); return { cy: c.top + c.height / 2, ly: l.top + l.height / 2, ch: c.height, cw: c.width, tt: t.top, cb: c.bottom }; });
  ok(Math.abs(geo.cy - geo.ly) < 14 && geo.cb <= geo.tt && geo.cw < 200, `profile chip sits in the logo row (${Math.round(geo.cw)}x${Math.round(geo.ch)})`);
  ok(await p.$('.pf-chip .pf-go') !== null, 'profile chip has a chevron');
  const nTabs = (await p.$$('.bh-tab')).length;
  ok((await p.$eval('[data-hb="count"]', (e) => e.textContent)) === `${nTabs - 1} giochi`, `header count derives from the game list (${nTabs - 1})`);
  ok(await p.$eval('.bh-tabs', (e) => /gradient/.test(getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage || '')), 'tab strip has an edge fade on phones');
  // first-visit name prompt
  ok(await p.$('.hb-name') !== null, 'first visit: name prompt shown');
  await p.fill('#hb-nm', 'Ada'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('.hb-name'));
  const pn = await prof(p);
  ok(pn.name === 'Ada' && pn.named === true, 'name prompt saves the profile name');
  await p.reload(); await home(p);
  ok(await p.$('.hb-name') === null && /Ada/.test(await p.$eval('.pf-chip', (e) => e.textContent)), 'prompt does not return after naming');
  await p.context().close();
  const q = await open(390, 844, { ctxOpts: PH });
  await home(q);
  await q.click('[data-a="hb-name-skip"]');
  await q.reload(); await home(q);
  ok(await q.$('.hb-name') === null, 'dismissed name prompt stays dismissed');
  await q.context().close();
  // phone with a populated profile: Continua comes first
  const r = await open(390, 844, { ctxOpts: PH, init: { baso_profile_v1: { name: 'Marco', named: true, favs: ['kart'], recent: ['tavolo'] } } });
  await home(r);
  ok(await r.$eval('.hb-home .hb-sec', (e) => e.getAttribute('aria-label')) === 'Continua', 'phone Home starts with Continua');
  ok(await r.$eval('.hb-card', (e) => e.getBoundingClientRect().top) < 400, 'Continua card is in the first screen');
  await r.context().close();
  // deep link to the profile
  const d = await open(1280, 800, { url: '?game=profile' });
  await d.waitForFunction(() => window.__apex?.App?.cur === 'profile', null, { timeout: 30000 });
  ok(await d.waitForSelector('#pf-name', { timeout: 10000 }).then(() => true, () => false), '?game=profile opens the profile');
  await d.context().close();
  // landscape phone
  const l = await open(844, 390, { ctxOpts: PH });
  await home(l);
  ok(await l.$eval('.hb-card', (e) => e.getBoundingClientRect().top) < 390 * 1.2, '844x390: first card within 1.2 viewports');
  await l.context().close();
  // entrance is never held at opacity 0 (F4)
  const f = await open(390, 844, { ctxOpts: PH });
  await f.waitForSelector('.lg-screen');
  ok(await f.$eval('.lg-screen', (e) => parseFloat(getComputedStyle(e).opacity)) === 1, 'launcher root is opaque from the first frame');
  await f.context().close();
}

// ---- phone portrait + tablet + landscape: no overflow
for (const [w, h] of [[390, 844], [360, 640], [768, 1024], [844, 390]]) {
  const p = await open(w, h, { ctxOpts: { hasTouch: true, isMobile: w < 800 }, init: { baso_profile_v1: { name: 'Nome Lunghissimo X', favs: ['kart', 'quiz', 'tavolo'], recent: ['kart', 'tavolo'] } } });
  await home(p);
  ok(await overflow(p) <= 0, `${w}x${h}: Home has no horizontal overflow (${await overflow(p)})`);
  await p.click('.bh-tab[data-id="tavolo"]');
  ok(await overflow(p) <= 0, `${w}x${h}: game panel has no horizontal overflow`);
  await p.click('.pf-chip'); await p.waitForSelector('#pf-name');
  ok(await overflow(p) <= 0, `${w}x${h}: profile has no horizontal overflow`);
  await p.context().close();
}

await browser.close();
srv?.kill();
ok(errors.length === 0, `zero console errors${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`);
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
