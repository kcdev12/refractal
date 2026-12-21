import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Each gun carries a small "STREAK n" panel (its own consecutive direct hits).
// The DOM line (desktop) shows the level, time left and fps; score + health live in status.js.
class GunPanel {
  constructor(anchor) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 128;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.05),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }),
    );
    this.panel.position.set(0, 0.06, 0.02);
    this.panel.rotation.x = -0.6;
    anchor.add(this.panel);
    this.last = -1;
  }

  update(streak) {
    this.panel.scale.setScalar(1 + streak.pulse * 0.25);
    if (streak.value === this.last) return;
    this.last = streak.value;
    const g = this.ctx;
    g.clearRect(0, 0, 256, 128);
    g.fillStyle = 'rgba(10,0,30,0.55)';
    g.fillRect(0, 0, 256, 128);
    g.textAlign = 'center';
    g.fillStyle = '#bbb';
    g.font = 'bold 26px system-ui, sans-serif';
    g.fillText('STREAK', 128, 34);
    g.shadowColor = '#fff';
    g.shadowBlur = 10;
    g.fillStyle = streak.value >= 10 ? '#ffe36b' : '#fff';
    g.font = 'bold 72px system-ui, sans-serif';
    g.fillText(`${streak.value}`, 128, 108);
    g.shadowBlur = 0;
    this.tex.needsUpdate = true;
  }
}

export class Hud {
  constructor(hands) {
    this.hands = hands;
    this.panels = hands.map((h) => new GunPanel(h.anchor));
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
    this.hands.forEach((h, i) => this.panels[i].update(game.streakOf(h)));
    const d = game.director;
    const left = d ? Math.max(0, Math.ceil(T.level.duration - d.t)) : 0;
    const where = d ? (d.state === 'warp' ? 'warp' : `level ${d.index + 1} ${d.def.name.toLowerCase()}  ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`) : '';
    const key = `${where}|${this.fps}`;
    if (key === this.last) return;
    this.last = key;
    this.dom.textContent = `${where}   ${this.fps} fps`;
  }
}
