// Screen wake lock while a full-screen game is on (the phone must not dim mid-race); released on the hub.
// No-op where the API is missing (desktop Safari, insecure origins, headless tests).
let lock = null, want = false;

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
  want = !!on;
  window.__wakeWanted = want; // test hook: the API itself is not observable in headless
  if (want) acquire(); else release();
}
// the browser drops the lock when the tab is hidden: take it again on return
document.addEventListener('visibilitychange', () => { if (!document.hidden) acquire(); });
