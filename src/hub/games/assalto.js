// Baso Hub entry for Assalto Baso (first-person tactical shooter). Light: metadata, a store read, lazy screen.
import { asLoad } from '../../assalto/store.js';
import { dailySpec, levelOf, ACHIEVEMENTS } from '../../assalto/meta.js';
import { PACKS } from '../../assalto/modes/menu.js';
import '../../assalto/packs.js';   // the mode packs (ninja...): light menu modules

const go = (App, extra = {}) => App.go('assalto', { from: 'launcher', ...extra });

export default {
  id: 'assalto', order: 44, category: 'Azione', section: 'Assalto', title: 'Assalto Baso', genre: 'Azione · sparatutto tattico', accent: '#ff7a2f',
  desc: 'Volpi contro Corvi in prima persona: deathmatch, tutti contro tutti, la Bomba con round ed economia, gli Zombi a ondate, gli Alieni (ondate, campagna a missioni e Umani contro alieni), la Guerra di droni, il cronometro con il drone da corsa, il poligono e la sfida del giorno. In più i Ninja con katana, shuriken e rampino (Ombre, Infiltrazione, duelli al dojo) e i Samurai con guardie, lancia e arco (duello d’onore, assedio al castello, Ronin, samurai contro ninja). Gadget droni (ricognitore, FPV, EMP), bot in tre livelli e online da 2 a 8.',
  stat: () => { const p = asLoad(); return p.games ? `Livello ${levelOf(p.xp).lv} · ${p.kills} eliminazioni · ${p.wins} vittorie` : 'Droni, zombi, alieni, ninja, samurai, bot e online fino a 8'; },
  cover: 'covers/assalto.webp',
  art: () => `<svg viewBox="0 0 320 180" aria-hidden="true"><defs><linearGradient id="asg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5b56a"/><stop offset="1" stop-color="#6a8fb0"/></linearGradient></defs><rect width="320" height="180" fill="url(#asg)"/><rect x="0" y="120" width="320" height="60" fill="#5a6066"/><rect x="30" y="70" width="70" height="56" fill="#3f6a8a"/><rect x="104" y="84" width="60" height="42" fill="#b8563a"/><rect x="220" y="60" width="80" height="66" fill="#4c5560"/><g fill="#fff" opacity=".9"><rect x="157" y="86" width="6" height="2"/><rect x="157" y="92" width="6" height="2"/><rect x="152" y="89" width="4" height="2"/><rect x="164" y="89" width="4" height="2"/></g><path d="M196 180 L214 128 L250 120 L292 126 L300 180Z" fill="#2b3038"/><path d="M214 128 L262 110 L272 118 L250 128Z" fill="#ff7a2f"/></svg>`,
  tags: ['azione', 'sparatutto', 'prima persona', 'tattico', 'online', 'multigiocatore', 'bot', 'zombi', 'alieni', 'fantascienza', 'co-op', 'droni', 'cronometro', 'ninja', 'samurai', 'mischia'], players: { local: [1, 1], online: [2, 8] }, online: true,
  daily: () => { const d = dailySpec(), p = asLoad(); return { name: 'Sfida del giorno', done: p.daily?.key === d.key && !!p.daily.done, go: (App) => go(App, { mode: 'sfida' }) }; },
  achievements: [...ACHIEVEMENTS, ...PACKS.flatMap((k) => k.achievements || [])].map(({ id, name, desc, plays, wins }) => ({ id, name, desc, plays, wins })),
  play: (App) => go(App),
  modes: [
    { id: 'squadre', icon: 'users', name: 'Deathmatch a squadre', desc: 'Volpi contro Corvi con i bot: rientri dopo 3 secondi.', go: (App) => go(App, { mode: 'squadre' }), tag: 'Via!' },
    { id: 'zombi', icon: 'moon', name: 'Zombi', desc: () => { const p = asLoad(); return p.zombi.best ? `Record: ondata ${p.zombi.best}` : 'Ondate di non-morti al Luna Park Spento, da solo, con bot o in co-op.'; }, go: (App) => go(App, { mode: 'zombi' }) },
    { id: 'alieni', icon: 'burst', name: 'Alieni', desc: () => { const p = asLoad(), a = p.al || {}; return a.best ? `Record: ondata ${a.best} · ${a.done || 0}/6 missioni` : 'Ondate di alieni di luce, armi al plasma, gravità bassa sull’astronave. Da solo o in co-op.'; }, go: (App) => go(App, { mode: 'alieni' }) },
    { id: 'invasione', icon: 'flag', name: 'Invasione', desc: () => { const a = asLoad().al || {}; return `Campagna di sei missioni brevi${a.done ? ` · ${a.done}/6 completate` : ''}`; }, go: (App) => go(App, { mode: 'invasione' }) },
    { id: 'umani', icon: 'users', name: 'Umani contro alieni', desc: 'Squadre asimmetriche: mimetismo e jetpack contro armi e armatura.', go: (App) => go(App, { mode: 'umani' }) },
    { id: 'bomba', icon: 'burst', name: 'Bomba', desc: 'Round senza rientro, piazza o disinnesca l’ordigno, acquisti tra un round e l’altro.', go: (App) => go(App, { mode: 'bomba' }) },
    { id: 'droni', icon: 'radio', name: 'Guerra di droni', desc: 'Comanda una flotta dalla base e distruggi i tre ripetitori nemici.', go: (App) => go(App, { mode: 'droni' }) },
    { id: 'pilota', icon: 'chequered', name: 'Pilota di droni', desc: () => { const m = Object.values(asLoad().drone?.medals || {}).filter(Boolean).length; return m ? `${m} medaglie su 4 percorsi` : 'Cronometro FPV tra gli anelli, 4 percorsi con medaglie.'; }, go: (App) => go(App, { mode: 'pilota' }) },
    ...PACKS.flatMap((k) => (k.hub || []).map((h) => ({ id: h.id, icon: h.icon, name: h.name, desc: h.desc, go: (App) => go(App, { mode: h.mode }) }))),
    { id: 'online', icon: 'globe', name: 'Online', desc: 'Da 2 a 8, ognuno sul suo dispositivo; i bot riempiono i posti.', go: (App) => go(App, { mode: 'online' }) },
    { id: 'allenamento', icon: 'target', name: 'Allenamento', desc: () => { const p = asLoad(); return p.range.best ? `Record al poligono: ${p.range.best} punti` : 'Poligono con bersagli a scomparsa.'; }, go: (App) => go(App, { mode: 'allenamento' }) },
    { id: 'daily', icon: 'calendar', name: 'Sfida del giorno', desc: () => { const d = dailySpec(), p = asLoad(); return `${d.twist.name}${p.daily?.key === d.key && p.daily.done ? ' · fatta' : ''}`; }, get tag() { const p = asLoad(); return p.daily?.key === dailySpec().key && p.daily.done ? '' : 'Nuova'; }, go: (App) => go(App, { mode: 'sfida' }) },
  ],
  screens: { assalto: () => import('../../screens/assalto.js') },
  ownGL: ['assalto'],
  moods: { assalto: 'orda' },
  deepLink: 'assalto',
};
