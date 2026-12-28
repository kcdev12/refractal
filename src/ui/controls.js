// Desktop controls help: a "Controls (H)" button in the corner and an overlay listing every key.
// H toggles it; Esc (which also frees the mouse) opens it as a pause screen; click or H to go back
// to the game. The game is paused while it's open, and keys held or pressed meanwhile don't carry
// over into the game. H typed into a text box (the high-score initials) is ignored. Hidden in VR.
const ROWS = [
  ['Mouse', 'look around'],
  ['Left click', 'fire right gun'],
  ['Right click', 'fire left gun'],
  ['W A S D', 'move'],
  ['Space', 'jump · in the air: flap'],
  ['Shift (in the air)', 'tuck in and drop faster'],
  ['C', 'connect in front (bring hands together): big beam'],
  ['V', 'connect overhead: blast around you'],
  ['F', 'freeze bomb (in VR: cross arms, sweep out like a "safe" call)'],
  ['N', 'nuke (in VR: both hands over your head, hold both triggers 1 s)'],
  ['Q / E', 'left / right gun back to the previous power-up'],
  ['Hold G', 'aim a sky wedge, release to place (needs a shield)'],
  ['Tab', 'settings'],
  ['H', 'show / hide these controls'],
  ['Esc', 'pause (frees the mouse) and show these controls'],
];

export class ControlsHelp {
  constructor(renderer, player, isBusy = () => false, onResume = null) {
    Object.assign(this, { renderer, player, isBusy, onResume });
    const css = document.createElement('style');
    css.textContent = `
      #ctl-btn { position: fixed; left: 12px; bottom: 12px; z-index: 12; font: bold 14px system-ui, sans-serif; color: #fff;
        background: #2a0a40cc; border: 1px solid #ffe36b88; border-radius: 999px; padding: 6px 14px; cursor: pointer; }
      #ctl-btn:hover { border-color: #ffe36b; }
      #ctl { position: fixed; inset: 0; z-index: 11; display: none; align-items: center; justify-content: center;
        background: radial-gradient(#2a0a40dd, #000e); color: #fff; font: 18px/1.5 system-ui, sans-serif; cursor: pointer; }
      #ctl .box { min-width: 460px; padding: 22px 32px; border: 1px solid #fff4; border-radius: 18px; background: #0008; }
      #ctl h2 { margin: 0 0 12px; text-align: center; font: italic 900 34px system-ui, sans-serif; letter-spacing: 3px; color: #ffe36b; }
      #ctl table { border-collapse: collapse; width: 100%; }
      #ctl td { padding: 3px 10px; } #ctl td:first-child { color: #9ff; font-weight: bold; white-space: nowrap; text-align: right; }
      #ctl a { color: #9ff; }
      #ctl .hint { margin-top: 14px; text-align: center; color: #fffa; font-size: 15px; }`;
    document.head.appendChild(css);
    this.btn = document.createElement('button');
    this.btn.id = 'ctl-btn';
    this.btn.textContent = 'Controls (H)';
    this.btn.addEventListener('click', (e) => { e.stopPropagation(); this.show(); });
    this.el = document.createElement('div');
    this.el.id = 'ctl';
    this.el.innerHTML = `<div class="box"><h2>CONTROLS</h2><table>${ROWS.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
      <div class="hint">Click anywhere or press H to play</div><div class="hint"><a id="ctl-box" href="https://2amcartridge.vercel.app/">Back to 2AM Cartridge</a></div></div>`;
    this.el.addEventListener('click', (e) => { if (e.target.tagName !== 'A') this.hide(true); });
    document.body.append(this.btn, this.el);
    this.open = false;
    document.addEventListener('keydown', (e) => {
      if (this.player.inXR || e.repeat) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return; // typing initials
      if (e.code === 'KeyH') { if (this.open) this.hide(true); else this.show(); }
      else if (e.code === 'Escape' && this.open) this.hide(false);
    });
    // Esc while playing frees the mouse (the browser does that itself): show the controls as a pause screen.
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (!locked && this._wasLocked && !this.isBusy() && !this.player.inXR) this.show();
      this._wasLocked = locked;
    });
    this.renderer.xr.addEventListener?.('sessionstart', () => { this.hide(false); this.btn.style.display = 'none'; });
    this.renderer.xr.addEventListener?.('sessionend', () => { this.btn.style.display = ''; });
  }

  // The main loop skips the game update while this is true.
  get paused() { return this.open && !this.player.inXR; }

  show() {
    this.open = true;
    this.el.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // resume: lock the mouse again and go back to the game.
  hide(resume) {
    if (!this.open) return;
    this.open = false;
    this.el.style.display = 'none';
    // Nothing pressed while paused carries over (held keys, mouse buttons, queued claps).
    this.player.keys.clear();
    this.player._mouse.left = this.player._mouse.right = false;
    this.player._jumpKey = false;
    this.onResume?.();
    if (resume && !this.player.inXR) this.renderer.domElement.requestPointerLock?.();
  }
}
