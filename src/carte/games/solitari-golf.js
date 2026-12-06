// Solitario Golf — Carte Baso plug-in (src/carte/README.md). Rules, solver and layout in ./solitari/golf.js;
// deal numbers, daily deal, undo, timer and hints come from ./solitari/common.js.
import meta from './solitari-golf.meta.js';
import * as G from './solitari/golf.js';
import { makeSolitaire, DEAL_OPTION } from './solitari/common.js';

const E = {
  key: 'golf', scoreLabel: 'Punti',
  name: (eo) => (eo.wrap ? 'Circolare' : 'Classico'),
  variantKey: (eo) => (eo.wrap ? 'w' : 'c'),
  opts: (o) => ({ wrap: o.variant === 'circolare' }),
  deal: G.deal, moves: G.moves, apply: G.apply, won: G.won, dead: G.dead, view: G.view, bonus: G.bonus,
  pick: (no, eo) => G.pick(no, eo, 20000),
  ai: (s) => G.greedy(s),
  plan(s, budget = 40000) { const r = G.solve(s, budget); return r.ok ? r.path : null; },
  heuristic: (s) => G.greedy(s),
  tapPick: (s, ms) => ms.find((m) => m.to === 'waste') || ms[0] || null,
};

export default makeSolitaire(E, meta, {
  coins: 25,
  extra: {
    desc: 'Sette colonne da cinque carte da svuotare giocando sugli scarti una carta più alta o più bassa di uno. Il mazzo è corto e non si rigira: pensa alle serie.',
    thumb: ['7H', '6S', '8D'],
    variants: [
      { id: 'classico', name: 'Classico', desc: 'L’Asso fa coppia solo con il Due, il Re solo con la Donna.', players: [1, 1] },
      { id: 'circolare', name: 'Circolare', desc: 'Anche il Re va sull’Asso e l’Asso sul Re.', players: [1, 1] },
    ],
    options: [DEAL_OPTION(true)],
    rules: `<h3>Scopo</h3><p>Svuotare le sette colonne portando tutte le 35 carte sugli <b>scarti</b>.</p>
<h3>Il tavolo</h3><p>Sette colonne da cinque carte, tutte scoperte (si gioca solo l'ultima di ogni colonna). Una carta è girata sugli scarti, le altre 16 formano il mazzo.</p>
<h3>Le mosse</h3><ul><li>Puoi giocare sugli scarti la carta libera che vale <b>uno in più o uno in meno</b> di quella in cima (un 7 su un 6 o su un 8), qualunque seme.</li>
<li>Nel <b>Classico</b> la scala non gira: l'Asso accetta solo il Due, il Re solo la Donna. Nel <b>Circolare</b> il Re e l'Asso si seguono.</li>
<li>Se non hai mosse, tocca il mazzo: la carta girata diventa la nuova cima degli scarti. Il mazzo non si rigira.</li></ul>
<h3>Comandi</h3><p>Tocca la carta (o trascinala sugli scarti). <b>Suggerimento</b> usa il risolutore; <b>Annulla</b> non ha limiti.</p>
<h3>Punteggio</h3><p>5 punti per ogni carta giocata, più 5 per ogni carta consecutiva della stessa serie (senza pescare). Alla vittoria +100 e 10 per ogni carta rimasta nel mazzo.</p>
<h3>Partite</h3><p><b>Casuale</b>: molte mani non si possono vincere. <b>Solo vincibili</b>: il risolutore la controlla prima. <b>Del giorno</b>: la stessa partita vincibile per tutti.</p>`,
  },
});
