import * as THREE from 'three';
import { T } from './tuning.js';
import { playSample } from '../core/audio.js';

// Sky wedges: walls you put up in the sky (they come with the shield power-up, `wedge.perShield` each).
// Hold the grip with the arm raised (above the shoulder): a translucent preview shows on the sky where
// you point; let go to place it. Both hands can place (desktop: hold G, it follows the view).
// A wedge is a curved slice of a dome around you (`wedge.radius` m, centred where you stood), `wedge.width`
// degrees wide, from the ground up to overhead: a glowing yellow grid. Crystals and enemies can't pass
// through it (enemy shots neither); your shots and pickups pass. At most `wedge.max` stand at once.
// One draw call each (plus the preview).
const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const frag = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uFlash; uniform float uAlpha; uniform float uPreview;
uniform vec2 uSize; // the wedge's size in metres (base arc width, height arc)
varying vec2 vUv;
float line(float x, float w) { float d = abs(fract(x) - 0.5); return smoothstep(0.5 - w, 0.5, d); }
void main() {
  // Metres across at this height (the slice narrows toward the top).
  float across = uSize.x * cos(vUv.y * 1.5708);
  vec2 m = vec2((vUv.x - 0.5) * across, vUv.y * uSize.y);
  float cells = max(line(m.x / 0.6, 0.06), line(m.y / 0.6, 0.06));
  float edge = max(1.0 - smoothstep(0.0, 0.1, (0.5 - abs(vUv.x - 0.5)) * across), 1.0 - smoothstep(0.0, 0.15, vUv.y * uSize.y));
  float scan = pow(0.5 + 0.5 * sin(m.y * 0.8 - uTime * 2.5), 10.0);
  float a = 0.035 + cells * 0.55 + edge * 0.9 + scan * 0.12;
  if (uPreview > 0.5) a = (0.05 + cells * 0.25 + edge * 0.6) * (0.65 + 0.35 * sin(uTime * 8.0));
  a = a * uAlpha + uFlash * (0.25 + cells);
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

const D2R = Math.PI / 180;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3();
const _head = new THREE.Vector3(), _q = new THREE.Quaternion();
const YELLOW = new THREE.Color(1.0, 0.82, 0.18), RED = new THREE.Color(1.0, 0.18, 0.1);

// A unit slice (radius 1) centred on -z, `width` degrees wide, from the horizon up to near overhead.
function sliceGeometry(width) {
  const W = 10, H = 24, w = width * D2R, pos = [], uv = [], idx = [];
  for (let j = 0; j <= H; j++) {
    const v = j / H, el = v * 89 * D2R;
    for (let i = 0; i <= W; i++) {
      const u = i / W, az = (u - 0.5) * w;
      pos.push(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
      uv.push(u, v);
    }
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * (W + 1) + i, b = a + 1, c = a + W + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export class Wedges {
  constructor(scene, particles, shards, player, game) {
    Object.assign(this, { scene, particles, shards, player, game });
    this.list = [];
    this.charges = 0;
    this.geos = new Map();
    this.preview = this._mesh(true);
    this.aiming = null; // the hand holding the grip, while a preview shows
    this.onCount = null; // () => void: the charge or placed count changed (shield label)
  }

  _geo(width) {
    if (!this.geos.has(width)) this.geos.set(width, sliceGeometry(width));
    return this.geos.get(width);
  }

  _mesh(preview) {
    const m = new THREE.Mesh(this._geo(T.wedge.width), new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: YELLOW.clone() }, uTime: { value: 0 }, uFlash: { value: 0 }, uAlpha: { value: 1 },
        uPreview: { value: preview ? 1 : 0 }, uSize: { value: new THREE.Vector2() },
      },
      vertexShader: vert, fragmentShader: frag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    m.visible = false;
    m.frustumCulled = false;
    m.renderOrder = 5;
    this.scene.add(m);
    return m;
  }

  // Lay a mesh on the dome: centre c, facing yaw (radians, 0 = -z), radius R, width degrees.
  _lay(m, c, yaw, R, width) {
    if (m.geometry !== this._geo(width)) m.geometry = this._geo(width);
    m.position.copy(c);
    m.rotation.set(0, yaw, 0);
    m.scale.setScalar(R);
    m.material.uniforms.uSize.value.set(R * width * D2R, R * Math.PI / 2);
  }

  give(n = T.wedge.perShield) { this.charges += n; this.onCount?.(); }

  clear() {
    for (const w of this.list) { this.scene.remove(w.mesh); w.mesh.material.dispose(); }
    this.list.length = 0;
    this.charges = 0;
    this.preview.visible = false;
    this.aiming = null;
    this.onCount?.();
  }

  // Where a hand points on the dome: the dome's centre (your feet) and the slice's yaw.
  _aim(hand, c) {
    const P = this.player;
    c.copy(P.rig.position);
    c.y = this.game.groundY(c.x, c.z);
    if (P.inXR) {
      hand.anchor.getWorldPosition(_o);
      hand.anchor.getWorldQuaternion(_q);
      _d.set(0, 0, -1).applyQuaternion(_q);
    } else {
      P.camera.getWorldPosition(_o);
      P.camera.getWorldDirection(_d);
    }
    // Ray against the dome: the hit point's bearing from the centre is the slice's direction.
    const R = T.wedge.radius;
    _a.subVectors(_o, c);
    const b = _a.dot(_d), k = _a.lengthSq() - R * R, t = -b + Math.sqrt(Math.max(0, b * b - k));
    _b.copy(_o).addScaledVector(_d, t).sub(c);
    if (_b.x * _b.x + _b.z * _b.z < 0.25) _b.copy(_d); // pointing straight up: use the hand's bearing
    return Math.atan2(-_b.x, -_b.z);
  }

  _raised(hand) {
    if (!this.player.inXR) return true;
    this.player.camera.getWorldPosition(_head);
    return hand.pos.y > _head.y - T.wedge.raise;
  }

  update(dt, t) {
    const P = this.player;
    // Grip: preview while held with the arm raised; let go to place.
    for (const hand of Object.values(P.hands)) {
      if (this.aiming && this.aiming !== hand) continue;
      if (hand.gripDown && this.charges > 0 && this._raised(hand) && this.game.active) {
        if (!this.aiming) P.haptic(0.3, 30, hand);
        this.aiming = hand;
        const c = this._c || (this._c = new THREE.Vector3());
        this._yaw = this._aim(hand, c);
        this._lay(this.preview, c, this._yaw, T.wedge.radius, T.wedge.width);
        const ok = this.list.length < T.wedge.max;
        this.preview.material.uniforms.uColor.value.copy(ok ? YELLOW : RED);
        this.preview.visible = true;
      } else if (this.aiming === hand) {
        this.preview.visible = false;
        this.aiming = null;
        if (hand.gripReleased || !hand.gripDown) this._place(hand);
      }
    }
    if (this.preview.visible) this.preview.material.uniforms.uTime.value = t;
    for (const w of this.list) {
      const u = w.mesh.material.uniforms;
      w.flash = Math.max(0, w.flash - dt * 3);
      w.grow = Math.min(1, w.grow + dt * 2.5);
      u.uTime.value = t;
      u.uFlash.value = w.flash;
      u.uAlpha.value = w.grow;
    }
  }

  _place(hand) {
    if (this.charges <= 0) return;
    if (this.list.length >= T.wedge.max) { this.player.haptic(0.2, 40, hand); return; }
    const mesh = this._mesh(false);
    const c = this._c.clone();
    const w = { mesh, c, yaw: this._yaw, R: T.wedge.radius, half: (T.wedge.width / 2) * D2R, width: T.wedge.width, flash: 1, grow: 0 };
    this._lay(mesh, c, w.yaw, w.R, w.width);
    mesh.visible = true;
    this.list.push(w);
    this.charges--;
    this.onCount?.();
    playSample('wedgeplace', { gain: 0.8 });
    this.player.haptic(0.8, 120, hand);
    // a shimmer running up the slice as it goes up
    for (let i = 0; i < 24; i++) {
      const el = (i / 24) * 1.5, az = w.yaw + (Math.random() - 0.5) * 2 * w.half;
      _a.set(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(w.R).add(c);
      this.particles.emit(_a.x, _a.y, _a.z, 0, 0.5, 0, YELLOW, 0.6, 0.5);
    }
  }

  // The wedge (if any) whose surface a thing at pos (radius r) is touching. Pushes pos back out to the
  // side it came from and returns { w, n }: n points from the wedge toward that side.
  collide(pos, r) {
    for (const w of this.list) {
      _a.subVectors(pos, w.c);
      const d = _a.length();
      const gap = d - w.R;
      if (Math.abs(gap) > r + 0.2 || d < 0.01) continue;
      const flat = Math.hypot(_a.x, _a.z);
      if (_a.y < -0.6 || flat < 0.05) continue;
      let az = Math.atan2(-_a.x, -_a.z) - w.yaw;
      az = Math.atan2(Math.sin(az), Math.cos(az));
      if (Math.abs(az) > w.half + r / flat) continue;
      const side = gap >= 0 ? 1 : -1;
      _a.divideScalar(d);
      pos.copy(w.c).addScaledVector(_a, w.R + side * (r + 0.2));
      return { w, n: _b.copy(_a).multiplyScalar(side) };
    }
    return null;
  }

  // The first wedge a straight path from a to b goes through (a crossing point inside its slice).
  blocking(a, b, out) {
    for (const w of this.list) {
      const d0 = _a.subVectors(a, w.c).length() - w.R, d1 = _b.subVectors(b, w.c).length() - w.R;
      if (d0 * d1 > 0) continue;
      const k = d0 / (d0 - d1 || 1);
      _o.lerpVectors(a, b, k).sub(w.c);
      let az = Math.atan2(-_o.x, -_o.z) - w.yaw;
      az = Math.atan2(Math.sin(az), Math.cos(az));
      if (Math.abs(az) > w.half + 0.05 || _o.y < -0.6) continue;
      out?.copy(_o).add(w.c);
      return w;
    }
    return null;
  }

  // A wedge was hit at pos (a crystal or an enemy ran into it).
  hit(w, pos, n = 1) {
    w.flash = Math.min(1, w.flash + 0.6);
    playSample('shieldhit', { gain: 0.35, rate: 0.6 + Math.random() * 0.15 });
    for (let i = 0; i < 6; i++) {
      this.particles.emit(pos.x, pos.y, pos.z, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, YELLOW, 0.1, 0.4, 2);
    }
    return n;
  }
}
