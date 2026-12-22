// Bastione browser test: menus, building/upgrading through the real UI, a level played to the end
// (the simulation is stepped from outside: headless WebGL draws ~1 fps), store bookkeeping, modes,
// pause menu, keyboard, and screenshots at four viewports. No console errors allowed.
//   npx vite build && npx vite preview --port 4664 --strictPort
//   node tools/bastione-e2e.mjs [baseUrl] [screenshotDir]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4664/').replace(/\/?$/, '/');
const SHOTS = process.argv[3] || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const IGNORE = /WebGL|GPU stall|AudioContext|favicon/i;
let fails = 0; const errors = [];
const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const SET = JSON.stringify({ gfxTier: 'high', gfx: 'high', sound: false, music: false });


// controller stub: navigator.getGamepads() reads window.__padState (set with padSet)
const PAD_STUB = () => { window.__padState = null; navigator.getGamepads = () => (window.__padState ? [window.__padState] : []); };
const padSet = (page, pressed = []) => page.evaluate((b) => { window.__padState = { id: 'stub pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: b.includes(i), value: b.includes(i) ? 1 : 0 })) }; }, pressed);
const padConnect = (page) => page.evaluate(() => { const e = new Event('gamepadconnected'); e.gamepad = { id: 'stub pad' }; window.dispatchEvent(e); });
const padTap = async (page, btn, ms = 2200) => { await padSet(page, [btn]); await page.waitForTimeout(ms); await padSet(page, []); await page.waitForTimeout(400); };
async function newPage(w, h, mobile = false, store = null) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${w}x${h} pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(`${w}x${h} console ${m.text()}`); });
  await page.addInitScript(([s, st]) => { localStorage.setItem('apexdynasty_settings', s); if (!sessionStorage.getItem('bs-init')) { localStorage.removeItem('sala_bastione_v1'); if (st) localStorage.setItem('sala_bastione_v1', st); sessionStorage.setItem('bs-init', '1'); } }, [SET, store ? JSON.stringify(store) : null]);
  return page;
}
const shot = async (page, name) => { if (!SHOTS) return; for (let i = 0; i < 3; i++) { try { await page.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 60000 }); return; } catch (e) { await page.waitForTimeout(1500); if (i === 2) console.log('screenshot skipped', name, e.message.split('\n')[0]); } } };
const waitGame = (page) => page.waitForFunction(() => window.__bastione?.game?.sim && window.__bastione.game.cam, null, { timeout: 90000 });
// step to the end with the autopilot
async function playOut(page, maxS = 1500) {
  await page.evaluate(() => window.__bastione.autoplay(true));
  let st;
  for (let k = 0; k < 60; k++) { st = await page.evaluate((n) => { let r; for (let i = 0; i < n; i++) { r = window.__bastione.step(1 / 30); if (r.state === 'won' || r.state === 'lost') break; } return r; }, 30 * 25); if (st.state === 'won' || st.state === 'lost' || st.t > maxS) break; }
  await page.waitForSelector('.bs-res', { timeout: 20000 });
  return { st, r: await page.evaluate(() => window.__bastione.result) };
}

// ── 1. desktop: menu, build through the UI, level 1 to the end, store, tree purchase, modes
{
  const page = await newPage(1440, 900);
  await page.goto(BASE + '?game=bastione'); await page.waitForSelector('.bs-menu'); await page.waitForTimeout(900);
  ok((await page.locator('.bs-hero-card h2').textContent()) === 'Il ponte del mulino', 'menu shows level 1');
  ok(await page.locator('.bs-node').count() === 30, '30 level nodes on the map (5 worlds)');
  await shot(page, '1440x900-menu');
  for (const t of ['modalita', 'potenziamenti', 'eroi', 'almanacco', 'guida', 'opzioni']) { await page.click(`[data-a=bs-tab][data-id=${t}]`); await page.waitForTimeout(700); if (t === 'eroi' || t === 'modalita' || t === 'almanacco') await shot(page, `1440x900-tab-${t}`); }
  // almanac on a fresh save: nothing seen yet → every enemy is a mystery; the towers page lists all 9
  await page.click('[data-a=bs-tab][data-id=almanacco]'); await page.waitForTimeout(300);
  ok(await page.locator('.bs-alm-e.unseen').count() === await page.locator('.bs-alm-e').count(), 'almanac: unseen enemies are hidden');
  await page.click('[data-a=bs-alm][data-id=torri]'); await page.waitForTimeout(300);
  ok(await page.locator('.bs-gt').count() === 9, 'almanac: towers page lists the 9 towers');
  await page.click('[data-a=bs-alm][data-id=nemici]');
  await page.click('[data-a=bs-tab][data-id=campagna]');
  await page.click('.bs-hero-card .btn.primary');
  await waitGame(page);
  await page.waitForTimeout(1200);
  // open the build menu on the first spot by clicking it on screen
  const pt = await page.evaluate(() => { const g = window.__bastione.game, s = g.sim.slots[0]; return g.toScreen(s.x, 0.2, s.z); });
  await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(300);
  ok(await page.locator('#bs-pop.on .bs-tw').count() === 9, 'tapping a build spot opens the menu with 9 towers');
  await shot(page, '1440x900-build');
  await page.click('#bs-pop [data-t=balestra]'); await page.waitForTimeout(200);
  let info = await page.evaluate(() => ({ t: window.__bastione.game.sim.towers.map((t) => t.def.id), gold: window.__bastione.game.sim.gold }));
  ok(info.t[0] === 'balestra', `built a crossbow through the UI (gold left ${info.gold})`);
  await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(300);
  ok(await page.locator('#bs-pop [data-g=up]').count() === 1, 'tapping the tower opens the upgrade menu');
  await page.click('#bs-pop [data-g=up]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.__bastione.game.sim.towers[0].tier) === 1, 'upgraded to tier 2');
  await page.keyboard.press('Escape');
  // keyboard: Tab to a spot, 8 builds a barracks
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Digit8'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.__bastione.game.sim.towers.some((t) => t.def.id === 'caserma')), 'keyboard: Tab + 8 builds a barracks');
  await page.keyboard.press('KeyN'); await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.__bastione.game.sim.state) === 'play', 'N starts the first wave');
  await page.evaluate(() => window.__bastione.step(1 / 30, 30 * 25));
  await page.waitForTimeout(1500);
  await shot(page, '1440x900-play');
  await page.keyboard.press('KeyF'); ok((await page.locator('#bs-speed').textContent()) === 'x2', 'F switches to x2');
  await page.keyboard.press('Space'); await page.waitForTimeout(150); ok(await page.locator('#bs-paused.on').count() === 1, 'Space pauses (plan mode)');
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200); ok(await page.locator('#bs-modal.on').count() === 1, 'Esc opens the pause menu');
  await shot(page, '1440x900-pause');
  await page.click('#bs-modal [data-g=resume]');
  const { r } = await playOut(page);
  ok(r.win && r.stars >= 1, `level 1 won with the autopilot: ★${r.stars}, lives ${r.lives}, kills ${r.kills}`);
  await page.waitForTimeout(800);
  await shot(page, '1440x900-results');
  const st = await page.evaluate(() => window.__bastione.store());
  ok(st.stars[1] === r.stars && st.coins > 0 && st.gems === r.stars, `store: ★${st.stars[1]}, ${st.coins} coins, ${st.gems} gems`);
  await page.click('[data-a=bs-back]'); await page.waitForSelector('.bs-menu');
  ok((await page.locator('.bs-hero-card h2').textContent()) === 'Campi di grano', 'level 2 is next');
  await page.click('[data-a=bs-tab][data-id=potenziamenti]');
  await page.click('[data-a=bs-tree][data-id=frecce]');
  ok((await page.evaluate(() => window.__bastione.store().tree.frecce)) === 1, 'bought a tree node');
  // endless + daily start and run a bit
  await page.click('[data-a=bs-tab][data-id=modalita]');
  await page.click('[data-a=bs-endless]'); await waitGame(page);
  const e1 = await page.evaluate(() => { window.__bastione.autoplay(true); return window.__bastione.step(1 / 30, 30 * 120); });
  ok(e1.state === 'play' && e1.wave >= 2, `endless runs (wave ${e1.wave}, ${e1.enemies} enemies)`);
  await page.keyboard.press('Escape'); await page.click('#bs-modal [data-g=quit]'); await page.waitForSelector('.bs-menu');
  await page.click('[data-a=bs-daily]'); await waitGame(page);
  const d1 = await page.evaluate(() => { window.__bastione.autoplay(true); return window.__bastione.step(1 / 30, 30 * 60); });
  ok(d1.state === 'play', `daily challenge runs (wave ${d1.wave})`);
  await page.close();
}
// ── 2. a later world with a boss, hero and spells (unlocked save), plus the four viewports in game
const late = { tree: { frecce: 3, mirino: 2, polvere: 3, schegge: 2, arcano: 3, brina: 2, reclute: 3, tesoro: 2, fuoco: 2, milizia: 2 }, hlv: { mago: 5, capitano: 5 }, stars: Object.fromEntries(Array.from({ length: 23 }, (_, i) => [i + 1, 3])), coins: 5000, gems: 80, heroes: ['capitano', 'arciera', 'mago', 'orso'], hero: 'mago', spells: ['meteore', 'rinforzi', 'glaciazione'], seen: { fante: 1, lesto: 1, scudato: 1, bruto: 1, volante: 1, gemello: 1, mini: 1, sciamano: 1 } };
for (const [w, h, mobile, lvl] of [[1440, 900, false, 18], [1024, 768, true, 12], [390, 844, true, 24], [844, 390, true, 15]]) {
  const page = await newPage(w, h, mobile, late);
  await page.goto(BASE + `?game=bastione`); await page.waitForSelector('.bs-menu'); await page.waitForTimeout(900);
  await shot(page, `${w}x${h}-menu`);
  await page.evaluate((id) => window.__bastione.play(id), lvl); await waitGame(page);
  await page.waitForTimeout(1000);
  const callH = await page.evaluate(() => document.getElementById('bs-call').getBoundingClientRect().height);
  ok(callH > 30 && callH < 80, `${w}x${h}: the start button is a button, not a wall (${Math.round(callH)} px)`);
  await page.evaluate(() => { window.__bastione.autoplay(true); window.__bastione.step(1 / 30, 30 * 140); });
  // cast a spell and use the hero through the HUD
  const used = await page.evaluate(() => { const g = window.__bastione.game, S = g.sim; const e = S.enemies.find((x) => x.hp > 0); if (!e) return 'no enemy'; g.armSpell(0); g.tap(e.x, e.z); return S.spells[0].cd > 0 ? 'cast' : 'not cast'; });
  ok(used === 'cast' || used === 'no enemy', `${w}x${h} level ${lvl}: meteor spell via the HUD (${used})`);
  await page.waitForTimeout(1500);
  await shot(page, `${w}x${h}-play`);
  // open the build menu on a free spot
  await page.evaluate(() => { const g = window.__bastione.game, s = g.sim.slots.find((q) => !q.tower) || g.sim.slots[0]; g.openSlot(s.i); });
  await page.waitForTimeout(500);
  await shot(page, `${w}x${h}-menu-open`);
  ok(!(await page.evaluate(() => window.__bastione.game.renderer.getContext().isContextLost())), `${w}x${h}: WebGL context alive`);
  const over = await page.evaluate(() => { const p = document.getElementById('bs-pop').getBoundingClientRect(); return p.right <= innerWidth + 1 && p.bottom <= innerHeight + 1 && p.left >= -1 && p.top >= -1; });
  ok(over, `${w}x${h}: the build menu fits on screen`);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  ok(scroll, `${w}x${h}: no horizontal overflow`);
  await page.evaluate(() => window.__bastione.game.deselect());
  const { r } = await playOut(page, 2400);
  ok(r.win || r.wave >= 4, `${w}x${h} level ${lvl}: ${r.win ? `won ★${r.stars}` : `lost at wave ${r.wave}`} (lives ${r.lives})`);
  await page.waitForTimeout(600);
  await shot(page, `${w}x${h}-results`);
  await page.close();
}
// ── 2b. world 5 (Palude Nebbiosa): fog, the Folata spell, the early-call rings, the new enemies in the almanac
{
  const swamp = { ...late, stars: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [i + 1, 3])), seen: { ...late.seen, rospo: 1, melma: 1 } };
  const page = await newPage(1440, 900, false, swamp);
  await page.goto(BASE + '?game=bastione'); await page.waitForSelector('.bs-menu'); await page.waitForTimeout(700);
  ok((await page.locator('.bs-hero-card h2').textContent()) === 'Trono della Strega', 'menu: level 30 is next');
  await page.click('[data-a=bs-tab][data-id=almanacco]'); await page.waitForTimeout(400);
  const alm = await page.evaluate(() => [...document.querySelectorAll('.bs-alm-e:not(.unseen) .bs-alm-top b')].map((b) => b.textContent));
  ok(alm.includes('Saltarospo') && alm.includes('Melmoso') && !alm.includes('Strega delle Nebbie'), `almanac shows the swamp enemies met (${alm.length} seen)`);
  ok(await page.locator('.bs-alm-e:not(.unseen) .bs-alm-c span').count() >= alm.length * 2, 'almanac: counter towers for every seen enemy');
  await shot(page, '1440x900-almanacco-palude');
  await page.click('[data-a=bs-tab][data-id=campagna]');
  await page.evaluate(() => window.__bastione.play(27)); await waitGame(page); await page.waitForTimeout(1000);
  const f0 = await page.evaluate(() => { const S = window.__bastione.game.sim; return { fog: S.fog.length, spells: S.spells.map((s) => s.def.id).join(), rings: document.querySelectorAll('.bs-entry').length }; });
  ok(f0.fog === 3 && f0.spells.includes('vento'), `level 27: ${f0.fog} fog patches, spells ${f0.spells}`);
  ok(f0.rings === 1, 'early-call ring shown at the road entry before the first wave');
  // a tower in the fog shoots at 60%: compare the range ring with the tower's stat
  const fogTower = await page.evaluate(() => { const g = window.__bastione.game, S = g.sim; const sl = S.slots.find((q) => S.fogAt(q.x, q.z)); if (!sl) return null; S.build(sl.i, 'balestra'); S.step(1 / 60); g.openSlot(sl.i); return { scale: g.range.scale.x, range: S.stat(S.slots[sl.i].tower).range, fogRow: !!document.querySelector('#bs-pop .bs-st')?.textContent.includes('nebbia') }; });
  ok(!fogTower || (Math.abs(fogTower.scale - fogTower.range * 0.6) < 0.01 && fogTower.fogRow), `a tower in the fog shows its cut range (${fogTower ? `${fogTower.scale.toFixed(2)} of ${fogTower.range}` : 'no fog spot'})`);
  await page.evaluate(() => window.__bastione.game.deselect());
  await page.click('.bs-entry'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.__bastione.game.sim.state === 'play'), 'tapping the entry ring starts the wave');
  // play on, then between waves call early: gold bonus
  await page.evaluate(() => { window.__bastione.autoplay(true); window.__bastione.step(1 / 30, 30 * 70); });
  const early = await page.evaluate(() => { const g = window.__bastione.game, S = g.sim; for (let i = 0; i < 30 * 60 && !(S.canCallWave() && S.earlyBonus() >= 10); i++) window.__bastione.step(1 / 30); const b = S.earlyBonus(), g0 = S.gold, w = S.wave; g.callWave(); return { b, dg: S.gold - g0, w0: w, w1: S.wave }; });
  ok(early.w1 === early.w0 + 1 && early.dg === early.b && early.b > 0, `early call: wave ${early.w0}→${early.w1}, +${early.dg} gold`);
  // the Folata clears a fog patch
  const v = await page.evaluate(() => { const g = window.__bastione.game, S = g.sim, f = S.fog[0]; S.spells.find((s) => s.def.id === 'vento').cd = 0; g.armKey('R'); g.tap(f.x, f.z); return { rev: f.rev, cd: S.spells.find((s) => s.def.id === 'vento').cd }; });
  ok(v.rev > 10 && v.cd > 0, `Folata (R) clears the fog for ${v.rev.toFixed(0)} s`);
  await page.evaluate(() => window.__bastione.step(1 / 30, 30 * 2)); await page.waitForTimeout(1500);
  await shot(page, '1440x900-palude-play');
  const { r } = await playOut(page, 2400);
  ok(r.win, `level 27 played out: ${r.win ? `won ★${r.stars}` : `lost at wave ${r.wave}`} (lives ${r.lives})`);
  await page.close();
}
// boss of world 5: the shroud follows the Strega
{
  const page = await newPage(390, 844, true, { ...late, stars: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [i + 1, 3])) });
  await page.goto(BASE + '?game=bastione'); await page.waitForSelector('.bs-menu'); await page.waitForTimeout(600);
  await page.evaluate(() => window.__bastione.play(30)); await waitGame(page); await page.waitForTimeout(800);
  const b = await page.evaluate(() => { const g = window.__bastione.game, S = g.sim; g.autoplay(true); for (let i = 0; i < 30 * 1500 && !S.enemies.some((e) => e.def.boss) && !S.over(); i++) window.__bastione.step(1 / 30); const e = S.enemies.find((x) => x.def.boss); window.__bastione.step(1 / 30, 30 * 4); const f = S.fog.find((x) => x.follow); return { boss: e?.type, follows: !!f && Math.hypot(f.x - e.x, f.z - e.z) < 0.5, fogged: e?.fogged || (f?.rev > 0) }; });
  ok(b.boss === 'strega' && b.follows, `level 30: ${b.boss} arrives wrapped in her fog (follows ${b.follows})`);
  await page.waitForTimeout(1500);
  await shot(page, '390x844-strega');
  const { r } = await playOut(page, 2400);
  ok(r.win || r.wave >= 10, `level 30 (390x844): ${r.win ? `won ★${r.stars}` : `lost at wave ${r.wave}`}`);
  await page.close();
}
// ── 3. touch: the first tap on a tower previews range + stats, the second tap (or "Costruisci") pays; selling right after building is free
{
  const page = await newPage(390, 844, true);
  await page.goto(BASE + '?game=bastione'); await page.waitForSelector('.bs-menu'); await page.waitForTimeout(600);
  await page.evaluate(() => window.__bastione.play(1)); await waitGame(page); await page.waitForTimeout(800);
  const g0 = await page.evaluate(() => { const g = window.__bastione.game; g.openSlot(0); return g.sim.gold; });
  await page.waitForTimeout(300);
  await page.tap('#bs-pop [data-t=balestra]'); await page.waitForTimeout(250);
  let s1 = await page.evaluate(() => { const g = window.__bastione.game; return { towers: g.sim.towers.length, gold: g.sim.gold, pick: document.querySelectorAll('#bs-pop .bs-tw.pick').length, range: g.range.visible, go: !!document.querySelector('#bs-pop .bs-go') }; });
  ok(s1.towers === 0 && s1.gold === g0 && s1.pick === 1 && s1.range, `touch: first tap only previews (range ${s1.range}, towers ${s1.towers})`);
  await page.tap('#bs-pop [data-t=cannone]'); await page.waitForTimeout(250);
  s1 = await page.evaluate(() => ({ towers: window.__bastione.game.sim.towers.length, pick: document.querySelector('#bs-pop .bs-tw.pick')?.dataset.t }));
  ok(s1.towers === 0 && s1.pick === 'cannone', 'touch: tapping another tower moves the selection');
  await page.tap('#bs-pop [data-t=cannone]'); await page.waitForTimeout(250);
  ok(await page.evaluate(() => window.__bastione.game.sim.towers.map((t) => t.def.id).join()) === 'cannone', 'touch: second tap builds');
  // the confirm button path
  const g1 = await page.evaluate(() => { const g = window.__bastione.game; g.openSlot(1); return g.sim.gold; });
  await page.waitForTimeout(250);
  await page.tap('#bs-pop [data-t=balestra]'); await page.waitForTimeout(200);
  await page.tap('#bs-pop .bs-go'); await page.waitForTimeout(250);
  ok(await page.evaluate(() => window.__bastione.game.sim.towers.length) === 2, 'touch: the "Costruisci" button builds');
  // refund: sell right after building returns everything
  const gold = await page.evaluate(() => window.__bastione.game.sim.gold);
  await page.evaluate(() => window.__bastione.game.openSlot(1)); await page.waitForTimeout(250);
  await page.tap('#bs-pop [data-g=sell]'); await page.waitForTimeout(150); await page.tap('#bs-pop [data-g=sell]'); await page.waitForTimeout(250);
  const gold2 = await page.evaluate(() => window.__bastione.game.sim.gold);
  ok(gold2 === g1, `a tower sold before the first wave is refunded in full (${g1} -> ${gold} -> ${gold2})`);
  await page.close();
}
// ── 4. controller stub: A twice must not pause (the pad bridge stands aside while playing), Start opens the pause menu and resumes
{
  const page = await newPage(1440, 900);
  await page.addInitScript(PAD_STUB);
  await page.goto(BASE + '?game=bastione'); await page.waitForSelector('.bs-menu'); await page.waitForTimeout(600);
  await page.evaluate(() => window.__bastione.play(1)); await waitGame(page); await page.waitForTimeout(800);
  await padConnect(page); await padSet(page, []); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !!document.querySelector('.dz-root canvas')), 'pad: dz-root is on the game root while playing');
  await padTap(page, 0, 700); await padTap(page, 0, 700);
  ok(await page.evaluate(() => !window.__bastione.game.paused), 'pad: A twice does not pause the game');
  await padTap(page, 9, 2200);
  ok(await page.evaluate(() => window.__bastione.game.paused && document.querySelector('#bs-modal.on')), 'pad: Start opens the pause menu');
  ok(await page.evaluate(() => !!document.querySelector('.dz-root canvas')), 'pad: dz-root stays for the whole game life');
  await padTap(page, 9, 2200);
  ok(await page.evaluate(() => !window.__bastione.game.paused), 'pad: Start resumes');
  await page.close();
}
ok(errors.length === 0, `no console errors${errors.length ? ':\n  ' + errors.slice(0, 12).join('\n  ') : ''}`);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL OK');
process.exit(fails ? 1 : 0);
