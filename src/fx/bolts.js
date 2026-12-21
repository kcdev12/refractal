import * as THREE from 'three';
import { randDir } from '../game/crystaltypes/common.js';

// Jagged lightning: each bolt is a zigzag polyline drawn as instanced boxes
// (a bright core plus a wide faint glow). Segments reveal tip-ward in ~60 ms so
// the bolt visibly leaps, then flicker and fade.
const MAX = 900;
const Z = new THREE.Vector3(0, 0, 1);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _r = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Bolts {
  constructor(scene) {
    this.seg = new Float32Array(MAX * 6);
    this.width = new Float32Array(MAX);
    this.life = new Float32Array(MAX);
    this.maxLife = new Float32Array(MAX);
    this.delay = new Float32Array(MAX);
    this.glow = new Uint8Array(MAX);
    this.next = 0;
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }), MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, ZERO);
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  // Returns the zigzag points (array of Vector3) so callers can test hits / branch.
  add(from, to, width, life) {
    const len = from.distanceTo(to);
    const K = Math.max(8, Math.min(28, Math.round(len / 0.8)));
    const pts = [from.clone()];
    for (let k = 1; k < K; k++) {
      const p = new THREE.Vector3().lerpVectors(from, to, k / K);
      p.addScaledVector(randDir(_r), (len / K) * 0.9);
      pts.push(p);
    }
    pts.push(to.clone());
    for (let k = 1; k < pts.length; k++) {
      const delay = (k / pts.length) * 0.06;
      this._push(pts[k - 1], pts[k], width, life, delay, 0);
      this._push(pts[k - 1], pts[k], width * 2.5, life * 0.8, delay, 1);
    }
    return pts;
  }

  _push(a, b, w, life, delay, glow) {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.seg.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    this.width[i] = w;
    this.life[i] = this.maxLife[i] = life;
    this.delay[i] = delay;
    this.glow[i] = glow;
  }

  update(dt) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      if (this.delay[i] > 0) { this.delay[i] -= dt; continue; }
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.mesh.setMatrixAt(i, ZERO); continue; }
      const f = this.life[i] / this.maxLife[i];
      const o = i * 6;
      _a.set(this.seg[o], this.seg[o + 1], this.seg[o + 2]);
      _b.set(this.seg[o + 3], this.seg[o + 4], this.seg[o + 5]);
      _d.subVectors(_b, _a);
      const len = _d.length();
      _q.setFromUnitVectors(Z, _d.multiplyScalar(1 / len));
      const w = this.width[i] * (0.5 + Math.random() * 0.8) * (0.4 + 0.6 * f); // flicker
      _m.compose(_a, _q, _s.set(w, w, len));
      this.mesh.setMatrixAt(i, _m);
      if (this.glow[i]) _c.setRGB(0.15, 0.3, 0.9).multiplyScalar(f * 0.7);
      else _c.setRGB(0.85, 0.95, 1.0).multiplyScalar(f * 1.6);
      this.mesh.setColorAt(i, _c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}
