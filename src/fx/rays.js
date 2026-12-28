import * as THREE from 'three';

// Straight light rays (the prism crystal) and expanding flat rings (the gyro crystal).
// Two instanced additive draws. A ray shoots out from its start to full length in `grow` s, then
// fades; a ring expands from its centre to radius R over `time` s, fading as it goes.
const MAXB = 160;
const MAXR = 48;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Color();
const Y = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const additive = () => new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });

export class Rays {
  constructor(scene) {
    this.beams = [];
    this.rings = [];
    const bm = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0), additive(), MAXB);
    const rm = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.007, 4, 72), additive(), MAXR);
    for (const m of [bm, rm]) {
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.count * 3), 3);
      for (let i = 0; i < m.count; i++) m.setMatrixAt(i, ZERO);
      m.frustumCulled = false;
      m.renderOrder = 6;
      m.count = 0;
      scene.add(m);
    }
    this.bm = bm;
    this.rm = rm;
  }

  beam(from, dir, len, width, color, grow = 0.08, life = 0.45) {
    if (this.beams.length >= MAXB) this.beams.shift();
    this.beams.push({ o: from.clone(), d: dir.clone().normalize(), len, width, color: color.clone(), grow, life, t: 0 });
  }

  ring(center, normal, R, time, color, width = 1) {
    if (this.rings.length >= MAXR) this.rings.shift();
    this.rings.push({ o: center.clone(), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize()), R, time, color: color.clone(), width, t: 0 });
  }

  update(dt) {
    let n = 0;
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t += dt;
      const total = b.grow + b.life;
      if (b.t >= total) { this.beams.splice(i, 1); continue; }
      const g = Math.min(1, b.t / b.grow), fade = b.t < b.grow ? 1 : 1 - (b.t - b.grow) / b.life;
      _q.setFromUnitVectors(Y, b.d);
      const w = b.width * (0.4 + 0.6 * fade);
      this.bm.setMatrixAt(n, _m.compose(b.o, _q, _s.set(w, b.len * g, w)));
      this.bm.setColorAt(n, _c.copy(b.color).multiplyScalar(1.6 * fade));
      n++;
    }
    this.bm.count = n;
    this.bm.instanceMatrix.needsUpdate = true;
    if (n) this.bm.instanceColor.needsUpdate = true;
    n = 0;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      if (r.t >= r.time) { this.rings.splice(i, 1); continue; }
      const k = r.t / r.time, rad = r.R * (1 - Math.pow(1 - k, 2));
      this.rm.setMatrixAt(n, _m.compose(r.o, r.q, _s.setScalar(rad * r.width)));
      this.rm.setColorAt(n, _c.copy(r.color).multiplyScalar(1.8 * (1 - k)));
      n++;
    }
    this.rm.count = n;
    this.rm.instanceMatrix.needsUpdate = true;
    if (n) this.rm.instanceColor.needsUpdate = true;
  }

  clear() { this.beams.length = this.rings.length = 0; this.bm.count = this.rm.count = 0; }
}
