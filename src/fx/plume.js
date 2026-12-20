import * as THREE from 'three';
import { playPlume } from '../core/audio.js';

// The sky-clear reward. Most of the visual budget goes here: the sky and sea turn
// into a kaleidoscope (uTrip), a rainbow fountain erupts, shockwave rings sweep out.
const DURATION = 8;
const _c = new THREE.Color();

export class Plume {
  constructor(scene, particles, skyUniforms) {
    this.particles = particles;
    this.trip = skyUniforms.uTrip;
    this.t = -1;
    this.origin = new THREE.Vector3();
    this.rings = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.96, 1, 96),
        new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide }),
      );
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.rings.push(m);
    }
  }

  get active() { return this.t >= 0; }

  start(pos) {
    this.t = 0;
    this.origin.copy(pos);
    playPlume();
    const p = this.particles;
    for (let i = 0; i < 800; i++) {
      // Spherical burst, hue by direction so it reads as a rainbow bloom.
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = 12 + Math.random() * 30;
      _c.setHSL((a / (Math.PI * 2) + u * 0.2) % 1, 1, 0.6);
      p.emit(pos.x, pos.y, pos.z, Math.cos(a) * s * sp, u * sp, Math.sin(a) * s * sp, _c, 0.6 + Math.random() * 1.2, 2 + Math.random() * 1.5, 1.1, -0.5);
    }
    this.rings.forEach((r, i) => {
      r.visible = true;
      r.position.copy(pos);
      r.rotation.set(i === 0 ? -Math.PI / 2 : Math.random() * Math.PI, Math.random() * Math.PI, 0);
      r.userData.delay = i * 0.25;
    });
  }

  update(dt, t) {
    if (this.t < 0) return;
    this.t += dt;
    const k = this.t;

    // Sky trip envelope: fast in, hold, slow out.
    this.trip.value = Math.min(1, k / 0.4) * (1 - THREE.MathUtils.smoothstep(k, DURATION - 3, DURATION));

    // Rainbow fountain spiralling up out of the last crystal.
    if (k < 4.5 && this.particles.n < 2800) {
      const n = Math.ceil(dt * 320);
      for (let i = 0; i < n; i++) {
        const a = t * 4 + i * 2.4 + Math.random() * 0.3;
        const r = 2 + Math.random() * 4;
        _c.setHSL((t * 0.3 + i * 0.05) % 1, 1, 0.6);
        this.particles.emit(this.origin.x, this.origin.y, this.origin.z,
          Math.cos(a) * r, 9 + Math.random() * 9, Math.sin(a) * r, _c, 0.5 + Math.random() * 0.7, 2.5, 0.3, 1.2);
      }
    }

    for (const r of this.rings) {
      const rt = k - r.userData.delay;
      if (rt < 0) continue;
      const f = rt / 2.8;
      if (f >= 1) { r.visible = false; continue; }
      r.scale.setScalar(1 + f * 160);
      r.rotation.z += dt * 0.5;
      r.material.color.setHSL((t * 0.4 + r.userData.delay) % 1, 1, 0.5).multiplyScalar((1 - f) * 1.5);
    }

    if (k >= DURATION) {
      this.t = -1;
      this.trip.value = 0;
    }
  }
}
