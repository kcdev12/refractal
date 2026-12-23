import * as THREE from 'three';

// Score tally after a stage: the level's stats appear one line at a time and the score counts up
// (with the clear bonus) to the new total. After the clear it stands in the world in front of you
// (look around freely); during the warp it rides with your head, over the flash. Desktop: #tally.
const LINE_EVERY = 0.45; // s between lines appearing
export class Tally {
  constructor(camera, renderer, scene) {
    this.renderer = renderer;
    this.camera = camera;
    this.scene = scene;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 640;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.6),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    this.panel.position.set(0, -0.05, -1.5);
    this.panel.renderOrder = 1001;
    this.panel.visible = false;
    camera.add(this.panel);
    this.dom = document.createElement('div');
    this.dom.id = 'tally';
    this.dom.className = 'hidden';
    document.body.appendChild(this.dom);
    this.open = false;
    this.key = '';
  }

  // info: { title, sub, lines: [[label, value]], from, to, accent }
  show(info, { world = false } = {}) {
    this.info = info;
    this.t = 0;
    this.open = true;
    this.key = '';
    this.place(world);
  }

  // world: stand 2.6 m ahead of where you look (turned to face you); else ride with the head.
  place(world) {
    if (world) {
      const p = new THREE.Vector3(), d = new THREE.Vector3();
      this.camera.getWorldPosition(p);
      this.camera.getWorldDirection(d).setY(0);
      if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
      d.normalize();
      this.scene.add(this.panel);
      this.panel.scale.setScalar(1.75);
      this.panel.position.copy(p).addScaledVector(d, 2.6).setY(p.y - 0.15);
      this.panel.lookAt(p.x, p.y - 0.15, p.z);
    } else {
      this.camera.add(this.panel);
      this.panel.scale.setScalar(1);
      this.panel.position.set(0, -0.05, -1.5);
      this.panel.rotation.set(0, 0, 0);
    }
    this.key = '';
  }

  // Skip the line-by-line reveal and the count-up (shown again during the warp).
  finish() { this.t = 1e3; this.key = ''; }

  hide() {
    this.open = false;
    this.panel.visible = false;
    this.dom.classList.add('hidden');
  }

  update(dt) {
    if (!this.open) return;
    this.t += dt;
    const { title, sub, lines, from, to, accent } = this.info;
    const shown = Math.min(lines.length, Math.floor(this.t / LINE_EVERY));
    const countT = Math.max(0, this.t - lines.length * LINE_EVERY) / 1.6; // then the score rolls up
    const k = Math.min(1, countT);
    const score = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    const key = `${shown}|${score}`;
    if (key === this.key) return;
    this.key = key;
    const vr = this.renderer.xr.isPresenting;
    this.panel.visible = vr;
    this.dom.classList.toggle('hidden', vr);
    // Canvas (VR)
    const g = this.g;
    g.clearRect(0, 0, 1024, 640);
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.beginPath(); g.roundRect(6, 6, 1012, 628, 36); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 3; g.stroke();
    g.textAlign = 'center';
    g.fillStyle = accent;
    g.font = 'italic 900 76px system-ui, sans-serif';
    g.fillText(title, 512, 96, 980);
    if (sub) { g.fillStyle = '#ccd'; g.font = '34px system-ui, sans-serif'; g.fillText(sub, 512, 146, 960); }
    const top = sub ? 205 : 180, step = Math.min(58, 340 / Math.max(1, lines.length - 1));
    g.font = '38px system-ui, sans-serif';
    for (let i = 0; i < shown; i++) {
      g.fillStyle = '#ccd';
      g.textAlign = 'right'; g.fillText(lines[i][0], 520, top + i * step);
      g.fillStyle = '#fff';
      g.textAlign = 'left'; g.fillText(`  ${lines[i][1]}`, 520, top + i * step);
    }
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    g.font = 'bold 80px system-ui, sans-serif';
    if (shown === lines.length) g.fillText(`SCORE ${score}`, 512, 590);
    this.tex.needsUpdate = true;
    // DOM (desktop)
    this.dom.innerHTML = `<h2 style="color:${accent}">${title}</h2>` + (sub ? `<div>${sub}</div>` : '') +
      lines.slice(0, shown).map(([a, b]) => `<div>${a} <b>${b}</b></div>`).join('') +
      (shown === lines.length ? `<div class="total">SCORE ${score}</div>` : '');
  }
}
