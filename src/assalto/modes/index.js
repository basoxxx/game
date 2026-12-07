// Assalto Baso — the mode registry. Every mode is a module in this folder exporting
//   { id, name, desc, setup(S), rules, bots?, hud?, net?, music?, local? }
// setup(S): builds the mode's state on a fresh sim (usually rules.init); the sim calls it once.
// rules: the sim hooks (see ARCHITECTURE.md): init(S), tick(S, dt), spawn(S, p), respawn(S, p), onKill(S, v, k, w, head),
//   result(S) and optional frozen/buy/canBuy/use/dropBomb/scaleDamage/speedMul/down/downTick/fall/outOfWorld/post/
//   infAmmo/noNades/friendly/needNav/respawnDelay/spawnProtect, and for vehicles (ARCHITECTURE.md "Vehicles"):
//   nav(S) -> a Nav (terrainNav), vehicleGoal(S, p, vehicle, brain) -> {x,z,r,hold}, passengerOut(S, p, vehicle, brain),
//   botTweak(S, brain, inp) (last word on a bot's input record), locomotion(S, p, inp, jump) -> true (the mode moves the
//   player itself this tick: the battle royale plane, fall and parachute), hidden(S, p) -> true (the view skips the figure).
// bots: optional { goal(S, p, brain) -> {x,y,z,r,use,look,walk,crouch} | null, enemies(S, p) -> targets }.
// hud: optional { panel(S, me) -> html, prompt(S, p, game) -> { text, pct, label, touch }, tags(S, p) -> [{x,y,z,c,label,cls}],
//   radar(S, p) -> [{x,z,c,r}], intro(S, me) -> [title, sub], event(S, e, me, game) -> { banner: [title, sub, cls, t] } | null,
//   top(S, p) -> [a, aSub, b, bSub, centre, centreSub] (the score bar), radarZoom(S, p) -> px per metre }.
// net: optional { snap(S) -> json, apply(S, json) } extra state in the online snapshots; send(H) replaces the host's
//   snapshot broadcast (per-guest snapshots: interest management), events(H, list) replaces the event broadcast.
//   local: true = no online.
// To add a mode: create modes/<id>.js, import it here (or call registerMode), add it to MODES in meta.js for the menu
// (a mode with its own menu panel adds an entry to src/assalto/menu-ext.js instead of editing the menu screen).
import { squadre, tutti, sfida } from './dm.js';
import allenamento from './allenamento.js';
import bomba from './bomba.js';
import zombi from './zombi.js';
import royale from './royale.js';
import conquista from './conquista.js';
import droni from './droni.js';
import pilota from './pilota.js';
import { alieni, invasione, umani } from './alieni.js';
import { NINJA_MODES } from '../ninja/modes.js';   // melee packs (src/assalto/melee/): ombre, infiltrazione, dojo...
import { SAMURAI_MODES } from '../samurai/modes.js';   // duello, assedio, ronin, samurai-ninja

export const MODE_DEFS = { squadre, tutti, sfida, allenamento, bomba, zombi, alieni, invasione, umani, conquista, droni, pilota, royale, ...NINJA_MODES, ...SAMURAI_MODES };
export function registerMode(def) { MODE_DEFS[def.id] = def; }
export const modeDef = (id) => MODE_DEFS[id] || squadre;
