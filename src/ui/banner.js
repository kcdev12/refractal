import * as THREE from 'three';
import { PAL, gradient } from '../game/palette.js';

// A huge, rewarding banner ("STAGE CLEARED", "VICTORY ACHIEVED", "GAME OVER"): it bursts in front of
// you with an overshoot, glows and shimmers with the level palette's bullet gradient, throws a ring
// of sparkles, hangs, then rises and fades. World-space (it stays where it appeared, so you can
// look around), drawn over everything. Desktop sees the same mesh.
const W = 2048, H = 400;

function draw(g, text, sub, cols) {
  g.clearRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const size = Math.min(230, (W * 0.92) / (text.length * 0.62));
  g.font = `italic 900 ${size}px system-ui, sans-serif`;
  const grd = g.createLinearGradient(0, H * 0.15, 0, H * 0.7);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.45, cols[0]);
  grd.addColorStop(1, cols[1]);
  g.shadowColor = cols[1];
  g.shadowBlur = 60;
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.strokeText(text, W / 2, H * 0.42, W * 0.95);
  g.fillStyle = grd;
  g.fillText(text, W / 2, H * 0.42, W * 0.95);
  g.shadowBlur = 25;
  g.fillText(text, W / 2, H * 0.42, W * 0.95);
  if (sub) {
    g.shadowBlur = 18;
    g.font = 'bold 70px system-ui, sans-serif';
    g.fillStyle = '#ffffff';
    g.fillText(sub, W / 2, H * 0.86, W * 0.9);
  }
}

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const frag = /* glsl */ `
uniform sampler2D uMap; uniform float uAlpha; uniform float uTime;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uMap, vUv);
  // a bright sheen sweeping across the letters
  float sweep = smoothstep(0.12, 0.0, abs(vUv.x - fract(uTime * 0.45) * 1.6 + 0.3 - vUv.y * 0.25));
  c.rgb += sweep * c.a * 0.8;
  gl_FragColor = vec4(c.rgb, c.a * uAlpha);
}`;

const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Color();

export class Banner {
  constructor(scene, camera, particles) {
    Object.assign(this, { camera, particles });
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6 * (H / W)), new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.tex }, uAlpha: { value: 0 }, uTime: { value: 0 } },
      vertexShader: vert, fragmentShader: frag, transparent: true, depthTest: false, depthWrite: false,
    }));
    this.mesh.renderOrder = 1002;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.t = 0;
    this.hold = 0;
  }

  get active() { return this.mesh.visible; }

  // Show text (and an optional smaller line) for `hold` s, `dist` m ahead of where you look.
  // follow: the banner rides along with your head (e.g. while you're launched into the air).
  show(text, { sub = '', hold = 3.2, dist = 3.2, follow = false } = {}) {
    const b = PAL.cur.bullet;
    const hex = (c) => `#${c.getHexString()}`;
    draw(this.g, text, sub, [hex(gradient(b, 0.3, _c)), hex(gradient(b, 1, _c))]);
    this.tex.needsUpdate = true;
    this.camera.getWorldPosition(_p);
    this.camera.getWorldDirection(_d).setY(0);
    if (_d.lengthSq() < 1e-4) _d.set(0, 0, -1);
    _d.normalize();
    this.base = _p.clone().addScaledVector(_d, dist);
    this.base.y = _p.y + 0.45;
    this.mesh.position.copy(this.base);
    this.mesh.lookAt(_p.x, this.base.y, _p.z);
    this.mesh.visible = true;
    this.follow = follow ? this.base.clone().sub(this.camera.getWorldPosition(_p)) : null;
    this.t = 0;
    this.hold = hold;
    // A ring of sparkles bursting out around the banner.
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2, s = 2.5 + Math.random() * 3;
      gradient(b, Math.random(), _c);
      _p.set(Math.cos(a) * s * 0.9, Math.sin(a) * s * 0.5, 0).applyQuaternion(this.mesh.quaternion);
      this.particles.emit(this.base.x, this.base.y, this.base.z, _p.x, _p.y, _p.z, _c, 0.12 + Math.random() * 0.1, 1.2, 0.5);
    }
    this.particles.emit(this.base.x, this.base.y, this.base.z, 0, 0, 0, gradient(b, 1, _c), 4, 0.35);
  }

  hide() { this.mesh.visible = false; }

  update(dt) {
    if (!this.mesh.visible) return;
    this.t += dt;
    const t = this.t, u = this.mesh.material.uniforms;
    u.uTime.value = t;
    // burst in with an overshoot, breathe, then rise and fade
    const k = Math.min(1, t / 0.45);
    const pop = k < 1 ? 0.25 + 0.75 * (1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2)) : 1 + 0.025 * Math.sin(t * 3);
    const out = Math.max(0, (t - this.hold) / 0.9);
    this.mesh.scale.setScalar(pop * (1 + out * 0.15));
    if (this.follow) this.base.copy(this.camera.getWorldPosition(_p)).add(this.follow);
    this.mesh.position.copy(this.base).setY(this.base.y + out * out * 0.8);
    u.uAlpha.value = Math.min(1, t / 0.2) * (1 - Math.min(1, out));
    if (out >= 1) this.mesh.visible = false;
  }
}
