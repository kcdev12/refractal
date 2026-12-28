import * as THREE from 'three';
import { T } from '../game/tuning.js';
import { PAL, gradient } from '../game/palette.js';

// Visible bullets: a bright head with a fading trail, flying fast from the
// muzzle to the hit point (hit detection itself is instant hitscan). As the
// gun's combo climbs the colour walks the level palette and the trail stretches.
// Tracers are accentuated (`bullet.tracer`): the core is drawn brighter, and a soft wider halo
// (a second instanced draw, same boxes scaled up and dimmed) glows around it.
// One instanced mesh for every gun / pellet, plus the halo.
const MAX = 96;
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Color();

// Bullet colour walks the level palette's bullet gradient as the gun's combo climbs
// (reaching the last colour at bullet.colorSpan combo). No rainbow.
export function bulletColor(combo, out = _c) {
  return gradient(PAL.cur.bullet, combo / T.bullet.colorSpan, out);
}

export class Bullets {
  constructor(scene) {
    // Unit box from z = -1 (tail) to z = 0 (head); vertex colour fades toward the tail.
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const k = pos.getZ(i) > -0.5 ? 1 : 0.0;
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.set(0));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.halo = new THREE.InstancedMesh(geo, this.mesh.material, MAX);
    this.halo.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.halo.setColorAt(0, _c.set(0));
    this.halo.count = 0;
    this.halo.frustumCulled = false;
    scene.add(this.halo);
    this.list = [];
  }

  // from: muzzle (world), to: end point, combo: current combo value.
  add(from, to, combo) {
    const B = T.bullet;
    if (this.list.length >= MAX) this.list.shift();
    const dir = new THREE.Vector3().subVectors(to, from);
    const total = dir.length();
    dir.divideScalar(total || 1);
    this.list.push({
      from: from.clone(), dir, total, t: 0,
      trail: Math.min(B.trailMax, B.trailBase + combo * B.trailPerCombo),
      width: B.width + Math.min(combo, 60) * B.widthPerCombo,
      color: bulletColor(combo, new THREE.Color()),
    });
  }

  update(dt) {
    const speed = T.bullet.speed, tr = T.bullet.tracer;
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.t += speed * dt;
      const head = Math.min(b.t, b.total);
      const tail = Math.max(0, Math.min(b.t - b.trail, b.total));
      if (tail >= b.total) { this.list.splice(i, 1); continue; }
      const len = Math.max(0.001, head - tail);
      _p.copy(b.from).addScaledVector(b.dir, head);
      _q.setFromUnitVectors(_z, b.dir);
      const w = b.width * (1 + 0.35 * tr);
      _s.set(w, w, len);
      this.mesh.setMatrixAt(n, _m.compose(_p, _q, _s));
      this.mesh.setColorAt(n, _c.copy(b.color).multiplyScalar(1 + 0.6 * tr).addScalar(0.15 * tr)); // hotter core
      _s.set(w * 3.5, w * 3.5, len * 0.92);
      this.halo.setMatrixAt(n, _m.compose(_p, _q, _s));
      this.halo.setColorAt(n, _c.copy(b.color).multiplyScalar(0.22 * tr));
      n++;
    }
    this.mesh.count = n;
    this.halo.count = tr > 0 ? n : 0;
    this.mesh.instanceMatrix.needsUpdate = this.halo.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.halo.instanceColor) this.halo.instanceColor.needsUpdate = true;
  }
}
