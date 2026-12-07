// Assalto Baso — landscape only on phones. On a touch/coarse device the first tap asks for fullscreen and
// locks the orientation to landscape (Android Chrome; iOS Safari has no lock), and while the viewport is
// portrait a full-screen "Ruota il telefono" overlay covers the menu and the match: the match is paused
// (offline) or only has its input blocked (online: the sim must keep running), the touch controls are hidden.
// Usage: startOrient() when the screen mounts, bindOrient(game) from the match, stopOrient() on leaving.
const CSS = `.as-rot{position:fixed;inset:0;z-index:100000;display:none;flex-direction:column;align-items:center;justify-content:center;gap:22px;background:rgba(6,8,12,.96);color:#fff;text-align:center;padding:24px;font-family:inherit}
.as-rot.on{display:flex}.as-rot h2{margin:0;font-family:var(--display,inherit);font-style:italic;text-transform:uppercase;font-size:32px}
.as-rot p{margin:0;opacity:.8;max-width:300px}.as-rot-ic{width:92px;height:92px;animation:as-rot-spin 2.4s ease-in-out infinite;transform-origin:50% 50%}
@keyframes as-rot-spin{0%,15%{transform:rotate(0)}60%,85%{transform:rotate(-90deg)}100%{transform:rotate(0)}}
@media (prefers-reduced-motion:reduce){.as-rot-ic{animation:none;transform:rotate(-90deg)}}`;
const S = { on: false, game: null, el: null, st: null, mql: null, portrait: false, tap: null, locked: false };

export function isTouchDevice() {
  try {
    if (/[?&]touch\b/.test(location.search)) return true;
    return !!(matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !matchMedia('(pointer: fine)').matches));
  } catch { return false; }
}
const isPortrait = () => { try { return matchMedia('(orientation: portrait)').matches; } catch { return innerHeight > innerWidth; } };

function build() {
  const st = S.st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = S.el = document.createElement('div'); el.className = 'as-rot'; el.setAttribute('role', 'alert'); el.id = 'as-rot';
  el.innerHTML = '<svg class="as-rot-ic" viewBox="0 0 64 64" fill="none" stroke="#ff7a2f" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="19" y="8" width="26" height="48" rx="5"/><path d="M29 50h6"/></svg><h2>Ruota il telefono</h2><p>Assalto Baso si gioca in orizzontale.</p>';
  document.body.appendChild(el);
}

// the first tap: fullscreen, then lock to landscape (both may be refused: ignore)
async function lockLandscape() {
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch {}
  try { await screen.orientation?.lock?.('landscape'); S.locked = true; } catch {}
}

function apply() {
  const p = S.on && isPortrait();
  if (p === S.portrait) return;
  S.portrait = p; S.el?.classList.toggle('on', p);
  S.game?.setOrientBlock?.(p);
}

export function startOrient() {
  if (S.on || !isTouchDevice()) return;
  S.on = true; build();
  S.mql = matchMedia('(orientation: portrait)');
  S.mql.addEventListener?.('change', apply); addEventListener('resize', apply);
  S.tap = () => { document.removeEventListener('pointerup', S.tap, true); document.removeEventListener('touchend', S.tap, true); S.tap = null; lockLandscape(); };
  document.addEventListener('pointerup', S.tap, true); document.addEventListener('touchend', S.tap, true);
  apply();
}
export function bindOrient(game) { S.game = game; if (S.on && S.portrait) game.setOrientBlock?.(true); }
export function unbindOrient(game) { if (S.game === game) S.game = null; }
export function stopOrient() {
  if (!S.on) return;
  S.on = false; S.game = null; S.portrait = false;
  S.mql?.removeEventListener?.('change', apply); removeEventListener('resize', apply);
  if (S.tap) { document.removeEventListener('pointerup', S.tap, true); document.removeEventListener('touchend', S.tap, true); S.tap = null; }
  S.el?.remove(); S.st?.remove(); S.el = S.st = null;
  try { screen.orientation?.unlock?.(); } catch {}
  try { if (document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {}); } catch {}
  S.locked = false;
}
export const orientState = () => ({ on: S.on, portrait: S.portrait });
