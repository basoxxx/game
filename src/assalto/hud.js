// Assalto Baso — the DOM HUD over the canvas: dynamic crosshair (gap = current spread), hit markers (body /
// head / tag-out), damage direction arcs, health and armour, ammo and grenades, kill feed, score / timer /
// round, rotating radar (allies always, enemies when they make noise), banners, plant / defuse / revive
// progress, context prompts, sniper scope, Tab scoreboard, the Bomba buy menu, ally markers, mode panel.
// Writes to the DOM only when a value changes.
import { WEAPONS, TEAMS, FFA_COLORS, SHOP, PRIMARIES, GRENADES, MODES } from './meta.js';
import { esc } from '../ui/dom.js';

const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
import { DRONE_NAMES } from './drones/config.js';
const WNAME = (id) => (id === 'nade' ? 'Granate' : WEAPONS[id]?.name || '');

export class AssaltoHud {
  // o: { me, names, touchUI, onBuy(id), onPause(), onCloseBuy() }
  constructor(root, sim, o = {}) {
    this.sim = sim; this.o = o; this.me = o.me ?? 0; this.cache = {}; this.feedN = 0; this.marks = []; this.dmgs = []; this.banners = [];
    const el = this.el = document.createElement('div'); el.className = 'as-hud';
    el.innerHTML = `
      <div class="as-tags"></div>
      <div class="as-xh"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b></b></div>
      <div class="as-hm"><i></i><i></i><i></i><i></i></div>
      <div class="as-dmg"></div>
      <div class="as-scope"><div class="as-scope-c"></div></div>
      <div class="as-top"><div class="as-sc a"><b></b><span></span></div><div class="as-clock"><b></b><span></span></div><div class="as-sc b"><b></b><span></span></div></div>
      <canvas class="as-radar" width="200" height="200"></canvas>
      <div class="as-feed"></div>
      <div class="as-vit"><div class="as-hp"><i></i><b></b></div><div class="as-ar"><i></i><b></b></div><div class="as-money"></div></div>
      <div class="as-ammo"><div class="as-wn"></div><div class="as-mag"><b></b><span></span></div><div class="as-nades"></div></div>
      <div class="as-kp"></div>
      <div class="as-prompt"></div>
      <div class="as-prog"><i></i><span></span></div>
      <div class="as-banner"><b></b><span></span></div>
      <div class="as-dead"><b></b><span></span><button class="as-swap" type="button" hidden></button></div>
      <div class="as-mpanel"></div>
      <div class="as-board" role="dialog" aria-label="Classifica"></div>
      <div class="as-buy" role="dialog" aria-label="Acquisti"></div>
      ${o.touchUI ? '<button class="as-pausebtn" aria-label="Pausa">II</button><button class="as-boardbtn" aria-label="Classifica">≡</button>' : ''}`;
    root.appendChild(el);
    const q = (s) => el.querySelector(s);
    this.E = { xh: q('.as-xh'), hm: q('.as-hm'), dmg: q('.as-dmg'), scope: q('.as-scope'), top: q('.as-top'), scA: q('.as-sc.a'), scB: q('.as-sc.b'), clock: q('.as-clock'), radar: q('.as-radar'), feed: q('.as-feed'), hp: q('.as-hp'), ar: q('.as-ar'), money: q('.as-money'), wn: q('.as-wn'), mag: q('.as-mag'), nades: q('.as-nades'), prompt: q('.as-prompt'), prog: q('.as-prog'), banner: q('.as-banner'), dead: q('.as-dead'), swap: q('.as-swap'), kp: q('.as-kp'), board: q('.as-board'), buy: q('.as-buy'), tags: q('.as-tags'), mpanel: q('.as-mpanel') };
    this.rc = this.E.radar.getContext('2d');
    q('.as-pausebtn')?.addEventListener('click', () => o.onPause?.());
    q('.as-boardbtn')?.addEventListener('click', () => this.showBoard(!this.boardOn));
    this.E.swap.addEventListener('click', () => o.onSwap?.());
    this.E.buy.addEventListener('click', (e) => { const b = e.target.closest('[data-buy]'); if (b) o.onBuy?.(b.dataset.buy); if (e.target.closest('[data-close]')) o.onCloseBuy?.(); });
    this.mapImg = this.radarMap();
  }
  set(k, el, v, prop = 'textContent') { if (this.cache[k] === v) return; this.cache[k] = v; el[prop] = v; }
  cls(k, el, c, on) { const key = k + c; if (this.cache[key] === on) return; this.cache[key] = on; el.classList.toggle(c, on); }
  color(i) { const S = this.sim, p = S.players[i]; return S.def.hud?.color?.(S, i) || (S.ffa ? FFA_COLORS[i % FFA_COLORS.length] : TEAMS[p.team & 1].color); }
  name(i) { return this.o.names?.[i] || this.sim.players[i]?.name || '?'; }
  // ───────── events
  hit(e) {
    const me = this.me;
    if (e.p === me && (e.v !== me)) {
      const hm = this.E.hm; hm.classList.remove('on', 'head', 'kill'); void hm.offsetWidth; hm.classList.add('on'); if (e.head) hm.classList.add('head'); if (e.kill) hm.classList.add('kill');
    }
    if (e.v === me && e.p !== me) {
      const S = this.sim, src = e.p >= 0 ? S.players[e.p] : null, p = S.players[me];
      const sx = src ? src.x : e.x - (e.dx || 0), sz = src ? src.z : e.z - (e.dz || 0);
      this.dmgs.push({ x: sx, z: sz, t: 1.2 });
    }
  }
  kill(e) {
    const S = this.sim, row = document.createElement('div'); row.className = 'as-kf';
    const k = e.p >= 0 ? `<b style="color:${this.color(e.p)}">${esc(this.name(e.p))}</b>` : '';
    const w = WEAPONS[e.w]?.name || S.def.hud?.wname?.(e.w) || (e.w === 'frag' ? 'Granata' : e.w === 'bomba' ? 'Ordigno' : e.w === 'world' ? 'Fuori mappa' : DRONE_NAMES[e.w] || e.w || '');
    row.innerHTML = `${k}<span class="w">${esc(w)}${e.head ? ' <i class="hs">◉</i>' : ''}</span><b style="color:${this.color(e.v)}">${esc(this.name(e.v))}</b>`;
    if (e.p === this.me || e.v === this.me) row.classList.add('me');
    this.E.feed.prepend(row);
    while (this.E.feed.children.length > 5) this.E.feed.lastChild.remove();
    setTimeout(() => row.classList.add('old'), 5000); setTimeout(() => row.remove(), 6000);
    if (e.p === this.me && e.v !== this.me) this.killPop(e);
  }
  // confirmation under the crosshair; eliminations within 4 s of each other are counted together
  killPop(e) {
    const now = this.sim.t, chain = this.chain = this.chain && now - this.chain.t < 4 ? { n: this.chain.n + 1, t: now } : { n: 1, t: now };
    const el = this.E.kp, multi = ['', '', 'Doppietta', 'Tripletta', 'Poker', 'Cinquina'][Math.min(5, chain.n)];
    el.innerHTML = `${multi ? `<em>${multi}!</em>` : ''}<span>${e.head ? '◉ ' : ''}Eliminato <b style="color:${this.color(e.v)}">${esc(this.name(e.v))}</b></span>`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
  banner(title, sub = '', cls = '', t = 2) {
    const b = this.E.banner; b.className = `as-banner on ${cls}`; b.querySelector('b').textContent = title; b.querySelector('span').textContent = sub;
    clearTimeout(this.bT); this.bT = setTimeout(() => b.classList.remove('on'), t * 1000);
  }
  showBoard(on) { this.boardOn = on; this.E.board.classList.toggle('on', on); if (on) this.board(); }
  showBuy(on) { this.buyOn = on; this.E.buy.classList.toggle('on', on); if (on) this.buyMenu(true); }
  // ───────── per frame. ctx: { spreadPx, ads, scope, camYaw, fp, spectating, reload, view, prompt, usePct, useLabel }
  update(dt, ctx) {
    const S = this.sim, p = S.players[this.me], E = this.E;
    // crosshair
    const gap = Math.round(Math.max(3, Math.min(90, ctx.spreadPx || 0)));
    const hideX = !ctx.fp || ctx.scope || !p.alive || S.curId(p) === 'nade' && false;
    this.cls('xh', E.xh, 'off', hideX || (ctx.ads > 0.6 && !ctx.scope && S.curId(p) !== 'tuono'));
    if (this.cache.gap !== gap) { this.cache.gap = gap; E.xh.style.setProperty('--gap', `${gap}px`); }
    this.cls('xhe', E.xh, 'enemy', !!ctx.onEnemy);
    this.cls('scope', E.scope, 'on', !!ctx.scope && ctx.ads > 0.9 && p.alive && ctx.fp);
    // vitals
    this.set('hp', E.hp.querySelector('b'), String(Math.max(0, Math.ceil(p.hp))));
    const hpw = `${Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100))}%`; if (this.cache.hpw !== hpw) { this.cache.hpw = hpw; E.hp.querySelector('i').style.width = hpw; }
    this.cls('hplow', E.hp, 'low', p.hp > 0 && p.hp < 30);
    this.set('ar', E.ar.querySelector('b'), String(Math.ceil(p.armour)));
    this.cls('arv', E.ar, 'off', p.armour <= 0);
    const arw = `${Math.min(100, p.armour)}%`; if (this.cache.arw !== arw) { this.cache.arw = arw; E.ar.querySelector('i').style.width = arw; }
    const money = S.mode === 'bomba' ? `${p.credits.toLocaleString('it-IT')} cr` : S.zb || S.def.coop ? `${Math.floor(p.pts).toLocaleString('it-IT')} punti` : '';
    this.set('money', E.money, money);
    // ammo
    const id = S.curId(p), g = S.curGun(p);
    this.set('wn', E.wn, id === 'nade' ? GRENADES[p.nadeKind].short : WNAME(id) + (g?.r ? ` · ${['', 'Rara', 'Epica', 'Leggendaria'][g.r]}` : ''));
    const inf = S.twist === 'nastro' || S.rules.infAmmo;
    this.set('mag', E.mag.querySelector('b'), g ? String(g.mag) : id === 'nade' ? String(p.nadeKind === 'frag' ? p.frags : p.smokes) : '—');
    this.set('res', E.mag.querySelector('span'), g ? (inf ? '∞' : `/ ${g.res}`) : '');
    this.cls('magl', E.mag, 'low', !!g && g.mag <= Math.ceil(S.magOf(g) * 0.25));
    this.set('nades', E.nades, `${p.frags ? `<i class="f">●</i>×${p.frags}` : ''} ${p.smokes ? `<i class="s">●</i>×${p.smokes}` : ''}${p.bomb ? ' <i class="bomb">◆ ordigno</i>' : ''}`, 'innerHTML');
    // top: score and clock
    this.top();
    // hit marker / damage arcs
    for (let k = this.dmgs.length - 1; k >= 0; k--) { const d = this.dmgs[k]; d.t -= dt; if (d.t <= 0) this.dmgs.splice(k, 1); }
    const dk = this.dmgs.map((d) => `${Math.round(d.x)},${Math.round(d.z)},${(d.t * 4) | 0}`).join('|') + Math.round(ctx.camYaw * 20);
    if (this.cache.dmg !== dk) {
      this.cache.dmg = dk;
      E.dmg.innerHTML = this.dmgs.map((d) => { const ang = Math.atan2(-(d.x - p.x), -(d.z - p.z)), rel = -(ang - ctx.camYaw) * 180 / Math.PI; return `<i style="transform:rotate(${rel.toFixed(1)}deg);opacity:${Math.min(1, d.t).toFixed(2)}"></i>`; }).join('');
    }
    // prompt & progress
    this.set('prompt', E.prompt, ctx.prompt || '');
    this.cls('prompt', E.prompt, 'on', !!ctx.prompt);
    const pr = ctx.usePct || 0;
    this.cls('prog', E.prog, 'on', pr > 0);
    if (pr > 0) { const w = `${Math.round(pr * 100)}%`; if (this.cache.prw !== w) { this.cache.prw = w; E.prog.querySelector('i').style.width = w; } this.set('prl', E.prog.querySelector('span'), ctx.useLabel || ''); }
    // death / spectate
    const deadTxt = !p.alive && !p.down ? (ctx.respawnIn > 0 ? `Rientri tra ${Math.ceil(ctx.respawnIn)}` : ctx.spectating ? `Stai guardando ${this.name(ctx.spectating.i)}` : '') : '';
    this.set('dead', E.dead.querySelector('b'), !p.alive && !p.down ? 'Sei uscito di scena' : p.down ? 'A terra!' : '');
    this.set('dead2', E.dead.querySelector('span'), p.down ? 'Aspetta un compagno: ti rialza tenendo E vicino a te' : deadTxt);
    this.cls('dead', E.dead, 'on', !p.alive);
    const sw = !p.alive && !p.down && S.rules.canSwap?.(S) ? `${this.o.touchUI ? '' : '[B] '}Cambia arma · ${WNAME(this.want || p.want)}` : '';
    if (this.cache.sw !== sw) { this.cache.sw = sw; E.swap.hidden = !sw; E.swap.textContent = sw; }
    // radar
    this.radarT = (this.radarT || 0) - dt; if (this.radarT <= 0) { this.radarT = 0.066; this.radar(ctx); }
    // ally markers
    this.tagsT = (this.tagsT || 0) - dt; if (this.tagsT <= 0) { this.tagsT = 0.033; this.tags(ctx); }
    if (this.boardOn) { this.boardT = (this.boardT || 0) - dt; if (this.boardT <= 0) { this.boardT = 0.5; this.board(); } }
    if (this.buyOn) { this.buyT = (this.buyT || 0) - dt; if (this.buyT <= 0) { this.buyT = 0.25; this.buyMenu(); } }
    const mp = S.def.hud?.panel?.(S, this.me) || '';
    this.set('mp', E.mpanel, mp, 'innerHTML'); this.cls('mp', E.mpanel, 'on', !!mp);
  }
  top() {
    const S = this.sim, E = this.E, p = S.players[this.me];
    let a = '', as = '', b = '', bs = '', c = '', cs = '';
    const HT = S.def.hud?.top?.(S, p);   // a mode can write its own header (Alieni)
    if (HT) [a, as, b, bs, c, cs] = HT;
    else if (S.mode === 'bomba') {
      const atk = S.atk;
      a = String(S.score[0]); as = `${TEAMS[0].name}${atk === 0 ? ' · attacco' : ' · difesa'}`; b = String(S.score[1]); bs = `${TEAMS[1].name}${atk === 1 ? ' · attacco' : ' · difesa'}`;
      c = S.state === 'buy' ? mmss(S.stateT) : S.bomb?.state === 'planted' ? mmss(S.bomb.t) : S.state === 'post' ? '—' : mmss(S.roundT);
      cs = S.state === 'buy' ? `Round ${S.round} · acquisti` : S.bomb?.state === 'planted' ? `Ordigno nel sito ${S.bomb.site}!` : `Round ${S.round} · primo a ${S.target}`;
      this.cls('clockp', E.clock, 'planted', S.bomb?.state === 'planted');
    } else if (S.mode === 'allenamento') {
      a = String(S.range.score); as = 'punti'; b = `${S.range.hits}`; bs = 'bersagli';
      c = S.state === 'warm' ? mmss(S.stateT) : mmss(S.timeLimit - (S.t - (S.liveAt || S.t))); cs = 'Allenamento';
    } else if (S.zb) {
      a = String(S.zb.wave); as = 'ondata'; b = String(S.zb.left); bs = 'zombi'; c = mmss(S.t - (S.zb.startT || 0)); cs = S.zb.state === 'pausa' ? 'Prossima ondata…' : 'Sopravvivi';
    } else if (S.ffa) {
      const ord = [...S.players].sort((x, y) => y.kills - x.kills), lead = ord[0];
      a = String(p.kills); as = 'tu'; b = String(lead === p ? ord[1]?.kills ?? 0 : lead.kills); bs = lead === p ? 'secondo' : esc(this.name(lead.i));
      c = S.state === 'warm' ? mmss(S.stateT) : mmss((S.timeLimit || 0) - (S.t - (S.liveAt || 0))); cs = `Primo a ${S.target}`;
    } else {
      a = String(S.score[0]); as = TEAMS[0].name; b = String(S.score[1]); bs = TEAMS[1].name;
      c = S.state === 'warm' ? mmss(S.stateT) : mmss((S.timeLimit || 0) - (S.t - (S.liveAt || 0))); cs = `Primi a ${S.target}`;
    }
    this.set('ta', E.scA.querySelector('b'), a); this.set('tas', E.scA.querySelector('span'), as);
    this.set('tb', E.scB.querySelector('b'), b); this.set('tbs', E.scB.querySelector('span'), bs);
    this.set('tc', E.clock.querySelector('b'), c); this.set('tcs', E.clock.querySelector('span'), cs);
  }
  // pre-rendered top view of the map for the radar (4 px per metre; less on big maps, which may paint their ground)
  radarMap() {
    const S = this.sim, M = S.map, k = Math.min(4, 1024 / Math.max(M.W, M.D)), c = document.createElement('canvas'); c.width = Math.ceil(M.W * k); c.height = Math.ceil(M.D * k);
    const g = c.getContext('2d'); g.fillStyle = 'rgba(30,36,44,0.92)'; g.fillRect(0, 0, c.width, c.height);
    M.paint?.(g, k);
    const boxes = [...M.boxes].sort((a, b) => a.b[1] - b.b[1]);
    for (const b of boxes) {
      if (b.bar != null || b.m === 'none') continue;
      const h = b.b[1], v = Math.max(60, Math.min(200, 70 + h * 22));
      g.fillStyle = b.door ? 'rgba(220,80,100,0.9)' : `rgb(${v},${v + 6},${v + 14})`;
      g.fillRect(b.a[0] * k, b.a[2] * k, (b.b[0] - b.a[0]) * k, (b.b[2] - b.a[2]) * k);
    }
    g.font = `bold ${k * 4}px system-ui`; g.fillStyle = 'rgba(255,214,90,0.95)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const key in M.sites) { const s = M.sites[key]; g.strokeStyle = 'rgba(255,214,90,0.6)'; g.lineWidth = 2; g.strokeRect(s.x0 * k, s.z0 * k, (s.x1 - s.x0) * k, (s.z1 - s.z0) * k); g.fillText(key, (s.x0 + s.x1) / 2 * k, (s.z0 + s.z1) / 2 * k); }
    return { c, k };
  }
  radar(ctx) {
    const S = this.sim, g = this.rc, R = 100, p = S.players[this.me], cam = ctx.cam || p, { c, k } = this.mapImg;
    const scale = 2.9 / k * (R / 100) * (100 / 32) / (100 / 32); // px per map px
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 200, 200);
    g.save(); g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(14,18,24,0.8)'; g.fillRect(0, 0, 200, 200);
    const zoom = S.def.hud?.radarZoom?.(S, p) ?? 3.1; // px per metre
    g.translate(R, R); g.rotate(ctx.camYaw); g.scale(zoom / k, zoom / k); g.translate(-cam.x * k, -cam.z * k);
    g.drawImage(c, 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const toR = (x, z) => { const dx = (x - cam.x) * zoom, dz = (z - cam.z) * zoom, cy = Math.cos(ctx.camYaw), sy = Math.sin(ctx.camYaw); return [R + dx * cy - dz * sy, R + dx * sy + dz * cy]; };
    // the device
    const B = S.bomb;
    if (B && (B.state === 'planted' || B.state === 'dropped' || (B.state === 'carried' && p.team === S.atk))) { const [x, y] = toR(B.x, B.z); g.fillStyle = B.state === 'planted' ? '#ff4040' : '#ffd25a'; g.fillRect(x - 4, y - 4, 8, 8); }
    for (const q of S.players) {
      if (q === p || !q.alive) continue;
      const ally = !S.ffa && q.team === p.team;
      if (!ally && !(q.spotted > 0)) continue;
      const [x, y] = toR(q.x, q.z);
      g.fillStyle = ally ? this.color(q.i) : '#ff4a4a'; g.beginPath(); g.arc(x, y, ally ? 4 : 4.5, 0, Math.PI * 2); g.fill();
      if (ally) { g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1; g.stroke(); }
    }
    for (const pl of ctx.radarExtra || []) { const [x, y] = toR(pl.x, pl.z); g.fillStyle = pl.c; g.beginPath(); g.arc(x, y, pl.r || 3, 0, Math.PI * 2); g.fill(); }
    S.def.hud?.radarDraw?.(g, toR, zoom, S, p);   // a mode's own drawing (circles, lines) in radar space
    g.restore();
    // me: arrow up
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(R, R - 7); g.lineTo(R + 5, R + 5); g.lineTo(R, R + 2); g.lineTo(R - 5, R + 5); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 2; g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.stroke();
    void scale;
  }
  tags(ctx) {
    const S = this.sim, V = ctx.view, p = S.players[this.me]; if (!V) return;
    let h = '';
    const o = {}, used = [];   // names that would cover another one are left out (the nearer mate keeps it)
    const mates = S.ffa ? [] : [...S.players].sort((a, b) => Math.hypot(a.x - ctx.cam.x, a.z - ctx.cam.z) - Math.hypot(b.x - ctx.cam.x, b.z - ctx.cam.z));
    for (const q of mates) {
      if (q === p || !q.alive || S.ffa || q.team !== p.team) continue;
      const pt = V.project(q.x, q.y + q.h + 0.45, q.z, o); if (!pt) continue;
      const d = Math.hypot(q.x - ctx.cam.x, q.z - ctx.cam.z);
      const show = d < 25 && !used.some((u) => Math.abs(u[0] - pt.x) < 90 && Math.abs(u[1] - pt.y) < 16); if (show) used.push([pt.x, pt.y]);
      h += `<i style="left:${pt.x.toFixed(0)}px;top:${pt.y.toFixed(0)}px;--c:${this.color(q.i)}"><b>${show ? esc(this.name(q.i)) : ''}</b></i>`;
    }
    for (const t of ctx.tagExtra || []) { const pt = V.project(t.x, t.y, t.z, o); if (pt) h += `<i class="${t.cls || ''}" style="left:${pt.x.toFixed(0)}px;top:${pt.y.toFixed(0)}px;--c:${t.c}"><b>${esc(t.label || '')}</b></i>`; }
    if (this.cache.tags !== h) { this.cache.tags = h; this.E.tags.innerHTML = h; }
  }
  board() {
    const S = this.sim, bomba = S.mode === 'bomba', zb = !!S.zb || !!S.def.coop;
    const row = (q) => `<tr class="${q.i === this.me ? 'me' : ''} ${q.alive ? '' : 'out'}"><td><i style="background:${this.color(q.i)}"></i>${esc(this.name(q.i))}${q.bot ? ' <small>bot</small>' : ''}</td><td>${q.kills}</td><td>${q.deaths}</td><td>${q.assists}</td>${bomba ? `<td>${q.credits}</td>` : ''}${zb ? `<td>${Math.floor(q.pts)}</td>` : ''}<td>${this.o.ping?.(q.i) ?? ''}</td></tr>`;
    const head = `<tr><th>Giocatore</th><th>E</th><th>U</th><th>A</th>${bomba ? '<th>Crediti</th>' : ''}${zb ? '<th>Punti</th>' : ''}<th></th></tr>`;
    const sorted = (L) => [...L].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    let html = `<h3>${esc(MODES[S.mode]?.name || S.def?.name || 'Classifica')} · ${esc(S.map.id === 'poligono' ? 'Poligono' : (S.mapName || ''))}</h3>`;
    if (S.ffa || zb || S.def.hud?.flatBoard) html += `<table>${head}${sorted(S.players).map(row).join('')}</table>`;
    else for (const t of [0, 1]) html += `<div class="as-bt" style="--c:${TEAMS[t].color}"><h4>${S.def.teamNames?.[t] || TEAMS[t].name} <b>${S.score[t]}</b></h4><table>${head}${sorted(S.players.filter((q) => q.team === t)).map(row).join('')}</table></div>`;
    if (this.cache.board !== html) { this.cache.board = html; this.E.board.innerHTML = html; }
  }
  buyMenu(force) {
    const S = this.sim, p = S.players[this.me];
    if (S.rules.canSwap) {
      const cur = this.want || p.want, now = p.alive && (S.state === 'warm' || p.inv > 0);
      const html = `<div class="as-buy-h"><b>Cambia arma</b><span>${now ? 'La prendi subito' : 'La avrai al prossimo rientro'}</span><button class="btn sm" data-close="1">Chiudi${this.o.touchUI ? '' : ' (B)'}</button></div><div class="as-buy-g">${PRIMARIES.map((id, k) => `<button data-buy="${id}" class="${cur === id ? 'own' : ''}"><kbd>${k + 1}</kbd><b>${esc(WEAPONS[id].name)}</b><span>${esc(WEAPONS[id].kind)}</span></button>`).join('')}</div>`;
      if (force || this.cache.buy !== html) { this.cache.buy = html; this.E.buy.innerHTML = html; }
      return;
    }
    const can = S.rules.canBuy?.(S, p);
    const items = SHOP.map((it, k) => {
      const owned = (it.id === 'armour' && p.armour >= 100) || (it.id === 'frag' && p.frags >= 1) || (it.id === 'smoke' && p.smokes >= 1) || p.guns[0]?.id === it.id;
      const dis = !can || owned || p.credits < it.cost;
      return `<button data-buy="${it.id}" class="${owned ? 'own' : ''}" ${dis ? 'disabled' : ''}><kbd>${k + 1}</kbd><b>${esc(it.name)}</b><span>${esc(it.kind)}</span><em>${it.cost} cr</em></button>`;
    }).join('');
    const html = `<div class="as-buy-h"><b>Acquisti</b><span>${p.credits.toLocaleString('it-IT')} crediti${can ? '' : ' · tempo scaduto'}</span><button class="btn sm" data-close="1">Chiudi (B)</button></div><div class="as-buy-g">${items}</div>`;
    if (force || this.cache.buy !== html) { this.cache.buy = html; this.E.buy.innerHTML = html; }
  }
  destroy() { clearTimeout(this.bT); this.el.remove(); }
}
