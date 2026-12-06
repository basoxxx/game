// Baso Hub entry for Botti (bomb-arena party game). Light: metadata, a store read, lazy screen.
import { btLoad, totalStars, levelsDone } from '../../botti/store.js';
import { dailySpec, LEVELS, WORLDS } from '../../botti/meta.js';

const go = (App, extra = {}) => App.go('botti', { from: 'launcher', ...extra });

export default {
  id: 'botti', order: 46, category: 'Party', section: 'Botti', title: 'Botti', genre: 'Party · bombe e arene', accent: '#ff5a3c',
  desc: 'Bombe a tempo, casse piene di bonus e reazioni a catena: battaglie fino a 4 sullo stesso schermo o online, un’avventura di 24 livelli con 4 boss e la sfida del giorno.',
  stat: () => { const p = btLoad(); return p.games ? `${levelsDone(p)}/${LEVELS} livelli · ${totalStars(p)}/${LEVELS * 3} stelle · ${p.wins} vittorie` : 'Battaglie 2-4 in locale e online, 24 livelli, 4 boss'; },
  cover: 'covers/botti.webp',
  art: () => `<svg viewBox="0 0 320 180" aria-hidden="true"><rect width="320" height="180" fill="#a6dd6a"/>${Array.from({ length: 6 }, (_, i) => `<rect x="${24 + i * 48}" y="40" width="28" height="28" rx="4" fill="#5b6478"/><rect x="${24 + i * 48}" y="112" width="28" height="28" rx="4" fill="#5b6478"/>`).join('')}<rect x="0" y="0" width="320" height="12" fill="#5b6478"/><rect x="0" y="168" width="320" height="12" fill="#5b6478"/><rect x="74" y="76" width="26" height="26" rx="4" fill="#e0a85c"/><rect x="222" y="72" width="26" height="26" rx="4" fill="#e0a85c"/><g fill="#ffd23f"><rect x="130" y="80" width="110" height="18" rx="9"/><rect x="176" y="34" width="18" height="110" rx="9"/></g><g fill="#fff6c8"><rect x="136" y="85" width="98" height="8" rx="4"/><rect x="181" y="40" width="8" height="98" rx="4"/></g><circle cx="185" cy="89" r="17" fill="#ff7a1a"/><circle cx="185" cy="89" r="9" fill="#fff"/><g transform="translate(108 128)"><circle r="14" fill="#2b2f3a"/><rect x="-4" y="-20" width="8" height="8" fill="#8d6a3c"/><circle cx="5" cy="-24" r="4" fill="#ffb02e"/></g><g transform="translate(52 138)"><ellipse rx="15" ry="16" fill="#ff4d4d"/><circle cx="-5" cy="-3" r="3" fill="#222"/><circle cx="5" cy="-3" r="3" fill="#222"/><path d="M-6-16 L0-26 L6-16Z" fill="#ffd23f"/></g><g transform="translate(274 50)"><ellipse rx="15" ry="16" fill="#3d8bff"/><circle cx="-5" cy="-3" r="3" fill="#222"/><circle cx="5" cy="-3" r="3" fill="#222"/></g></svg>`,
  tags: ['party', 'bombe', 'arena', 'multigiocatore', 'online', 'boss'], players: { local: [1, 4], online: [2, 4] }, online: true,
  daily: () => { const d = dailySpec(), p = btLoad(); return { name: 'Sfida del giorno', done: p.daily?.key === d.key && !!p.daily.done, go: (App) => go(App, { mode: 'sfida' }) }; },
  achievements: [{ id: 'p10', name: 'Artificiere', desc: 'Apri Botti 10 volte', plays: 10 }, { id: 'w10', name: 'Re della miccia', desc: 'Vinci 10 partite o livelli', wins: 10 }],
  play: (App) => go(App),
  modes: [
    { id: 'battaglia', icon: 'burst', name: 'Battaglia', desc: 'Da 2 a 4 sullo stesso schermo: tastiere, controller o touch; la CPU riempie i posti.', go: (App) => go(App, { mode: 'battaglia' }), tag: 'Via!' },
    { id: 'online', icon: 'globe', name: 'Online', desc: 'Da 2 a 4, ognuno sul suo dispositivo: crea una stanza o entra con un codice.', go: (App) => go(App, { mode: 'online' }) },
    { id: 'avventura', icon: 'flag', name: 'Avventura', desc: () => { const p = btLoad(); return p.games ? `Livello ${p.level} di ${LEVELS} · ${WORLDS[Math.floor((p.level - 1) / 6)].name} · ${totalStars(p)} stelle` : '24 livelli in 4 mondi, nemici, porte nascoste e boss.'; }, go: (App) => go(App, { mode: 'avventura' }) },
    { id: 'daily', icon: 'calendar', name: 'Sfida del giorno', desc: () => { const d = dailySpec(), p = btLoad(); return `${d.twist.name}${p.daily?.key === d.key && p.daily.done ? ' · fatta' : ''}`; }, get tag() { const p = btLoad(); return p.daily?.key === dailySpec().key && p.daily.done ? '' : 'Nuova'; }, go: (App) => go(App, { mode: 'sfida' }) },
  ],
  screens: { botti: () => import('../../screens/botti.js') },
  ownGL: ['botti'],
  moods: { botti: 'orda' },
  deepLink: 'botti',
};
