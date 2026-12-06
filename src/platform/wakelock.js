// Screen wake lock while a full-screen game is on (the phone must not dim mid-race); released on the hub.
// No-op where the API is missing (desktop Safari, insecure origins, headless tests).
let lock = null, want = false, screenWant = false;
const holds = new Set(); // other reasons to keep the screen on (an online co-op partner…), see setWakeHold

async function acquire() {
  if (!want || lock || document.hidden || !navigator.wakeLock?.request) return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener?.('release', () => { lock = null; });
    if (!want) release(); // released while the request was pending
  } catch { lock = null; /* denied: battery saver, background tab… */ }
}
function release() { const l = lock; lock = null; try { l?.release?.(); } catch { /* */ } }

export function setWakeLock(on) {
  screenWant = !!on;
  want = screenWant || holds.size > 0;
  window.__wakeWanted = want; // test hook: the API itself is not observable in headless
  if (want) acquire(); else release();
}
// a named hold that outlives screen changes (App.go sets the screen's own wish on every navigation)
export function setWakeHold(key, on) {
  if (!!on === holds.has(key)) return;
  if (on) holds.add(key); else holds.delete(key);
  setWakeLock(screenWant);
}
// the browser drops the lock when the tab is hidden: take it again on return
document.addEventListener('visibilitychange', () => { if (!document.hidden) acquire(); });
