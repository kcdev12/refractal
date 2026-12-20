import * as THREE from 'three';

// Combo readout: a small canvas panel on top of the gun (visible in VR),
// mirrored to a DOM line on desktop. Redrawn only when the text changes.
export class Hud {
  constructor(gunAnchor) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 128;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.05),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }),
    );
    this.panel.position.set(0, 0.06, 0.02);
    this.panel.rotation.x = -0.6;
    gunAnchor.add(this.panel);
    this.dom = document.getElementById('hud');
    this.last = '';
    this.frames = 0;
    this.fpsT = 0;
    this.fps = 0;
  }

  update(dt, game) {
    this.frames++;
    this.fpsT += dt;
    if (this.fpsT >= 0.5) {
      this.fps = Math.round(this.frames / this.fpsT);
      this.frames = 0;
      this.fpsT = 0;
    }
    const combo = game.combo.level;
    const key = `${combo}|${game.crystals.count}|${game.wave}|${this.fps}`;
    if (key === this.last) {
      this.panel.scale.setScalar(1 + game.combo.pulse * 0.25);
      return;
    }
    this.last = key;
    const g = this.ctx;
    g.clearRect(0, 0, 256, 128);
    g.fillStyle = 'rgba(10,0,30,0.55)';
    g.fillRect(0, 0, 256, 128);
    g.textAlign = 'center';
    g.shadowColor = '#f0f';
    g.shadowBlur = 12;
    g.fillStyle = combo >= 10 ? '#ffe36b' : '#9ff';
    g.font = 'bold 64px system-ui, sans-serif';
    g.fillText(combo ? `x${combo}` : '-', 128, 70);
    g.shadowBlur = 0;
    g.fillStyle = '#ccc';
    g.font = '22px system-ui, sans-serif';
    g.fillText(`wave ${game.wave} · ${game.crystals.count} left · ${this.fps} fps`, 128, 112);
    this.tex.needsUpdate = true;
    this.dom.textContent = `combo x${combo}   best x${Math.floor(game.combo.best)}   wave ${game.wave}   crystals ${game.crystals.count}   ${this.fps} fps`;
  }
}
