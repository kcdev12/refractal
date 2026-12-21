import * as THREE from 'three';
import { T } from './tuning.js';
import { TYPES, pickType } from './crystaltypes/index.js';

const rand = (a, b) => a + Math.random() * (b - a);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _a = new THREE.Vector3();

// All live crystals. Each type has its own instanced mesh, look and movement
// (see crystaltypes/); common steering keeps them inside the play box.
export class Crystals {
  constructor(scene, particles) {
    this.particles = particles;
    this.list = [];
    this.meshes = new Map();
    for (const type of TYPES) {
      const mesh = new THREE.InstancedMesh(type.geometry, type.material, T.maxCrystals);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(T.maxCrystals * 3), 3);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.meshes.set(type, mesh);
    }
  }

  get count() { return this.list.length; }

  spawn(fromFar = true, type = pickType(this.allow)) {
    if (this.list.length >= T.maxCrystals) return null;
    // Anywhere around the player: any direction, near or far, low or overhead.
    const f = T.field, ang = rand(0, Math.PI * 2), rad = Math.sqrt(rand(f.rMin * f.rMin, f.rMax * f.rMax));
    const target = new THREE.Vector3(f.cx + Math.cos(ang) * rad, rand(f.minY, f.maxY), f.cz + Math.sin(ang) * rad);
    const pos = target.clone();
    if (fromFar) { // drift in from the horizon in that direction
      const far = rand(45, 65);
      pos.set(f.cx + Math.cos(ang) * far, target.y + rand(4, 12), f.cz + Math.sin(ang) * far);
    }
    const c = {
      type,
      pos,
      vel: new THREE.Vector3(),
      heading: new THREE.Vector3(rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)).normalize(),
      target: fromFar ? target : null,
      radius: rand(type.radius[0], type.radius[1]),
      speed: rand(T.crystalSpeed[0], T.crystalSpeed[1]),
      color: new THREE.Color(),
      rot: new THREE.Vector3(rand(0, 6), rand(0, 6), rand(0, 6)),
      phase: rand(0, 100),
      puff: rand(0.2, 1.2),
      pending: -1, // > 0 while scheduled to shatter (chain delay)
      pendingEnergy: 0,
      pullTo: null,
      visit: null, // hover point near the player (visitors only)
      hold: 0,
      pullStrength: 0,
    };
    type.init(c);
    this.list.push(c);
    return c;
  }

  // Nearest crystal hit by a ray, with distance-scaled aim assist. Returns {c, t} or null.
  raycast(o, d) {
    let best = null, bestT = Infinity;
    for (const c of this.list) {
      _a.subVectors(c.pos, o);
      const t = _a.dot(d);
      if (t < 0 || t > bestT) continue;
      const r = c.radius * 1.2 + t * T.aimAssist;
      const d2 = _a.lengthSq() - t * t;
      if (d2 < r * r) { best = c; bestT = t; }
    }
    return best ? { c: best, t: bestT } : null;
  }

  remove(c) {
    const i = this.list.indexOf(c);
    if (i >= 0) {
      this.list[i] = this.list[this.list.length - 1];
      this.list.pop();
    }
  }

  update(dt, t) {
    const f = T.field;
    for (const type of TYPES) type.material.uniforms.uTime.value = t;
    for (const c of this.list) {
      if (c.target) {
        _a.subVectors(c.target, c.pos);
        if (_a.lengthSq() < 4) c.target = c.visit || null; // visitors continue down to the player
        else c.heading.lerp(_a.normalize(), Math.min(1, dt * 2));
        if (c.target === c.visit && c.visit && _a.subVectors(c.visit, c.pos).lengthSq() < 0.3) {
          c.target = null; // arrived: hover
        }
      } else if (c.visit) {
        // Hover near the player, then drift back up to the sky.
        c.hold -= dt;
        _a.subVectors(c.visit, c.pos);
        c.heading.copy(_a).normalize();
        c.vel.multiplyScalar(Math.max(0, 1 - dt * 3)).addScaledVector(_a, dt * 2);
        if (c.hold <= 0) { c.visit = null; c.heading.set(0, 1, 0); }
      } else {
        c.heading.x += (Math.random() - 0.5) * dt * 1.5;
        c.heading.y += (Math.random() - 0.5) * dt * 0.8;
        c.heading.z += (Math.random() - 0.5) * dt * 1.5;
        // Stay in the ring around the player: not too close, not too far, not too low or high.
        const dx = c.pos.x - f.cx, dz = c.pos.z - f.cz, d = Math.hypot(dx, dz) || 1;
        if (d < f.rMin) { c.heading.x += (dx / d) * dt * 3; c.heading.z += (dz / d) * dt * 3; }
        if (d > f.rMax) { c.heading.x -= (dx / d) * dt * 3; c.heading.z -= (dz / d) * dt * 3; }
        if (c.pos.y < f.minY) c.heading.y += dt * 3;
        if (c.pos.y > f.maxY) c.heading.y -= dt * 3;
      }
      c.heading.normalize();
      if (!c.visit || c.target) c.type.move(c, dt, t, this.particles);
      if (c.pullTo) {
        _a.subVectors(c.pullTo, c.pos).normalize();
        c.vel.addScaledVector(_a, c.pullStrength * dt);
      }
      c.pos.addScaledVector(c.vel, dt);
      if (c.target) c.pos.addScaledVector(c.heading, T.entrySpeed * dt); // glide in from the horizon quickly
    }
    this._writeInstances(t);
  }

  _writeInstances(t) {
    for (const mesh of this.meshes.values()) mesh.count = 0;
    for (const c of this.list) {
      const mesh = this.meshes.get(c.type);
      const i = mesh.count++;
      _q.setFromEuler(_e.set(c.rot.x, c.rot.y, c.rot.z));
      c.type.instance(c, t, _m, _c, _q, _s);
      mesh.setMatrixAt(i, _m);
      mesh.setColorAt(i, _c);
    }
    for (const mesh of this.meshes.values()) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }
}
