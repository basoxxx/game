// Arcade Baso — the light part of meta.js (the seven games and the daily challenge) so the Baso Hub entry does not pull the
// cosmetics. meta.js re-exports everything from here: results are identical.
import { hashStr, rng, todayKey } from './rng.js';
export const GAMES = {
  astro: { id: 'astro', name: 'Astro Baso', genre: 'Sparatutto verticale', icon: 'target', accent: '#36e0ff', sub: 'Tre settori di nebulose, ondate di droni e tre boss giganti. Bombe, potenziamenti e moltiplicatore combo.', two: 'coop', coins: (s) => Math.floor(s / 400) },
  rimbalzo: { id: 'rimbalzo', name: 'Rimbalzo', genre: 'Spaccamattoni', icon: 'burst', accent: '#ff4fd8', sub: 'Racchetta, pallina e 48 quadri di mattoni al neon: multipalla, laser, palla di fuoco e un generatore infinito.', two: 'alt', coins: (s) => Math.floor(s / 250) },
  corri: { id: 'corri', name: 'Corri Baso', genre: 'Corsa infinita', icon: 'speed', accent: '#ffb21f', sub: 'Tre corsie nella città notturna: salta le barriere, scivola sotto le travi, raccogli monete (una ogni quattro va nel salvadanaio) e completa le missioni.', two: 'alt', coins: (s) => Math.floor(s / 300) },
  labirinto: { id: 'labirinto', name: 'Labirinto Goloso', genre: 'Labirinto e inseguimento', icon: 'compass', accent: '#7dff5a', sub: 'Gnam divora i confetti nel labirinto della pasticceria, schiva le quattro vespe e col peperoncino le mette in fuga.', two: 'alt', coins: (s) => Math.floor(s / 250) },
  disco: { id: 'disco', name: 'Disco Baso', genre: 'Sfida a due · air hockey', icon: 'trophy', accent: '#ff4fd8', two: 'versus', sub: 'Hockey da tavolo sulla pista da ballo: disco luminoso, porte che lampeggiano e sfere magiche. Contro la CPU (tre livelli) o in due sullo stesso schermo.', coins: (s) => Math.floor(s / 150) },
  vola: { id: 'vola', name: 'Vola Baso', genre: 'Un solo tasto', icon: 'bolt', accent: '#7dff5a', two: 'alt', sub: 'Un tocco, un battito d’ali: vola tra i cancelli al neon, raccogli stelle e potenziamenti e non toccare né i pilastri né il pavimento.', coins: (s) => Math.floor(s / 200) },
  torre: { id: 'torre', name: 'Torre Baso', genre: 'Impilare a tempo', icon: 'medal', accent: '#ffd23f', two: 'alt', sub: 'Lascia cadere le lastre al neon esattamente sulla torre: ciò che sporge viene tagliato. Colpi perfetti per tornare larghi, stelle da raccogliere e una torre che non finisce mai.', coins: (s) => Math.floor(s / 180) },
};
export const GAME_IDS = Object.keys(GAMES);
// The daily challenge: one game per day (rotating), a seed and a twist, the same for everybody.
export const TWISTS = {
  astro: [
    { id: 'unavita', name: 'Una vita sola', desc: 'una sola nave, punti x2', opts: { lives: 1, scoreMul: 2 } },
    { id: 'tempesta', name: 'Tempesta di proiettili', desc: 'nemici più aggressivi, punti x1,5', opts: { aggro: 1.35, scoreMul: 1.5 } },
    { id: 'arsenale', name: 'Arsenale pieno', desc: 'parti con l’arma al massimo e 5 bombe', opts: { weapon: 4, bombs: 5 } },
  ],
  rimbalzo: [
    { id: 'multi', name: 'Pioggia di palline', desc: 'si parte con tre palline', opts: { startBalls: 3 } },
    { id: 'veloce', name: 'Palla nervosa', desc: 'palla più veloce, punti x1,5', opts: { speedMul: 1.2, scoreMul: 1.5 } },
    { id: 'fuoco', name: 'Fuoco amico', desc: 'molte più capsule', opts: { dropMul: 2 } },
  ],
  corri: [
    { id: 'turbo', name: 'Turbo', desc: 'si parte già veloci, punti x1,5', opts: { startSpeed: 1.35, scoreMul: 1.5 } },
    { id: 'oro', name: 'Monete d’oro', desc: 'ogni moneta vale doppio', opts: { coinMul: 2 } },
    { id: 'ostacoli', name: 'Cantiere aperto', desc: 'più ostacoli, punti x1,5', opts: { density: 1.3, scoreMul: 1.5 } },
  ],
  labirinto: [
    { id: 'sciame', name: 'Sciame', desc: 'una vespa in più', opts: { extraEnemy: 1, scoreMul: 1.5 } },
    { id: 'piccante', name: 'Peperoncino lungo', desc: 'il peperoncino dura il doppio', opts: { powerMul: 2 } },
    { id: 'svelto', name: 'Gnam svelto', desc: 'tutti più veloci, punti x1,5', opts: { speedMul: 1.18, scoreMul: 1.5 } },
  ],
  disco: [
    { id: 'campione', name: 'Campione', desc: 'avversario di livello massimo, punti x1,5', opts: { level: 2, scoreMul: 1.5 } },
    { id: 'turbo', name: 'Disco turbo', desc: 'il disco corre di più, punti x1,5', opts: { puckSpeed: 1.25, scoreMul: 1.5 } },
    { id: 'sfere', name: 'Pioggia di sfere', desc: 'molte più sfere magiche', opts: { orbMul: 2.2 } },
  ],
  vola: [
    { id: 'stretto', name: 'Varco stretto', desc: 'cancelli più stretti, punti x1,5', opts: { gapMul: 0.88, scoreMul: 1.5 } },
    { id: 'stelle', name: 'Pioggia di stelle', desc: 'ogni stella vale doppio', opts: { coinMul: 2 } },
    { id: 'razzo', name: 'Volo veloce', desc: 'si parte già veloci, punti x1,5', opts: { startSpeed: 1.3, scoreMul: 1.5 } },
  ],
  torre: [
    { id: 'sottile', name: 'Base sottile', desc: 'si parte con una torre più stretta, punti x1,5', opts: { widthMul: 0.7, scoreMul: 1.5 } },
    { id: 'frenetica', name: 'Lastra frenetica', desc: 'la lastra scivola più veloce, punti x1,5', opts: { speedMul: 1.3, scoreMul: 1.5 } },
    { id: 'precisione', name: 'Occhio di falco', desc: 'il colpo perfetto è più severo, stelle x2', opts: { perfectMul: 0.5, coinMul: 2 } },
  ],
};
// The rotation is append-only: every epoch fixes the games that rotate from its first day on, so adding games
// never changes the challenge of a day that has already happened (or is already announced).
const DAY = (y, m, d) => Math.floor(Date.UTC(y, m, d) / 86400000);
const EPOCHS = [
  { from: -Infinity, base: 0, ids: ['astro', 'rimbalzo', 'corri', 'labirinto'] },
  { from: DAY(2026, 11, 7), base: DAY(2026, 11, 7), ids: ['astro', 'rimbalzo', 'corri', 'labirinto', 'disco', 'vola'] }, // Disco Baso and Vola Baso join the rotation
  { from: DAY(2026, 11, 14), base: DAY(2026, 11, 14), ids: GAME_IDS }, // Torre Baso joins the rotation
];
export function dailyGame(dayN) {
  let e = EPOCHS[0]; for (const x of EPOCHS) if (dayN >= x.from) e = x;
  return e.ids[(((dayN - e.base) % e.ids.length) + e.ids.length) % e.ids.length];
}
export function dailySpec(d = new Date()) {
  const key = todayKey(d), h = hashStr('arcade-baso:' + key), r = rng(h);
  const dayN = DAY(d.getFullYear(), d.getMonth(), d.getDate());
  const game = dailyGame(dayN);
  const twist = r.pick(TWISTS[game]);
  return { key, game, seed: h, twist, reward: 80 };
}
