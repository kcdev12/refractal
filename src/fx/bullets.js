import * as THREE from 'three';
import { T } from '../game/tuning.js';
import { PAL, gradient } from '../game/palette.js';

// Visible bullets: a bright head with a fading trail, flying fast from the
// muzzle to the hit point (hit detection itself is instant hitscan). As the
// gun's streak climbs the colour walks the level palette and the trail stretches.
// One instanced mesh for every gun / pellet.
const MAX = 96;
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Color();

// Bullet colour walks the level palette's bullet gradient as the gun's streak climbs
// (reaching the last colour at bullet.colorSpan streak). No rainbow.
export function bulletColor(streak, out = _c) {
  return gradient(PAL.cur.bullet, streak / T.bullet.colorSpan, out);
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
    const speed = T.bullet.speed;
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
      _s.set(b.width, b.width, len);
      this.mesh.setMatrixAt(n, _m.compose(_p, _q, _s));
      this.mesh.setColorAt(n, b.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
