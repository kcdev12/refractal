import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL, gradient } from './palette.js';
import { beamVert, beamFrag } from './gun.js';
import { playSample, playFor } from '../core/audio.js';

// Hand clap power-up (not a gun). A clap pickup gives T.clap.charges charges for this level
// (shown as hand icons in the combo HUD). A clap = the two controllers coming together fast.
//   Above your head: an explosion sphere blooms out around you and shatters everything in range.
//   In front of you: a huge beam (~3 ft wide) for 3 s, aimed by pointing your hands together;
//   everything it touches shatters.
// Kills are chain kills (they count toward the chain reaction, not the combo).
// Desktop: C = clap in front (beam along the view), V = clap overhead.
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _head = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);
const RANGE = 120;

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
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, 1, 12).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color() }, uLen: { value: RANGE } },
        vertexShader: beamVert, fragmentShader: beamFrag,
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      }),
    );
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    scene.add(this.mesh);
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
      origin.y -= 0.25;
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
  }

  // Overhead: an explosion sphere blooms out around you, shattering everything within range.
  _blast() {
    const g = this.game;
    g.player.camera.getWorldPosition(_head);
    g.killSphere(_head, T.clap.radius, T.clap.blastTime, this.chain);
    playSample('clapblast', { gain: 1 });
    const col = gradient(PAL.cur.bullet, 1, new THREE.Color());
    this.particles.emit(_head.x, _head.y + 0.6, _head.z, 0, 0, 0, WHITE, 3, 0.2);
    for (let i = 0; i < 60; i++) {
      _a.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize();
      this.particles.emit(_head.x + _a.x, _head.y + _a.y, _head.z + _a.z, _a.x * 16, _a.y * 16, _a.z * 16, i % 3 ? col : WHITE, 0.3, 0.7, 0);
    }
  }

  _startBeam() {
    this.beamT = T.clap.beamTime;
    this.snd = playFor('clapbeam', T.clap.beamTime, { gain: 1, fade: 0.4 });
  }

  _updateBeam(dt, t) {
    const g = this.game;
    this.beamT -= dt;
    const m = this.mesh;
    if (this.beamT <= 0) { m.visible = false; return; }
    this._aim(this.origin, this.dir);
    const o = this.origin, dir = this.dir;
    // Everything it touches shatters.
    g.killAlongRay(o, dir, T.clap.width / 2 + 0.15, this.chain);
    // The ribbon: camera-facing along the beam, ~3 ft wide.
    const life = 1 - this.beamT / T.clap.beamTime;
    const env = Math.min(1, life * 10) * Math.min(1, this.beamT * 3);
    g.player.camera.getWorldPosition(_a).sub(o);
    _b.crossVectors(dir, _a).normalize();
    _a.crossVectors(_b, dir);
    m.matrix.makeBasis(_b.multiplyScalar(T.clap.width * env * (0.9 + 0.1 * Math.sin(t * 50))), _c.copy(dir).multiplyScalar(RANGE), _a);
    m.matrix.setPosition(o);
    m.matrixWorldNeedsUpdate = true;
    const u = m.material.uniforms;
    u.uTime.value = t;
    u.uAlpha.value = env;
    gradient(PAL.cur.bullet, 0.5 + 0.5 * Math.sin(t * 2), u.uColor.value);
    m.visible = true;
    for (const h of Object.values(g.player.hands)) if (Math.random() < 0.5) g.player.haptic(0.7, 20, h);
    const c = u.uColor.value;
    for (let i = 0; i < 8; i++) {
      const d = 0.5 + Math.random() * 40, j = T.clap.width * (1 + d / 25);
      this.particles.emit(o.x + dir.x * d + (Math.random() - 0.5) * j, o.y + dir.y * d + (Math.random() - 0.5) * j, o.z + dir.z * d + (Math.random() - 0.5) * j,
        dir.x * 35, dir.y * 35, dir.z * 35, i % 2 ? c : WHITE, 0.12 + d * 0.01, 0.3, 0);
    }
    if (this.chain) this.chain.last = g.now;
  }

  clear() { this.beamT = 0; this.mesh.visible = false; this.snd?.stop?.(); }
}
