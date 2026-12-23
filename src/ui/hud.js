import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Each gun carries a small ammo panel: the weapon's name and its shots left ("∞" on the base gun).
// The combos live in the head-up combo HUD (combohud.js).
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
    this.panel.renderOrder = 10; // after the shockwave shells (see gun.js)
    anchor.add(this.panel);
    this.last = '';
  }

  update(gun) {
    const name = gun.weapon.toUpperCase();
    const low = gun.level > 0 && gun.ammo <= 5;
    const key = `${name}|${gun.ammo}`;
    if (key === this.last) return;
    this.last = key;
    const g = this.ctx;
    g.clearRect(0, 0, 256, 128);
    g.fillStyle = low ? 'rgba(60,0,10,0.7)' : 'rgba(10,0,30,0.55)';
    g.fillRect(0, 0, 256, 128);
    g.textAlign = 'center';
    g.fillStyle = '#bbb';
    g.font = 'bold 26px system-ui, sans-serif';
    g.fillText(gun.level > 0 ? `${name}  AMMO` : 'AMMO', 128, 34);
    g.shadowColor = '#fff';
    g.shadowBlur = 10;
    g.fillStyle = low ? '#ff6a6a' : gun.level > 0 ? '#ffe36b' : '#fff';
    g.font = 'bold 72px system-ui, sans-serif';
    g.fillText(gun.level > 0 ? `${gun.ammo}` : '∞', 128, 108);
    g.shadowBlur = 0;
    this.tex.needsUpdate = true;
  }
}

export class Hud {
  constructor(hands, guns) {
    this.hands = hands;
    this.guns = guns;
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
    this.guns.forEach((g, i) => this.panels[i].update(g));
    const d = game.director;
    const left = d ? Math.max(0, Math.ceil(T.level.duration - d.t)) : 0;
    const bar = game.bossBar?.();
    const clock = d?.state === 'boss' && bar ? `${bar.label} ${bar.hp}/${bar.max}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const where = d ? (d.state === 'warp' ? 'warp' : `level ${d.index + 1} ${d.def.name.toLowerCase()}  ${d.state === 'ready' ? 'shoot START' : d.state === 'stage' ? 'shoot WARP' : clock}`) : '';
    const key = `${where}|${this.fps}`;
    if (key === this.last) return;
    this.last = key;
    this.dom.textContent = `${where}   ${this.fps} fps`;
  }
}
