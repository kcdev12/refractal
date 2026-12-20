import * as THREE from 'three';
import { playShot } from '../core/audio.js';

const COOLDOWN = 0.07; // minimum seconds between shots (click as fast as you like)
const AUTO_RATE = 0.13; // held trigger auto-fire interval
const FLASH_TIME = 0.045;
const TRACER_TIME = 0.08;
const MAX_RANGE = 120;

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(160,255,255,0.9)');
  grd.addColorStop(1, 'rgba(255,0,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  // a few spikes
  g.strokeStyle = 'rgba(255,255,255,0.8)';
  g.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.beginPath();
    g.moveTo(32, 32);
    g.lineTo(32 + Math.cos(a) * 30, 32 + Math.sin(a) * 30);
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

export class Gun {
  constructor(anchor, scene, particles) {
    this.particles = particles;
    this.model = new THREE.Group();
    anchor.add(this.model);

    const body = new THREE.MeshBasicMaterial({ color: 0x2a2040 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x66ffff });
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.22), body);
    barrel.position.set(0, 0.0, -0.08);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.2), glow);
    strip.position.set(0, 0.028, -0.08);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.04), body);
    grip.position.set(0, -0.05, 0.0);
    grip.rotation.x = 0.35;
    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.018), glow);
    tip.position.set(0, 0, -0.2);
    this.model.add(barrel, strip, grip, tip);

    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, -0.21);
    this.model.add(this.muzzle);

    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.flash.scale.setScalar(0.12);
    this.flash.visible = false;
    this.muzzle.add(this.flash);

    // Tracer: unit-length box along +Z, scaled to the shot length.
    const tg = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    this.tracerMat = new THREE.MeshBasicMaterial({
      color: 0x88ffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.tracer = new THREE.Mesh(tg, this.tracerMat);
    this.tracer.visible = false;
    this.tracer.frustumCulled = false;
    scene.add(this.tracer);

    this.since = 1;
    this.flashT = 0;
    this.tracerT = 0;
    this.recoil = 0;
    this._muzzleWorld = new THREE.Vector3();
    this._end = new THREE.Vector3();
  }

  // Returns true if a shot fires this frame.
  wantsFire(dt, pressed, held) {
    this.since += dt;
    if ((pressed && this.since >= COOLDOWN) || (held && this.since >= AUTO_RATE)) {
      this.since = 0;
      return true;
    }
    return false;
  }

  // origin/dir: aim ray. hitDist: distance to what was hit, or null for a miss.
  fire(origin, dir, hitDist) {
    playShot();
    this.flashT = FLASH_TIME;
    this.flash.visible = true;
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.scale.setScalar(0.1 + Math.random() * 0.06);
    this.recoil = 1;

    this.muzzle.getWorldPosition(this._muzzleWorld);
    const len = hitDist ?? MAX_RANGE;
    this._end.copy(origin).addScaledVector(dir, len);
    const m = this._muzzleWorld;
    this.tracer.position.copy(m);
    this.tracer.lookAt(this._end);
    this.tracer.scale.set(0.012, 0.012, m.distanceTo(this._end));
    this.tracer.visible = true;
    this.tracerT = TRACER_TIME;

    const c = new THREE.Color(0.6, 1, 1);
    for (let i = 0; i < 6; i++) {
      this.particles.emit(m.x, m.y, m.z,
        dir.x * 3 + (Math.random() - 0.5) * 1.5, dir.y * 3 + (Math.random() - 0.5) * 1.5, dir.z * 3 + (Math.random() - 0.5) * 1.5,
        c, 0.03, 0.12, 6);
    }
  }

  update(dt) {
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
    if (this.tracerT > 0) {
      this.tracerT -= dt;
      const f = Math.max(0, this.tracerT / TRACER_TIME);
      this.tracerMat.color.setRGB(0.5 * f, f, f);
      const s = 0.012 * (0.3 + 0.7 * f);
      this.tracer.scale.x = this.tracer.scale.y = s;
      if (this.tracerT <= 0) this.tracer.visible = false;
    }
    this.recoil = Math.max(0, this.recoil - dt * 14);
    this.model.position.z = this.recoil * 0.035;
    this.model.rotation.x = this.recoil * 0.18;
  }
}
