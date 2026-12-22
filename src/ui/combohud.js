import * as THREE from 'three';

// Combo HUD: both guns' combos side by side (left gun on the left), pinned near the top of
// your view. It follows the head loosely: the panel's direction trails the head's (smoothed),
// so quick glances don't drag it around, but it always stays at the same distance from your
// eyes (flying or walking never leaves it behind). Other HUD bits can draw into it via extras.
const W = 1024, H = 256;
const DIST = 1.5, UP = 0.36; // metres out; radians above the view centre
const FOLLOW = 3.5; // 1/s: how fast it catches up with where you look

const _cam = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class ComboHud {
  constructor(scene, camera) {
    this.camera = camera;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.18),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.mesh.renderOrder = 30;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.dir = null; // smoothed direction from the head
    this.key = '';
    this.pulse = [0, 0];
    this.extras = []; // (ctx, W, H) => void, drawn after the combos; and key() strings for redraws
  }

  // Where the panel wants to be: the view direction, tilted up by UP, yaw-only roll.
  _target(out) {
    this.camera.getWorldQuaternion(_q);
    _e.setFromQuaternion(_q);
    _e.x = Math.max(-1.2, Math.min(1.2, _e.x)) + UP;
    _e.z = 0;
    return out.set(0, 0, -1).applyEuler(_e);
  }

  update(dt, combos, extraKey = '') {
    this.camera.getWorldPosition(_cam);
    this._target(_dir);
    if (!this.dir) this.dir = _dir.clone();
    else this.dir.lerp(_dir, 1 - Math.exp(-dt * FOLLOW)).normalize();
    this.mesh.position.copy(_cam).addScaledVector(this.dir, DIST);
    this.mesh.lookAt(_cam);
    const [l, r] = combos;
    this.pulse[0] = l.pulse; this.pulse[1] = r.pulse;
    const key = `${l.value}|${r.value}|${extraKey}`;
    if (key !== this.key) { this.key = key; this._draw(l.value, r.value); }
  }

  _draw(lv, rv) {
    const g = this.ctx;
    g.clearRect(0, 0, W, H);
    const cell = (x, label, v) => {
      g.fillStyle = 'rgba(10,0,30,0.5)';
      g.beginPath(); g.roundRect(x, 8, 300, 150, 22); g.fill();
      g.textAlign = 'center';
      g.fillStyle = '#bbb';
      g.font = 'bold 30px system-ui, sans-serif';
      g.fillText(label, x + 150, 46);
      g.shadowColor = '#fff';
      g.shadowBlur = 12;
      g.fillStyle = v >= 20 ? '#ffe36b' : v >= 10 ? '#ffd0f4' : '#fff';
      g.font = 'bold 92px system-ui, sans-serif';
      g.fillText(`${v}`, x + 150, 138);
      g.shadowBlur = 0;
    };
    cell(40, 'L  COMBO', lv);
    cell(W - 340, 'COMBO  R', rv);
    for (const f of this.extras) f(g, W, H);
    this.tex.needsUpdate = true;
  }
}
