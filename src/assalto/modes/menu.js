// Assalto Baso — menu packs: groups of modes that add a card to the menu (src/screens/assalto.js reads them).
// Light on purpose (no sim, no three.js): the menu loads it. Packs register from their own menu module, listed in
// src/assalto/packs.js. A pack:
//   { id, icon, name, sub, info(p) -> card line,
//     modes: { [simModeId]: { name, short, map, mapName, players: [min, max], net: bool } },
//     panel(p, H) -> html of the menu panel (H: { seg, esc, icon, diffSeg, pkSeg(title, key, list, cur), wantsTouch, BOT_NAMES }; choices are buttons
//       data-a="as-pk" data-k="<pack>.<key>" data-id="<value>", stored in p.pk),
//     run(p, H) -> the local match config ({ mode, map, mapName, diff, players, target?, touch... }),
//     net(mode, order, names, p) -> the online config (order: seats, -1 = bot; teams: team per seat),
//     results(r) -> { title, sub } | null, record(st, r, ach), achievements: [{ id, name, desc }],
//     hub: [{ id, icon, name, desc, mode }] (entries on the Baso Hub card) }
export const PACKS = [];
export const PACK_MODES = {};
export function registerPack(pk) {
  const i = PACKS.findIndex((x) => x.id === pk.id);
  if (i >= 0) PACKS[i] = pk; else PACKS.push(pk);
  for (const [id, m] of Object.entries(pk.modes)) PACK_MODES[id] = { ...m, id, pack: pk.id };
}
export const packOf = (id) => PACKS.find((k) => k.id === id) || null;
export const packOfMode = (mode) => (PACK_MODES[mode] ? packOf(PACK_MODES[mode].pack) : null);
// a pack choice stored in the menu save (p.pk['ninja.mode'] ...)
export const pkGet = (p, key, def) => (p.pk && p.pk[key] != null ? p.pk[key] : def);
