// Assalto Baso — menu extensions: modes that bring their own part of the menu screen (cards, panel, match
// config, online config, results, records, actions). src/screens/assalto.js reads MENU_EXT; a new mode adds
// one entry here instead of rewriting the menu. Keep these files free of three.js.
import royale from './royale/menu.js';

export const MENU_EXT = { royale };
