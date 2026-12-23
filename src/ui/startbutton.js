import * as THREE from 'three';
import { PAL, gradient } from '../game/palette.js';

// The start button: a glowing pad on the floor in front of you when you arrive in a level
// (nothing spawns until you shoot it, so you can look around first). A soft light column
// rises from it so it's easy to find; it pulses, and bursts when shot.
function labelTexture(label) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  grd.addColorStop(0, 'rgba(255,255,255,0.95)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.8, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.86, 'rgba(255,255,255,0.15)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `italic 900 ${label.length > 5 ? 100 : 118}px system-ui, sans-serif`;
  g.fillStyle = 'rgba(10,0,30,0.9)';
  g.fillText(label, 256, 262, 380);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const colVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const colFrag = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uAlpha;
varying vec2 vUv;
void main() {
  float a = (1.0 - vUv.y) * (0.55 + 0.45 * sin(vUv.y * 18.0 - uTime * 5.0)) * uAlpha;
  gl_FragColor = vec4(uColor * a * 0.5, 1.0);
}`;

const _p = new THREE.Vector3();
const _c = new THREE.Color();
const R = 0.45;
const COL = 0.75; // the light column's radius (wider than the pad)

export class StartButton {
  constructor(scene, particles, label = 'START') {
    this.particles = particles;
    this.group = new THREE.Group();
    this.pad = new THREE.Mesh(new THREE.CircleGeometry(R, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: labelTexture(label), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(R * 1.1, R * 1.22, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.column = new THREE.Mesh(new THREE.CylinderGeometry(COL * 0.95, COL, 5.5, 24, 1, true).translate(0, 2.75, 0),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uAlpha: { value: 1 } },
        vertexShader: colVert, fragmentShader: colFrag,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
    this.pad.position.y = 0.03;
    this.ring.position.y = 0.035;
    this.group.add(this.pad, this.ring, this.column);
    this.group.visible = false;
    scene.add(this.group);
  }

  get visible() { return this.group.visible; }

  // Put it on the floor `dist` m in front of the player (along where the head faces), at ground height y.
  show(player, groundY, dist = 2.2) {
    player.camera.getWorldPosition(_p);
    const d = player.camera.getWorldDirection(new THREE.Vector3()).setY(0);
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    d.normalize();
    const x = _p.x + d.x * dist, z = _p.z + d.z * dist;
    this.group.position.set(x, groundY(x, z), z);
    this.group.visible = true;
  }

  hide() { this.group.visible = false; }

  // Ray test: the pad (a little generous) or the light column just above it.
  raycast(o, d) {
    if (!this.visible) return null;
    const c = this.group.position;
    // Hit the floor plane at the pad.
    if (d.y < -1e-3) {
      const t = (c.y + 0.03 - o.y) / d.y;
      if (t > 0) {
        _p.copy(o).addScaledVector(d, t);
        if (Math.hypot(_p.x - c.x, _p.z - c.z) < R * 1.4) return t;
      }
    }
    // Or the lower part of the light column (a vertical capsule over the pad).
    for (const h of [0.5, 1.4, 2.3]) {
      _p.set(c.x, c.y + h, c.z).sub(o);
      const t = _p.dot(d);
      if (t > 0 && _p.lengthSq() - t * t < COL * COL) return t;
    }
    return null;
  }

  // Shot: a burst of light.
  burst() {
    const c = this.group.position;
    gradient(PAL.cur.bullet, 1, _c);
    for (let i = 0; i < 50; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 4;
      this.particles.emit(c.x, c.y + 0.1, c.z, Math.cos(a) * s, 1 + Math.random() * 5, Math.sin(a) * s, i % 2 ? _c : new THREE.Color(1, 1, 1), 0.18, 0.8, 2);
    }
    this.particles.emit(c.x, c.y + 0.3, c.z, 0, 0, 0, _c, 3, 0.3);
    this.hide();
  }

  update(dt, t) {
    if (!this.visible) return;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    gradient(PAL.cur.bullet, 0.5 + 0.5 * pulse, this.ring.material.color);
    this.pad.material.color.copy(this.ring.material.color).lerp(new THREE.Color(1, 1, 1), 0.5);
    this.ring.scale.setScalar(1 + 0.08 * pulse);
    const u = this.column.material.uniforms;
    u.uTime.value = t;
    u.uColor.value.copy(this.ring.material.color);
    if (Math.random() < dt * 10) {
      const c = this.group.position, a = Math.random() * Math.PI * 2;
      this.particles.emit(c.x + Math.cos(a) * R, c.y + 0.05, c.z + Math.sin(a) * R, 0, 0.8 + Math.random(), 0, this.ring.material.color, 0.08, 1.2, 0);
    }
  }
}
