// Stays in VR from one page to the next, where the browser allows it. An experiment: it may refuse, and then
// the Enter VR button is there as always, with a line on the page that says why.
// The page before this one adds #vr to the address and leaves its session running.

const arrived = location.hash === '#vr';
if (arrived) history.replaceState(history.state, '', location.pathname + location.search);

/** Goes to another page without ending VR. If nothing has come of it after a while, VR ends, so nobody is stuck. */
export function carryVr(url, renderer) {
  const session = renderer.xr.getSession(), to = new URL(url, location.href);
  if (session) { to.hash = 'vr'; setTimeout(() => void session.end().catch(() => {}), 10000); }
  location.assign(to.href);
}

/** `enter` starts VR or throws. `wake` starts the sound, which browsers may hold back until a button is pressed. */
export function keepVr(renderer, enter, wake) {
  let busy = false, again = false, note = null;
  const say = (text) => {
    if (!note) {
      note = document.body.appendChild(document.createElement('div'));
      note.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99;padding:10px;text-align:center;background:#000c;color:#ffd9a0;font:16px system-ui,sans-serif;pointer-events:none';
      setTimeout(() => note?.remove(), 30000);
    }
    note.textContent = text;
  };
  const go = async () => {
    if (busy) { again = true; return; }
    if (renderer.xr.isPresenting) return;
    busy = true; again = false;
    try {
      await enter();
      note?.remove(); wake();
      const session = renderer.xr.getSession();
      for (const e of ['selectstart', 'selectend', 'squeezestart', 'squeezeend']) session?.addEventListener(e, wake);
    } catch (e) {
      if (arrived) say(`The browser did not keep you in VR (${(e).name}, ${window.vrGranted ? 'granted' : 'not granted'}). Press Enter VR.`);
    }
    busy = false;
    if (again) void go();
  };
  addEventListener('vrgranted', go); // sent by the script in the head of the page
  if (arrived || window.vrGranted) void go();
}
