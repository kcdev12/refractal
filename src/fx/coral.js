import * as THREE from 'three';
import { T } from '../game/tuning.js';
import { randDir } from '../game/crystaltypes/common.js';

// Mandelbrot explosion: a fully 3D branching burst, like glowing coral or a
// tree. Thick limbs shoot out in every direction, each splits into smaller
// limbs, which split again, growing tip-ward over ~0.6 s, then glow and fade.
// Self-similar branching stands in for a real (too expensive) Mandelbulb.
// All segments are one instanced mesh of tapered tubes.
const MAX = 1400;
const GROW = 0.2; // seconds for one segment to grow
const Y = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _d = new THREE.Vector3();
const _r = new THREE.Vector3();
const _c = new THREE.Color();
const PURPLE = new THREE.Color(0.6, 0.12, 1.0);
const TEAL = new THREE.Color(0.1, 1.0, 0.85);
const TIP = new THREE.Color(0.8, 1.0, 1.0);

export class Coral {
  constructor(scene, particles) {
    this.particles = particles;
    // Tube from y = 0 (base, full width) to y = 1 (tip, 55% width).
    const geo = new THREE.CylinderGeometry(0.55, 1, 1, 6, 1, true).translate(0, 0.5, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, // FrontSide: DoubleSide+transparent draws extra passes (4x bright)
    }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
    this.segs = [];
  }

  // Burst at pos. size = length of the first limbs (m). Returns the reach (m).
  add(pos, size, power) {
    const C = T.coral;
    let depth = Math.min(4, C.depth + (power >= 4.2 ? 1 : 0));
    const free = MAX - this.segs.length; // big cascades: fewer twigs rather than missing bursts
    if (free < 700) depth = Math.min(depth, 2);
    if (free < 250) depth = 1;
    const limbs = Math.min(9, Math.round(C.limbs + power * 0.5));
    const width = Math.min(0.35, C.width * Math.sqrt(power));
    const hold = 0.5 + 0.08 * power;
    // Evenly spread first limbs (Fibonacci sphere, random spin) so the burst is round in 3D.
    const off = Math.random() * Math.PI * 2;
    for (let i = 0; i < limbs; i++) {
      const y = 1 - (2 * (i + 0.5)) / limbs, r = Math.sqrt(1 - y * y), a = off + i * 2.39996;
      _d.set(Math.cos(a) * r, y, Math.sin(a) * r).addScaledVector(randDir(_r), 0.25).normalize();
      this._branch(pos, _d, size * (0.8 + Math.random() * 0.4), width, 0, depth, 0, hold);
    }
    return size * 1.9;
  }

  _branch(from, dir, len, width, level, depth, delay, hold) {
    if (this.segs.length >= MAX) return;
    // Slight bend: limbs aren't ruler-straight.
    const d = dir.clone().addScaledVector(randDir(_r), 0.15).normalize();
    const to = from.clone().addScaledVector(d, len);
    this.segs.push({
      from: from.clone(), dir: d, len, width, level, delay, t: 0,
      life: hold + (depth - level) * GROW + 0.9, // everything fades out at about the same time
      tip: level === depth, popped: false,
    });
    if (level >= depth) return;
    const kids = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      // Children fan out ~30-55 degrees from the parent, around it.
      const nd = d.clone().addScaledVector(randDir(_r), 0.6 + Math.random() * 0.5).normalize();
      this._branch(to, nd, len * (0.55 + Math.random() * 0.15), width * 0.6, level + 1, depth, delay + GROW * 0.85, hold);
    }
  }

  update(dt) {
    let n = 0;
    for (let i = this.segs.length - 1; i >= 0; i--) {
      const s = this.segs[i];
      s.t += dt;
      const lt = s.t - s.delay;
      if (lt < 0) continue;
      if (lt > s.life) { this.segs[i] = this.segs[this.segs.length - 1]; this.segs.pop(); continue; }
      const g = Math.min(1, lt / GROW);
      const grow = 1 - (1 - g) * (1 - g);
      if (s.tip && g >= 1 && !s.popped) {
        s.popped = true; // glowing bud at each tip
        const p = _r.copy(s.from).addScaledVector(s.dir, s.len);
        this.particles.emit(p.x, p.y, p.z, s.dir.x * 0.5, s.dir.y * 0.5, s.dir.z * 0.5, TIP, s.width * 9, 0.7, 1);
      }
      const fade = Math.min(1, (s.life - lt) / 0.9);
      _q.setFromUnitVectors(Y, s.dir);
      const w = s.width * (0.4 + 0.6 * fade);
      _m.compose(s.from, _q, _s.set(w, s.len * grow, w));
      this.mesh.setMatrixAt(n, _m);
      _c.copy(PURPLE).lerp(TEAL, s.level / 3).multiplyScalar(fade * (1.0 - 0.12 * s.level));
      this.mesh.setColorAt(n, _c);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}
