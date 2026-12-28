import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL, gradient } from './palette.js';

// Grenade launcher rounds: glowing balls that arc out (low gravity), trailing sparks. A round
// bursts on the first thing it touches (a crystal, a critter, a crawler, the ground) or when its
// fuse runs out in the air; game.grenadeBurst() turns that into a refracting shockwave.
const MAX = 8;
const _p = new THREE.Vector3();
const _seg = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

// Does the segment a->b pass within r of p? Returns the fraction along it (0..1) or -1.
function segHit(a, b, p, r) {
  _seg.subVectors(b, a);
  const len2 = _seg.lengthSq() || 1e-9;
  const t = Math.max(0, Math.min(1, _p.subVectors(p, a).dot(_seg) / len2));
  _p.copy(a).addScaledVector(_seg, t);
  return _p.distanceToSquared(p) < r * r ? t : -1;
}

export class Grenades {
  constructor(scene, particles, game) {
    this.particles = particles;
    this.game = game;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.list = [];
  }

  // A round from the muzzle along dir. shot: { hand, chain, style, power }.
  fire(from, dir, shot) {
    if (this.list.length >= MAX) this.list.shift();
    const g = { pos: from.clone(), prev: from.clone(), vel: dir.clone().multiplyScalar(T.grenade.speed), age: 0, ...shot };
    this.list.push(g);
    return g;
  }

  clear() { this.list.length = 0; this.mesh.count = 0; }

  update(dt, t) {
    const G = T.grenade, game = this.game;
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i];
      g.age += dt;
      g.prev.copy(g.pos);
      g.vel.y -= G.gravity * dt;
      g.pos.addScaledVector(g.vel, dt);
      if (g.chain) g.chain.last = game.now; // keep the trigger pull's chain open while it flies
      // What did it touch on the way? Nearest along the segment wins.
      let best = 2, hit = null;
      const bh = game.boss.segmentHit(g.prev, g.pos);
      if (bh) { best = 0.5; hit = { boss: bh }; }
      const sh = !bh && game.serpent.segmentHit(g.prev, g.pos);
      if (sh) { best = 0.5; hit = { serpent: sh }; }
      const dh = !bh && !sh && game.spider.segmentHit(g.prev, g.pos);
      if (dh) { best = 0.5; hit = { spider: dh }; }
      for (const c of game.crystals.list) {
        if (c.pending > 0) continue;
        const f = segHit(g.prev, g.pos, c.pos, c.radius + 0.15);
        if (f >= 0 && f < best) { best = f; hit = { crystal: c }; }
      }
      for (const e of game.targetsForGrenade()) {
        const f = segHit(g.prev, g.pos, e.pos, e.radius + 0.15);
        if (f >= 0 && f < best) { best = f; hit = { enemy: e }; }
      }
      const gy = game.groundY(g.pos.x, g.pos.z);
      let ground = false;
      if (!hit && g.pos.y <= gy + 0.05) { ground = true; g.pos.y = gy + 0.05; }
      if (hit && !hit.boss && !hit.serpent && !hit.spider) g.pos.lerpVectors(g.prev, g.pos, best);
      if (hit || ground || g.age > G.fuse) {
        this.list.splice(i, 1);
        game.grenadeBurst(g, hit, ground);
        continue;
      }
      // Glowing round: pulse, palette colour, a short spark trail.
      const s = 0.09 * (1 + 0.2 * Math.sin(t * 40 + i));
      this.mesh.setMatrixAt(n, _m.makeScale(s, s, s).setPosition(g.pos));
      gradient(PAL.cur.bullet, 0.5 + 0.5 * Math.sin(t * 12), _c);
      this.mesh.setColorAt(n, _c);
      n++;
      this.particles.emit(g.pos.x, g.pos.y, g.pos.z, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, _c, 0.16, 0.35, 0);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
