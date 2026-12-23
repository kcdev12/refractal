import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL, gradient } from './palette.js';
import { playSample, playFor } from '../core/audio.js';

// Hand clap power-up (not a gun). A clap pickup gives T.clap.charges charges for this level
// (shown as hand icons in the combo HUD). A clap = the two controllers coming together fast.
//   Above your head: a bright nova and a ring race out around you, and an explosion sphere blooms out
//   and shatters everything in range.
//   In front of you: a huge straight 3D beam (2 m wide) for 4.5 s with a deep whoomp-whoomp bass,
//   aimed by pointing your hands together; everything it touches shatters.
// Kills are chain kills (they count toward the chain reaction, not the combo).
// Desktop: C = clap in front (beam along the view), V = clap overhead.
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _head = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);
const RANGE = 120;

// The front clap's beam: a big, solid-looking 3D tube of light (an open cylinder along +y, scaled to
// the beam's radius and range). Brightest through its middle, like a glowing rod seen from any side;
// it waves a little, swells with each bass "whoomp" (PULSE Hz, in step with the sound), and rings of
// light run down it. Two layers: a soft outer glow and a white-hot core.
const PULSE = 1 / 0.36;
const tubeVert = /* glsl */ `
uniform float uTime; uniform float uLen; uniform float uCore;
varying float vY; varying vec3 vN; varying vec3 vV;
void main() {
  vec3 p = position;
  float along = p.y * uLen;
  float swell = 1.0 + 0.16 * pow(max(0.0, sin(uTime * ${(PULSE * Math.PI).toFixed(4)})), 6.0);
  float taper = mix(0.1, 1.0, smoothstep(0.0, 6.0, along)); // narrow at your hands (your head stays outside it)
  p.xz *= swell * taper;
  p.x += sin(along * 0.12 - uTime * 6.0) * 0.12 * (1.0 - uCore * 0.5);
  p.z += cos(along * 0.09 - uTime * 4.5) * 0.12 * (1.0 - uCore * 0.5);
  vY = p.y;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vN = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z));
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const tubeFrag = /* glsl */ `
uniform float uTime; uniform float uAlpha; uniform vec3 uColor; uniform float uLen; uniform float uCore;
varying float vY; varying vec3 vN; varying vec3 vV;
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float along = vY * uLen;
  float rings = pow(0.5 + 0.5 * sin(along * 0.45 - uTime * 30.0), 8.0);
  float pulse = pow(max(0.0, sin(uTime * ${(PULSE * Math.PI).toFixed(4)})), 4.0);
  float far = 1.0 - smoothstep(uLen * 0.6, uLen, along);
  vec3 c;
  float a;
  if (uCore > 0.5) { a = pow(facing, 1.2) * 0.8; c = mix(uColor, vec3(1.0), 0.55) * (1.0 + 0.5 * pulse); }
  else { a = pow(facing, 1.3) * 0.9; c = uColor * (0.7 + 0.7 * pulse + 0.8 * rings); }
  gl_FragColor = vec4(c * a * uAlpha * far, 1.0);
}`;

export class Clap {
  constructor(scene, particles, game) {
    Object.assign(this, { particles, game });
    this.charges = 0;
    this.prevDist = null;
    this.closing = 0; // smoothed closing speed of the hands (m/s)
    this.armed = true; // hands must part again before the next clap
    this.cool = 0;
    this.beamT = 0;
    this.chain = null;
    this.origin = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, -1);
    const tube = new THREE.CylinderGeometry(1, 1, 1, 28, 60, true).translate(0, 0.5, 0);
    const color = new THREE.Color();
    const layer = (core) => {
      const m = new THREE.Mesh(tube, new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: color }, uLen: { value: RANGE }, uCore: { value: core } },
        vertexShader: tubeVert, fragmentShader: tubeFrag,
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      }));
      m.visible = false;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      scene.add(m);
      return m;
    };
    this.mesh = layer(0); // outer glow
    this.coreMesh = layer(1); // white-hot core
    // Overhead clap: a bright nova bursting out around you and a ring racing out to the blast radius,
    // so you can see it went off.
    this.nova = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide }));
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.025, 6, 96).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.nova.visible = this.ring.visible = false;
    this.novaT = -1;
    this.novaPos = new THREE.Vector3();
    scene.add(this.nova, this.ring);
    this._keys = { front: false, up: false };
    document.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'KeyC') this._keys.front = true;
      if (e.code === 'KeyV') this._keys.up = true;
    });
  }

  give() { this.charges = T.clap.charges; }

  // Where the hands point together: the average of both controllers' forward directions.
  _aim(origin, dir) {
    const P = this.game.player;
    if (P.inXR && P.hands.left.entry && P.hands.right.entry) {
      origin.addVectors(P.hands.left.pos, P.hands.right.pos).multiplyScalar(0.5);
      dir.set(0, 0, 0);
      for (const h of [P.hands.left, P.hands.right]) {
        h.anchor.getWorldQuaternion(_q);
        dir.add(_a.set(0, 0, -1).applyQuaternion(_q));
      }
      if (dir.lengthSq() < 1e-4) P.camera.getWorldDirection(dir);
      dir.normalize();
    } else {
      P.camera.getWorldPosition(origin);
      P.camera.getWorldDirection(dir);
      origin.y -= 0.45;
    }
  }

  // Returns 'up', 'front' or null for this frame.
  _detect(dt) {
    const P = this.game.player;
    if (!P.inXR) {
      const k = this._keys;
      const out = k.up ? 'up' : k.front ? 'front' : null;
      k.up = k.front = false;
      return out;
    }
    const L = P.hands.left, R = P.hands.right;
    if (!L.entry || !R.entry) { this.prevDist = null; return null; }
    const d = L.pos.distanceTo(R.pos);
    if (this.prevDist !== null && dt > 0) {
      const v = (this.prevDist - d) / dt;
      this.closing = Math.max(v, this.closing * Math.exp(-dt * 8)); // peak-hold, decays over ~0.1 s
    }
    this.prevDist = d;
    if (d > T.clap.dist * 2.5) this.armed = true;
    if (!this.armed || this.cool > 0 || d > T.clap.dist || this.closing < T.clap.speed) return null;
    this.armed = false;
    P.camera.getWorldPosition(_head);
    const midY = (L.pos.y + R.pos.y) / 2;
    return midY > _head.y + T.clap.overhead ? 'up' : 'front';
  }

  update(dt, t) {
    const g = this.game, P = g.player;
    this.cool = Math.max(0, this.cool - dt);
    const kind = this._detect(dt);
    if (kind && this.charges > 0 && this.beamT <= 0 && g.director?.playing !== false && !g.over) {
      this.charges--;
      this.cool = 0.6;
      playSample('clap', { gain: 1 });
      for (const h of Object.values(P.hands)) P.haptic(1, 120, h);
      this.chain = g.beginShot(P.hands.right); // its kills make one chain reaction
      if (kind === 'up') this._blast();
      else this._startBeam();
    }
    if (this.beamT > 0) this._updateBeam(dt, t);
    this._updateNova(dt);
  }

  _updateNova(dt) {
    if (this.novaT < 0) return;
    this.novaT += dt;
    const k = this.novaT / 0.6, kr = this.novaT / T.clap.blastTime;
    const p = this.novaPos;
    this.nova.visible = k < 1;
    this.nova.position.copy(p);
    this.nova.scale.setScalar(0.4 + 3.2 * (1 - Math.pow(1 - Math.min(1, k), 2)));
    this.nova.material.opacity = 0.5 * Math.pow(Math.max(0, 1 - k), 1.5);
    this.ring.visible = kr < 1;
    this.ring.position.copy(p).setY(p.y - 0.4);
    this.ring.scale.setScalar(0.5 + T.clap.radius * (1 - Math.pow(1 - Math.min(1, kr), 2.2)));
    this.ring.material.opacity = Math.max(0, 1 - kr);
    if (k >= 1 && kr >= 1) this.novaT = -1;
  }

  // Overhead: an explosion sphere blooms out around you, shattering everything within range.
  _blast() {
    const g = this.game;
    g.player.camera.getWorldPosition(_head);
    g.killSphere(_head, T.clap.radius, T.clap.blastTime, this.chain);
    playSample('clapblast', { gain: 1 });
    const col = gradient(PAL.cur.bullet, 1, new THREE.Color());
    this.novaT = 0;
    this.novaPos.copy(_head);
    this.nova.material.color.copy(col).lerp(WHITE, 0.4);
    this.ring.material.color.copy(col).lerp(WHITE, 0.6);
    this.particles.emit(_head.x, _head.y + 0.6, _head.z, 0, 0, 0, WHITE, 3, 0.2);
    for (let i = 0; i < 60; i++) {
      _a.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize();
      this.particles.emit(_head.x + _a.x, _head.y + _a.y, _head.z + _a.z, _a.x * 16, _a.y * 16, _a.z * 16, i % 3 ? col : WHITE, 0.3, 0.7, 0);
    }
  }

  _startBeam() {
    this.beamT = T.clap.beamTime;
    this.t0 = null; // the beam's own clock starts on its first frame (pulses in step with the sound)
    this.snd = playFor('clapbeam', T.clap.beamTime, { gain: 1.3, fade: 0.4 });
  }

  _updateBeam(dt, t) {
    const g = this.game;
    this.beamT -= dt;
    const m = this.mesh, mc = this.coreMesh;
    if (this.beamT <= 0) { m.visible = mc.visible = false; return; }
    this._aim(this.origin, this.dir);
    const o = this.origin.addScaledVector(this.dir, 0.35), dir = this.dir;
    // Everything it touches shatters.
    g.killAlongRay(o, dir, T.clap.width / 2 + 0.15, this.chain);
    // The tube: radius = half the beam's width, out to RANGE; it grows in and fades out.
    const life = 1 - this.beamT / T.clap.beamTime;
    const env = Math.min(1, life * 8) * Math.min(1, this.beamT * 2.5);
    const R = (T.clap.width / 2) * (0.35 + 0.65 * Math.min(1, life * 6));
    _b.set(0, 1, 0);
    if (Math.abs(dir.y) > 0.95) _b.set(1, 0, 0);
    _a.crossVectors(dir, _b).normalize();
    _b.crossVectors(_a, dir).normalize();
    if (this.t0 == null) this.t0 = t;
    const time = t - this.t0;
    for (const [mesh, r] of [[m, R], [mc, R * 0.28]]) {
      mesh.matrix.makeBasis(_c.copy(_a).multiplyScalar(r), _v.copy(dir).multiplyScalar(RANGE), _w.copy(_b).multiplyScalar(r));
      mesh.matrix.setPosition(o);
      mesh.matrixWorldNeedsUpdate = true;
      const u = mesh.material.uniforms;
      u.uTime.value = time;
      u.uAlpha.value = env;
      mesh.visible = true;
    }
    const u = m.material.uniforms;
    gradient(PAL.cur.bullet, 0.5 + 0.5 * Math.sin(t * 2), u.uColor.value);
    // a blazing flare where it leaves your hands
    this.particles.emit(o.x, o.y, o.z, 0, 0, 0, u.uColor.value, T.clap.width * 0.9, 0.08);
    for (const h of Object.values(g.player.hands)) if (Math.random() < 0.5) g.player.haptic(0.7, 20, h);
    const c = u.uColor.value;
    for (let i = 0; i < 8; i++) {
      const d = 0.5 + Math.random() * 40, j = T.clap.width * (1 + d / 25);
      this.particles.emit(o.x + dir.x * d + (Math.random() - 0.5) * j, o.y + dir.y * d + (Math.random() - 0.5) * j, o.z + dir.z * d + (Math.random() - 0.5) * j,
        dir.x * 35, dir.y * 35, dir.z * 35, i % 2 ? c : WHITE, 0.12 + d * 0.01, 0.3, 0);
    }
    if (this.chain) this.chain.last = g.now;
  }

  clear() {
    this.beamT = 0;
    this.mesh.visible = this.coreMesh.visible = false;
    this.nova.visible = this.ring.visible = false;
    this.novaT = -1;
    this.snd?.stop?.();
  }
}
