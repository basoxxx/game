// Kart Baso — hints of the first races: one short line at the moment it is useful (first long bend, first
// item, first Ricciolo from behind…), each shown until the player does it, once a race and at most in two races.
// Single local player only. `seen` = { id: times shown } is kept in the save (p.tips), `done` marks a skill learnt.
const K = (s) => `<span class="kbd">${s}</span>`;
const SHOW = 5.5, GAP = 3;
export class KartTips {
  // o: { touch, pad, seen, save(seen) }
  constructor(o) { this.o = o; this.seen = o.seen || {}; this.cur = null; this.t = 0; this.wait = 1.5; this.off = 0; this.now = new Set(); }
  text(id) {
    const T = this.o.touch, drift = T ? '<b>Derapa</b>' : K('Spazio'), item = T ? '<b>Oggetto</b>' : K('E');
    return {
      drift: `In curva tieni ${drift} e sterza: quando le scintille diventano azzurre rilascia, parte il <b>mini-turbo</b>`,
      item: `Hai un oggetto: usalo con ${item}${T ? '' : `, o lancialo all’indietro tenendo ${K('S')}`}`,
      jump: `Salto! Premi ${drift} appena stacchi da terra: acrobazia e turbo all’atterraggio`,
      threat: `Un <b>Ricciolo</b> ti insegue: un oggetto lanciato all’indietro (${T ? '<b>Freno</b> + <b>Oggetto</b>' : `${K('S')} + ${K('E')}`}) o lo Scudo Bolla lo fermano`,
      grass: 'Fuori dall’asfalto si va piano: solo un <b>Peperoncino</b> non perde velocità',
      coins: 'Ogni <b>moneta</b> alza un poco la velocità massima, fino a 10',
    }[id];
  }
  ok(id) { return (this.seen[id] || 0) < 2 && !this.now.has(id); }
  learn(id) { if ((this.seen[id] || 0) < 9) { this.seen[id] = 9; this.o.save?.(this.seen); } if (this.cur === id) this.t = Math.min(this.t, 0.6); }
  event(e, k) {
    if (e.k !== k.i) return;
    if (e.t === 'boost' && e.tier) this.learn('drift');
    else if (e.t === 'use') this.learn('item');
    else if (e.t === 'trick') this.learn('jump');
  }
  // returns the html to show, or null
  update(dt, sim, k) {
    if (this.cur) { this.t -= dt; if (this.t <= 0) { this.cur = null; this.wait = GAP; } }
    if (this.cur || sim.state !== 'race' || k.finished) return this.cur && !k.finished ? this.html : null;
    this.wait -= dt;
    this.off = k.surf !== 'road' && k.surf !== 'dirt' && k.surf !== 'void' && !k.air ? this.off + dt : 0;
    if (this.wait > 0) return null;
    let id = null;
    if (this.ok('threat') && sim.threat(k)) id = 'threat';
    else if (this.ok('item') && k.item && k.roul <= 0) id = 'item';
    else if (this.ok('jump') && k.air && k.rampAir) id = 'jump';
    else if (this.ok('grass') && this.off > 0.8) id = 'grass';
    else if (this.ok('drift') && !k.drift && k.fwd > 12 && !sim.battle && Math.abs(sim.world.bendAhead(k.lastP, 8, 45)) > 0.6) id = 'drift';
    else if (this.ok('coins') && !sim.battle && k.coins >= 3) id = 'coins';
    if (!id) return null;
    this.cur = id; this.now.add(id); this.t = SHOW; this.html = this.text(id);
    this.seen[id] = (this.seen[id] || 0) + 1; this.o.save?.(this.seen);
    return this.html;
  }
}
