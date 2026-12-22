// Raffica — the DOM HUD over the canvas: score and combo, wave and XP bar, boss bar, one panel per seat
// (life, weapon, dash / gadget cooldowns), banners, floating pops, the hurt vignette and the level-up
// cards (one column per seat; mouse, touch, keys and controllers).
import { WEAPONS, GADGETS, CARDS, BOSSES, SEAT_COLORS, ARENA_INFO } from './meta.js';
import { icon } from '../ui/icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const PW = [0, 0];

export class RafficaHud {
  constructor(root, sim, o = {}) {
    this.sim = sim; this.o = o; this.n = sim.players.length;
    const tag = this.tag = (i) => esc(o.names?.[i] ? `${o.names[i]}${i === o.me ? ' (tu)' : ''}` : this.n > 1 ? `G${i + 1}` : '');
    const el = this.el = document.createElement('div');
    el.className = `rf-hud n${this.n} ${o.touchUI ? 'touch' : ''}`;
    el.innerHTML = `
      <div class="rf-top">
        <div class="rf-sc"><small>Punti</small><b data-h="score">0</b><span class="rf-mult" data-h="mult">x1</span><i class="rf-cbar"><i data-h="combo"></i></i></div>
        <div class="rf-mid"><div class="rf-wave" data-h="wave"></div><div class="rf-xp"><i data-h="xp"></i><b data-h="lvl">Lv 1</b></div></div>
        <div class="rf-rt"><span data-h="time">0:00</span><span>${icon('target')} <b data-h="kills">0</b></span></div>
      </div>
      <div class="rf-boss" data-h="boss"><div class="rf-bn"><b data-h="bname"></b><span data-h="bsub"></span></div><div class="rf-bbar"><i data-h="bhp"></i><em></em><em></em></div></div>
      <div class="rf-pls">${sim.players.map((p, i) => `<div class="rf-pl" data-p="${i}" style="--c:${SEAT_COLORS[i]}">
        <div class="rf-plh"><b>${tag(i)}</b><div class="rf-hp"><i></i><span></span></div></div>
        <div class="rf-plw"><span class="rf-wn"></span><em class="rf-lv"></em><span class="rf-w2"></span></div>
        <div class="rf-cds"><i class="rf-cd dash" title="Scatto"><b></b><span>Scatto</span></i><i class="rf-cd gad" title="Gadget"><b></b><span></span></i><i class="rf-sh" title="Scudo"></i></div>
        <div class="rf-down">A terra! Avvicinati per rialzarlo</div></div>`).join('')}</div>
      <div class="rf-banner" data-h="banner"></div>
      <div class="rf-arrows" data-h="arrows"></div>
      <div class="rf-pops" data-h="pops"></div>
      <div class="rf-vig" data-h="vig"></div>
      <div class="rf-cards" data-h="cards"></div>
      <button class="rf-pausebtn" data-h="pause" aria-label="Pausa">II</button>`;
    root.appendChild(el);
    this.$ = {}; for (const x of el.querySelectorAll('[data-h]')) this.$[x.dataset.h] = x;
    this.pl = [...el.querySelectorAll('.rf-pl')].map((x) => ({ el: x, hp: x.querySelector('.rf-hp i'), hpt: x.querySelector('.rf-hp span'), wn: x.querySelector('.rf-wn'), lv: x.querySelector('.rf-lv'), w2: x.querySelector('.rf-w2'), dash: x.querySelector('.rf-cd.dash'), gad: x.querySelector('.rf-cd.gad'), sh: x.querySelector('.rf-sh'), c: {} }));
    this.c = {}; this.pops = []; this.t = 0; this.cardsOpen = false; this.cursor = sim.players.map(() => 0);
    this.$.pause.addEventListener('click', () => o.onPause?.());
  }
  set(k, v, prop = 'textContent') { if (this.c[k] === v) return; this.c[k] = v; this.$[k][prop] = v; }
  update(dt, view) {
    const S = this.sim; this.t += dt;
    this.set('score', fmt(S.score));
    const m = S.mult();
    this.set('mult', `x${String(m).replace('.', ',')}`);
    this.$.mult.classList.toggle('hot', m >= 2);
    this.$.combo.style.transform = `scaleX(${S.combo ? Math.max(0, S.comboT / (S.players[0].s.comboT || 2.5)) : 0})`;
    const total = S.waveTotal, w = Math.max(1, S.wave + 1);
    this.set('wave', S.state === 'intro' ? (S.mission ? `Missione ${S.mission.id} · ${S.mission.name}` : ARENA_INFO[S.o.arena]?.name || '') : S.boss || (S.state === 'boss') ? 'Boss' : total ? `Ondata ${Math.min(w, total)}/${total}` : `Ondata ${w}`);
    this.$.xp.style.transform = `scaleX(${Math.min(1, S.xp / S.xpNext)})`;
    this.set('lvl', `Lv ${S.level + 1}`);
    this.set('time', mmss(S.t));
    this.set('kills', `${fmt(S.kills)}`);
    // boss
    const B = S.boss;
    this.$.boss.classList.toggle('on', !!(B && B.hp > 0));
    if (B && B.hp > 0) {
      this.set('bname', BOSSES[B.id].name); this.set('bsub', B.shielded ? 'corazzato: distruggi i Nidi!' : B.inv > 0 ? 'invulnerabile' : `fase ${B.phase + 1} di 3 · ${BOSSES[B.id].sub}`);
      this.$.bhp.style.transform = `scaleX(${B.hp / B.maxHp})`;
      this.$.boss.classList.toggle('inv', B.inv > 0 || !!B.shielded);
    }
    // players
    S.players.forEach((p, i) => {
      const P = this.pl[i], c = P.c, w = S.weapon(p), W = WEAPONS[w.id];
      const hp = Math.max(0, p.hp) / p.maxHp;
      if (c.hp !== Math.round(hp * 200)) { c.hp = Math.round(hp * 200); P.hp.style.transform = `scaleX(${hp})`; P.hpt.textContent = `${Math.ceil(Math.max(0, p.hp))}/${p.maxHp}`; P.el.classList.toggle('low', hp < 0.3); }
      const wk = w.id + w.lv + (p.weapons[1]?.id || '') + p.slot;
      if (c.w !== wk) { c.w = wk; P.wn.textContent = W.name; P.wn.style.color = W.color; P.lv.textContent = '★'.repeat(w.lv) + '☆'.repeat(3 - w.lv); const o2 = p.weapons[1 - p.slot]; P.w2.innerHTML = o2 ? `<kbd>${this.o.swapKey || 'Q'}</kbd> ${esc(WEAPONS[o2.id].short)} ${o2.lv}` : ''; }
      const dk = p.dashCd > 0 ? Math.min(1, p.dashCd / (1.2 * p.s.dcd)) : 0, gk = p.gadgetCd > 0 ? Math.min(1, p.gadgetCd / (GADGETS[p.gadget].cd * p.s.gcd)) : 0;
      if (c.dk !== Math.round(dk * 30)) { c.dk = Math.round(dk * 30); P.dash.style.setProperty('--k', dk); P.dash.classList.toggle('ready', dk === 0); }
      if (c.gk !== Math.round(gk * 40)) { c.gk = Math.round(gk * 40); P.gad.style.setProperty('--k', gk); P.gad.classList.toggle('ready', gk === 0); P.gad.querySelector('span').textContent = gk ? `${Math.ceil(p.gadgetCd)}s` : GADGETS[p.gadget].name; }
      P.sh.classList.toggle('on', !!p.shield);
      P.el.classList.toggle('down', !!p.down); P.el.classList.toggle('dead', !p.alive);
    });
    this.cardsT = this.cardsOpen ? this.cardsT + dt : 0;
    this.arrows(view);
    // pops follow their world point
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const q = this.pops[i]; q.t += dt;
      if (q.t > q.max) { q.el.remove(); this.pops.splice(i, 1); continue; }
      if (view && view.project(q.x, 1.4 + q.t * 1.5, q.y, PW)) q.el.style.transform = `translate(${PW[0]}px, ${PW[1]}px) translate(-50%, -50%) scale(${q.t < 0.1 ? 0.6 + q.t * 4 : 1})`;
      q.el.style.opacity = String(Math.min(1, (q.max - q.t) * 3));
    }
    const vg = this.$.vig; if (this.vigT > 0) { this.vigT -= dt; vg.style.opacity = String(Math.max(0, this.vigT * 1.6)); } else if (vg.style.opacity !== '0') vg.style.opacity = '0';
    const low = S.players.length === 1 && S.players[0].alive && S.players[0].hp < S.players[0].maxHp * 0.3;
    this.el.classList.toggle('danger', low);
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.$.banner.classList.remove('on'); }
  }
  // the last Guasti of a wave, the elites and the boss: an arrow on the edge when they are out of the screen
  arrows(view) {
    const S = this.sim, box = this.$.arrows, L = this.arr || (this.arr = Array.from({ length: 6 }, () => { const e = document.createElement('i'); box.appendChild(e); return { e, on: false, cls: '' }; }));
    let n = 0;
    if (view && (S.state === 'play' || S.state === 'boss')) {
      const W = view.W, H = view.H, top = this.el.classList.contains('compact') ? 78 : 92, m = 24;
      const put = (x, y, cls) => {
        if (n >= L.length) return; view.project(x, 0.8, y, PW);
        if (PW[0] > -8 && PW[0] < W + 8 && PW[1] > -8 && PW[1] < H + 8) return;
        const cx = W / 2, cy = H / 2, dx = PW[0] - cx, dy = PW[1] - cy, k = Math.min((cx - m) / Math.max(1, Math.abs(dx)), (dy < 0 ? cy - top : cy - m) / Math.max(1, Math.abs(dy)));
        const a = L[n++]; if (a.cls !== cls) { a.cls = cls; a.e.className = cls; } if (!a.on) { a.on = true; a.e.style.display = 'block'; }
        a.e.style.transform = `translate(${cx + dx * k}px, ${cy + dy * k}px) rotate(${Math.atan2(dy, dx)}rad)`;
      };
      const B = S.boss; if (B && B.hp > 0 && B.vis) put(B.x, B.y, 'boss');
      const few = S.ne <= 6; for (const e of S.E) if (e.alive && !(e.spawnT > 0) && (few || e.elite)) put(e.x, e.y, e.elite ? 'elite' : '');
    }
    for (let i = n; i < L.length; i++) if (L[i].on) { L[i].on = false; L[i].e.style.display = 'none'; }
  }
  pop(x, y, text, cls = '') {
    if (this.pops.length > 14) { const q = this.pops.shift(); q.el.remove(); }
    const el = document.createElement('div'); el.className = `rf-pop ${cls}`; el.textContent = text;
    this.$.pops.appendChild(el); this.pops.push({ el, x, y, t: 0, max: cls.includes('big') ? 1.3 : 0.8 });
  }
  banner(title, sub = '', cls = '', dur = 2) {
    const b = this.$.banner; b.className = `rf-banner on ${cls}`; b.innerHTML = `<b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    this.bannerT = dur;
  }
  hurt() { this.vigT = 0.45; }
  // ---------- level-up cards
  openCards() {
    const S = this.sim; this.cardsOpen = true; this.cardsT = 0; this.cursor = S.players.map(() => 0);
    const box = this.$.cards; box.classList.add('on');
    box.innerHTML = `<div class="rf-ch"><b>Livello ${S.level + 1}!</b><span>${S.players.length > 1 ? 'Ognuno sceglie il suo potenziamento' : 'Scegli un potenziamento'}</span></div><div class="rf-cols">${S.players.map((p, i) => `<div class="rf-col" data-p="${i}" style="--c:${SEAT_COLORS[i]}">${S.players.length > 1 ? `<div class="rf-colh">${this.tag(i)}${p.bot ? ' · CPU' : ''}</div>` : ''}<div class="rf-cl">${p.offer.map((k, j) => { const C = CARDS[k], lv = p.cards[k] || 0; return `<button class="rf-card" data-a="rf-card" data-p="${i}" data-k="${j}"><i>${icon(C.icon)}</i><b>${esc(C.name)}</b><span>${esc(C.desc)}</span><em>${'●'.repeat(lv)}<u>${'●'.repeat(C.max - lv)}</u></em>${S.players.length === 1 && j < 4 ? `<kbd>${j + 1}</kbd>` : ''}</button>`; }).join('')}</div>${p.rerolls > 0 ? `<button class="rf-reroll" data-a="rf-reroll" data-p="${i}">${icon('replay')} Rimescola (${p.rerolls})</button>` : ''}<div class="rf-picked">Scelto! In attesa degli altri…</div></div>`).join('')}</div>`;
    this.markCursor();
  }
  markCursor() {
    const S = this.sim;
    S.players.forEach((p, i) => {
      const col = this.$.cards.querySelector(`.rf-col[data-p="${i}"]`); if (!col) return;
      col.classList.toggle('done', !!p.picked);
      col.classList.toggle('other', this.o.me >= 0 && this.o.me != null && i !== this.o.me);
      col.querySelectorAll('.rf-card').forEach((b, j) => b.classList.toggle('cur', j === this.cursor[i] && !p.picked));
    });
  }
  closeCards() { this.cardsOpen = false; this.$.cards.classList.remove('on'); this.$.cards.innerHTML = ''; }
  destroy() { this.el.remove(); }
}
