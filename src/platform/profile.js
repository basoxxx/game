// Baso Hub player profile (key baso_profile_v1): name, procedural avatar, XP/level, favourites, recently
// played games, global achievements, per-game stats and the daily-challenge log. Tiny and DOM-free apart
// from avatarSvg (returns a string). Every write is try/catch'd: a full or blocked storage never throws.
const KEY = 'baso_profile_v1';
export const DEF_NAME = 'Giocatore';
const DEF = () => ({ v: 1, name: DEF_NAME, avatar: { hue: 210, face: 0, eyes: 0, mouth: 0, hat: 0 }, xp: 0, level: 1, favs: [], recent: [], ach: {}, stats: {}, dailies: {}, named: false });

let cache = null;
const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.floor(+n) || 0));
export const AVATAR_PARTS = { face: 5, eyes: 5, mouth: 5, hat: 6 };

// XP needed to reach level l (l >= 1): 60 * (l-1)^2  -> L2 at 60, L5 at 960, L10 at 4860
export const xpForLevel = (l) => 60 * (l - 1) * (l - 1);
export function levelOf(xp) { return Math.max(1, Math.floor(Math.sqrt(Math.max(0, xp) / 60)) + 1); }

function sane(p) {
  const d = DEF(), o = { ...d, ...(p && typeof p === 'object' ? p : {}) };
  o.name = String(o.name || DEF_NAME).replace(/[<>&"]/g, '').slice(0, 16).trim() || DEF_NAME;
  o.avatar = { ...d.avatar, ...(o.avatar || {}) };
  o.avatar.hue = clamp(o.avatar.hue, 0, 359);
  for (const k of Object.keys(AVATAR_PARTS)) o.avatar[k] = clamp(o.avatar[k], 0, AVATAR_PARTS[k] - 1);
  o.xp = Math.max(0, Math.floor(+o.xp) || 0);
  o.level = levelOf(o.xp);
  for (const k of ['favs', 'recent']) o[k] = Array.isArray(o[k]) ? o[k].filter((x) => typeof x === 'string').slice(0, 40) : [];
  for (const k of ['ach', 'stats', 'dailies']) o[k] = o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? o[k] : {};
  return o;
}

export function levelInfo(p = getProfile()) {
  const a = xpForLevel(p.level), b = xpForLevel(p.level + 1);
  return { level: p.level, xp: p.xp, from: a, to: b, pct: Math.max(0, Math.min(1, (p.xp - a) / (b - a))) };
}

export function getProfile() {
  if (cache) return cache;
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* corrupt: start over */ }
  cache = sane(raw);
  return cache;
}
export function saveProfile(p = cache) {
  if (!p) return;
  cache = sane(p);
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* storage full or blocked */ }
}
// re-read from storage on next access (another tab, or tests rewriting localStorage)
export const dropProfileCache = () => { cache = null; };

// the player's chosen name: other modules (online lobbies, local seats) use it as the default player name
export const playerName = () => getProfile().name;
export const isFav = (id) => getProfile().favs.includes(id);
export function toggleFav(id) {
  const p = getProfile(), i = p.favs.indexOf(id);
  if (i >= 0) p.favs.splice(i, 1); else p.favs.unshift(id);
  saveProfile(p);
  return i < 0;
}
export function setIdentity({ name, avatar }) {
  const p = getProfile();
  if (name !== undefined) { p.name = name; p.named = !!String(name).trim() && String(name).trim() !== DEF_NAME; }
  if (avatar) p.avatar = { ...p.avatar, ...avatar };
  saveProfile(p);
  return cache;
}

// ---- daily log: dailies[YYYY-MM-DD] = [gameId, ...] (last 60 days kept)
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function dailyStreak(p = getProfile()) {
  const d = new Date();
  if (!p.dailies[dayKey(d)]?.length) d.setDate(d.getDate() - 1); // today not done yet: the streak is still alive
  let n = 0;
  while (p.dailies[dayKey(d)]?.length) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export const dailiesToday = (p = getProfile()) => p.dailies[dayKey()] || [];

// ---- procedural avatar: a round face, deterministic from the saved parts
export function avatarSvg(av = getProfile().avatar, size = 48) {
  const h = av.hue, bg = `hsl(${h} 70% 38%)`, skin = `hsl(${(h + 30) % 360} 80% 72%)`, dark = '#14161c';
  const face = [
    `<circle cx="32" cy="34" r="19" fill="${skin}"/>`,
    `<rect x="13" y="16" width="38" height="36" rx="12" fill="${skin}"/>`,
    `<ellipse cx="32" cy="34" rx="16" ry="20" fill="${skin}"/>`,
    `<path d="M32 13 L51 30 L44 52 H20 L13 30Z" fill="${skin}"/>`,
    `<ellipse cx="32" cy="35" rx="21" ry="17" fill="${skin}"/>`,
  ][av.face] || '';
  const eyes = [
    `<circle cx="25" cy="31" r="2.6" fill="${dark}"/><circle cx="39" cy="31" r="2.6" fill="${dark}"/>`,
    `<rect x="22" y="29" width="6" height="4" rx="2" fill="${dark}"/><rect x="36" y="29" width="6" height="4" rx="2" fill="${dark}"/>`,
    `<path d="M22 32 Q25 28 28 32M36 32 Q39 28 42 32" stroke="${dark}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
    `<circle cx="25" cy="31" r="4" fill="#fff"/><circle cx="39" cy="31" r="4" fill="#fff"/><circle cx="26" cy="31" r="2" fill="${dark}"/><circle cx="40" cy="31" r="2" fill="${dark}"/>`,
    `<path d="M22 29 L28 33M42 29 L36 33" stroke="${dark}" stroke-width="2.6" stroke-linecap="round"/><circle cx="26" cy="34" r="1.8" fill="${dark}"/><circle cx="38" cy="34" r="1.8" fill="${dark}"/>`,
  ][av.eyes] || '';
  const mouth = [
    `<path d="M25 42 Q32 49 39 42" stroke="${dark}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
    `<path d="M26 44 H38" stroke="${dark}" stroke-width="2.4" stroke-linecap="round"/>`,
    `<path d="M24 41 Q32 53 40 41Z" fill="${dark}"/>`,
    `<ellipse cx="32" cy="44" rx="4" ry="3" fill="${dark}"/>`,
    `<path d="M25 44 Q29 40 32 44 Q35 48 39 43" stroke="${dark}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
  ][av.mouth] || '';
  const hat = [
    '',
    `<path d="M14 24 Q32 2 50 24Z" fill="hsl(${(h + 150) % 360} 75% 55%)"/><rect x="12" y="22" width="40" height="5" rx="2.5" fill="hsl(${(h + 150) % 360} 75% 40%)"/>`,
    `<rect x="20" y="4" width="24" height="18" rx="3" fill="${dark}"/><rect x="14" y="20" width="36" height="5" rx="2.5" fill="${dark}"/>`,
    `<path d="M16 22 L22 6 L32 18 L42 6 L48 22Z" fill="#ffc845"/>`,
    `<path d="M13 28 Q32 -2 51 28 Q32 16 13 28Z" fill="hsl(${(h + 200) % 360} 60% 30%)"/>`,
    `<circle cx="32" cy="9" r="5" fill="#ff4d6d"/><path d="M15 26 Q32 6 49 26Z" fill="#f4f1ea"/>`,
  ][av.hat] || '';
  return `<svg class="pf-av" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="${bg}"/>${face}${eyes}${mouth}${hat}</svg>`;
}
