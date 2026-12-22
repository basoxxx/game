// Assalto Baso — the drone HUD (DOM): the gadget chips of the existing modes (F uses, T cycles), the piloting
// overlay (battery, link, altitude, speed, noise when the link fades or an EMP hits, the controls hint), and the
// arrow to the next ring of the time trial. Writes to the DOM only when a value changes.
import './drones.css';
import { GADGETS, LOCK } from './config.js';
import { esc } from '../../ui/dom.js';

const wrapA = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };

export class DroneHud {
  constructor(root, S, o = {}) {
    this.S = S; this.me = o.me ?? 0; this.touch = !!o.touchUI; this.cache = {}; this.root = root;
    root.classList.add('as-drones');
    const el = this.el = document.createElement('div'); el.className = 'as-dhud';
    el.innerHTML = `
      <div class="dh-noise"></div>
      <div class="dh-fly">
        <div class="dh-top"><b class="dh-kind"></b><span class="dh-state"></span></div>
        <div class="dh-bars"><div class="dh-bar bat"><i></i><span>Batteria</span></div><div class="dh-bar lnk"><i></i><span>Segnale</span></div></div>
        <div class="dh-tele"></div>
        <div class="dh-hint"></div>
        <div class="dh-xh"></div>
      </div>
      <div class="dh-arrow"><i></i><span></span></div>
      <div class="dh-gad"></div>`;
    root.appendChild(el);
    const q = (s) => el.querySelector(s);
    this.E = { noise: q('.dh-noise'), fly: q('.dh-fly'), kind: q('.dh-kind'), state: q('.dh-state'), bat: q('.dh-bar.bat i'), lnk: q('.dh-bar.lnk i'), tele: q('.dh-tele'), hint: q('.dh-hint'), arrow: q('.dh-arrow'), arrowI: q('.dh-arrow i'), arrowT: q('.dh-arrow span'), gad: q('.dh-gad') };
  }
  set(k, el, v, prop = 'textContent') { if (this.cache[k] === v) return; this.cache[k] = v; el[prop] = v; }
  cls(k, el, c, on) { const key = k + c; if (this.cache[key] === on) return; this.cache[key] = on; el.classList.toggle(c, on); }
  update(dt, dcam, p, game) {
    const S = this.S, E = this.E, D = S.drones;
    // gadget chips (existing modes)
    if (D.gadgets && p.alive) {
      const chips = GADGETS.map((g, k) => {
        const cd = p.gcd[k], busy = cd >= LOCK / 2, st = busy ? (k === 2 ? 'attivo' : 'in volo') : cd > 0 ? `${Math.ceil(cd)} s` : 'pronto';
        return `<div class="dh-chip ${p.gad === k ? 'sel' : ''} ${cd > 0 && !busy ? 'cd' : ''} ${busy ? 'busy' : ''}"><b>${esc(g.short)}</b><span>${st}</span></div>`;
      }).join('');
      if (this.touch) {
        // phones: one line next to its button, the list would sit under the stick
        const g = GADGETS[p.gad], cd = p.gcd[p.gad], busy = cd >= LOCK / 2;
        this.set('gad', E.gad, `<div class="dh-chip sel ${cd > 0 && !busy ? 'cd' : ''} ${busy ? 'busy' : ''}"><b>${esc(g.short)}</b><span>${busy ? 'attivo' : cd > 0 ? `${Math.ceil(cd)} s` : 'pronto'}</span></div>`, 'innerHTML');
      } else this.set('gad', E.gad, `${chips}<div class="dh-keys"><kbd>F</kbd> ${p.pilot ? 'torna al corpo' : 'usa'} <kbd>T</kbd> cambia</div>`, 'innerHTML');
    } else this.set('gad', E.gad, '', 'innerHTML');
    this.cls('gadon', E.gad, 'on', D.gadgets && p.alive && !dcam);
    // piloting overlay
    this.cls('fly', E.fly, 'on', !!dcam);
    this.cls('noise', E.noise, 'on', !!dcam);
    this.cls('pil', this.root, 'as-piloting', !!dcam);   // the soldier's ammo, feed and banners step aside
    if (dcam) {
      this.set('kind', E.kind, dcam.ent.cfg.name);
      const lost = dcam.ent.st === 1 || dcam.link < 0.05;
      this.set('state', E.state, dcam.jt > 0.05 ? 'DISTURBO EMP' : lost ? 'SEGNALE PERSO' : dcam.link < 0.5 ? 'Segnale debole' : dcam.bat < 0.2 ? 'Batteria quasi scarica' : '');
      const bw = `${Math.round(Math.max(0, Math.min(1, dcam.bat)) * 100)}%`, lw = `${Math.round(dcam.link * 100)}%`;
      if (this.cache.bw !== bw) { this.cache.bw = bw; E.bat.style.width = bw; }
      if (this.cache.lw !== lw) { this.cache.lw = lw; E.lnk.style.width = lw; }
      this.cls('batlow', E.bat.parentNode, 'low', dcam.bat < 0.2);
      this.cls('lnklow', E.lnk.parentNode, 'low', dcam.link < 0.5);
      const alt = Math.max(0, dcam.y - S.world.ground(dcam.x, dcam.z));
      this.set('tele', E.tele, `${alt.toFixed(0)} m · ${(dcam.speed * 3.6).toFixed(0)} km/h`);
      this.set('hint', E.hint, this.touch ? (dcam.kind === 'fpv' ? 'Trascina: orienta · ● detona · ⌖ torna al corpo' : dcam.kind === 'recon' ? '⤒ ⤓ quota · ● impulso · ⌖ torna al corpo' : '⤒ ⤓ quota · ● spara') : S.rules.droneHint?.(S, p) || (dcam.kind === 'fpv' ? 'Muovi · mouse orienta · click: detona · F: torna al corpo' : dcam.kind === 'recon' ? 'Muovi · Spazio/Ctrl su-giù · click: impulso · F: torna al corpo' : 'Muovi · Spazio/Ctrl su-giù · click: spara'));
      const op = Math.max(0, Math.min(1, (1 - dcam.link) * 1.15 + (dcam.jt > 0 ? 0.25 : 0) + (dcam.bat < 0.1 ? 0.2 : 0)));
      const ov = op.toFixed(2); if (this.cache.nop !== ov) { this.cache.nop = ov; E.noise.style.setProperty('--n', ov); }
    }
    // the arrow to the next ring
    const C = S.course;
    const show = !!(C && C.rings && C.idx < C.rings.length && game && S.state !== 'over');
    this.cls('arr', E.arrow, 'on', show);
    if (show) {
      const r = C.rings[C.idx], cx = dcam ? dcam.x : p.x, cz = dcam ? dcam.z : p.z, cy = dcam ? dcam.y : p.y + 1.6;
      const ang = wrapA(Math.atan2(-(r.x - cx), -(r.z - cz)) - game.yaw);
      const rot = `rotate(${(-ang * 180 / Math.PI).toFixed(0)}deg)`;
      if (this.cache.rot !== rot) { this.cache.rot = rot; E.arrowI.style.transform = rot; }
      this.set('arrt', E.arrowT, `${Math.hypot(r.x - cx, r.y - cy, r.z - cz).toFixed(0)} m`);
    }
  }
  destroy() { this.root.classList.remove('as-piloting'); this.el.remove(); }
}
