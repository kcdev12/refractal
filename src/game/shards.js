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

// Wet liquid look for paint: wrapped diffuse from above, a sharp specular glint and a
// soft rim, in the blob's own colour. One draw call for every blob.
function liquidMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        vC = instanceColor;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        vec3 n = normalize(vN);
        vec3 l = normalize(vec3(0.3, 0.9, 0.35));
        float dif = 0.45 + 0.55 * max(dot(n, l), 0.0);
        float spec = pow(max(dot(n, normalize(l + vV)), 0.0), 48.0);
        float rim = pow(1.0 - max(dot(n, vV), 0.0), 3.0);
        gl_FragColor = vec4(vC * dif + vec3(spec * 0.9) + vC * rim * 0.6, 1.0);
      }`,
  });
}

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
    this.mesh = new THREE.InstancedMesh(geo, this.opts.liquid ? liquidMaterial() : new THREE.MeshBasicMaterial({
      blending: this.opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false, transparent: true, opacity: this.opts.additive ? 1 : 0.92,
    }), max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0; // only live shards are drawn (packed into the first slots each frame)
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
    // Weaker shards can no longer chain. Paint globs (blastHit) chain down to blastMinPower and
    // hit with their own size.
    const minE = !o.chains ? Infinity : (o.blastHit ? T.blastMinPower : T.minChainPower) / T.chainKeep;
    let w = 0; // next draw slot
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
        const r = c.radius + (o.blastHit ? Math.max(hr, this.size[i]) : hr);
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
      if (o.liquid) {
        // Big globs stay round and wobble; small droplets stretch into smears along their path.
        const st = Math.min(sp, 15) * o.stretch * Math.min(1.6, 0.12 / Math.max(0.05, this.size[i]));
        const wob = 1 + 0.18 * Math.sin(this.spin[i] * 1.7);
        _s.set(s * wob, s * (1 + st) / wob, s * wob);
      } else _s.set(s * o.thin, s * (1 + Math.min(sp, 15) * o.stretch), s * o.thin); // stretch with speed = smear
      _m.compose(_p.set(x, y, z), _q, _s);
      this.mesh.setMatrixAt(w, _m);
      this.mesh.setColorAt(w++, _c.copy(this.colors[i]).multiplyScalar(o.additive ? 0.4 + 1.2 * f : 0.6 + 0.6 * f));
    }
    this.mesh.count = w;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  getVel(i, out) {
    return out.set(this.vel[i * 3], this.vel[i * 3 + 1], this.vel[i * 3 + 2]);
  }

  _kill(i) {
    this.alive[i] = 0;
    this.activeCount--;
  }
}
