import * as THREE from 'three';
import { T } from './tuning.js';

// Shard projectiles thrown out by a shattered crystal. Fixed pool, instanced,
// oldest overwritten when full. Each shard carries the energy of the break that
// made it, so chained shatters inherit the combo strength.
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Shards {
  constructor(scene, particles) {
    const max = T.maxShards;
    this.max = max;
    this.particles = particles;
    this.alive = new Uint8Array(max);
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.energy = new Float32Array(max);
    this.size = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.colors = Array.from({ length: max }, () => new THREE.Color());
    this.next = 0;
    this.activeCount = 0;

    const geo = new THREE.OctahedronGeometry(1, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }), max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, ZERO);
    scene.add(this.mesh);
  }

  emit(x, y, z, vx, vy, vz, color, energy, life, size) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    if (!this.alive[i]) this.activeCount++;
    this.alive[i] = 1;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life;
    this.energy[i] = energy;
    this.size[i] = size;
    this.spin[i] = Math.random() * 6;
    this.colors[i].copy(color);
  }

  // onHit(crystal, shardIndex) is called when a shard touches a crystal; the shard dies.
  update(dt, crystals, onHit) {
    const list = crystals.list;
    const hr = T.shardHitRadius;
    const trails = this.particles.n < 2200;
    const minE = T.minChainPower / T.chainKeep; // weaker shards can no longer chain
    for (let i = 0; i < this.max; i++) {
      if (!this.alive[i]) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this._kill(i); continue; }
      const i3 = i * 3;
      const k = Math.max(0, 1 - dt * 0.6);
      this.vel[i3] *= k;
      this.vel[i3 + 1] = this.vel[i3 + 1] * k - 2.0 * dt; // low gravity
      this.vel[i3 + 2] *= k;
      const x = (this.pos[i3] += this.vel[i3] * dt);
      const y = (this.pos[i3 + 1] += this.vel[i3 + 1] * dt);
      const z = (this.pos[i3 + 2] += this.vel[i3 + 2] * dt);

      let hit = null;
      if (this.energy[i] >= minE) for (let j = 0; j < list.length; j++) {
        const c = list[j];
        if (c.pending > 0) continue;
        const dx = c.pos.x - x, dy = c.pos.y - y, dz = c.pos.z - z;
        const r = c.radius + hr;
        if (dx * dx + dy * dy + dz * dz < r * r) { hit = c; break; }
      }
      if (hit) {
        onHit(hit, i);
        this._kill(i);
        continue;
      }

      const f = this.life[i] / this.maxLife[i];
      if (trails && Math.random() < 0.35) {
        this.particles.emit(x, y, z, 0, 0, 0, _c.copy(this.colors[i]).multiplyScalar(0.7), this.size[i] * 1.4, 0.18);
      }
      _d.set(this.vel[i3], this.vel[i3 + 1], this.vel[i3 + 2]);
      const sp = _d.length();
      if (sp > 1e-3) _d.multiplyScalar(1 / sp); else _d.copy(UP);
      _q.setFromUnitVectors(UP, _d);
      this.spin[i] += dt * 12;
      _q2.setFromAxisAngle(UP, this.spin[i]);
      _q.multiply(_q2);
      const s = this.size[i] * (0.3 + 0.7 * Math.sqrt(f));
      _s.set(s * 0.35, s * (1 + Math.min(sp, 15) * 0.08), s * 0.35); // stretch with speed
      _m.compose(_p.set(x, y, z), _q, _s);
      this.mesh.setMatrixAt(i, _m);
      this.mesh.setColorAt(i, _c.copy(this.colors[i]).multiplyScalar(0.4 + 1.2 * f));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  getVel(i, out) {
    return out.set(this.vel[i * 3], this.vel[i * 3 + 1], this.vel[i * 3 + 2]);
  }

  _kill(i) {
    this.alive[i] = 0;
    this.activeCount--;
    this.mesh.setMatrixAt(i, ZERO);
  }
}
