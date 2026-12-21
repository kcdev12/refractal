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
  // opts: geometry, additive, gravity, drag, trail (chance per frame), thin (x/z scale), chains
  constructor(scene, particles, opts = {}) {
    this.opts = { geometry: null, additive: true, gravity: 2, drag: 0.6, trail: 0.35, thin: 0.35, stretch: 0.08, chains: true, max: T.maxShards, ...opts };
    const max = this.opts.max;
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
    this.tag = new Array(max).fill(null); // owner tag (the chain a paint blob belongs to)
    this.curTag = null; // stamped on every emit
    this.next = 0;
    this.activeCount = 0;

    const geo = this.opts.geometry || new THREE.OctahedronGeometry(1, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      blending: this.opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false, transparent: true, opacity: this.opts.additive ? 1 : 0.92,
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
    this.tag[i] = this.curTag;
  }

  // onHit(crystal, shardIndex) is called when a shard touches a crystal; the shard dies.
  update(dt, crystals, onHit) {
    const list = crystals.list;
    const hr = T.shardHitRadius;
    const o = this.opts;
    const trails = o.trail > 0 && this.particles.n < 2200;
    const minE = o.chains ? T.minChainPower / T.chainKeep : Infinity; // weaker shards can no longer chain
    for (let i = 0; i < this.max; i++) {
      if (!this.alive[i]) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this._kill(i); continue; }
      const i3 = i * 3;
      const k = Math.max(0, 1 - dt * o.drag);
      this.vel[i3] *= k;
      this.vel[i3 + 1] = this.vel[i3 + 1] * k - o.gravity * dt;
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
      if (trails && Math.random() < o.trail) {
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
      _s.set(s * o.thin, s * (1 + Math.min(sp, 15) * o.stretch), s * o.thin); // stretch with speed = smear
      _m.compose(_p.set(x, y, z), _q, _s);
      this.mesh.setMatrixAt(i, _m);
      this.mesh.setColorAt(i, _c.copy(this.colors[i]).multiplyScalar(o.additive ? 0.4 + 1.2 * f : 0.6 + 0.6 * f));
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
