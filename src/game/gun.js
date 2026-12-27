import * as THREE from 'three';
import { T } from './tuning.js';
import { playShot, playSample } from '../core/audio.js';
import { bulletColor } from '../fx/bullets.js';
import { PAL, gradient } from './palette.js';
import { basis } from './crystaltypes/common.js';

const COOLDOWN = 0.05; // debounce: semi-auto, one shot per trigger pull
const FLASH_TIME = 0.045;
const MAX_RANGE = 120;

// Upgrade levels, in pickup order.
// The power-up tiers, lowest to highest.
export const LEVELS = ['single', 'double', 'triple', 'scatter', 'grenade', 'beam', 'trap'];
export const MAX_LEVEL = LEVELS.length - 1;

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

function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,0.7)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.25)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// The basic pistol shape (also used, glowing gold and bigger, for the pickup).
export function gunShape(body, glow) {
  const g = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.22), body);
  barrel.position.set(0, 0.0, -0.08);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.2), glow);
  strip.position.set(0, 0.028, -0.08);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.04), body);
  grip.position.set(0, -0.05, 0.0);
  grip.rotation.x = 0.35;
  const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.018), glow);
  tip.position.set(0, 0, -0.2);
  g.add(barrel, strip, grip, tip);
  return g;
}

// Beam: a camera-facing ribbon along the aim (reads from any angle, including
// looking down it), tapered at the muzzle, with scrolling bands; colour follows the combo.
export const beamVert = /* glsl */ `
uniform float uLen;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  // thin at the muzzle, full width after ~1 m, then flaring wider with distance so it reads as big
  p.x *= (smoothstep(0.0, 1.0 / uLen, uv.y) * 0.6 + 0.4) * (1.0 + uv.y * uLen / 12.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const beamFrag = /* glsl */ `
uniform float uTime; uniform float uAlpha; uniform vec3 uColor; uniform float uLen;
varying vec2 vUv;
void main() {
  float x = abs(vUv.x * 2.0 - 1.0);
  float core = pow(1.0 - x, 4.0), glow = pow(1.0 - x, 1.5);
  float bands = 0.7 + 0.3 * sin(vUv.y * uLen * 1.2 - uTime * 45.0);
  vec3 c = (uColor * glow * 0.8 + vec3(1.0) * core * 0.9) * bands;
  float tail = smoothstep(1.0, 0.6, vUv.y);
  gl_FragColor = vec4(c * uAlpha * tail, 1.0);
}`;

const _white = new THREE.Color(1, 1, 1);
const SIGHT_RED = new THREE.Color(1, 0.12, 0.1);

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,90,80,1)');
  grd.addColorStop(0.45, 'rgba(255,20,10,0.35)');
  grd.addColorStop(1, 'rgba(255,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export class Gun {
  constructor(anchor, bullets, particles, scene, camera) {
    this.camera = camera;
    this.particles = particles;
    this.bullets = bullets;
    this.model = new THREE.Group();
    anchor.add(this.model);

    this.body = new THREE.MeshBasicMaterial({ color: 0x2a2040 });
    this.glow = new THREE.MeshBasicMaterial({ color: 0x66ffff });
    this.model.add(gunShape(this.body, this.glow));
    // Upgrade parts, shown per level.
    const b = this.body, gl = this.glow;
    const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
    const part = (...meshes) => { const g = new THREE.Group(); g.add(...meshes); g.visible = false; this.model.add(g); return g; };
    this.parts = [
      null,
      part(box(0.02, 0.025, 0.2, b, 0.03, 0, -0.08), box(0.008, 0.008, 0.18, gl, 0.03, 0.016, -0.08)),
      part(box(0.02, 0.025, 0.2, b, 0.03, 0, -0.08), box(0.02, 0.025, 0.2, b, -0.03, 0, -0.08),
        box(0.008, 0.008, 0.18, gl, 0.03, 0.016, -0.08), box(0.008, 0.008, 0.18, gl, -0.03, 0.016, -0.08)),
      part(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.02, 0.07, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.225), gl),
        box(0.08, 0.012, 0.012, gl, 0, 0.03, -0.12)),
      part(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 10).rotateX(Math.PI / 2).translate(0, 0, -0.08), gl),
        new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 16).translate(0, 0, -0.2), gl)),
      // Grenade launcher: a fat short tube over the barrel, a drum magazine and a glowing bore.
      part(new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.17, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0.012, -0.13), b),
        new THREE.Mesh(new THREE.CircleGeometry(0.028, 10).translate(0, 0.012, -0.216), gl),
        new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.045, 12).rotateZ(Math.PI / 2).translate(0, -0.035, -0.04), b),
        new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.006, 4, 16).rotateY(Math.PI / 2).translate(0, -0.035, -0.04), gl)),
    ];
    [this.parts[4], this.parts[5]] = [this.parts[5], this.parts[4]]; // built beam-then-grenade; tiers are grenade, beam
    // Polygon trap: a three-pronged emitter with a glowing node at each tip.
    {
      const tips = [];
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 2, x = Math.cos(a) * 0.035, y = Math.sin(a) * 0.035;
        tips.push(box(0.01, 0.01, 0.12, b, x, y + 0.01, -0.17));
        const n = new THREE.Mesh(new THREE.OctahedronGeometry(0.014), gl); n.position.set(x, y + 0.01, -0.235); tips.push(n);
      }
      this.parts.push(part(new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 4, 3).translate(0, 0.01, -0.12), gl), ...tips));
    }
    this.level = 0;

    // Power-up glow around the gun (fades as its ammo runs down).
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: haloTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.halo.position.set(0, 0, -0.08);
    this.halo.visible = false;
    this.model.add(this.halo);
    this.ammo = 0; // shots left on a power-up (the base gun has unlimited)

    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, -0.21);
    this.model.add(this.muzzle);

    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.flash.scale.setScalar(0.12);
    this.flash.visible = false;
    this.muzzle.add(this.flash);

    // Beam ribbon: unit quad, x = width (-0.5..0.5), y = 0..1 along the beam.
    this.beamMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, 1, 12).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color() }, uLen: { value: 1 } },
        vertexShader: beamVert, fragmentShader: beamFrag,
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      }),
    );
    this.beamMesh.visible = false;
    this.beamMesh.frustumCulled = false;
    this.beamMesh.matrixAutoUpdate = false;
    scene.add(this.beamMesh);
    this.beamT = 0; // > 0 while the beam is firing
    this.beamHits = 0;

    // Aim assists (settings, both off by default): a red-dot sight and a laser line.
    // Sight: a small housing on top of the gun with a glowing lens dot, plus the collimated
    // red dot itself, drawn where the shot would land (or far out), so it sits on the sight
    // when you look down the gun. Laser: a thin glowing line from the muzzle along the shot path.
    const sightMat = new THREE.MeshBasicMaterial({ color: 0x111118 });
    this.sight = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.003, 4, 12), sightMat);
    frame.position.set(0, 0.045, -0.03);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.014, 0.01), sightMat);
    post.position.set(0, 0.03, -0.03);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.004, 10), new THREE.MeshBasicMaterial({ color: SIGHT_RED }));
    lens.position.set(0, 0.045, -0.029);
    this.sight.add(frame, post, lens);
    this.sight.visible = false;
    this.model.add(this.sight);
    // The gun draws after the shockwave shells (renderOrder 8), so a wave around you never hides it.
    for (const m of [this.body, this.glow, sightMat]) m.transparent = true;
    this.model.traverse((o) => { if (o.isMesh) o.renderOrder = 9; });
    this.dot = new THREE.Sprite(new THREE.SpriteMaterial({
      map: dotTexture(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
    }));
    this.dot.renderOrder = 25;
    this.dot.visible = false;
    scene.add(this.dot);
    this.laser = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new THREE.MeshBasicMaterial({ color: SIGHT_RED, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }),
    );
    this.laser.visible = false;
    this.laser.frustumCulled = false;
    scene.add(this.laser);

    this.since = 1;
    this.flashT = 0;
    this.recoil = 0;
    this._muzzleWorld = new THREE.Vector3();
    this._end = new THREE.Vector3();
  }

  // Level 4 (black and white): a black gun with white edges instead of the coloured one.
  setMono(on) {
    this.body.color.set(on ? 0x050505 : 0x2a2040);
    const a = this.ammo;
    this.setLevel(this.level); // re-picks the glow colour from the (new) palette
    this.ammo = a;
  }

  get weapon() { return LEVELS[this.level]; }

  // Power-ups are limited by ammo: each one (re)fills it to T.guns.ammo shots; at 0 the gun
  // drops back to the base gun.
  setLevel(n) {
    this.level = Math.max(0, Math.min(MAX_LEVEL, n));
    this.ammo = this.level > 0 ? T.guns.ammo : 0;
    this.parts.forEach((p, i) => { if (p) p.visible = i === this.level; });
    gradient(PAL.cur.bullet, this.level / MAX_LEVEL, this.glow.color);
  }

  // Returns true if a shot fires this frame. Only a fresh trigger pull fires (not while a beam is on).
  wantsFire(dt, pressed) {
    this.since += dt;
    if (pressed && this.since >= COOLDOWN && this.beamT <= 0) {
      this.since = 0;
      return true;
    }
    return false;
  }

  // Pellet directions for the current level (fills and returns out[]).
  pattern(dir, out) {
    out.length = 0;
    basis(dir, _a, _b);
    const add = (x, y) => out.push(dir.clone().addScaledVector(_a, x).addScaledVector(_b, y).normalize());
    const d = THREE.MathUtils.degToRad(T.guns.spreadDeg);
    switch (LEVELS[this.level]) {
      case 'double': add(-d * 0.5, 0); add(d * 0.5, 0); break;
      case 'triple': add(-d, 0); add(0, 0); add(d, 0); break;
      case 'scatter': {
        add(0, 0); // always one pellet dead straight along the aim line, so scatter never costs an aimed hit
        const cone = THREE.MathUtils.degToRad(T.guns.scatterDeg);
        for (let i = 1; i < T.guns.scatterPellets; i++) {
          const r = cone * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
          add(Math.cos(a) * r, Math.sin(a) * r);
        }
        break;
      }
      default: add(0, 0);
    }
    return out;
  }

  // Muzzle flash, recoil, sound, sparks. One per trigger pull.
  fireFx(dir, combo) {
    if (this.weapon === 'grenade') playSample('grenade', { gain: 0.9, rate: 0.95 + Math.random() * 0.1 });
    else playShot();
    this.flashT = FLASH_TIME;
    this.flash.visible = true;
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.scale.setScalar((0.1 + Math.random() * 0.06) * (this.level >= 3 ? 1.6 : 1));
    this.recoil = 1;
    this.muzzle.getWorldPosition(this._muzzleWorld);
    const m = this._muzzleWorld;
    const c = bulletColor(combo);
    this.flash.material.color.copy(c).lerp(_white, 0.5);
    for (let i = 0; i < 6; i++) {
      this.particles.emit(m.x, m.y, m.z,
        dir.x * 3 + (Math.random() - 0.5) * 1.5, dir.y * 3 + (Math.random() - 0.5) * 1.5, dir.z * 3 + (Math.random() - 0.5) * 1.5,
        c, 0.03, 0.12, 6);
    }
  }

  // One visible bullet. origin/dir: aim ray. hitDist: distance to what it hit, or null.
  bullet(origin, dir, hitDist, combo) {
    this.muzzle.getWorldPosition(this._muzzleWorld);
    this._end.copy(origin).addScaledVector(dir, hitDist ?? MAX_RANGE);
    this.bullets.add(this._muzzleWorld, this._end, combo);
  }

  startBeam() {
    this.beamT = T.guns.beamTime;
    this.beamHits = 0;
    this.recoil = 1;
  }

  // Place and animate the beam from the muzzle along dir. Returns false once it ends.
  updateBeam(dt, t, dir, combo) {
    this.beamT -= dt;
    const m = this.beamMesh;
    if (this.beamT <= 0) { m.visible = false; return false; }
    this.muzzle.getWorldPosition(this._muzzleWorld);
    const life = 1 - this.beamT / T.guns.beamTime;
    const env = Math.min(1, life * 12) * Math.min(1, this.beamT * 8); // snap on, quick fade at the end
    const r = T.guns.beamRadius * (0.85 + 0.15 * Math.sin(t * 60));
    // Basis: y along the beam, x sideways (facing the camera), z toward the camera.
    this.camera.getWorldPosition(_a).sub(this._muzzleWorld);
    _b.crossVectors(dir, _a).normalize();
    _a.crossVectors(_b, dir);
    m.matrix.makeBasis(_b.multiplyScalar(r * 2 * env), _c.copy(dir).multiplyScalar(MAX_RANGE), _a);
    m.matrix.setPosition(this._muzzleWorld);
    m.matrixWorldNeedsUpdate = true;
    const u = m.material.uniforms;
    u.uTime.value = t;
    u.uAlpha.value = env;
    u.uLen.value = MAX_RANGE;
    bulletColor(combo, u.uColor.value);
    m.visible = true;
    this.recoil = Math.max(this.recoil, 0.5 + Math.random() * 0.3); // shudder while firing
    // Sparkles streaming down the beam.
    const c = u.uColor.value, o = this._muzzleWorld;
    for (let i = 0; i < 6; i++) {
      const d = 1 + Math.random() * 35, j = r * (1 + d / 20);
      this.particles.emit(o.x + dir.x * d + (Math.random() - 0.5) * j, o.y + dir.y * d + (Math.random() - 0.5) * j, o.z + dir.z * d + (Math.random() - 0.5) * j,
        dir.x * 30, dir.y * 30, dir.z * 30, i % 2 ? c : _white, 0.08 + d * 0.01, 0.25, 0);
    }
    return true;
  }

  // Aim assists. origin/dir = the aim ray, dist = distance to what it would hit (or null).
  updateSights(origin, dir, dist) {
    const S = T.sights, far = dist ?? 25;
    this.sight.visible = S.dot;
    this.dot.visible = S.dot && this.beamT <= 0;
    if (this.dot.visible) {
      this.dot.position.copy(origin).addScaledVector(dir, far);
      this.camera.getWorldPosition(_a);
      this.dot.scale.setScalar(Math.max(0.05, this.dot.position.distanceTo(_a) * 0.012)); // ~0.7 deg, any distance
    }
    this.laser.visible = S.laser && this.beamT <= 0;
    if (this.laser.visible) {
      this.muzzle.getWorldPosition(this._muzzleWorld);
      _b.copy(origin).addScaledVector(dir, dist ?? 60);
      const len = this._muzzleWorld.distanceTo(_b);
      this.laser.position.copy(this._muzzleWorld);
      this.laser.lookAt(_b);
      this.laser.scale.set(0.0025, 0.0025, len);
    }
  }

  // One trigger pull on a power-up uses one shot.
  // Drop back to the tier below (thumbstick click), keeping the shots left; from single to the base gun.
  dropTier() {
    if (this.level <= 0) return false;
    const a = this.ammo;
    this.setLevel(this.level - 1);
    if (this.level > 0) this.ammo = a;
    return true;
  }

  spend() { if (this.level > 0) this.ammo = Math.max(0, this.ammo - 1); }

  update(dt, t = 0) {
    // Out of ammo: back to the base gun once the last shot (or beam) is done.
    if (this.level > 0 && this.ammo <= 0 && this.beamT <= 0) this.setLevel(0);
    // Power-up glow: bright when full, fading as the ammo runs down, flickering on the last 5 shots.
    const f = this.level > 0 ? Math.max(0, this.ammo / T.guns.ammo) : 0;
    const flick = this.level > 0 && this.ammo <= 5 ? 0.55 + 0.45 * Math.sin(t * 22) : 1;
    this.halo.visible = f > 0;
    this.halo.material.opacity = (0.25 + 0.75 * f) * flick * 0.8;
    this.halo.material.color.copy(this.glow.color);
    this.halo.scale.setScalar(0.3 + 0.25 * f);
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
    this.recoil = Math.max(0, this.recoil - dt * 14);
    this.model.position.z = this.recoil * 0.035;
    this.model.rotation.x = this.recoil * 0.18;
  }
}
