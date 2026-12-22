// Floating copy of a game menu's main button (`.btn.primary.big`): many menus are longer than the window, above all on
// phones held sideways, and the button that starts the game would sit below the fold. The copy shows only while no main
// button is in sight, clicks the real one, and never appears inside a match (`.dz-root`) or behind a modal.
let mo = null, io = null, root = null, fab = null, seen = new Map(), timer = 0;

const mains = () => (root.querySelector('.dz-root') ? [] : [...root.querySelectorAll('.btn.primary.big:not(.start-fab):not([disabled])')].filter((b) => b.getClientRects().length));

function scan() {
  timer = 0;
  io.disconnect(); seen = new Map();
  const list = mains();
  for (const b of list) io.observe(b);
  if (!list.length) show();
}
const later = () => { if (!timer) timer = setTimeout(scan, 60); };

function show() {
  const real = [...seen].some(([, v]) => v) ? null : [...seen.keys()].find((b) => b.isConnected);
  if (!real) { fab?.remove(); fab = null; return; }
  if (!fab) {
    fab = document.createElement('button');
    fab.type = 'button'; fab.className = 'btn primary start-fab';
    fab.tabIndex = -1; fab.setAttribute('aria-hidden', 'true');   // the real button is still in the page for keyboard and screen readers
  }
  if (fab.innerHTML !== real.innerHTML) fab.innerHTML = real.innerHTML;
  fab.onclick = (e) => { e.stopPropagation(); real.click(); };
  if (!fab.isConnected) document.body.appendChild(fab);
}

export function unwatchStart() {
  mo?.disconnect(); io?.disconnect(); clearTimeout(timer); timer = 0;
  mo = io = root = null; seen = new Map(); fab?.remove(); fab = null;
}
export function watchStart(el) {
  unwatchStart();
  if (!('IntersectionObserver' in window) || el.querySelector('.dz-root')) return;
  root = el;
  io = new IntersectionObserver((es) => { for (const e of es) seen.set(e.target, e.intersectionRatio >= 0.6); show(); }, { threshold: [0, 0.6, 1] });
  mo = new MutationObserver(() => { if (root?.querySelector('.dz-root')) unwatchStart(); else later(); });
  mo.observe(root, { childList: true, subtree: true });
  scan();
}
