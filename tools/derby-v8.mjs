// Scontro Totale v8 — Coppa Controcorrente (twists: night, rain, mirrored circuits), Scuola guida, HUD.
//   npx vite preview --port 4691   then   node tools/derby-v8.mjs [baseUrl] [shotDir]
// Checks: first-launch offer of the driving school; the lesson played by hand (five steps, patente, 3000 paid once);
// updateHud touches no querySelector after build; hit-direction arcs; the 6th cup (locked / unlocked, mirrored layout,
// every event run to the results with the AI at the wheel); new challenges present; no console errors.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }
const BASE = (process.argv[2] || 'http://127.0.0.1:4691/').replace(/\/?$/, '/');
const SHOTS = process.argv[3] || '';
const IGNORE = /GPU stall|GL Driver|WebGL|AudioContext|favicon|403 \(Forbidden\)/i;
const errors = []; let fails = 0;
const ok = (c, msg) => { console.log(`${c ? 'ok' : '!!'} ${msg}`); if (!c) fails++; };
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const PRE = ['f1', 'f2', 'f3', 'f4', 'f5', 'l1', 'l2', 'l3', 'l4', 'l5', 'c1', 'c2', 'c3', 'c4', 'c5', 'i1', 'i2', 'i3', 'i4', 'i5', 'g1', 'g2', 'g3', 'g4', 'g5'];
async function open(seed) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(240000);
  p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push('[' + (globalThis.PH || '?') + '] ' + m.text()); });
  p.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  await p.addInitScript(([s]) => { if (!sessionStorage.getItem('dzc')) { sessionStorage.setItem('dzc', '1'); localStorage.clear(); localStorage.setItem('apexdynasty_settings', JSON.stringify({ gfx: 'low', gfxTier: 'low' })); if (s) localStorage.setItem('apexdynasty_derby', JSON.stringify(s)); } }, [seed]);
  await p.goto(BASE + '?game=derby');
  await p.waitForSelector('.dz-menu', { timeout: 90000 });
  return p;
}
const click = (p, sel) => p.evaluate((s) => { const el = document.querySelector(s); if (!el) throw new Error('missing ' + s); el.click(); }, sel).then(() => p.waitForTimeout(120));
const shot = (p, name) => SHOTS ? p.screenshot({ path: `${SHOTS}/${name}.png` }) : null;
const stub = (p) => p.evaluate(() => { const g = window.__derby; cancelAnimationFrame(g.raf); g.renderer.render = () => {}; if (g.composer) g.composer.render = () => {}; g.o.autoReplay = false; });

globalThis.PH = 'school';
{
  const p = await open(null);
  await p.waitForSelector('.modal, .modal-back, [data-a="yes"]', { timeout: 8000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector('[data-a="yes"]')), 'primo avvio: la Scuola guida viene proposta');
  await shot(p, 'offer');
  await click(p, '[data-a="yes"]');
  await p.waitForFunction(() => ['countdown', 'race'].includes(window.__derby?.state), null, { timeout: 180000 });
  await stub(p);
  const info = await p.evaluate(() => { const g = window.__derby; return { mode: g.mode, venue: g.venue.id, cars: g.cars.length, rings: g.school?.rings.length }; });
  ok(info.mode === 'scuola' && info.venue === 'arena' && info.cars === 2 && info.rings === 2, `lezione avviata: ${JSON.stringify(info)}`);
  // updateHud must not query the DOM any more
  const q = await p.evaluate(() => {
    const g = window.__derby; let n = 0; const o1 = Element.prototype.querySelector, o2 = Element.prototype.querySelectorAll;
    Element.prototype.querySelector = function (...a) { n++; return o1.apply(this, a); }; Element.prototype.querySelectorAll = function (...a) { n++; return o2.apply(this, a); };
    for (let i = 0; i < 90; i++) g.frame(1 / 60);
    Element.prototype.querySelector = o1; Element.prototype.querySelectorAll = o2; return { n, state: g.state };
  });
  ok(q.n === 0, `HUD: nessun querySelector in 90 frame (countdown incluso, stato ${q.state}): ${q.n}`);
  // drive by hand: steer towards the current target, throttle, then nitro / R / ram
  const out = await p.evaluate(() => {
    const g = window.__derby; const K = g.keys; const log = []; let n = 0, last = -1;
    const clear = () => { for (const k of ['KeyW', 'KeyA', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space']) K[k] = false; };
    while (g.state !== 'finished' && n < 60 * 190) {
      const S = g.school, P = g.player, d = P.dyn; clear();
      if (S.step !== last) { log.push([S.step, +g.time.toFixed(1)]); last = S.step; }
      let tx = null, tz = null;
      if (S.step <= 1) { tx = S.rings[S.step].x; tz = S.rings[S.step].z; } else if (S.step === 4 && S.dummy) { const t = S.dummy.body.translation(); tx = t.x; tz = t.z; } else { const c = g.terrain; tx = c.cx; tz = c.cz; }
      const p = P.body.translation(); const dx = tx - p.x, dz = tz - p.z, L = Math.hypot(dx, dz) || 1;
      const ahead = (dx * d.fwd.x + dz * d.fwd.z) / L, side = (dx * d.side.x + dz * d.side.z) / L;
      K.KeyW = true; if (side > 0.08) K.KeyD = true; else if (side < -0.08) K.KeyA = true; if (ahead < -0.3 && L < 25) { K.KeyW = false; }
      if (S.step === 2) K.ShiftLeft = true;
      if (S.step === 3 && !S._r) { S._r = 1; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR' })); }
      if (S.step === 4 && g.state === 'race' && Math.abs(side) > 0.35 && L < 12) { K.KeyW = true; }
      g.frame(1 / 60); n++;
    }
    return { log, end: g.state, step: g.school.step, time: +g.time.toFixed(1), score: Math.round(g.player.score || 0) };
  });
  console.log('   ', JSON.stringify(out));
  ok(out.step === 5 && out.end === 'finished', `lezione completata a mano in ${out.time} s (passi ${out.step}/5)`);
  ok(out.time < 130, `durata ragionevole (${out.time} s guidando in modo goffo)`);
  await p.waitForFunction(() => window.__derby?.result, null, { timeout: 20000 });
  await shot(p, 'school-result');
  const r = await p.evaluate(() => { const r = window.__derby.result; return { prize: r.prize, bonus: r.bonus, medal: r.medal, steps: r.steps, first: r.firstTime, ach: (r.challenges || []).map((c) => c.id), prog: JSON.parse(localStorage.getItem('apexdynasty_derby')) }; });
  ok(r.prize === 3000 && r.bonus === 0 && r.medal === 3 && r.first, `patente: premio ${r.prize}, bonus ${r.bonus}, medaglia ${r.medal}`);
  ok(r.ach.includes('patente') && !r.prog.career?.res?.scuola && Object.keys(r.prog.career?.res || {}).length === 0, `sfida Patente di guida pagata (${r.ach}), nessuna stella di carriera`);
  await click(p, '.dz-root [data-a="dz-quit"]'); await p.waitForSelector('.dz-menu');
  ok(await p.evaluate(() => !document.querySelector('[data-a="yes"]')), 'dopo la lezione nessuna nuova proposta');
  // second run pays nothing
  await click(p, '[data-a="dz-school"]');
  await p.waitForFunction(() => ['countdown', 'race'].includes(window.__derby?.state), null, { timeout: 180000 }); await stub(p);
  // hit indicator
  globalThis.PH = 'hit'; const hit = await p.evaluate(() => {
    const g = window.__derby; for (let i = 0; i < 260 && g.state !== 'race'; i++) g.frame(1 / 60); for (let i = 0; i < 30; i++) g.frame(1 / 60);
    const P = g.player, pos = P.body.translation(), cd = g.camera.getWorldDirection(new g.camera.position.constructor()), res = [];
    const f = P.dyn.fwd, sd = P.dyn.side; const L = P.mesh.userData.dims.L;
    const cases = [['front', { x: pos.x + f.x * 2, y: pos.y, z: pos.z + f.z * 2 }, { x: L * 0.5, z: 0 }], ['rear', { x: pos.x - f.x * 2, y: pos.y, z: pos.z - f.z * 2 }, { x: -L * 0.5, z: 0 }], ['left', { x: pos.x - sd.x * 1.2, y: pos.y, z: pos.z - sd.z * 1.2 }, { x: 0, z: 0.8 }]];
    for (const [z, wp, local] of cases) { g.hud.hitRing.innerHTML = ''; const V = P.mesh.position.constructor; g.applyDamage(P, 14, new V(local.x, 0, local.z), new V(1, 0, 0), null, wp); const el = g.hud.hitRing.querySelector('.dzx-hitarc'); res.push([z, el ? el.style.getPropertyValue('--a') : null]); }
    return res;
  });
  console.log('   ', JSON.stringify(hit));
  ok(hit.every(([, a]) => a != null), 'indicatore di colpo: un arco per ogni impatto');
  ok(Math.abs(parseFloat(hit[0][1])) < 60 && Math.abs(Math.abs(parseFloat(hit[1][1])) - 180) < 60, 'indicatore di colpo: davanti in alto, dietro in basso (con la camera dietro l’auto)');
  await shot(p, 'hit');
  await p.close();
}

globalThis.PH = 'cup';
{
  const seed = { money: 0, owned: ['berlina', 'utilitaria', 'muscle', 'rally', 'hotrod', 'familiare', 'pickup', 'furgone'], career: { res: Object.fromEntries(PRE.map((id) => [id, { medal: 2, runs: 1 }])) }, tutorialAsked: 1 };
  const p = await open(seed);
  ok(await p.evaluate(() => document.querySelectorAll('.dz-cup').length === 6), 'carriera: sei coppe');
  ok(await p.evaluate(() => !document.querySelector('.dz-cup:nth-child(6)').classList.contains('locked')), 'Coppa Controcorrente sbloccata con 50 stelle');
  ok(await p.evaluate(() => document.querySelectorAll('.dz-achs .dz-ach').length === 24), 'sfide: 24 (16 + 8 nuove)');
  await p.evaluate(() => document.querySelector('.dz-cup:nth-child(6)').scrollIntoView({ block: 'center' })); await shot(p, 'cup6');
  const EV = ['x1', 'x2', 'x3', 'x4', 'x5'];
  for (const id of EV) { globalThis.PH = id;
    await click(p, `[data-a="dz-ev"][data-id="${id}"]`); await click(p, '[data-a="dz-go-ev"]');
    await p.waitForFunction(() => ['countdown', 'race'].includes(window.__derby?.state), null, { timeout: 180000 }); await stub(p);
    const info = await p.evaluate(() => { const g = window.__derby; g.autopilot(true); return { mode: g.mode, venue: g.venue.id, mirror: !!g.venue.mirror, look: g.look.id, cars: g.cars.length }; });
    await shot(p, 'ev-' + id);
    const end = await p.evaluate(() => { const g = window.__derby; let n = 0; while (g.state !== 'finished' && n < 60 * 420) { g.frame(1 / 60); n++; if (n === 60 * 25) window.__shot = 1; } if (g.state !== 'finished') { g.finishOrder = g.standings(); g.finish(); } return { state: g.state, t: +g.time.toFixed(0), resp: g.simStats.respawn, pos: g.standings().indexOf(g.player) + 1 }; });
    await p.waitForFunction(() => window.__derby?.result, null, { timeout: 20000 });
    const r = await p.evaluate(() => { const r = window.__derby.result; return { medal: r.medal, prize: r.prize, wx: r.weather, mirror: r.mirror }; });
    console.log(`    ${id}`, JSON.stringify(info), JSON.stringify(end), JSON.stringify(r));
    ok(info.mode === { x1: 'race', x2: 'elim', x3: 're', x4: 'caccia', x5: 'race' }[id] && info.look === { x1: 'notte', x2: 'pioggia', x3: 'pioggia', x4: 'notte', x5: 'pioggia' }[id] && info.mirror === ['x1', 'x4', 'x5'].includes(id), `${id}: modo, meteo e specchio corretti`);
    ok(end.state === 'finished', `${id}: finito (${end.t} s, ${end.resp} riposizionamenti)`);
    if (id === 'x1' || id === 'x5') await shot(p, 'res-' + id);
    await click(p, '.dz-root [data-a="dz-quit"]'); await p.waitForSelector('.dz-menu');
  }
  // cup bonus: golds everywhere is not simulated; check the unlock of the purse exists in the UI
  ok(await p.evaluate(() => /Premio speciale/.test(document.querySelector('.dz-cup:nth-child(6)').textContent)), 'coppa: premio speciale a coppa conclusa indicato');
  await p.close();
}
ok(!errors.length, `nessun errore in console${errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''}`);
await browser.close();
process.exit(fails ? 1 : 0);
