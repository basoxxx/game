// Cometa — the DOM HUD over the canvas. Global: objective line, score / time, banners, kill feed, pause button.
// Per pilot view (split screen: one block per viewport): the reticle at the cannons' convergence point, the
// mouse joystick cursor, the target box with lock ring and life bar, the lead pip ("shoot here"), markers for
// fighters and structures on screen, arrows on the edge for what is off screen (target, objectives, missiles
// coming for you), hit markers, damage vignette, hull / shield / boost / heat bars, missiles, speed and radar.
import { FOES, HULLS, CAPS, SUBS, FFA_COLORS, SEAT_COLORS } from './meta.js';
import { MAXS, LOCK_T, BOLT } from './sim.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const PR = [0, 0, 0, 0, 0], PT = [0, 0, 0, 0, 0, 0, 0], LD = [0, 0, 0];
const NMK = 18, NARW = 8;

export class CometaHud {
  // o: { nv (views), names, touchUI, onPause }
  constructor(root, sim, o = {}) {
    this.sim = sim; this.o = o; this.nv = o.nv || 1;
    const el = this.el = document.createElement('div');
    el.className = `cm-hud n${this.nv} ${o.touchUI ? 'touch' : ''}`;
    el.innerHTML = `
      <div class="cm-top"><div class="cm-obj" data-h="obj"></div><div class="cm-sc"><b data-h="score">0</b><span data-h="time">0:00</span></div></div>
      <div class="cm-board" data-h="board"></div>
      <div class="cm-banner" data-h="banner"></div>
      <div class="cm-feed" data-h="feed"></div>
      ${Array.from({ length: this.nv }, (_, i) => `<div class="cm-vp" data-v="${i}" style="--c:${SEAT_COLORS[i]}">
        <div class="cm-mks">${'<i class="cm-mk"><b></b></i>'.repeat(NMK)}</div>
        <div class="cm-arws">${'<i class="cm-arw"></i>'.repeat(NARW)}</div>
        <div class="cm-ret"><svg viewBox="-30 -30 60 60"><circle r="13"/><path d="M-24 0h7M17 0h7M0 -24v7M0 17v7"/><circle r="1.6" class="dot"/></svg></div>
        <div class="cm-cur"><i></i></div>
        <div class="cm-tgt"><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><svg class="lk" viewBox="-50 -50 100 100"><circle r="44" pathLength="100"/></svg><div class="lb"><b></b><span></span><em><i></i></em></div></div>
        <div class="cm-lead"></div>
        <div class="cm-hm"><svg viewBox="-20 -20 40 40"><path d="M-12 -12l7 7M12 -12l-7 7M-12 12l7 -7M12 12l-7 -7"/></svg></div>
        <div class="cm-kill"></div>
        <div class="cm-alert"></div>
        <div class="cm-vig"></div><div class="cm-from"></div>
        <div class="cm-dash">
          <div class="cm-bars"><label>Scafo</label><div class="bar hp"><i></i></div><label>Scudi</label><div class="bar sh"><i></i></div></div>
          <canvas class="cm-radar" width="150" height="150"></canvas>
          <div class="cm-bars r"><label>Turbo</label><div class="bar bo"><i></i></div><label>Cannoni</label><div class="bar he"><i></i></div><div class="cm-msl"><span class="mi"></span><b class="spd">0</b><small>m/s</small></div></div>
        </div>
        ${this.nv > 1 ? `<div class="cm-tag">G${i + 1}</div>` : ''}
      </div>`).join('')}
      <button class="cm-pausebtn" data-h="pause" aria-label="Pausa">II</button>`;
    root.appendChild(el);
    this.$ = {}; for (const x of el.querySelectorAll('[data-h]')) this.$[x.dataset.h] = x;
    this.v = [...el.querySelectorAll('.cm-vp')].map((x) => ({
      el: x, mk: [...x.querySelectorAll('.cm-mk')], arw: [...x.querySelectorAll('.cm-arw')], ret: x.querySelector('.cm-ret'), cur: x.querySelector('.cm-cur'), tgt: x.querySelector('.cm-tgt'),
      lk: x.querySelector('.cm-tgt .lk circle'), lbB: x.querySelector('.cm-tgt .lb b'), lbS: x.querySelector('.cm-tgt .lb span'), lbH: x.querySelector('.cm-tgt .lb em i'), lead: x.querySelector('.cm-lead'),
      hm: x.querySelector('.cm-hm'), kill: x.querySelector('.cm-kill'), alert: x.querySelector('.cm-alert'), vig: x.querySelector('.cm-vig'), from: x.querySelector('.cm-from'), fromT: 0, fromI: -1,
      hp: x.querySelector('.bar.hp i'), sh: x.querySelector('.bar.sh i'), bo: x.querySelector('.bar.bo i'), he: x.querySelector('.bar.he i'), heBar: x.querySelector('.bar.he'), mi: x.querySelector('.mi'), spd: x.querySelector('.spd'),
      radar: x.querySelector('.cm-radar'), rctx: x.querySelector('.cm-radar').getContext('2d'), c: {}, hmT: 0, killT: 0, vigT: 0, vigC: '', alertK: '', rect: null,
    }));
    this.c = {}; this.t = 0; this.feed = []; this.bannerT = 0;
    this.$.pause.addEventListener('click', () => o.onPause?.());
  }
  set(k, v, prop = 'textContent') { if (this.c[k] === v) return; this.c[k] = v; this.$[k][prop] = v; }
  vset(V, k, el, v, prop = 'textContent') { if (V.c[k] === v) return; V.c[k] = v; el[prop] = v; }
  layout(vps) {
    this.v.forEach((V, i) => { const r = vps[i] || vps[0]; V.rect = r; V.el.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; V.el.classList.toggle('small', r.w < 560 || r.h < 420); });
  }
  banner(title, sub = '', cls = '', dur = 2.2) {
    const b = this.$.banner;
    b.className = `cm-banner on ${cls}`;
    b.innerHTML = `<b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    this.bannerT = dur;
  }
  feedLine(html) { this.feed.unshift({ html, t: 4 }); if (this.feed.length > 4) this.feed.length = 4; this.drawFeed(); }
  drawFeed() { this.$.feed.innerHTML = this.feed.map((f) => `<div style="opacity:${Math.min(1, f.t)}">${f.html}</div>`).join(''); }
  // HUD reactions to simulation events
  event(e) {
    const V = this.v[e.p];
    switch (e.k) {
      case 'hit': if (V) { V.hmT = 0.16; V.hm.className = `cm-hm on ${e.sh ? 'sh' : ''}`; } break;
      case 'kill': if (V && e.p >= 0) { V.killT = 1.3; V.kill.textContent = `Abbattuto! +${fmt(e.pts)}`; V.kill.className = 'cm-kill on'; V.hmT = 0.3; V.hm.className = 'cm-hm on kill'; } break;
      case 'sub': if (V) { V.killT = 1.5; V.kill.textContent = `${SUBS[e.sub]?.name || 'Sistema'} distrutto!`; V.kill.className = 'cm-kill on'; } break;
      case 'hurt': if (V && e.p >= 0) { V.vigT = 0.45; V.vigC = e.sh ? 'sh' : 'hp'; if (e.by >= 0 && e.by < MAXS && e.by !== e.i) { V.fromT = 0.9; V.fromI = e.by; } } break;
      case 'lock': if (V) { V.tgt.classList.add('locked-pop'); setTimeout(() => V.tgt.classList.remove('locked-pop'), 250); } break;
    }
  }
  update(dt, view, input) {
    const S = this.sim; this.t += dt;
    // global line
    this.set('score', fmt(S.score)); this.set('time', mmss(S.t));
    this.set('obj', this.objective(), 'innerHTML');
    if (S.type === 'skirmish') this.set('board', this.board(), 'innerHTML'); else if (this.c.board !== '') this.set('board', '', 'innerHTML');
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.$.banner.classList.remove('on');
    if (this.feed.length) { let ch = false; for (const f of this.feed) { const was = f.t >= 1; f.t -= dt; if (f.t < 1 || was !== f.t >= 1) ch = true; } const n = this.feed.length; this.feed = this.feed.filter((f) => f.t > 0); if (ch || n !== this.feed.length) this.drawFeed(); }
    this.frame = (this.frame || 0) + 1;
    for (let i = 0; i < this.v.length; i++) this.updateView(i, dt, view, input);
  }
  objective() {
    const S = this.sim, M = S.mission, ty = S.type;
    const foes = S.S.reduce((a, s) => a + (s.alive && s.team === 1 && s.player < 0 ? 1 : 0), 0);
    const wave = S.waveTotal ? `Ondata ${Math.max(1, Math.min(S.waveTotal, S.wave + 1))}/${S.waveTotal}` : `Ondata ${Math.max(1, S.wave + 1)}`;
    if (S.state === 'intro') return `<b>${esc(M ? `${M.id}. ${M.name}` : S.o.daily ? 'Sfida del giorno' : ty === 'skirmish' ? 'Schermaglia' : 'Sopravvivenza')}</b><span>${esc(M ? M.brief : ty === 'skirmish' ? `Primo a ${S.limit} abbattimenti` : 'Resisti più ondate che puoi')}</span>`;
    if (ty === 'escort') {
      const cg = S.C.filter((c) => c.kind === 'cargo' && (c.on || c.jumped)), alive = cg.filter((c) => !c.dead), p = Math.round(Math.max(0, ...alive.map((c) => c.jumped ? 1 : c.prog)) * 100);
      return `<b>Scorta il convoglio</b><span>Cargo ${alive.length}/3 (ne servono ${M.need}) · rotta ${Math.min(100, p)}% · ${wave}</span>${this.pbar(cg.map((c) => (c.dead ? 0 : c.hp / c.maxHp)))}`;
    }
    if (ty === 'intercept') { const st = S.C.find((c) => c.kind === 'stazione'); return `<b>Difendi la Polaris</b><span>${wave} · bombardieri ${S.S.filter((s) => s.alive && s.kind === 'bombardiere').length} · nemici ${foes}</span>${this.pbar([st ? st.hp / st.maxHp : 0])}`; }
    if (ty === 'assault') { const pl = S.C.filter((c) => c.kind === 'piattaforma' && c.on && !c.dead); return `<b>Distruggi le piattaforme</b><span>Rimaste ${pl.length} · torrette ${pl.reduce((a, c) => a + c.subs.filter((u) => u.alive).length, 0)} · caccia ${foes}</span>`; }
    if (ty === 'boss') {
      const bs = S.C.filter((c) => c.on && CAPS[c.kind].pts >= 3000); if (!bs.length) return '';
      const live = bs.filter((c) => !c.dead);
      if (bs.length > 1 || M?.boss2) {
        const gen = live.reduce((a, c) => a + c.subs.filter((u) => u.kind === 'scudo' && u.alive).length, 0);
        return `<b>${live.length > 1 ? 'Due navi capitali' : live.length ? esc(CAPS[live[0].kind].name) : 'Distrutte!'}</b><span>${live.length ? `Scudi attivi: ${gen} generator${gen === 1 ? 'e' : 'i'} · torrette ${live.reduce((a, c) => a + c.subs.filter((u) => u.kind === 'torretta' && u.alive).length, 0)}` : 'Tutte le navi capitali abbattute'}</span>${this.pbar(bs.map((c) => (c.dead ? 0 : c.hp / c.maxHp)), gen ? 'shield' : 'boss')}`;
      }
      const b = bs[0];
      const gen = b.subs.filter((u) => u.kind === 'scudo' && u.alive).length;
      return `<b>${esc(CAPS[b.kind].name)}</b><span>${gen ? `Scudi attivi: ${gen} generator${gen > 1 ? 'i' : 'e'} da distruggere` : b.dead ? 'Distrutta!' : 'Scudi giù: colpisci lo scafo!'} · torrette ${b.subs.filter((u) => u.kind === 'torretta' && u.alive).length}</span>${this.pbar([b.hp / b.maxHp], gen ? 'shield' : 'boss')}`;
    }
    if (ty === 'skirmish') return `<b>${S.o.skirmish?.kind === 'squadre' ? 'Squadre' : 'Tutti contro tutti'}</b><span>Primo a ${S.limit} · ${mmss(Math.max(0, S.timeLimit - S.t + 2))}</span>`;
    return `<b>${esc(M ? M.name : S.o.daily ? 'Sfida del giorno' : 'Sopravvivenza')}</b><span>${wave} · nemici ${foes}${S.o.daily ? '' : ` · vite ${Math.max(0, S.S[0].lives)}`}</span>`;
  }
  pbar(list, cls = '') { return `<div class="cm-pb ${cls}">${list.map((k) => `<i><i style="transform:scaleX(${Math.max(0, Math.min(1, k)).toFixed(3)})"></i></i>`).join('')}</div>`; }
  board() {
    const S = this.sim, st = S.standings();
    if (st.sq) return `<div class="cm-teams"><b class="t0">Blu ${st.teams[0]}</b><b class="t1">${st.teams[1]} Rossi</b></div>`;
    return st.list.slice(0, 5).map((x, k) => `<div class="${x.player >= 0 ? 'me' : ''}" style="--c:${x.player >= 0 ? SEAT_COLORS[x.player] : FFA_COLORS[x.i % FFA_COLORS.length]}"><em>${k + 1}</em><b>${esc(this.nameOf(x.i))}</b><span>${x.kills}</span></div>`).join('');
  }
  nameOf(i) {
    const S = this.sim, s = S.S[i]; if (!s) return '';
    if (s.player >= 0) return this.o.names?.[s.player] || (this.nv > 1 || S.np > 1 ? `G${s.player + 1}` : 'Tu');
    if (S.type === 'skirmish') return ['Vega', 'Rigel', 'Altair', 'Deneb', 'Mira', 'Sirio', 'Capella', 'Polluce'][i % 8];
    return FOES[s.kind]?.name || (s.team === 0 ? 'Gregario' : HULLS[s.kind]?.name || '');
  }
  tname(t) {
    const S = this.sim;
    if (t < MAXS) return this.nameOf(t);
    const c = S.C[(t - 1000) >> 6], k = (t - 1000) & 63;
    return k === 63 ? `${CAPS[c.kind].name} · scafo` : SUBS[c.subs[k].kind].name;
  }
  thp(t) {
    const S = this.sim;
    if (t < MAXS) { const s = S.S[t]; return [s.hp / s.maxHp, s.maxSh ? s.sh / s.maxSh : 0]; }
    const c = S.C[(t - 1000) >> 6], k = (t - 1000) & 63;
    return k === 63 ? [c.hp / c.maxHp, 0] : [c.subs[k].hp / c.subs[k].maxHp, 0];
  }
  // place an element at (x, y) css px inside the view
  pos(el, x, y, r) { el.style.transform = `translate3d(${(x - r.x).toFixed(1)}px, ${(y - r.y).toFixed(1)}px, 0)`; }
  edge(el, i, r, nx, ny, cls, label) {
    // arrow on an ellipse inside the view, pointing at ndc direction (nx, ny)
    const a = Math.atan2(-ny, nx), ex = r.w * 0.5 - 34, ey = r.h * 0.5 - 40;
    const x = r.x + r.w / 2 + Math.cos(a) * ex, y = r.y + r.h / 2 + Math.sin(a) * ey;
    el.style.transform = `translate3d(${(x - r.x).toFixed(1)}px, ${(y - r.y).toFixed(1)}px, 0)`; el.style.setProperty('--a', `${a.toFixed(3)}rad`);
    if (el._c !== cls) { el._c = cls; el.className = `cm-arw on ${cls}`; }
    if (el._l !== label) { el._l = label; el.dataset.l = label || ''; }
  }
  updateView(i, dt, view, input) {
    const S = this.sim, V = this.v[i], s = S.S[i], r = V.rect; if (!s || !r) return;
    V.el.classList.toggle('dead', !s.alive);
    // timers
    if (V.hmT > 0 && (V.hmT -= dt) <= 0) V.hm.className = 'cm-hm';
    if (V.killT > 0 && (V.killT -= dt) <= 0) V.kill.className = 'cm-kill';
    if (V.vigT > 0) { V.vigT -= dt; V.vig.className = `cm-vig on ${V.vigC}`; V.vig.style.opacity = Math.min(1, V.vigT * 3).toFixed(2); } else if (V.vig.style.opacity !== '0') V.vig.style.opacity = '0';
    // who is shooting at me: an arc on that side of the reticle
    if (V.fromT > 0) {
      V.fromT -= dt; const q = S.S[V.fromI];
      if (V.fromT <= 0 || !s.alive || !q?.alive) { V.fromT = 0; V.from.style.opacity = '0'; } else { view.project(i, q.x, q.y, q.z, PR); V.from.style.transform = `rotate(${Math.atan2(PR[3], PR[4]).toFixed(3)}rad)`; V.from.style.opacity = Math.min(1, V.fromT * 2.5).toFixed(2); }
    }
    // bars
    const set = (k, el, v) => this.vset(V, k, el, v);
    const tr = (k, el, f) => { const v = `scaleX(${Math.max(0, Math.min(1, f)).toFixed(3)})`; if (V.c[k] !== v) { V.c[k] = v; el.style.transform = v; } };
    tr('hp', V.hp, s.alive ? s.hp / s.maxHp : 0); tr('sh', V.sh, s.maxSh ? s.sh / s.maxSh : 0); tr('bo', V.bo, s.boostE); tr('he', V.he, s.heat);
    V.heBar.classList.toggle('over', s.overT > 0); V.hp.parentNode.classList.toggle('low', s.alive && s.hp < s.maxHp * 0.3);
    const inf = S.twist === 'missili';
    set('mi', V.mi, inf ? '∞' : '▮'.repeat(Math.max(0, s.miss)) + '▯'.repeat(Math.max(0, s.maxMiss - s.miss)));
    set('spd', V.spd, String(Math.round(s.alive ? s.spd : 0)));
    if (input?.touch && input.touch.seat === i) { input.touch.setLock(Math.min(1, s.lockT / LOCK_T), inf ? Infinity : s.miss); input.touch.setEnergy(s.boostE, s.heat, s.overT > 0); }
    // alerts: missile coming, out of the area, shot down
    let alert = '', acls = '';
    const incoming = S.M.some((m) => m.on && m.tgt === i && !m.dumb && !m.kind);
    if (!s.alive) { alert = s.respT > 0 ? `Abbattuto · rientri tra ${Math.ceil(s.respT)}` : 'Abbattuto'; acls = 'bad'; }
    else if (incoming) { alert = 'Missile in arrivo! Rollio!'; acls = 'bad blink'; }
    else if (s.outT > 0) { alert = 'Fuori zona: rientra'; acls = 'warn'; }
    else if (s.overT > 0) { alert = 'Cannoni surriscaldati'; acls = 'warn'; }
    else if (s.lockT >= LOCK_T) { alert = 'Agganciato: rilascia per lanciare'; acls = 'good'; }
    if (V.alertK !== alert + acls) { V.alertK = alert + acls; V.alert.textContent = alert; V.alert.className = `cm-alert ${alert ? 'on' : ''} ${acls}`; }
    // reticle at the convergence point, mouse cursor
    const showAim = s.alive;
    view.project(i, s.x + s.fx * 220, s.y + s.fy * 220, s.z + s.fz * 220, PR);
    V.ret.style.display = showAim ? '' : 'none';
    if (showAim) { this.pos(V.ret, PR[0], PR[1], r); this.pos(V.hm, PR[0], PR[1], r); }
    const cur = input?.cursor(i);
    if (cur && showAim) { V.cur.style.display = ''; this.pos(V.cur, cur.x, cur.y, r); } else V.cur.style.display = 'none';
    // target
    const t = s.alive ? s.tgt : -1;
    let usedArw = 0, usedMk = 0;
    if (t >= 0 && S.valid(t)) {
      S.tpos(t, PT);
      const d = Math.hypot(PT[0] - s.x, PT[1] - s.y, PT[2] - s.z);
      view.project(i, PT[0], PT[1], PT[2], PR);
      const on = PR[2] && PR[3] > -1 && PR[3] < 1 && PR[4] > -1 && PR[4] < 1;
      if (on) {
        const cam = view.cams[i].cam, f = r.h / 2 / Math.tan((cam.fov * Math.PI) / 360), px = Math.max(22, Math.min(140, (PT[6] * 2.4 * f) / Math.max(1, d)));
        V.tgt.style.display = ''; V.tgt.style.setProperty('--s', `${px.toFixed(0)}px`); this.pos(V.tgt, PR[0], PR[1], r);
        const lk = Math.min(1, s.lockT / LOCK_T);
        V.lk.style.strokeDashoffset = String(100 - lk * 100); V.tgt.classList.toggle('locked', lk >= 1); V.tgt.classList.toggle('locking', lk > 0 && lk < 1);
        V.tgt.classList.toggle('ally', S.tteam(t) === s.team);
        set('tn', V.lbB, this.tname(t)); set('td', V.lbS, `${Math.round(d)} m`);
        const [hp, sh] = this.thp(t); tr('th', V.lbH, hp); V.lbH.classList.toggle('sh', sh > 0);
        // the lead pip: where to shoot
        S.lead(s.x, s.y, s.z, t, BOLT, LD);
        view.project(i, LD[0], LD[1], LD[2], PR);
        if (PR[2] && d < 900) { V.lead.style.display = ''; this.pos(V.lead, PR[0], PR[1], r); const a = (LD[0] - s.x) * s.fx + (LD[1] - s.y) * s.fy + (LD[2] - s.z) * s.fz, l = Math.hypot(LD[0] - s.x, LD[1] - s.y, LD[2] - s.z); V.lead.classList.toggle('hot', a / l > 0.9975 && d < BOLT * 1.05); } else V.lead.style.display = 'none';
      } else {
        V.tgt.style.display = 'none'; V.lead.style.display = 'none';
        this.edge(V.arw[usedArw++], i, r, PR[3], PR[4], 'tgt', `${Math.round(d)} m`);
      }
    } else { V.tgt.style.display = 'none'; V.lead.style.display = 'none'; }
    // missiles coming at me: red arrows
    if (s.alive) for (const m of S.M) {
      if (!m.on || m.tgt !== i || m.dumb || usedArw >= NARW) continue;
      view.project(i, m.x, m.y, m.z, PR);
      const on = PR[2] && Math.abs(PR[3]) < 0.95 && Math.abs(PR[4]) < 0.95;
      if (!on) this.edge(V.arw[usedArw++], i, r, PR[3], PR[4], 'miss', '');
    }
    // markers: fighters and structures on screen, objectives off screen
    if (s.alive) {
      for (const q of S.S) {
        if (!q.alive || q.i === i || q.i === t || usedMk >= NMK) continue;
        const d2 = (q.x - s.x) ** 2 + (q.y - s.y) ** 2 + (q.z - s.z) ** 2; if (d2 > 1300 * 1300) continue;
        view.project(i, q.x, q.y, q.z, PR);
        if (!PR[2] || Math.abs(PR[3]) > 1 || Math.abs(PR[4]) > 1) continue;
        const el = V.mk[usedMk++], cls = q.team === s.team ? (q.player >= 0 ? 'mate' : 'ally') : FOES[q.kind]?.torpedo ? 'foe bomb' : 'foe';
        if (el._c !== cls) { el._c = cls; el.className = `cm-mk on ${cls}`; }
        this.pos(el, PR[0], PR[1], r);
        const lb = q.player >= 0 && q.player !== i ? `G${q.player + 1}` : cls === 'foe bomb' ? 'Siluri' : '';
        if (el._l !== lb) { el._l = lb; el.firstChild.textContent = lb; }
      }
      let worst = null; // off screen the convoy is one arrow (its most damaged cargo), not three on top of each other
      for (const c of S.C) {
        if (!c.on || c.dead) continue;
        const friendly = c.team === s.team, obj = friendly ? S.type === 'escort' || S.type === 'intercept' : true;
        if (!obj) continue;
        const h = c.hull[c.hull.length >> 1];
        view.project(i, h.x, h.y + h.r, h.z, PR);
        const on = PR[2] && Math.abs(PR[3]) < 1 && Math.abs(PR[4]) < 1;
        const lbl = `${CAPS[c.kind].name.split(' ')[0]} ${Math.round((c.hp / c.maxHp) * 100)}%`;
        if (on && usedMk < NMK) { const el = V.mk[usedMk++], cls = friendly ? 'obj' : 'cap'; if (el._c !== cls) { el._c = cls; el.className = `cm-mk on ${cls}`; } this.pos(el, PR[0], PR[1], r); if (el._l !== lbl) { el._l = lbl; el.firstChild.textContent = lbl; } }
        else if (!on && c.kind === 'cargo') { if (!worst || c.hp / c.maxHp < worst.hp) worst = { hp: c.hp / c.maxHp, x: PR[3], y: PR[4], lbl }; }
        else if (!on && usedArw < NARW && (friendly || t < 0 || t < MAXS)) this.edge(V.arw[usedArw++], i, r, PR[3], PR[4], friendly ? 'obj' : 'cap', lbl);
      }
      if (worst && usedArw < NARW) this.edge(V.arw[usedArw++], i, r, worst.x, worst.y, 'obj', worst.lbl);
      // nothing targeted: point at the nearest enemy
      if (t < 0 && usedArw < NARW) {
        let best = null, bd = 1e12;
        for (const q of S.S) if (q.alive && q.team !== s.team) { const d2 = (q.x - s.x) ** 2 + (q.y - s.y) ** 2 + (q.z - s.z) ** 2; if (d2 < bd) { bd = d2; best = q; } }
        if (best) { view.project(i, best.x, best.y, best.z, PR); if (!(PR[2] && Math.abs(PR[3]) < 1 && Math.abs(PR[4]) < 1)) this.edge(V.arw[usedArw++], i, r, PR[3], PR[4], 'foe', `${Math.round(Math.sqrt(bd))} m`); }
      }
    }
    for (let k = usedMk; k < NMK; k++) if (V.mk[k]._c !== '') { V.mk[k]._c = ''; V.mk[k].className = 'cm-mk'; }
    for (let k = usedArw; k < NARW; k++) if (V.arw[k]._c !== '') { V.arw[k]._c = ''; V.arw[k].className = 'cm-arw'; }
    // radar (every other frame)
    if (this.frame % 2 === i % 2) this.radar(V, s);
  }
  radar(V, s) {
    const S = this.sim, g = V.rctx, W = 150, R = 68, cx = 75, cy = 75, RANGE = 1300;
    g.clearRect(0, 0, W, W);
    g.fillStyle = 'rgba(6,12,24,.55)'; g.beginPath(); g.arc(cx, cy, R + 4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(127,232,255,.35)'; g.lineWidth = 1;
    for (const k of [1, 0.5]) { g.beginPath(); g.arc(cx, cy, R * k, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.globalAlpha = 0.4; g.stroke(); g.globalAlpha = 1;
    // view cone
    g.fillStyle = 'rgba(127,232,255,.10)'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6); g.fill();
    if (!s.alive) return;
    // local frame: right (x), forward (y up on the radar), up for the height marks
    const rx = s.fy * s.uz - s.fz * s.uy, ry = s.fz * s.ux - s.fx * s.uz, rz = s.fx * s.uy - s.fy * s.ux;
    const dot = (x, y, z, col, size, tri, ring) => {
      const dx = x - s.x, dy = y - s.y, dz = z - s.z;
      let lx = dx * rx + dy * ry + dz * rz, lf = dx * s.fx + dy * s.fy + dz * s.fz; const lu = dx * s.ux + dy * s.uy + dz * s.uz;
      let px = (lx / RANGE) * R, py = -(lf / RANGE) * R; const l = Math.hypot(px, py), edge = l > R;
      if (edge) { px *= R / l; py *= R / l; }
      g.fillStyle = col; g.globalAlpha = edge ? 0.55 : 1;
      if (tri && Math.abs(lu) > 40) { g.beginPath(); const sgn = lu > 0 ? -1 : 1; g.moveTo(cx + px, cy + py + sgn * size * 1.3); g.lineTo(cx + px - size, cy + py - sgn * size * 0.7); g.lineTo(cx + px + size, cy + py - sgn * size * 0.7); g.fill(); }
      else g.fillRect(cx + px - size / 2, cy + py - size / 2, size, size);
      if (ring) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx + px, cy + py, size + 3, 0, Math.PI * 2); g.stroke(); }
      g.globalAlpha = 1;
    };
    for (const c of S.C) { if (!c.on || c.dead) continue; dot(c.x, c.y, c.z, c.team === s.team ? '#ffd23f' : '#ff7a3d', 8, false, false); }
    for (const q of S.S) { if (!q.alive || q === s) continue; const foe = q.team !== s.team; dot(q.x, q.y, q.z, foe ? (FOES[q.kind] ? '#ff4f5e' : FFA_COLORS[q.i % 8]) : q.player >= 0 ? SEAT_COLORS[q.player] : '#7fc8ff', foe ? 4 : 3.5, true, q.i === s.tgt); }
    for (const m of S.M) if (m.on && m.tgt === s.i) dot(m.x, m.y, m.z, '#ffffff', 3, false, false);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx, cy - 6); g.lineTo(cx - 4, cy + 4); g.lineTo(cx + 4, cy + 4); g.fill();
  }
  destroy() { this.el.remove(); }
}
