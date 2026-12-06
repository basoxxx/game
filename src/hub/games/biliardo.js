// Baso Hub entry for Biliardo Baso (pool and 5 birilli in three.js). Light: metadata, a store read, lazy screen.
import { blLoad, blSave } from '../../biliardo/store.js';
import { dayKey, TRICK_COUNT } from '../../biliardo/meta.js';

const fmt = (n) => Math.round(n || 0).toLocaleString('it-IT');
const go = (App, extra = {}) => App.go('biliardo', { from: 'launcher', ...extra });
const done = (p) => Object.values(p.tricks).filter((t) => t?.done).length;

export default {
  id: 'biliardo', order: 47, category: 'Sport', section: 'Biliardo', title: 'Biliardo Baso', genre: 'Sport · biliardo 3D', accent: '#2fbf71',
  desc: 'Stecca e fisica vera: Palla 8, Palla 9 e 5 birilli all’italiana contro il computer, in due o online, con effetti, bilia fantasma e 30 tiri artistici.',
  stat: () => { const p = blLoad(); return p.games ? `${fmt(p.games)} partite · ${fmt(p.wins)} vinte · ${done(p)}/${TRICK_COUNT} tiri artistici` : 'Palla 8, Palla 9, 5 birilli, online e 30 tiri artistici'; },
  cover: 'covers/biliardo.webp',
  art: () => `<svg viewBox="0 0 320 180" aria-hidden="true"><rect width="320" height="180" fill="#0d0f14"/><rect x="22" y="26" width="276" height="128" rx="12" fill="#5a2f17"/><rect x="34" y="38" width="252" height="104" rx="4" fill="#1f7a4a"/><g fill="#050505"><circle cx="38" cy="42" r="7"/><circle cx="160" cy="39" r="6"/><circle cx="282" cy="42" r="7"/><circle cx="38" cy="138" r="7"/><circle cx="160" cy="141" r="6"/><circle cx="282" cy="138" r="7"/></g><g stroke="#0005"><circle cx="210" cy="90" r="6" fill="#f2c21b"/><circle cx="221" cy="84" r="6" fill="#1f4fc0"/><circle cx="221" cy="96" r="6" fill="#d8262a"/><circle cx="232" cy="78" r="6" fill="#5b2a86"/><circle cx="232" cy="90" r="6" fill="#111"/><circle cx="232" cy="102" r="6" fill="#f07b16"/><circle cx="96" cy="92" r="6" fill="#f6f1e3"/></g><line x1="88" y1="94" x2="18" y2="120" stroke="#e9d2a2" stroke-width="4" stroke-linecap="round"/><line x1="102" y1="91" x2="203" y2="90" stroke="#fff" stroke-opacity=".5" stroke-width="1.5" stroke-dasharray="4 4"/></svg>`,
  tags: ['sport', 'biliardo', 'precisione', 'fisica'], players: { local: [1, 2], online: [2, 2] }, online: true,
  daily: () => { const p = blLoad(); return { name: 'Tiro artistico del giorno', done: !!p.daily[dayKey()]?.done, go: (App) => go(App, { mode: 'daily' }) }; },
  achievements: [{ id: 'p10', name: 'Gesso sulle dita', desc: 'Apri Biliardo Baso 10 volte', plays: 10 }, { id: 'w10', name: 'Re del panno verde', desc: 'Vinci 10 partite', wins: 10 }],
  play: (App) => go(App),
  modes: [
    { id: 'quick', icon: 'play', name: 'Partita veloce', desc: () => { const p = blLoad(); return `${{ p8: 'Palla 8', p9: 'Palla 9', bir: '5 birilli' }[p.opts.mode] || 'Palla 8'} contro il computer o in due, come l’ultima volta.`; }, go: (App) => go(App, { quick: 1 }), tag: 'Via!' },
    { id: 'p8', icon: 'target', name: 'Palla 8', desc: 'Piene contro rigate, poi la nera.', go: (App) => go(App, { mode: 'p8' }) },
    { id: 'p9', icon: 'flag', name: 'Palla 9', desc: 'Sempre la più bassa per prima: chi imbuca la 9 vince.', go: (App) => go(App, { mode: 'p9' }) },
    { id: 'bir', icon: 'star', name: '5 birilli', desc: 'All’italiana: tre bilie, cinque birilli, niente buche.', go: (App) => go(App, { mode: 'bir' }) },
    { id: 'daily', icon: 'calendar', name: 'Tiro del giorno', desc: () => { const d = blLoad().daily[dayKey()]; return d?.done ? `Fatto in ${d.tries} ${d.tries === 1 ? 'tentativo' : 'tentativi'}: rigiocalo.` : 'Un tiro artistico nuovo ogni giorno, uguale per tutti.'; }, get tag() { return blLoad().daily[dayKey()]?.done ? '' : 'Nuovo'; }, go: (App) => go(App, { mode: 'daily' }) },
    { id: 'tiri', icon: 'target', name: 'Tiri artistici', desc: () => `${done(blLoad())}/${TRICK_COUNT} riusciti: combinazioni, sponde, carambole, effetti.`, go: (App) => go(App, { tab: 'tiri' }) },
    { id: 'online', icon: 'globe', name: 'Online 1 contro 1', desc: 'Ognuno sul suo dispositivo: crea una stanza o entra con un codice.', go: (App) => { const p = blLoad(); p.opts.opp = 'online'; blSave(p); go(App); } },
  ],
  screens: { biliardo: () => import('../../screens/biliardo.js') },
  ownGL: ['biliardo'],
  moods: { biliardo: 'manage' },
  deepLink: 'biliardo',
};
