// Desktop controls screen: H, Esc or the on-screen button. The game pauses while it's open.
// (In pointer lock the browser keeps the Esc key press for itself, so losing the lock is what opens it.)
const ROWS = [
  ['Mouse', 'Look and aim'],
  ['Left click', 'Fire the right gun'],
  ['Right click', 'Fire the left gun'],
  ['W A S D', 'Move'],
  ['Space', 'Jump; in the air, tap to flap and stay up'],
  ['Shift', 'Hold in the air to tuck and drop'],
  ['G', 'Hold to aim a sky wedge, let go to place it (needs a shield pickup)'],
  ['C', 'Clap in front: beam (needs a clap pickup)'],
  ['V', 'Clap overhead: blast (needs a clap pickup)'],
  ['Tab', 'Settings'],
  ['H or Esc', 'Show or hide these controls'],
];

export class Controls {
  constructor(player, settings, gameOver) {
    this.player = player;
    this.settings = settings;
    this.gameOver = gameOver;
    this.open = false;
    this.el = document.getElementById('controls');
    this.hint = document.getElementById('controls-hint');
    this.el.querySelector('dl').innerHTML = ROWS.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    this.el.querySelector('button').addEventListener('click', () => this.hide(true));
    document.getElementById('controls-btn').addEventListener('click', (e) => {
      e.stopPropagation(); // the start screen behind it starts the game on any click
      e.currentTarget.blur();
      this.show();
    });

    // Capture phase, so keys pressed while reading (Space, C, V...) don't fire when the game resumes.
    window.addEventListener('keydown', (e) => this._key(e), true);
    document.addEventListener('pointerlockchange', () => {
      const locked = !!document.pointerLockElement;
      this.hint.classList.toggle('hidden', !locked);
      if (locked) this.hide();
      else if (!this.settings.open) this.show(); // Esc, or the window lost focus
    });
    player.renderer.xr.addEventListener('sessionstart', () => this.hide());
  }

  get paused() { return this.open && !this.player.inXR; }

  _key(e) {
    if (this.player.inXR || this.gameOver.open) return;
    if (e.code === 'KeyH' || (e.code === 'Escape' && this.open)) {
      e.stopImmediatePropagation();
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.open) this.hide(true);
      else this.show();
    } else if (this.open) {
      if (e.code === 'Tab') this.hide(); // on to the settings menu
      else e.stopImmediatePropagation();
    }
  }

  show() {
    if (this.open || this.player.inXR || this.gameOver.open) return;
    this.open = true;
    if (this.settings.open) this.settings.toggle();
    this.el.classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // resume: go straight back into the game. If the browser refuses the mouse
  // (Chrome does for about a second after Esc), the "Click to play" screen is there.
  hide(resume = false) {
    if (!this.open) return;
    this.open = false;
    this.el.classList.add('hidden');
    if (resume) this.player.renderer.domElement.requestPointerLock()?.catch?.(() => {});
  }
}
