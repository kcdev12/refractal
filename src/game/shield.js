import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL, gradient } from './palette.js';
import { playSample } from '../core/audio.js';

// Shield power-up: a glowing energy shield on both forearms (each hand keeps its gun, so shields and
// weapons work together). Block by raising the arm: a forearm shield stops enemy projectiles and
// crystals that touch it, with a hit sound and a flash. It lasts for the rest of the level.
// The shield is a hex-grid energy plate lying along the outside of the forearm (it rides on the
// controller: the forearm runs back from it); the block test is a capsule around that forearm
// segment, so the exact angle doesn't matter much.
const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const frag = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uFlash; uniform float uOn; uniform sampler2D uLabel;
varying vec2 vUv;
// distance to the nearest hex cell edge
float hexEdge(vec2 p) {
  p *= vec2(1.0, 1.1547);
  vec2 a = mod(p, vec2(1.0, 1.732)) - vec2(0.5, 0.866);
  vec2 b = mod(p - vec2(0.5, 0.866), vec2(1.0, 1.732)) - vec2(0.5, 0.866);
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 q = abs(g);
  return 0.5 - max(q.x * 0.866 + q.y * 0.5, q.y);
}
void main() {
  vec2 c = vUv - 0.5;
  float r = length(c * vec2(1.0, 1.4)) * 2.0;
  if (r > 1.0) discard;
  float e = hexEdge(vUv * vec2(7.0, 5.0));
  float grid = 1.0 - smoothstep(0.0, 0.06, e);
  float rim = smoothstep(0.82, 0.98, r);
  float sweep = pow(0.5 + 0.5 * sin(vUv.x * 9.0 - uTime * 3.0), 6.0);
  float a = (0.12 + grid * (0.45 + 0.35 * sweep) + rim * 0.9) * uOn + uFlash * (1.0 - r * 0.5);
  vec4 lab = texture2D(uLabel, gl_FrontFacing ? vUv : vec2(1.0 - vUv.x, vUv.y)); // readable from either side
  vec3 col = uColor * a + lab.rgb * lab.a * uOn;
  gl_FragColor = vec4(col, 1.0);
}`;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();
const _col = new THREE.Color();

export class Shield {
  constructor(scene, particles, player) {
    Object.assign(this, { particles, player });
    this.active = false;
    this.label = document.createElement('canvas'); // the wedge count, drawn on the shields (wedges.js)
    this.label.width = 128;
    this.label.height = 96;
    this.labelTex = new THREE.CanvasTexture(this.label);
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.plates = {};
    for (const hand of Object.values(player.hands)) {
      const side = hand.name === 'right' ? 1 : -1;
      const mat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uFlash: { value: 0 }, uOn: { value: 1 }, uLabel: { value: this.labelTex } },
        vertexShader: vert, fragmentShader: frag,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      // A plate 30 cm along the forearm, 19 cm tall, facing out from the back of the hand (+x on the
      // right controller, -x on the left), running back from the controller toward the elbow.
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.19).rotateY(side * Math.PI / 2), mat);
      m.position.set(side * 0.045, -0.015, 0.17);
      m.rotation.x = -0.25;
      m.renderOrder = 8;
      m.visible = false;
      hand.anchor.add(m);
      this.plates[hand.name] = { m, mat, flash: 0, hand };
    }
  }

  // The wedge count on both shields: "WEDGES 3" and how many stand ("2/4 up").
  setCount(charges, placed) {
    const g = this.label.getContext('2d');
    g.clearRect(0, 0, 128, 96);
    g.textAlign = 'center';
    g.fillStyle = '#ffe070';
    g.font = 'bold 18px sans-serif';
    g.fillText('WEDGES', 64, 30);
    g.font = 'bold 40px sans-serif';
    g.fillText(String(charges), 64, 70);
    g.font = 'bold 14px sans-serif';
    g.fillText(`${placed}/${T.wedge.max} up`, 64, 90);
    this.labelTex.needsUpdate = true;
  }

  give() {
    if (!this.active) playSample('shieldon', { gain: 0.8 });
    this.active = true;
    for (const p of Object.values(this.plates)) p.m.visible = true;
  }

  clear() {
    this.active = false;
    for (const p of Object.values(this.plates)) p.m.visible = false;
  }

  // The forearm segment of a hand (world): from the controller back along the forearm.
  _segment(hand, a, b) {
    hand.anchor.getWorldPosition(a);
    hand.anchor.getWorldQuaternion(_q);
    b.set(0, -0.08, 0.34).applyQuaternion(_q).add(a);
  }

  // A thing at pos (radius r) touching a forearm shield: returns that hand, or null (VR only).
  block(pos, r = 0) {
    if (!this.active || !this.player.inXR) return null;
    for (const p of Object.values(this.plates)) {
      if (!p.hand.entry) continue;
      this._segment(p.hand, _a, _b);
      _p.subVectors(_b, _a);
      const k = THREE.MathUtils.clamp(_p.dot(_b.subVectors(pos, _a)) / _p.lengthSq(), 0, 1);
      _b.copy(_a).addScaledVector(_p, k);
      if (_b.distanceTo(pos) < T.shield.radius + r) return p.hand;
    }
    return null;
  }

  // Blocked something at pos: a flash on that shield, a burst of sparks, a hit sound and a buzz.
  hit(hand, pos) {
    const p = this.plates[hand.name];
    p.flash = 1;
    playSample('shieldhit', { gain: 0.8, rate: 0.9 + Math.random() * 0.25 });
    this.player.haptic(0.9, 90, hand);
    const c = p.mat.uniforms.uColor.value;
    for (let i = 0; i < 14; i++) {
      _a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 3);
      this.particles.emit(pos.x, pos.y, pos.z, _a.x, _a.y, _a.z, i % 2 ? c : _col.setRGB(1, 1, 1), 0.05, 0.3, 3);
    }
    this.particles.emit(pos.x, pos.y, pos.z, 0, 0, 0, c, 0.6, 0.15);
  }

  update(dt, t) {
    if (!this.active) return;
    for (const p of Object.values(this.plates)) {
      p.flash = Math.max(0, p.flash - dt * 4);
      const u = p.mat.uniforms;
      u.uTime.value = t;
      u.uFlash.value = p.flash;
      gradient(PAL.cur.bullet, 0.15 + 0.2 * p.flash, u.uColor.value);
    }
  }
}
