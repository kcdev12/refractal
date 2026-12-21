import * as THREE from 'three';

// Game over: final score and a restart. VR: a panel in front of you, pull
// either trigger to restart (after a short pause so a panicked shot doesn't skip
// it). Desktop: an HTML overlay with a Restart button (or press Enter).
const LOCKOUT = 1.5;

export class GameOver {
  constructor(scene, player, renderer, onRestart) {
    this.player = player;
    this.renderer = renderer;
    this.onRestart = onRestart;
    this.open = false;
    this.t = 0;

    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 512;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 0.8),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.panel.renderOrder = 40;
    this.panel.visible = false;
    scene.add(this.panel);

    this.dom = document.createElement('div');
    this.dom.id = 'gameover';
    this.dom.className = 'hidden';
    document.body.appendChild(this.dom);
    this.dom.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') this.restart(true);
    });
    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Enter' && this.t > LOCKOUT * 0.5) this.restart(true);
    });
  }

  show(score, bestCombo, bestChain, level) {
    this.open = true;
    this.t = 0;
    const g = this.canvas.getContext('2d');
    g.clearRect(0, 0, 1024, 512);
    g.fillStyle = 'rgba(15,0,35,0.85)';
    g.beginPath();
    g.roundRect(8, 8, 1008, 496, 40);
    g.fill();
    g.textAlign = 'center';
    g.shadowColor = '#ff2bd6';
    g.shadowBlur = 30;
    g.fillStyle = '#ff5f7a';
    g.font = 'italic 900 120px system-ui, sans-serif';
    g.fillText('GAME OVER', 512, 150);
    g.shadowBlur = 10;
    g.fillStyle = '#fff';
    g.font = 'bold 72px system-ui, sans-serif';
    g.fillText(`SCORE ${score}`, 512, 270);
    g.fillStyle = '#9ff';
    g.font = '40px system-ui, sans-serif';
    g.fillText(`best combo ${bestCombo}  ·  biggest chain ${bestChain}  ·  level ${level}`, 512, 345);
    g.fillStyle = '#ffe36b';
    g.font = 'bold 44px system-ui, sans-serif';
    g.fillText('pull a trigger to restart', 512, 440);
    this.tex.needsUpdate = true;

    // Place it in front of the player's view.
    const cam = this.player.camera;
    const p = new THREE.Vector3(), d = new THREE.Vector3();
    cam.getWorldPosition(p);
    cam.getWorldDirection(d);
    d.y = 0;
    d.normalize();
    this.panel.position.copy(p).addScaledVector(d, 2.2);
    this.panel.lookAt(p);

    this.dom.innerHTML = `<h1>GAME OVER</h1><div class="score">SCORE ${score}</div>
      <div>best combo ${bestCombo} · biggest chain ${bestChain} · level ${level}</div><button>Restart</button>`;
    this.dom.classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  restart(fromDom = false) {
    this.open = false;
    this.panel.visible = false;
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
    if (vr && this.t > LOCKOUT) {
      for (const h of Object.values(this.player.hands)) if (h.triggerPressed) { this.restart(); break; }
    }
    return true;
  }
}
