// Festa Baso — a live party session: one Stage (WebGL renderer) for the board, every minigame and the podium,
// the shared input (keyboard zones, controllers, touch zones), HUD and the cards between phases.
//   const s = new FestaSession(root, cfg, { onExit, onSave }); await s.start(); … s.dispose();
//   cfg = { mode: 'board' | 'torneo' | 'train', n, seats: [{ char, hat, dev }], rounds, target, minis, diff, flat, tier, mini }
// Tests: window.__festa = session; session.hold = true stops the rAF loop; session.step(dt) advances it
// (render = false skips WebGL); session.press(i) taps player i's action button; session.next() continues.
// Phones (devices net0-3, src/festa/net.js): their input lands in input.virt[i]; padUi(k) is what slot k's
// phone shows (sent when it changes), plus a few vibrations (your turn, «Via!», results).
import { Stage, disposeScene, Labels } from './stage.js';
import { VIEWS, boardView, podiumView } from './views/index.js';
import { MINI, cpuSkill } from './mini/index.js';
import { SLOT_COLORS } from './mini/base.js';
import { PartyInput, TouchZones, devById } from './input.js';
import { newBoard, boardRoll, boardMove, boardAfterMini, boardFinal, MINI_COINS, newTourney, tourneyAfter, boardSnapshot, boardRestore, ITEMS, MAX_ITEMS, canBuy, canUse, boardShop, boardUseItem, cpuShopPick, cpuItemPick, STAR_COST } from './party.js';
import { blankInput } from './util.js';
import { charById } from './roster.js';
import { feLoad, feSave, noteMini, feSaveBoard, feClearBoard } from './store.js';
import { disposeModelCaches } from '../kart/models.js';
import { disposeMats } from '../bastione/models.js';
import { sfx } from '../ui/audio.js';
import { FestaNet } from './net.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = (f) => { try { f(); } catch {} };
const DT = 1 / 60;
const ord = (n) => `${n}°`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// the action button's label on the phones, per minigame
const ALABEL = { tiro: 'Tira!', kart: 'Turbo', palloncini: 'Spara', autoscontro: 'Spinta', serpenti: 'Scatto', territorio: 'Spruzzo', bastione: 'Azione', golf: 'Tiro', ingorgo: 'Prendi', officina: 'Prendi', riflessi: 'Ora!', ritmo: 'Batti', bombe: 'Scatto', rigori: 'Tira / tuffo', assalto: 'Onda' };
// the «come si gioca» card waits for every human to press A (or this many seconds), then counts 3-2-1
const READY_MAX = 12;
// control glyphs per device: the four movement keys of each keyboard zone (up, left, down, right)
const KCROSS = { kb1: ['W', 'A', 'S', 'D'], kb2: ['↑', '←', '↓', '→'], kb3: ['I', 'J', 'K', 'L'], kb4: ['8', '4', '5', '6'] };
const SVG_STICK = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" stroke-width="3" opacity=".5"/><circle cx="20" cy="20" r="9" fill="currentColor"/><path d="M20 1v5M20 34v5M1 20h5M34 20h5" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
const SVG_PHONE = '<svg viewBox="0 0 28 40" aria-hidden="true"><rect x="2" y="2" width="24" height="36" rx="5" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="10" cy="25" r="4" fill="currentColor"/><circle cx="19" cy="17" r="3" fill="currentColor"/></svg>';
export function ctlGlyph(dev, kind) {
  if (kind === 'move') {
    const K = KCROSS[dev];
    if (K) return `<span class="fz-g kcross"><kbd class="u">${K[0]}</kbd><kbd>${K[1]}</kbd><kbd>${K[2]}</kbd><kbd>${K[3]}</kbd></span>`;
    if (dev.startsWith('net')) return `<span class="fz-g stick">${SVG_PHONE}<small>levetta</small></span>`;
    return `<span class="fz-g stick">${SVG_STICK}${dev === 'touch' ? '<small>levetta</small>' : ''}</span>`;
  }
  const d = devById(dev);
  if (KCROSS[dev]) return `<span class="fz-g"><kbd class="wide">${esc(d.act)}</kbd></span>`;
  return `<span class="fz-g pbtn"><i>${dev === 'touch' ? 'Tasto' : 'A'}</i></span>`;
}
// item icons (board HUD, menus)
const ITEM_SVG = {
  dado2: '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="3" y="9" width="20" height="20" rx="4" fill="#fff" stroke="#333" stroke-width="2"/><rect x="17" y="13" width="20" height="20" rx="4" fill="#ffd23f" stroke="#333" stroke-width="2"/><circle cx="9" cy="15" r="2" fill="#333"/><circle cx="17" cy="23" r="2" fill="#333"/><circle cx="23" cy="19" r="2" fill="#333"/><circle cx="31" cy="27" r="2" fill="#333"/><circle cx="27" cy="23" r="2" fill="#333"/></svg>',
  ladro: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M10 34V16a3 3 0 0 1 6 0v-6a3 3 0 0 1 6 0v4a3 3 0 0 1 6 0v4a3 3 0 0 1 6 0v8c0 5-4 8-9 8z" fill="#7a4cff" stroke="#2a1a55" stroke-width="2"/><circle cx="10" cy="9" r="6" fill="#ffd23f" stroke="#a87b00" stroke-width="2"/></svg>',
  stella: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="22" r="15" fill="none" stroke="#2ec4ff" stroke-width="3" stroke-dasharray="5 4"/><path d="M20 8l4 8 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z" fill="#ffd23f" stroke="#a87b00" stroke-width="1.5"/></svg>',
  blocco: '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="7" y="20" width="4" height="16" fill="#ccc"/><rect x="29" y="20" width="4" height="16" fill="#ccc"/><rect x="3" y="12" width="34" height="9" rx="2" fill="#ff4d6d"/><path d="M9 12l6 9M17 12l6 9M25 12l6 9" stroke="#fff" stroke-width="3"/></svg>',
};
const itemIcon = (id) => `<i class="fz-ico">${ITEM_SVG[id] || ''}</i>`;

export class FestaSession {
  constructor(root, cfg, hooks = {}) {
    this.root = root; this.cfg = cfg; this.hooks = hooks;
    this.n = cfg.n; this.mode = cfg.mode; this.t = 0; this.hold = false; this.paused = false; this.renderOn = true;
    this.ph = 'boot'; this.wait = null; this.timers = []; this.earned = 0; this.seed = cfg.seed ?? ((Date.now() & 0xffffff) + 7);
  }
  get humans() { return this.players.filter((p) => !p.cpu).map((p) => p.i); }
  async start() {
    const c = this.cfg, root = this.root;
    this.players = c.seats.slice(0, this.n).map((s, i) => {
      const ch = charById(s.char), dev = s.dev || 'cpu';
      const nick = s.nick ? String(s.nick).slice(0, 14) : '';
      return { i, nick, name: dev === 'cpu' ? `${ch.name.split(' ')[0]} (CPU)` : `G${i + 1} · ${nick || ch.name.split(' ')[0]}`, short: `G${i + 1}`, sc: SLOT_COLORS[i], color: ch.color, accent: ch.accent, hat: s.hat, kart: ch.kart, cpu: dev === 'cpu', dev, char: ch };
    });
    root.innerHTML = `<canvas class="fz-cv"></canvas><div class="fz-layer" id="fz-layer"><div class="fz-labs"></div><div class="fz-hud" id="fz-hud"></div></div><div class="fz-ui" id="fz-ui"></div><button class="fz-pause" data-fz="pause" aria-label="Pausa">II</button>`;
    this.layer = root.querySelector('#fz-layer'); this.ui = root.querySelector('#fz-ui'); this.hud = root.querySelector('#fz-hud');
    this.stage = new Stage(root.querySelector('.fz-cv'), c.tier || 'high');
    this.labels = new Labels(root.querySelector('.fz-labs'), this.stage);
    this.input = new PartyInput(this.players.map((p) => p.dev), { onPause: () => this.togglePause(), isPaused: () => this.paused });
    const touch = this.players.filter((p) => p.dev === 'touch');
    if (touch.length) this.touch = new TouchZones(root, touch.map((p) => ({ i: p.i, color: p.sc, label: p.short })), this.input, { flat: !!c.flat });
    this.inp = this.players.map(() => blankInput());
    this.netSetup();
    this.onClick = (e) => { const b = e.target.closest('[data-fz]'); if (!b) return; e.preventDefault(); const a = b.dataset.fz; S(() => sfx.click()); this.action(a, b); };
    root.addEventListener('click', this.onClick);
    window.__festa = this;
    root.classList.add('dz-root'); // the controllers belong to the party, not to the menu focus bridge (src/ui/gamepad.js)
    if (this.mode === 'board') {
      const R = c.resume && boardRestore(c.resume.B);
      if (R && R.n === this.n) { this.B = R; this.seed = c.resume.seed ?? this.seed; this.miniCount = c.resume.miniCount || 0; this.earned = c.resume.earned || 0; }
      else this.B = newBoard({ n: this.n, rounds: c.rounds, seed: this.seed, names: this.players.map((p) => p.name), minis: c.minis, map: c.board });
      this.enterBoard();
    }
    else if (this.mode === 'torneo') { this.T = newTourney({ n: this.n, target: c.target, seed: this.seed, minis: c.minis }); this.announce(this.T.next, () => this.startMini(this.T.next)); }
    else this.startMini(c.mini);
    this.last = performance.now();
    this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
    document.activeElement?.blur?.();
  }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (this.hold) return;
    this.step(dt);
  }
  // advance everything by dt seconds
  step(dt, render = this.renderOn) {
    if (this.net) this.netTick();
    if (this.paused) { if (render) this.stage.render(0); return; }
    this.t += dt;
    // the CPU's turns on the board run faster once a person asks for it (until it is a person's turn again)
    if (this.ff) { if (this.canFf()) dt *= 3; else this.ff = false; }
    for (const tm of this.timers.slice()) { tm.t -= dt; if (tm.t <= 0) { this.timers.splice(this.timers.indexOf(tm), 1); tm.f(); } }
    if (this.ph === 'mini') this.miniStep(dt);
    else {
      // menus between minigames: any human action button continues / rolls
      for (const i of this.humans) {
        this.input.read(i, this.inp[i]);
        if (this.menu?.owner === i) { const d = this.navTap(i, this.inp[i], dt); if (d >= 0) this.menuMove(d === 0 || d === 3 ? -1 : 1); }
        if (this.inp[i].ap) this.onA(i);
      }
    }
    if (this.view) { this.view.update(dt); this.tags(); }
    if (render) this.stage.render(dt); else this.stage.uTime.value += dt;
  }
  run(sec, render = false) { const k = Math.round(sec / DT); for (let i = 0; i < k; i++) this.step(DT, false); if (render) this.step(0, true); }
  after(t, f) { this.timers.push({ t, f }); }
  press(i) { this.input.virt[i].a = true; this.step(DT, false); this.input.virt[i].a = false; this.step(DT, false); }
  next() { const w = this.wait; if (w) { this.wait = null; w(); } }
  // stick / arrows as single steps for the menus (held = repeat): 0 up, 1 right, 2 down, 3 left, -1 none
  navTap(i, inp, dt) {
    const s = ((this.nav ||= {})[i] ||= { d: -1, t: 0 });
    const ax = Math.abs(inp.x), ay = Math.abs(inp.y), d = Math.max(ax, ay) > 0.55 ? (ax > ay ? (inp.x > 0 ? 1 : 3) : (inp.y > 0 ? 2 : 0)) : -1;
    if (d < 0) { s.d = -1; return -1; }
    if (d !== s.d) { s.d = d; s.t = 0.35; return d; }
    s.t -= dt; if (s.t <= 0) { s.t = 0.2; return d; }
    return -1;
  }
  // nothing to decide for the people at the table: a CPU's turn, or the card that announces a minigame
  canFf() { return this.ph === 'board' && !!this.B && !this.menu && this.humans.length > 0 && (this.B.phase === 'mini' || !!this.players[this.B.turn]?.cpu); }
  onA(i) {
    if (this.menu) { if (this.menu.owner === i) this.menuPick(this.menu.k); return; }
    if (this.canFf()) { this.ff = true; return; }
    if (this.busy) return; // an item or the shop is being shown: the next menu comes by itself
    if (this.ph === 'board' && this.B.phase === 'roll' && this.B.turn === i && !this.rolling) { this.doRoll(); return; }
    if (this.wait) { S(() => sfx.select()); this.next(); }
  }
  action(a, b) {
    if (a === 'pause') this.togglePause();
    else if (a === 'resume') this.togglePause(false);
    else if (a === 'quit') this.hooks.onExit?.('menu');
    else if (a === 'hub') this.hooks.onExit?.('hub');
    else if (a === 'next') this.next();
    else if (a === 'ff') this.ff = this.canFf();
    else if (a === 'again') this.hooks.onExit?.('again');
    else if (a === 'roll') { if (this.ph === 'board' && this.B.phase === 'roll' && !this.players[this.B.turn].cpu) { this.menu = null; this.doRoll(); } }
    else if (a === 'opt') { if (this.menu) this.menuPick(+b.dataset.k); }
    else if (a === 'ready') this.readyAll();
  }
  togglePause(on = !this.paused) {
    if (this.ph === 'end') return;
    this.paused = on; this.root.classList.toggle('dz-root', !on);
    let el = this.root.querySelector('.fz-pausecard');
    if (on && !el) { el = document.createElement('div'); el.className = 'fz-card fz-pausecard'; el.innerHTML = `<h2>Pausa</h2><p>${this.mode === 'board' ? 'La festa ti aspetta. Se esci resta salvata: la riprendi dal menu della festa.' : 'La festa ti aspetta.'}</p><div class="fz-btns"><button class="btn primary" data-fz="resume">Riprendi</button><button class="btn" data-fz="quit">Esci dalla festa</button></div>`; this.root.appendChild(el); requestAnimationFrame(() => el.querySelector('.btn')?.focus()); }
    if (!on) el?.remove();
  }
  setView(v) {
    if (this.view && this.view !== v) { this.view.dispose?.(); if (this.view !== this.bview) disposeScene(this.view.scene); }
    this.labels.clear(); this.view = v; this.stage.scene = v?.scene || null;
  }
  tags() {
    const v = this.view; if (!v?.tags) return;
    const T = v.tags();
    T.forEach((p, i) => { if (!p) return; const pl = this.players[i]; this.labels.set(i, `<b style="background:${pl.sc}">${pl.short}</b>${v.tagText ? v.tagText(i) : ''}`, p[0], p[1], p[2]); });
  }
  card(html, cls = '') { this.ui.innerHTML = html ? `<div class="fz-card ${cls}">${html}</div>` : ''; }
  continueBtn(label = 'Continua') {
    const who = this.humans.length ? `<small>${this.humans.map((i) => `<i style="background:${this.players[i].sc}">${this.players[i].short}</i>`).join('')} premi il tasto azione</small>` : '';
    return `<div class="fz-btns"><button class="btn primary big" data-fz="next">${label}</button></div>${who}`;
  }
  waitFor(f, auto = this.humans.length ? 25 : 2.5) {
    let done = false; const go = () => { if (done) return; done = true; this.wait = null; f(); };
    this.wait = go; this.after(auto, go);
    // a short guard against the press that ended the minigame
    const w = this.wait; this.wait = null; this.after(0.5, () => { if (!done) this.wait = w; });
  }

  // ───────────────────────── board
  enterBoard() {
    if (!this.bview) { this.bview = boardView(this.stage, this.B, { players: this.players }); }
    this.setView(this.bview); this.ph = 'board';
    this.boardHud(); this.boardTurn();
  }
  boardHud() {
    const B = this.B;
    this.hud.innerHTML = `<div class="fz-btop"><b>Turno ${Math.min(B.round, B.rounds)} / ${B.rounds}</b><span>${B.round >= B.rounds ? 'Ultimo turno!' : `Stella: ${STAR_COST} monete`}</span></div>
      <div class="fz-bcards n${this.n}">${B.players.map((p, i) => `<div class="fz-bc ${B.turn === i && B.phase !== 'mini' ? 'on' : ''}" style="--c:${this.players[i].sc}"><b>${esc(this.players[i].name)}</b><span><i class="st">★</i> ${p.stars}</span><span><i class="co">●</i> ${p.coins}</span>${p.items?.length ? `<span class="its">${p.items.map(itemIcon).join('')}</span>` : ''}</div>`).join('')}</div>
      <div class="fz-msg" id="fz-msg">${esc(B.last?.text || 'Si parte! Chi arriva alla stella con 20 monete la compra.')}</div>${this.canFf() && B.phase !== 'mini' ? '<button class="fz-ff" data-fz="ff">Più veloce <b>▸▸</b></button>' : ''}`;
  }
  // the board is saved at every quiet point (a turn about to roll, a minigame about to start): «Esci» keeps it
  saveBoard() {
    const c = this.cfg, B = this.B; if (!B || !['roll', 'mini'].includes(B.phase)) return;
    feSaveBoard({ cfg: { mode: 'board', n: this.n, seats: c.seats.slice(0, this.n), rounds: c.rounds, diff: c.diff, flat: c.flat, minis: c.minis, board: B.map }, B: boardSnapshot(B), seed: this.seed, miniCount: this.miniCount || 0, earned: this.earned });
  }
  boardTurn() {
    const B = this.B;
    this.saveBoard();
    if (B.phase === 'roll') {
      const p = this.players[B.turn]; this.bview.focus = B.turn; this.boardHud();
      if (p.cpu) {
        const it = cpuItemPick(B);
        if (it) { this.card(`<div class="fz-ico big">${ITEM_SVG[it]}</div><p><b style="color:${p.sc}">${esc(p.name)}</b> usa: ${esc(ITEMS[it].name)}</p>`, 'mini'); this.after(0.9, () => this.useItem(it)); }
        else { this.card(`<div class="fz-dice">?</div><p><b style="color:${p.sc}">${esc(p.name)}</b> tira il dado…</p>`, 'mini'); this.after(0.9, () => this.doRoll()); }
      } else {
        const its = [...new Set(B.players[B.turn].items)];
        const opts = [{ id: 'roll', label: B.double ? 'Tira i due dadi' : 'Tira il dado', main: true }, ...(B.used ? [] : its.map((id) => ({ id: `item:${id}`, label: `Usa: ${ITEMS[id].name}`, sub: ITEMS[id].desc, icon: id, dis: !canUse(B, id) })))];
        this.openMenu(B.turn, 'roll', opts);
      }
    } else if (B.phase === 'shop') this.shopTurn();
    else if (B.phase === 'mini') { this.bview.focus = -1; this.boardHud(); this.announce(B.mini, () => this.startMini(B.mini)); }
    else if (B.phase === 'final') { boardFinal(B); this.finale(); }
  }
  // ── choice menus on the board (items before rolling, the shop): stick / arrows move, A / click confirms
  openMenu(owner, kind, opts) {
    const k = Math.max(0, opts.findIndex((o) => !o.dis));
    this.menu = { owner, kind, opts, k };
    this.drawMenu();
  }
  drawMenu() {
    const m = this.menu; if (!m) return;
    const P = this.players[m.owner], B = this.B, me = B.players[m.owner];
    const opt = (o, k) => `<button class="fz-opt ${k === m.k ? 'sel' : ''} ${o.main ? 'main' : ''}" data-fz="opt" data-k="${k}" ${o.dis ? 'disabled' : ''}>${o.icon ? itemIcon(o.icon) : ''}<b>${esc(o.label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}${o.cost != null ? `<em class="co">${o.cost} ●</em>` : ''}</button>`;
    const head = m.kind === 'shop'
      ? `<div class="fz-k">Negozio · hai ${me.coins} monete · ${me.items.length}/${MAX_ITEMS} oggetti</div><h2 style="--c:${P.sc}">${esc(P.name)}, cosa compri?</h2>`
      : `<div class="fz-dice">${B.double ? '?+?' : '?'}</div><p><b style="color:${P.sc}">${esc(P.name)}</b>, tocca a te!</p>`;
    const dev = P.dev, nav = KCROSS[dev] ? `${KCROSS[dev][1]} ${KCROSS[dev][3]}` : 'levetta';
    this.card(`${head}<div class="fz-choices ${m.kind}">${m.opts.map(opt).join('')}</div><small>${m.opts.length > 1 ? `${esc(nav)}: scegli · ` : ''}${esc(devById(dev).act || 'A')}: conferma</small>`, m.kind === 'shop' ? 'shop' : 'mini');
  }
  menuMove(d) {
    const m = this.menu, n = m.opts.length; if (n < 2) return;
    let k = m.k; for (let q = 0; q < n; q++) { k = (k + d + n) % n; if (!m.opts[k].dis) break; }
    if (k !== m.k) { m.k = k; S(() => sfx.tick()); this.drawMenu(); }
  }
  menuPick(k) {
    const m = this.menu; const o = m?.opts[k]; if (!o || o.dis) return;
    this.menu = null; S(() => sfx.select());
    if (o.id === 'roll') this.doRoll();
    else if (o.id.startsWith('item:')) this.useItem(o.id.slice(5));
    else if (o.id.startsWith('buy:') || o.id === 'none') this.shopDone(o.id === 'none' ? null : o.id.slice(4));
  }
  useItem(id) {
    const B = this.B, i = B.turn, r = boardUseItem(B, id);
    if (!r) { this.boardTurn(); return; }
    S(() => sfx.coin());
    this.bview.burst(i, id === 'ladro' ? '#ffd23f' : this.players[i].sc);
    if (r.victim != null) this.bview.burst(r.victim, '#ff4d4d');
    this.netVib((j) => (j === i ? 60 : j === r.victim ? 220 : 0));
    this.boardHud();
    this.card(`<div class="fz-ico big">${ITEM_SVG[id]}</div><p>${esc(r.text)}</p>`, 'mini');
    this.busy = true; this.after(1.2, () => { this.busy = false; this.boardTurn(); });
  }
  shopTurn() {
    const B = this.B, p = this.players[B.turn];
    this.boardHud();
    if (p.cpu) {
      const id = cpuShopPick(B);
      this.card(`<div class="fz-ico big">${id ? ITEM_SVG[id] : ''}</div><p><b style="color:${p.sc}">${esc(p.name)}</b> ${id ? `compra: ${esc(ITEMS[id].name)}` : 'guarda la vetrina…'}</p>`, 'mini');
      this.after(1.1, () => this.shopDone(id));
      return;
    }
    const opts = Object.values(ITEMS).map((it) => ({ id: `buy:${it.id}`, label: it.name, sub: it.desc, icon: it.id, cost: it.cost, dis: !canBuy(B, it.id) }));
    opts.push({ id: 'none', label: 'Niente, grazie', main: true });
    this.openMenu(B.turn, 'shop', opts);
  }
  shopDone(id) {
    const B = this.B, i = B.turn, ok = boardShop(B, id);
    if (ok) { this.bview.burst(i, '#a45cff'); S(() => sfx.coin()); }
    this.card(''); this.boardHud();
    this.busy = true; this.after(ok ? 0.9 : 0.4, () => { this.busy = false; this.boardTurn(); });
  }
  doRoll() {
    if (this.rolling) return; this.rolling = true; this.menu = null;
    if (!this.ui.querySelector('.fz-dice')) this.card(`<div class="fz-dice">?</div><p><b style="color:${this.players[this.B.turn].sc}">${esc(this.players[this.B.turn].name)}</b> tira…</p>`, 'mini');
    let k = 0;
    const spin = () => { const el = this.ui.querySelector('.fz-dice'); if (el) { const a = 1 + ((k * 7 + 3) % 10), b = 1 + ((k * 3 + 5) % 10); k++; el.textContent = this.B.double ? `${a}+${b}` : String(a); } };
    for (let q = 0; q < 8; q++) this.after(q * 0.07, spin);
    this.after(0.6, () => {
      const v = boardRoll(this.B), D = this.ui.querySelector('.fz-dice'); if (D) D.textContent = this.B.dice2 ? `${this.B.dice}+${this.B.dice2}` : String(v); S(() => sfx.ok());
      this.boardHud(); this.after(0.5, () => { this.card(''); this.hop(); });
    });
  }
  hop() {
    const B = this.B, i = B.turn, r = boardMove(B);
    if (!r) { this.rolling = false; return; }
    S(() => sfx.tick());
    if (r.star) { this.bview.burst(i, '#ffd23f'); S(() => sfx.win()); this.netVib((j) => (j === i ? [100, 50, 100, 50, 100] : 0)); }
    if (r.block != null) { this.bview.burst(i, '#ff4d4d'); this.bview.burst(r.block, '#ffd23f'); S(() => sfx.bad()); this.netVib((j) => (j === i ? 220 : j === r.block ? 60 : 0)); }
    const msg = document.getElementById('fz-msg'); if (msg) msg.textContent = B.last?.text || '';
    const left = B.phase === 'move' ? B.steps : 0;
    const el = this.ui; if (left) el.innerHTML = `<div class="fz-steps">${left}</div>`;
    if (B.phase === 'move') this.after(r.star || r.noStar ? 1.1 : 0.3, () => this.hop());
    else {
      this.ui.innerHTML = '';
      if (r.landed) { this.bview.burst(i, r.landed.coins > 0 ? '#ffd23f' : r.landed.coins < 0 ? '#ff4d4d' : '#2fd36b'); S(() => (r.landed.coins < 0 ? sfx.bad() : sfx.coin())); this.netVib((j) => (j === i ? (r.landed.coins < 0 ? 220 : 40) : 0)); }
      this.boardHud();
      this.after(r.block != null || r.landed?.type === 'negozio' ? 1.6 : 1.2, () => { this.rolling = false; this.boardTurn(); });
    }
  }
  announce(id, then) {
    const M = MINI[id];
    this.card(`<div class="fz-k">Minigioco</div><h2 style="--c:${M.color}">${esc(M.name)}</h2><p>${esc(M.desc)}</p><div class="fz-from">dal mondo di ${esc(M.from)}</div>`, 'ann');
    S(() => sfx.open?.());
    this.after(2.2, () => { this.card(''); then(); });
  }

  // ───────────────────────── minigames
  startMini(id) {
    const M = MINI[id], n = this.n;
    this.mini = M;
    const sim = this.sim = new M.Sim({ n, seed: (this.seed + (this.miniCount = (this.miniCount || 0) + 1) * 977) >>> 0, skill: this.players.map((p, i) => cpuSkill(this.cfg.diff, i)), cpu: this.players.map((p) => p.cpu) });
    const view = VIEWS[id](this.stage, sim, { players: this.players, layer: this.layer });
    this.setView(view);
    this.ph = 'mini'; this.mph = 'intro'; this.mt = 0; this.acc = 0; this.ended = false;
    this.ready = this.players.map((p) => p.cpu); this.cdT = this.ready.every(Boolean) ? 0 : null;
    this.hud.innerHTML = `<div class="fz-top"><b id="fz-time"></b><span>${esc(M.name)}</span></div>${this.players.map((p, i) => `<div class="fz-pc p${i} n${n}" style="--c:${p.sc}"><b>${esc(p.name)}</b><span id="fz-ph${i}"></span></div>`).join('')}`;
    this.introCard();
    view.update(0);
  }
  // «come si gioca»: the controls of every seat with its own device glyphs, then everybody readies up (A)
  introCard() {
    const M = this.mini, h = M.how;
    const rows = this.players.map((p) => {
      const d = devById(p.dev);
      if (p.cpu) return `<li class="ok" style="--c:${p.sc}"><b>${p.short}</b><em>CPU</em><i class="rdy">pronto</i></li>`;
      const mv = h.move ? `<span>${ctlGlyph(p.dev, 'move')}<u>${esc(cap(h.move.replace(/^Stick:\s*/i, '')))}</u></span>` : '';
      const a = h.a ? `<span>${ctlGlyph(p.dev, 'a')}<u>${esc(h.a)}</u></span>` : '';
      return `<li id="fz-rdy${p.i}" class="${this.ready[p.i] ? 'ok' : ''}" style="--c:${p.sc}"><b>${p.short}</b><em>${esc(d.name)}</em>${mv}${a}<i class="rdy">${this.ready[p.i] ? 'pronto' : 'premi ' + esc(KCROSS[p.dev] ? d.act : p.dev === 'touch' ? 'il tasto' : 'A')}</i></li>`;
    }).join('');
    this.card(`<div class="fz-k">Come si gioca · ${M.kind === 'team' ? 'a squadre' : M.kind === 'coop' ? 'tutti insieme' : 'tutti contro tutti'} · dal mondo di ${esc(M.from)}</div><h2 style="--c:${M.color}">${esc(M.name)}</h2><p>${esc(M.desc)}</p><ul class="fz-ctl">${rows}</ul><div class="fz-count wait" id="fz-count">${this.cdT == null ? 'Pronti?' : '3'}</div>${this.cdT == null ? '<div class="fz-btns"><button class="btn sm" data-fz="ready">Si parte!</button></div>' : ''}`, 'intro');
  }
  setReady(i) {
    if (this.ready[i] || this.cdT != null) return;
    this.ready[i] = true; S(() => sfx.select());
    const li = document.getElementById(`fz-rdy${i}`); if (li) { li.classList.add('ok'); const r = li.querySelector('.rdy'); if (r) r.textContent = 'pronto'; }
    this.netVib((j) => (j === i ? 40 : 0));
    if (this.ready.every(Boolean)) this.startCount();
  }
  readyAll() { if (this.ph !== 'mini' || this.mph !== 'intro' || this.cdT != null) return; this.ready = this.ready.map(() => true); this.startCount(); }
  startCount() { this.cdT = 0; this.touch?.use(!!this.mini.how.move, !!this.mini.how.a); this.ui.querySelector('.fz-card.intro .fz-btns')?.remove(); this.ui.querySelectorAll('.fz-ctl li').forEach((li) => li.classList.add('ok')); const el = document.getElementById('fz-count'); if (el) { el.classList.remove('wait'); el.textContent = ''; } }
  miniStep(dt) {
    const sim = this.sim; this.mt += dt;
    if (this.mph === 'intro') {
      for (const i of this.humans) { this.input.read(i, this.inp[i]); if (this.inp[i].ap && this.mt > 0.6) this.setReady(i); }
      const el = document.getElementById('fz-count');
      if (this.cdT == null) {
        if (this.mt >= READY_MAX) this.readyAll();
        else { const txt = `Pronti? ${Math.ceil(READY_MAX - this.mt)}`; if (el && el.textContent !== txt) el.textContent = txt; }
      }
      if (this.cdT != null) {
        this.cdT += dt;
        const left = 3.2 - this.cdT;
        const txt = left > 2.2 ? '3' : left > 1.2 ? '2' : left > 0.2 ? '1' : 'Via!';
        if (el && el.textContent !== txt) { el.textContent = txt; S(() => (txt === 'Via!' ? sfx.go() : sfx.beep?.())); if (txt === 'Via!') this.netVib(() => 120); }
        if (left <= 0) { this.mph = 'play'; this.card(''); }
      }
      this.miniHud(); return;
    }
    if (this.mph === 'play') {
      this.acc += dt; let k = 0;
      while (this.acc >= DT && k++ < 6 && !sim.done) {
        this.acc -= DT;
        for (const p of this.players) {
          const inp = this.inp[p.i];
          if (p.cpu) { inp.x = inp.y = 0; inp.a = inp.ap = false; inp.m = null; sim.ai(p.i, inp, DT); }
          else { this.input.read(p.i, inp); inp.m = null; }
        }
        sim.step(DT, this.inp);
      }
      if (this.acc > DT * 6) this.acc = 0;
      this.miniHud();
      if (sim.done && !this.ended) { this.ended = true; this.mph = 'end'; S(() => sfx.win()); this.card('<div class="fz-big">Fine!</div>', 'mini'); this.after(1.3, () => this.miniResult(sim.result())); }
      return;
    }
  }
  miniHud() {
    const sim = this.sim, v = this.view;
    const tm = document.getElementById('fz-time');
    if (tm) tm.textContent = v.top ? v.top() : sim.dur ? `${Math.ceil(sim.left())}` : '';
    for (let i = 0; i < this.n; i++) { const el = document.getElementById(`fz-ph${i}`); if (el) { const t = sim.hud(i); if (el._t !== t) { el._t = t; el.textContent = t; } } }
  }
  fmtScore(res, i) {
    const s = res.scores[i];
    if (s == null) return '—';
    if (res.fmt === 'time') return `${s.toFixed(1)} s`;
    if (res.unit === 'cm') return `${s} cm`;
    return `${Math.round(s)} ${res.unit}`;
  }
  miniResult(res) {
    this.touch?.use();
    this.ph = 'result'; this.lastRes = res;
    const M = this.mini, order = this.players.map((p, i) => i).sort((a, b) => res.places[a] - res.places[b] || a - b);
    // profile: coins and stats for the human seats
    const d = feLoad(), hum = this.humans; let gain = 0;
    if (hum.length) { const best = Math.min(...hum.map((i) => res.places[i])); gain = this.mode === 'train' ? 2 + (best === 1 ? 3 : 0) : 3 + (best === 1 ? 5 : 0); for (const i of hum) noteMini(d, M.id, res.places[i]); }
    d.coins += gain; d.stats.coinsEarned += gain; this.earned += gain; feSave(d);
    let reward = (i) => '';
    if (this.mode === 'board') reward = (i) => { const c = res.coop ? (res.teamWin ? 6 : 1) + (res.places[i] === 1 ? 4 : 0) : MINI_COINS[res.places[i] - 1] ?? 0; return `<em class="co">+${c} ●</em>`; };
    const first = order.filter((i) => res.places[i] === 1);
    const head = res.coop ? (res.teamWin ? 'Castello salvo!' : 'Il castello è caduto…') : res.teams ? (res.winTeam === -2 ? 'Pareggio!' : `Vince la squadra ${res.winTeam ? 'B' : 'A'}!`) : first.length > 1 ? `Pareggio: ${first.slice(0, -1).map((i) => esc(this.players[i].name)).join(', ')} e ${esc(this.players[first[first.length - 1]].name)}!` : `Vince ${esc(this.players[order[0]].name)}!`;
    this.card(`<div class="fz-k">${esc(M.name)} · risultati</div><h2>${head}</h2><ol class="fz-rank">${order.map((i) => `<li style="--c:${this.players[i].sc}"><span>${ord(res.places[i])}</span><b>${esc(this.players[i].name)}</b><i>${this.fmtScore(res, i)}</i>${reward(i)}</li>`).join('')}</ol>${gain ? `<div class="fz-gain">+${gain} monete festa</div>` : ''}${this.mode === 'train' ? `<div class="fz-btns"><button class="btn primary big" data-fz="again">Rigioca</button><button class="btn" data-fz="quit">Altro minigioco</button></div>` : this.continueBtn()}`, 'res');
    for (const i of order) if (res.places[i] === 1) this.view?.burst?.(i, '#ffd23f');
    this.netVib((i) => (res.places[i] === 1 ? [80, 40, 80, 40, 220] : 50));
    if (this.mode === 'board') this.waitFor(() => { boardAfterMini(this.B, res); this.enterBoard(); });
    else if (this.mode === 'torneo') this.waitFor(() => this.tourneyCard(res));
    else this.waitFor(() => this.hooks.onExit?.('again'), 1e9);
  }

  // ───────────────────────── tournament
  tourneyCard(res) {
    const T = this.T; tourneyAfter(T, res);
    this.ph = 'tourney';
    const rows = this.players.map((p, i) => `<li style="--c:${p.sc}"><b>${esc(p.name)}</b><span class="fz-pips">${Array.from({ length: T.target }, (_, k) => `<i class="${k < T.wins[i] ? 'on' : ''}"></i>`).join('')}</span></li>`).join('');
    if (T.champion != null) { this.card(`<div class="fz-k">Torneo · primo a ${T.target}</div><h2>${esc(this.players[T.champion].name)} vince il torneo!</h2><ol class="fz-tour">${rows}</ol>${this.continueBtn('Premiazione')}`, 'res'); this.waitFor(() => this.finale()); return; }
    this.card(`<div class="fz-k">Torneo · primo a ${T.target} vittorie · ${T.played.length} giocati</div><h2>Classifica</h2><ol class="fz-tour">${rows}</ol><p>Prossimo: <b>${esc(MINI[T.next].name)}</b></p>${this.continueBtn('Avanti')}`, 'res');
    this.waitFor(() => this.startMini(T.next));
  }

  // ───────────────────────── final: awards + podium
  finale() {
    this.ph = 'end'; this.paused = false; this.root.classList.add('end'); this.root.classList.remove('dz-root');
    let podium, title, awards = [];
    if (this.mode === 'board') { podium = this.B.podium; awards = this.B.awards; title = 'Re della festa'; feClearBoard(); }
    else { const T = this.T, pl = this.players.map((p, i) => 1 + T.wins.filter((w) => w > T.wins[i]).length); podium = this.players.map((p, i) => ({ i, place: pl[i], wins: T.wins[i] })).sort((a, b) => a.place - b.place); title = 'Campione del torneo'; }
    const king = podium[0].i; this.podium = podium;
    const d = feLoad(), hum = this.humans, humanKing = hum.includes(king);
    const bonus = hum.length ? 10 + (humanKing ? 15 : 0) : 0;
    d.coins += bonus; d.stats.coinsEarned += bonus; this.earned += bonus;
    if (this.mode === 'board') { d.stats.boards++; if (humanKing) d.stats.kings++; d.stats.stars += hum.reduce((a, i) => a + this.B.players[i].stars, 0); }
    else { d.stats.tourneys++; if (humanKing) d.stats.champs++; }
    feSave(d);
    this.hooks.onSave?.();
    this.setView(podiumView(this.stage, podium, { players: this.players }));
    this.hud.innerHTML = '';
    const line = (p) => this.mode === 'board' ? `<i>★ ${p.stars} · ● ${p.coins}</i>` : `<i>${p.wins} vittorie</i>`;
    this.card(`<div class="fz-k">${title}</div><h2 class="crown">${esc(this.players[king].name)}</h2>
      ${awards.length ? `<ul class="fz-awards">${awards.map((a) => `<li><b>${esc(a.title)}</b><span>${esc(a.desc)}: ${a.who.map((i) => esc(this.players[i].short)).join(', ')} <em>+1 ★</em></span></li>`).join('')}</ul>` : ''}
      <ol class="fz-rank">${podium.map((p) => `<li style="--c:${this.players[p.i].sc}"><span>${ord(p.place)}</span><b>${esc(this.players[p.i].name)}</b>${line(p)}</li>`).join('')}</ol>
      ${this.earned ? `<div class="fz-gain">Monete festa guadagnate: +${this.earned}</div>` : ''}
      <div class="fz-btns"><button class="btn primary big" data-fz="again">Un’altra festa!</button><button class="btn" data-fz="quit">Menu della festa</button></div>`, 'final');
    S(() => sfx.win());
    requestAnimationFrame(() => this.ui.querySelector('.btn.primary')?.focus({ preventScroll: true }));
  }

  // ───────────────────────── phones as controllers
  netSetup() {
    const map = {}; // phone slot -> player
    this.players.forEach((p) => { const k = devById(p.dev).net; if (k != null) map[k] = p.i; });
    if (!Object.keys(map).length) return;
    const net = this.net = FestaNet.ensure(); net.session = this; this.netMap = map; this.netTurn = {}; this.netT = 0;
    const put = (k, st) => { const i = map[k]; if (i == null) return; Object.assign(this.input.virt[i], { x: st.x, y: st.y, a: st.a || st.b, b: st.b, n: st.n }); };
    net.pads.forEach((p) => p && put(p.k, p.inp));
    this.netOffs = [
      net.on('input', put),
      net.on('cmd', (k, c) => { if (map[k] == null) return; if (c === 'pause' && !this.paused) this.togglePause(true); else if (c === 'resume' && this.paused) this.togglePause(false); }),
      net.on('pads', () => { this.netT = 0; }),
    ];
    this.netWarn = document.createElement('div'); this.netWarn.className = 'fz-netwarn'; this.netWarn.hidden = true; this.root.appendChild(this.netWarn);
  }
  // vibrate the phones: f(i) -> pattern (0 / null = nothing) for player i
  netVib(f) { if (!this.net) return; for (const [k, i] of Object.entries(this.netMap)) { const p = f(i); if (p) this.net.vib(+k, p); } }
  netTick() {
    const t = performance.now(); if (t - this.netT < 150) return; this.netT = t;
    const net = this.net; net.sync();
    for (const [k, i] of Object.entries(this.netMap)) { const on = !!this.padUi(+k)?.turn; if (on && !this.netTurn[k]) net.vib(+k, [70, 50, 70]); this.netTurn[k] = on; }
    // a phone that is not (or no longer) connected: say so on the TV, with the room code to come back
    const off = Object.entries(this.netMap).filter(([k]) => !net.pads[k]?.connected).map(([, i]) => this.players[i].short);
    const txt = off.length ? `Telefono di ${off.join(', ')} non collegato · codice ${net.code.slice(0, 3)} ${net.code.slice(3)}` : '';
    if (this.netWarn._t !== txt) { this.netWarn._t = txt; this.netWarn.textContent = txt; this.netWarn.hidden = !txt; }
  }
  // what phone slot k shows: title, hint, labels of A / B, stick on or off, "tap fast", your turn…
  padUi(k) {
    const i = this.netMap?.[k];
    if (i == null) return { ph: 'spect', tag: `T${+k + 1}`, color: '#8892a6', name: this.net?.nameOf(k), title: 'La festa è già cominciata', hint: 'Guarda la TV: giocherai alla prossima festa.', stick: false, a: null, b: null };
    const P = this.players[i], B = this.B, M = this.mini;
    const o = { ph: this.ph, tag: P.short, color: P.sc, name: P.nick || this.net?.nameOf(k) || P.name, title: '', hint: '', sub: '', score: '', a: null, b: null, stick: false, mash: false, turn: false, paused: this.paused };
    const who = (j) => this.players[j].name;
    if (this.paused) return { ...o, ph: 'pause', title: 'Pausa', hint: 'La festa è in pausa: tocca «Riprendi» per continuare.' };
    if (this.ph === 'board' && B) {
      const me = B.turn === i, sc = `★ ${B.players[i].stars} · ● ${B.players[i].coins}${B.players[i].items?.length ? ` · ${B.players[i].items.length} ogg.` : ''}`;
      const m = this.menu;
      if (m && m.owner === i) {
        const sel = m.opts[m.k], many = m.opts.length > 1;
        const list = m.opts.map((q, k) => (k === m.k ? `▶ ${q.label}` : q.label) + (q.cost != null ? ` (${q.cost})` : '') + (q.dis ? ' ✕' : '')).join(' · ');
        return { ...o, turn: true, stick: many, title: m.kind === 'shop' ? 'Negozio' : 'Tocca a te!', hint: many ? `Levetta: scegli · A: conferma — ${list}` : 'Premi A per tirare il dado.', sub: sel.sub || '', a: sel.label.replace(/^Usa: /, ''), b: sel.label.replace(/^Usa: /, ''), score: sc };
      }
      if (B.phase === 'shop') return { ...o, title: me ? 'Negozio' : `${who(B.turn)} è al negozio`, hint: B.last?.text || '', score: sc };
      if (B.phase === 'roll') return me && !this.rolling && !this.busy ? { ...o, turn: true, title: 'Tocca a te!', hint: 'Premi A per tirare il dado.', a: 'Tira il dado', b: 'Tira', score: sc } : { ...o, title: me ? 'Il dado gira…' : `Turno di ${who(B.turn)}`, hint: 'Guarda la TV.', score: sc };
      if (B.phase === 'move') return { ...o, title: me ? `Avanti di ${B.steps}…` : `${who(B.turn)} si muove`, hint: B.last?.text || '', score: sc };
      if (B.phase === 'mini' && B.mini) { const N = MINI[B.mini]; return { ...o, ph: 'ann', title: N.name, hint: N.desc, score: sc }; }
      return { ...o, title: 'Tabellone', hint: B.last?.text || '', score: sc };
    }
    if (this.ph === 'mini' && M) {
      const h = M.how || {}, mash = M.id === 'tiro', label = ALABEL[M.id] || (h.a ? 'A' : null);
      const hint = mash ? 'Tocca A e B a ripetizione, più veloce che puoi!' : [h.move && `Levetta: ${h.move.replace(/^Stick:\s*/i, '')}`, h.a && `A: ${h.a}`].filter(Boolean).join(' · ');
      const base = { ...o, title: M.name, hint, stick: !!h.move, mash, a: label || 'A', b: mash ? 'Tira!' : label || 'B' };
      if (this.mph === 'intro') return this.cdT == null && !this.ready?.[i] ? { ...base, turn: true, mash: false, sub: 'Leggi i comandi sulla TV e premi A quando sei pronto!', a: 'Pronto!', b: 'Pronto!' } : { ...base, sub: this.cdT == null ? 'Pronto! Aspettiamo gli altri…' : 'Si parte!' };
      if (this.mph === 'end') return { ...base, sub: 'Fine!', score: this.sim?.hud(i) || '' };
      return { ...base, ph: 'play', score: this.sim?.hud(i) || '' };
    }
    if (this.ph === 'result' && this.lastRes) {
      const pl = this.lastRes.places[i];
      return { ...o, ph: 'res', turn: false, title: this.lastRes.coop ? (this.lastRes.teamWin ? 'Vittoria di squadra!' : 'Sconfitta di squadra') : `${pl}° posto`, hint: `${M?.name || ''} · ${this.fmtScore(this.lastRes, i)}`, a: this.mode === 'train' ? 'Rigioca' : 'Continua', b: this.mode === 'train' ? 'Rigioca' : 'Continua' };
    }
    if (this.ph === 'tourney' && this.T) return { ...o, ph: 'res', title: 'Classifica del torneo', hint: `Hai ${this.T.wins[i]} vittorie su ${this.T.target}.`, a: 'Avanti', b: 'Avanti' };
    if (this.ph === 'end') { const pp = this.podium?.find((q) => q.i === i), king = pp?.place === 1; return { ...o, ph: 'end', title: king ? (this.mode === 'board' ? 'Sei il Re della festa!' : 'Hai vinto il torneo!') : 'Fine della festa', hint: pp ? `${pp.place}° posto · guarda il podio sulla TV.` : 'Guarda il podio sulla TV.' }; }
    return { ...o, title: 'Festa Baso', hint: 'Guarda la TV.' };
  }

  state() {
    return { ph: this.ph, mph: this.mph, mode: this.mode, mini: this.mini?.id, done: this.sim?.done, board: this.B ? { phase: this.B.phase, round: this.B.round, turn: this.B.turn } : null, tourney: this.T ? { wins: this.T.wins, champion: this.T.champion, next: this.T.next } : null, waiting: !!this.wait, ready: this.ready?.slice(), counting: this.cdT != null, menu: this.menu ? { kind: this.menu.kind, owner: this.menu.owner, k: this.menu.k, opts: this.menu.opts.map((o) => o.id) } : null, map: this.B?.map };
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    this.root.removeEventListener('click', this.onClick);
    this.setView(null); if (this.bview) disposeScene(this.bview.scene); this.bview = null;
    this.input.destroy(); this.touch?.destroy();
    if (this.net) { for (const f of this.netOffs) f(); if (this.net.session === this) this.net.session = null; S(() => this.net.sync()); this.net = null; }
    S(() => disposeModelCaches()); S(() => disposeMats());
    this.stage.dispose();
    if (window.__festa === this) window.__festa = null;
  }
}
