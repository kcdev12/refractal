import * as THREE from 'three';
import { loadScores, qualifies, addScore, tableHTML } from './highscores.js';
import { playSample } from '../core/audio.js';

// Game over (from dying, or after VICTORY ACHIEVED): the final score, then, if it makes the top 10,
// arcade-style initials entry, then the high score table, then a fresh game from level 1.
// VR: a panel in front of you; point a controller and pull its trigger on the arrows (or OK) of the
// three letter slots, then pull a trigger to play again. Desktop: an HTML overlay (type the
// initials, Enter / OK; then Enter or Restart).
const LOCKOUT = 1.5;
const W = 1024, H = 1024;
const SLOT_X = [362, 512, 662];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';

export class GameOver {
  constructor(scene, player, renderer, onRestart, callout) {
    Object.assign(this, { player, renderer, onRestart, callout });
    this.open = false;
    this.t = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    this.panel.renderOrder = 40;
    this.panel.visible = false;
    scene.add(this.panel);
    // A pointer line from each controller while entering initials.
    const lmat = new THREE.MeshBasicMaterial({ color: 0xffe36b, transparent: true, opacity: 0.7, depthTest: false });
    this.lasers = [0, 1].map(() => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), lmat);
      m.renderOrder = 41;
      m.visible = false;
      scene.add(m);
      return m;
    });
    this._ray = new THREE.Raycaster();
    this._o = new THREE.Vector3();
    this._d = new THREE.Vector3();

    this.dom = document.createElement('div');
    this.dom.id = 'gameover';
    this.dom.className = 'hidden';
    document.body.appendChild(this.dom);
    this.dom.addEventListener('click', (e) => {
      if (e.target.id === 'hs-ok') this._submit(this.dom.querySelector('input')?.value);
      else if (e.target.tagName === 'BUTTON') this.restart(true);
    });
    window.addEventListener('keydown', (e) => {
      if (!this.open || this.t < LOCKOUT * 0.5) return;
      if (e.code !== 'Enter') return;
      if (this.mode === 'entry') this._submit(this.dom.querySelector('input')?.value);
      else this.restart(true);
    });
  }

  // info: { score, bestCombo, bestChain, level, victory }
  show(info) {
    this.info = info;
    this.open = true;
    this.t = 0;
    this.mode = qualifies(info.score) ? 'entry' : 'table';
    this.letters = [0, 0, 0];
    this.slot = 0;
    this.rank = -1;
    this.hover = null;
    if (this.mode === 'entry') { this.callout?.say?.('newHighScore', { after: true }); playSample('upgrade', { gain: 0.8, rate: 1.3 }); }
    // Place it in front of the player's view.
    const cam = this.player.camera;
    const p = new THREE.Vector3(), d = new THREE.Vector3();
    cam.getWorldPosition(p);
    cam.getWorldDirection(d);
    d.y = 0;
    d.normalize();
    this.panel.position.copy(p).addScaledVector(d, 2.0);
    this.panel.lookAt(p);
    this._draw();
    this._dom();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _submit(name) {
    if (this.mode !== 'entry') return;
    const n = (name ?? this.letters.map((i) => LETTERS[i]).join('')).replace(/[^A-Za-z0-9 ]/g, '').toUpperCase().padEnd(3, ' ').slice(0, 3);
    this.rank = addScore(n.trim() ? n.trimEnd() : '???', this.info.score);
    this.mode = 'table';
    this.tTable = this.t;
    playSample('upgrade', { gain: 0.9, rate: 1.1 });
    this._draw();
    this._dom();
  }

  _dom() {
    const { score, bestCombo, bestChain, level, victory } = this.info;
    const head = `${victory ? '<h2 class="victory">VICTORY ACHIEVED</h2>' : ''}<h1>GAME OVER</h1><div class="score">SCORE ${score}</div>
      <div>best combo ${bestCombo} · biggest chain ${bestChain} · ${victory ? 'all 5 levels cleared' : `level ${level}`}</div>`;
    this.dom.innerHTML = head + (this.mode === 'entry'
      ? `<div class="newhs">NEW HIGH SCORE! Enter your initials</div>
         <div><input maxlength="3" autocomplete="off" spellcheck="false" /> <button id="hs-ok">OK</button></div>`
      : `${tableHTML(this.rank)}<button>Play again</button>`);
    this.dom.classList.remove('hidden');
    const input = this.dom.querySelector('input');
    if (input) {
      input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9 ]/g, ''); });
      setTimeout(() => input.focus(), 50);
    }
  }

  _draw() {
    const g = this.canvas.getContext('2d');
    const { score, bestCombo, bestChain, level, victory } = this.info;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(15,0,35,0.88)';
    g.beginPath(); g.roundRect(8, 8, W - 16, H - 16, 44); g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    if (victory) {
      g.shadowColor = '#ffd23a'; g.shadowBlur = 24; g.fillStyle = '#ffe36b';
      g.font = 'italic 900 64px system-ui, sans-serif';
      g.fillText('VICTORY ACHIEVED', W / 2, 90);
    }
    g.shadowColor = '#ff2bd6'; g.shadowBlur = 30; g.fillStyle = '#ff5f7a';
    g.font = 'italic 900 110px system-ui, sans-serif';
    g.fillText('GAME OVER', W / 2, victory ? 195 : 150);
    g.shadowBlur = 10; g.fillStyle = '#fff';
    g.font = 'bold 72px system-ui, sans-serif';
    g.fillText(`SCORE ${score}`, W / 2, victory ? 280 : 250);
    g.shadowBlur = 0; g.fillStyle = '#9ff';
    g.font = '34px system-ui, sans-serif';
    g.fillText(`best combo ${bestCombo}  ·  biggest chain ${bestChain}  ·  ${victory ? 'all 5 levels cleared' : `level ${level}`}`, W / 2, victory ? 335 : 310, W - 60);
    if (this.mode === 'entry') {
      g.fillStyle = '#ffe36b';
      g.font = 'bold 50px system-ui, sans-serif';
      g.fillText('NEW HIGH SCORE!', W / 2, 410);
      g.fillStyle = '#ccd';
      g.font = '32px system-ui, sans-serif';
      g.fillText('enter your initials', W / 2, 455);
      SLOT_X.forEach((x, i) => {
        const hv = (part) => this.hover && this.hover.slot === i && this.hover.part === part;
        // up arrow
        g.fillStyle = hv('up') ? '#ffe36b' : 'rgba(255,255,255,0.18)';
        g.beginPath(); g.moveTo(x, 485); g.lineTo(x + 55, 560); g.lineTo(x - 55, 560); g.closePath(); g.fill();
        // letter box
        g.fillStyle = i === this.slot ? 'rgba(255,227,107,0.22)' : 'rgba(255,255,255,0.08)';
        g.beginPath(); g.roundRect(x - 62, 575, 124, 150, 18); g.fill();
        g.strokeStyle = i === this.slot ? '#ffe36b' : 'rgba(255,255,255,0.35)'; g.lineWidth = 4; g.stroke();
        g.fillStyle = '#fff';
        g.font = 'bold 120px ui-monospace, monospace';
        const ch = LETTERS[this.letters[i]];
        g.fillText(ch === ' ' ? '_' : ch, x, 695);
        // down arrow
        g.fillStyle = hv('down') ? '#ffe36b' : 'rgba(255,255,255,0.18)';
        g.beginPath(); g.moveTo(x - 55, 740); g.lineTo(x + 55, 740); g.lineTo(x, 815); g.closePath(); g.fill();
      });
      const hvOk = this.hover && this.hover.part === 'ok';
      g.fillStyle = hvOk ? '#ffe36b' : '#2a0a40';
      g.beginPath(); g.roundRect(W / 2 - 150, 850, 300, 100, 50); g.fill();
      g.strokeStyle = '#ffe36b'; g.lineWidth = 4; g.stroke();
      g.fillStyle = hvOk ? '#2a0a40' : '#ffe36b';
      g.font = 'bold 56px system-ui, sans-serif';
      g.fillText('OK', W / 2, 920);
    } else {
      const list = loadScores();
      g.fillStyle = '#ffe36b';
      g.font = 'bold 44px system-ui, sans-serif';
      g.fillText('HIGH SCORES', W / 2, 410);
      g.font = '38px ui-monospace, monospace';
      list.forEach((e, i) => {
        const y = 465 + i * 44;
        if (i === this.rank) { g.fillStyle = 'rgba(255,227,107,0.25)'; g.fillRect(200, y - 34, W - 400, 44); }
        g.fillStyle = i === this.rank ? '#ffe36b' : '#fff';
        g.textAlign = 'right'; g.fillText(`${i + 1}.`, 330, y);
        g.textAlign = 'left'; g.fillText(e.n, 370, y);
        g.textAlign = 'right'; g.fillText(String(e.s), W - 230, y);
      });
      if (!list.length) { g.textAlign = 'center'; g.fillStyle = '#ccd'; g.fillText('no scores yet', W / 2, 480); }
      g.textAlign = 'center';
      g.fillStyle = '#ffe36b';
      g.font = 'bold 42px system-ui, sans-serif';
      g.fillText('pull a trigger to play again', W / 2, 960);
    }
    this.tex.needsUpdate = true;
  }

  // Where a canvas point falls in the initials picker.
  _part(px, py) {
    if (py > 850 && py < 950 && Math.abs(px - W / 2) < 150) return { part: 'ok' };
    for (let i = 0; i < 3; i++) {
      if (Math.abs(px - SLOT_X[i]) > 70) continue;
      if (py > 475 && py < 570) return { slot: i, part: 'up' };
      if (py > 570 && py < 730) return { slot: i, part: 'box' };
      if (py > 730 && py < 825) return { slot: i, part: 'down' };
    }
    return null;
  }

  _click(h) {
    if (!h) return;
    if (h.part === 'ok') { this._submit(); return; }
    const n = LETTERS.length;
    this.slot = h.slot;
    if (h.part === 'up') this.letters[h.slot] = (this.letters[h.slot] + n - 1) % n;
    if (h.part === 'down') this.letters[h.slot] = (this.letters[h.slot] + 1) % n;
    playSample('style', { gain: 0.4, rate: 1.4 });
  }

  restart(fromDom = false) {
    this.open = false;
    this.panel.visible = false;
    for (const l of this.lasers) l.visible = false;
    this.dom.classList.add('hidden');
    if (fromDom && !this.renderer.xr.isPresenting) this.renderer.domElement.requestPointerLock();
    this.onRestart();
  }

  // Returns true while open (main skips shooting).
  update(dt) {
    if (!this.open) return false;
    this.t += dt;
    const vr = this.renderer.xr.isPresenting;
    this.panel.visible = vr;
    if (!vr) { for (const l of this.lasers) l.visible = false; return true; }
    if (this.t < LOCKOUT) return true;
    if (this.mode === 'entry') {
      let hover = null;
      Object.values(this.player.hands).forEach((hand, k) => {
        const l = this.lasers[k];
        if (!hand.entry) { l.visible = false; return; }
        this.player.getAim(this._o, this._d, hand);
        this._ray.set(this._o, this._d);
        const hit = this._ray.intersectObject(this.panel, false)[0];
        l.visible = true;
        l.position.copy(this._o);
        l.lookAt(this._o.clone().add(this._d));
        l.scale.set(1, 1, hit ? hit.distance : 3);
        const h = hit ? this._part(hit.uv.x * W, (1 - hit.uv.y) * H) : null;
        if (h) hover = h;
        if (hand.triggerPressed) this._click(h);
      });
      // Thumbstick also works: up/down changes the letter, left/right picks the slot.
      for (const hand of Object.values(this.player.hands)) {
        const ax = hand.entry?.source?.gamepad?.axes;
        if (!ax) continue;
        const x = ax[2] || 0, y = ax[3] || 0;
        const dir = Math.abs(y) > 0.7 ? (y < 0 ? 'up' : 'down') : Math.abs(x) > 0.7 ? (x < 0 ? 'left' : 'right') : null;
        if (dir && dir !== hand._hsStick) {
          if (dir === 'left') this.slot = (this.slot + 2) % 3;
          else if (dir === 'right') this.slot = (this.slot + 1) % 3;
          else this._click({ slot: this.slot, part: dir });
        }
        hand._hsStick = dir;
      }
      if (this.mode === 'entry') {
        this.hover = hover;
        const key = JSON.stringify([hover, this.letters, this.slot]);
        if (key !== this._key) { this._key = key; this._draw(); } // redraw (and upload) only on change
      }
    } else {
      for (const l of this.lasers) l.visible = false;
      if (this.t - (this.tTable ?? -10) > 0.8) {
        for (const h of Object.values(this.player.hands)) if (h.triggerPressed) { this.restart(); break; }
      }
    }
    return true;
  }
}
