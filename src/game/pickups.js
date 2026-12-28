import * as THREE from 'three';
import { T } from './tuning.js';
import { gunShape } from './gun.js';
import { playSample } from '../core/audio.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Floating pickups. They fly in from the horizon, hover in front of the player
// (bobbing, spinning, sparkling) for a while, then leave. Shoot one to collect
// it. A collected gun flies to the gun that shot it and upgrades it.
const _a = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _q = new THREE.Quaternion();
const GOLD = new THREE.Color(1, 0.85, 0.3);

function haloMaterial(color) {
  return new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 });
}

// Per-kind look. Each returns { group, scale } where scale = world size multiplier.
const KINDS = {
  gun: {
    radius: 0.7,
    color: GOLD,
    build() {
      const g = new THREE.Group();
      const model = gunShape(new THREE.MeshBasicMaterial({ color: 0xffcc33 }), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      model.scale.setScalar(5);
      model.position.z = 0.4; // centre the pistol on the group origin
      g.add(model);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 6, 40), haloMaterial(GOLD));
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.025, 6, 40), haloMaterial(new THREE.Color(1, 0.5, 1)));
      g.add(ring, ring2);
      g.userData = { model, rings: [ring, ring2] };
      return g;
    },
  },
};
// Weapon drops ('gun:scatter', 'gun:beam', ...): the same gold gun, but with the weapon's name
// floating over it and hotter rings, so you can tell them from a plain one-step upgrade.
function labelSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 88px system-ui, sans-serif';
  g.shadowColor = '#' + color.getHexString();
  g.shadowBlur = 22;
  g.fillStyle = '#ffffff';
  g.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(2.0, 0.5, 1);
  sp.position.y = 1.25;
  return sp;
}
export function weaponKind(weapon, ringColor) {
  const color = new THREE.Color(ringColor);
  return {
    radius: 0.8,
    color,
    build() {
      const g = KINDS.gun.build();
      g.userData.rings[0].material = haloMaterial(color);
      g.userData.rings[1].material = haloMaterial(new THREE.Color(1, 1, 1));
      g.userData.rings[0].scale.setScalar(1.15);
      g.add(labelSprite(weapon.toUpperCase(), color));
      return g;
    },
  };
}
KINDS['gun:double'] = weaponKind('double', 0x60ff90);
KINDS['gun:triple'] = weaponKind('triple', 0xc0ff40);
KINDS['gun:scatter'] = weaponKind('scatter', 0x40e0ff);
KINDS['gun:beam'] = weaponKind('beam', 0xff50e0);
KINDS['gun:grenade'] = weaponKind('grenade', 0xffa030);
KINDS['gun:trap'] = weaponKind('trap', 0x70ffb0);

// Connect power-up (internally "clap"): two glowing open hands meeting palm to palm, labelled "CONNECT".
function handGeometry() {
  const parts = [new THREE.BoxGeometry(0.34, 0.4, 0.08)]; // palm
  for (let i = 0; i < 4; i++) parts.push(new THREE.BoxGeometry(0.07, 0.26 - Math.abs(i - 1.5) * 0.04, 0.07).translate(-0.12 + i * 0.08, 0.32, 0));
  parts.push(new THREE.BoxGeometry(0.07, 0.2, 0.07).rotateZ(0.8).translate(-0.22, 0.02, 0)); // thumb
  const g = mergeGeometries(parts);
  return g;
}
const CLAPC = new THREE.Color(0.75, 0.95, 1);
KINDS.clap = {
  radius: 0.75,
  color: CLAPC,
  build() {
    const g = new THREE.Group();
    const geo = handGeometry();
    const mat = new THREE.MeshBasicMaterial({ color: 0xe8fbff });
    const glow = haloMaterial(CLAPC);
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(geo, mat);
      h.scale.set(s * 1.4, 1.4, 1.4);
      h.position.x = s * 0.14;
      h.rotation.y = s * 1.25;
      const halo = new THREE.Mesh(geo, glow);
      halo.scale.copy(h.scale).multiplyScalar(1.15);
      halo.position.copy(h.position);
      halo.rotation.copy(h.rotation);
      glow.opacity = 0.35;
      g.add(h, halo);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.035, 6, 40), haloMaterial(CLAPC));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.02, 6, 40), haloMaterial(new THREE.Color(1, 1, 1)));
    g.add(ring, ring2, labelSprite('CONNECT', CLAPC));
    g.userData = { rings: [ring, ring2] };
    return g;
  },
};

function heartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(-0.1, -0.35, -0.5, -0.15, -0.5, 0.15);
  s.bezierCurveTo(-0.5, 0.45, -0.12, 0.55, 0, 0.3);
  s.bezierCurveTo(0.12, 0.55, 0.5, 0.45, 0.5, 0.15);
  s.bezierCurveTo(0.5, -0.15, 0.1, -0.35, 0, -0.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2, curveSegments: 10 });
  g.center();
  return g;
}
// Freeze bomb: an icy six-pointed snowflake star, labelled "FREEZE".
const ICEC = new THREE.Color(0.6, 0.9, 1);
KINDS.freeze = {
  radius: 0.7,
  color: ICEC,
  build() {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xd8f4ff });
    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.09, 0.09), mat);
      arm.rotation.z = (i * Math.PI) / 3;
      g.add(arm);
      for (const s of [-1, 1]) for (const b of [-1, 1]) {
        const barb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.05), mat);
        barb.position.set(s * 0.32, 0, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), arm.rotation.z);
        barb.rotation.z = arm.rotation.z + s * b * 0.8;
        g.add(barb);
      }
    }
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), haloMaterial(ICEC));
    glow.material.opacity = 0.3;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.03, 6, 40), haloMaterial(ICEC));
    g.add(glow, ring, labelSprite('FREEZE', ICEC));
    return g;
  },
};
// Nuke: a glowing core with three radiation fins, labelled "NUKE".
const NUKEC = new THREE.Color(1, 0.85, 0.25);
KINDS.nuke = {
  radius: 0.75,
  color: NUKEC,
  build() {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: 0x221a00 })));
    const fin = new THREE.MeshBasicMaterial({ color: 0xffd23a, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + Math.PI / 2;
      const m = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.55, 16, 1, a - 0.5, 1.0), fin);
      g.add(m);
    }
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.66, 16, 12), haloMaterial(NUKEC));
    glow.material.opacity = 0.35;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.035, 6, 40), haloMaterial(NUKEC));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.025, 6, 40), haloMaterial(new THREE.Color(1, 0.4, 0.1)));
    g.add(glow, ring, ring2, labelSprite('NUKE', NUKEC));
    g.userData = { rings: [ring, ring2] };
    return g;
  },
};
// Flying fuel: a glowing canister with bands and a "FUEL" label.
const AMBER = new THREE.Color(1, 0.7, 0.2);
KINDS.fuel = {
  radius: 0.7,
  color: AMBER,
  build() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.75, 16), new THREE.MeshBasicMaterial({ color: 0xffb43a }));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.16, 12).translate(0, 0.45, 0), new THREE.MeshBasicMaterial({ color: 0x553311 }));
    g.add(body, cap);
    for (const y of [-0.22, 0.22]) g.add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 6, 24).rotateX(Math.PI / 2).translate(0, y, 0), new THREE.MeshBasicMaterial({ color: 0x3a1a00 })));
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), haloMaterial(AMBER));
    glow.material.opacity = 0.3;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.03, 6, 40), haloMaterial(AMBER));
    g.add(glow, ring, labelSprite('FUEL', AMBER));
    return g;
  },
};
const PINK = new THREE.Color(1, 0.25, 0.45);
KINDS.heart = {
  radius: 0.65,
  color: PINK,
  build() {
    const g = new THREE.Group();
    const heart = new THREE.Mesh(heartGeometry(), new THREE.MeshBasicMaterial({ color: 0xff3a6e }));
    heart.scale.setScalar(1.1);
    const glow = new THREE.Mesh(heartGeometry(), haloMaterial(new THREE.Color(1, 0.3, 0.5)));
    glow.scale.setScalar(1.45);
    glow.material.opacity = 0.35;
    g.add(heart, glow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.03, 6, 40), haloMaterial(PINK));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.02, 6, 40), haloMaterial(new THREE.Color(1, 0.8, 0.9)));
    g.add(ring, ring2);
    g.userData = { rings: [ring, ring2], pulse: [heart, glow] };
    return g;
  },
};

// Shield: a glowing hexagonal energy plate with a bright rim, labelled SHIELD.
const SHIELDC = new THREE.Color(1.0, 0.85, 0.25);
KINDS.shield = {
  radius: 0.7,
  color: SHIELDC,
  build() {
    const g = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2208 }));
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.5, 6).translate(0, 0, 0.035), haloMaterial(SHIELDC));
    face.material.opacity = 0.55;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.035, 4, 6).rotateZ(Math.PI / 6), haloMaterial(SHIELDC));
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.75, 6), haloMaterial(SHIELDC));
    glow.material.opacity = 0.25;
    g.add(plate, face, rim, glow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.03, 6, 40), haloMaterial(SHIELDC));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.02, 6, 40), haloMaterial(new THREE.Color(1, 0.95, 0.7)));
    g.add(ring, ring2, labelSprite('SHIELD', SHIELDC));
    g.userData = { rings: [ring, ring2], pulse: [face, glow] };
    return g;
  },
};

export function registerPickupKind(name, def) { KINDS[name] = def; }

export class Pickups {
  constructor(scene, particles, player) {
    this.scene = scene;
    this.particles = particles;
    this.player = player;
    this.list = [];
    this.pools = new Map(); // kind -> unused groups
    this.timers = {}; // kind -> seconds until next spawn
    this.onCollect = null; // (pickup, hand) => void, called when the fly-in animation lands
  }

  has(kind) { return kind in KINDS; }

  _group(kind) {
    const pool = this.pools.get(kind) || [];
    this.pools.set(kind, pool);
    const g = pool.pop() || KINDS[kind].build();
    g.visible = true;
    g.scale.setScalar(1);
    this.scene.add(g);
    return g;
  }

  // side: spread a pair apart (radians of yaw, e.g. -0.3 / +0.3 around the same direction).
  spawn(kind, side = 0, baseYaw = null) {
    const r = this.player.rig.position;
    const yaw = (baseYaw ?? this.player.yaw + (Math.random() - 0.5) * 1.2) + side; // roughly where the player faces
    const dist = 7 + Math.random() * 5;
    const hover = new THREE.Vector3(r.x - Math.sin(yaw) * dist, r.y + 2.5 + Math.random() * 2.5, r.z - Math.cos(yaw) * dist);
    const pos = hover.clone().add(_a.set(-Math.sin(yaw) * 50, 15, -Math.cos(yaw) * 50));
    const p = { kind, def: KINDS[kind], pos, hover, t: 0, stay: T.pickups.stay, state: 'in', group: this._group(kind), phase: Math.random() * 6 };
    p.group.position.copy(pos);
    this.list.push(p);
    return p;
  }

  // Ray test, like crystals (aim assist included). Returns { p, t } or null.
  raycast(o, d) {
    let best = null, bestT = Infinity;
    for (const p of this.list) {
      if (p.state === 'fly') continue;
      _a.subVectors(p.pos, o);
      const t = _a.dot(d);
      if (t < 0 || t > bestT) continue;
      const r = p.def.radius + t * T.aimAssist;
      if (_a.lengthSq() - t * t < r * r) { best = p; bestT = t; }
    }
    return best ? { p: best, t: bestT } : null;
  }

  // Shot: start the fly-to-hand animation.
  collect(p, hand) {
    p.state = 'fly';
    p.t = 0;
    p.from = p.pos.clone();
    p.hand = hand;
    playSample('pickup', { gain: 0.9 });
    for (let i = 0; i < 30; i++) {
      _a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 3);
      this.particles.emit(p.pos.x, p.pos.y, p.pos.z, _a.x, _a.y, _a.z, p.def.color, 0.2, 0.6, 2);
    }
  }

  clear() {
    for (const p of this.list) this._release(p);
    this.list.length = 0;
  }

  _release(p) {
    p.group.visible = false;
    this.scene.remove(p.group);
    this.pools.get(p.kind).push(p.group);
  }

  update(dt, t) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      const g = p.group;
      p.t += dt;
      if (p.state === 'fly') {
        // Arc from where it was shot to the hand, shrinking to gun size, then land.
        const f = Math.min(1, p.t / T.pickups.flyTime);
        const e = f * f * (3 - 2 * f);
        p.hand.anchor.getWorldPosition(_hand);
        p.pos.lerpVectors(p.from, _hand, e);
        p.pos.y += Math.sin(f * Math.PI) * 1.2;
        g.position.copy(p.pos);
        p.hand.anchor.getWorldQuaternion(_q);
        g.quaternion.slerp(_q, Math.min(1, dt * 10));
        g.scale.setScalar(THREE.MathUtils.lerp(1, 0.2, e));
        if (g.userData.rings) for (const r of g.userData.rings) r.visible = f < 0.6;
        if (f >= 1) {
          this.list.splice(i, 1);
          this._release(p);
          if (g.userData.rings) for (const r of g.userData.rings) r.visible = true;
          this.onCollect?.(p, p.hand);
        }
        continue;
      }
      if (p.state === 'in') {
        _a.subVectors(p.hover, p.pos);
        const d = _a.length();
        if (d < 0.2) p.state = 'hover';
        else p.pos.addScaledVector(_a, Math.min(1, dt * 1.5)).addScaledVector(_a.normalize(), Math.min(d, dt * 4));
      } else if (p.state === 'hover') {
        p.stay -= dt;
        p.pos.copy(p.hover);
        p.pos.y += Math.sin(t * 1.8 + p.phase) * 0.25;
        if (p.stay <= 0) p.state = 'out';
      } else {
        p.pos.y += dt * 8;
        if (p.pos.y > 60) { this.list.splice(i, 1); this._release(p); continue; }
      }
      g.position.copy(p.pos);
      g.rotation.y += dt * 1.5;
      if (g.userData.pulse) { // heartbeat
        const b = 1 + 0.12 * Math.pow(Math.max(0, Math.sin(t * 6)), 8);
        g.userData.pulse[0].scale.setScalar(1.1 * b);
        g.userData.pulse[1].scale.setScalar(1.45 * b);
      }
      if (g.userData.rings) {
        g.userData.rings[0].rotation.x = t * 1.3 + p.phase;
        g.userData.rings[1].rotation.y = t * 1.7;
      }
      if (Math.random() < dt * 12) {
        _a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
        this.particles.emit(p.pos.x + _a.x, p.pos.y + _a.y, p.pos.z + _a.z, _a.x * 0.3, 0.4, _a.z * 0.3, p.def.color, 0.12, 0.8, 0);
      }
    }
  }
}
