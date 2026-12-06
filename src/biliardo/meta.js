// Biliardo Baso — light metadata shared by the hub entry, the menu and the game (no three.js, no physics).
export const MODE_INFO = {
  p8: { name: 'Palla 8', icon: 'target', desc: 'Piene contro rigate: imbuca il tuo gruppo, poi la nera. Chi la imbuca prima del tempo perde.' },
  p9: { name: 'Palla 9', icon: 'flag', desc: 'Colpisci sempre per prima la bilia più bassa. Chi imbuca la 9, anche di combinazione, vince.' },
  bir: { name: '5 birilli', icon: 'star', desc: 'Il classico all’italiana: niente buche, tre bilie e cinque birilli. Con la tua bilia colpisci quella avversaria e falle abbattere i birilli.' },
};
export const CPU_NAMES = ['Principiante', 'Giocatore', 'Campione'];
export const CPU_SUB = ['tira dritto e sbaglia spesso', 'imbuca bene, pensa poco alla posizione', 'mira fine, effetti e gioco di posizione'];
export const TARGETS = [30, 40, 60];
export const TRICK_COUNT = 30;
export const CLOTHS = [
  { id: 'verde', name: 'Verde classico', c: '#1f7a4a', d: '#14563a' },
  { id: 'blu', name: 'Blu torneo', c: '#1d5fa8', d: '#164478' },
  { id: 'rosso', name: 'Bordeaux', c: '#8c2434', d: '#611826' },
  { id: 'grafite', name: 'Grafite', c: '#3c4652', d: '#2a3139' },
];
// ball colours (1-7 solids, 9-15 stripes of the same colours, 8 black; 5 birilli: white, yellow, red)
export const BALL_COLORS = ['#f6f1e3', '#f2c21b', '#1f4fc0', '#d8262a', '#5b2a86', '#f07b16', '#17824a', '#7a1c1c', '#111111'];
export const ballColor = (id, mode) => (mode === 'bir' ? ['#f6f1e3', '#f2c21b', '#d32a2a'][id] : BALL_COLORS[id > 8 ? id - 8 : id]);
// stars for a trick: first try 3, within three 2, otherwise 1
export const trickStars = (tries) => (tries <= 1 ? 3 : tries <= 3 ? 2 : 1);
export function dayKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
// the daily trick index (same formula as tricks.js dailyTrick, kept here so the hub stays light)
export function dailyIndex(d = new Date()) {
  const [y, mo, da] = dayKey(d).split('-').map(Number);
  const n = Math.floor(Date.UTC(y, mo - 1, da) / 86400000);
  return ((n * 7) % TRICK_COUNT + TRICK_COUNT) % TRICK_COUNT;
}
