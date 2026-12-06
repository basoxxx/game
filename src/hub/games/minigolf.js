// Baso Hub entry: Minigolf Baso (light: metadata, a store read, lazy screens)
import { mgLoad } from '../../minigolf/store.js';

const prog = () => { const p = mgLoad(); return { p, done: Object.values(p.courses).filter((c) => c?.done).length, holes: Object.keys(p.best).length }; };

export default {
  id: 'minigolf', order: 40, category: 'Party', section: 'Minigolf', title: 'Minigolf Baso', genre: 'Party · minigolf 3D', accent: '#3fbf4a',
  desc: 'Minigolf con fisica vera: mulini, giri della morte, lava, teletrasporti e gravità bassa. 63 buche, fino a 4 giocatori sullo stesso schermo o online ed editor di percorsi.',
  stat: () => { const { p, done, holes } = prog(); return holes ? `${done}/7 percorsi · ${holes}/63 buche · ${p.coins} monete` : '7 percorsi, 63 buche, editor e buca del giorno'; },
  cover: 'covers/minigolf.webp',
  tags: ['party','minigolf','precisione'], players: { local: [1, 4], online: [2, 4] }, online: true,
  daily: () => { const k = new Date(), key = `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, '0')}-${String(k.getDate()).padStart(2, '0')}`; return { name: 'Buca del giorno', done: !!mgLoad().daily[key]?.done, go: (App) => App.go('minigolf', { from: 'launcher', tab: 'daily' }) }; },
  achievements: [{ id: 'p10', name: 'Caddie', desc: 'Apri Minigolf Baso 10 volte', plays: 10 }, { id: 'w5', name: 'Buca in uno', desc: 'Completa 5 percorsi', wins: 5 }],
  play: (App) => App.go('minigolf', { from: 'launcher' }),
  modes: [
    { id: 'gioca', icon: 'play', name: 'Gioca', desc: 'Riprendi dal prossimo percorso da completare.', go: (App) => App.go('minigolf', { from: 'launcher', quick: 1 }), tag: 'Via!' },
    { id: 'percorsi', icon: 'map', name: 'Percorsi', desc: 'Giardino, Spiaggia, Castello, Luna Park, Spazio, Vulcano e Ghiacciaio: 9 buche ciascuno.', go: (App) => App.go('minigolf', { from: 'launcher', tab: 'percorsi' }) },
    { id: 'multi', icon: 'users', name: 'Multigiocatore', desc: 'Da 2 a 4 giocatori a turno: sullo stesso schermo o online, ognuno sul suo dispositivo.', go: (App) => App.go('minigolf', { from: 'launcher', tab: 'multi' }) },
    { id: 'daily', icon: 'calendar', name: 'Buca del giorno', desc: () => { const k = new Date(); const key = `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, '0')}-${String(k.getDate()).padStart(2, '0')}`; const d = mgLoad().daily[key]; return d?.done ? `Fatta oggi in ${d.best} colpi: prova a migliorare.` : 'Una buca nuova ogni giorno, monete bonus.'; }, go: (App) => App.go('minigolf', { from: 'launcher', tab: 'daily' }) },
    { id: 'editor', icon: 'wrench', name: 'Editor', desc: 'Crea le tue buche, provale e condividile con un codice.', go: (App) => App.go('minigolf-editor', { from: 'launcher' }) },
  ],
  screens: { minigolf: () => import('../../screens/minigolf.js'), 'minigolf-editor': () => import('../../screens/minigolf-editor.js') },
  ownGL: ['minigolf'],
  moods: { minigolf: 'voragine', 'minigolf-editor': 'voragine' },
  deepLink: 'minigolf',
};
