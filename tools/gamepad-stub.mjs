// Reusable Playwright gamepad stub for the e2e scripts.
//   import { installPadStub, setPad, pressPad } from './gamepad-stub.mjs';
//   await installPadStub(page);                       // before page.goto (addInitScript)
//   await setPad(page, 1, { buttons: [9] });          // pad at index 1 holds Start (button 9)
//   await pressPad(page, 1, [0]);                     // tap A on pad 1 (down, wait, up)
//   await setPad(page, 0, {});                        // an idle connected pad at index 0 (a "phantom" pad)
//   await setPad(page, 0, { remove: true });          // unplug it
// Pads live in window.__pads (index -> { buttons: Set, axes: [] }); getGamepads() rebuilds fresh
// Gamepad-like objects from them on every call (index, connected, 17 buttons, 4 axes).
export async function installPadStub(page) {
  await page.addInitScript(() => {
    window.__pads = {};
    navigator.getGamepads = () => {
      const out = [null, null, null, null];
      for (const [i, p] of Object.entries(window.__pads)) {
        if (!p) continue;
        out[i] = {
          index: +i, id: 'stub-pad', connected: true, mapping: 'standard', timestamp: performance.now(),
          buttons: Array.from({ length: 17 }, (_, b) => ({ pressed: p.buttons.has(b), touched: p.buttons.has(b), value: p.buttons.has(b) ? 1 : 0 })),
          axes: [p.axes[0] || 0, p.axes[1] || 0, p.axes[2] || 0, p.axes[3] || 0],
        };
      }
      return out;
    };
  });
}
// replace the state of pad `index`: { buttons: [n…], axes: [x, y, rx, ry], remove }
export async function setPad(page, index, { buttons = [], axes = [], remove = false } = {}) {
  await page.evaluate(([i, b, a, rm]) => {
    const had = !!window.__pads[i];
    window.__pads[i] = rm ? null : { buttons: new Set(b), axes: a };
    // like a browser: announce a newly plugged pad (the Baso Hub bridge starts polling on this event)
    if (!rm && !had) { const e = new Event('gamepadconnected'); e.gamepad = navigator.getGamepads()[i]; window.dispatchEvent(e); }
    if (rm && had) window.dispatchEvent(new Event('gamepaddisconnected'));
  }, [index, buttons, axes, remove]);
}
// tap: hold the buttons for `ms` (longer than the bridge poll + a frame), then release
export async function pressPad(page, index, buttons, ms = 220) {
  await setPad(page, index, { buttons });
  await page.waitForTimeout(ms);
  await setPad(page, index, { buttons: [] });
  await page.waitForTimeout(ms);
}
