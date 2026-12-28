import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Walkable cove: a circle on the sand. Head position is clamped inside it.
export const WALK_CENTER = new THREE.Vector2(0, 1);
// How far from WALK_CENTER you can walk; a level can widen it (env.walkRadius, set by the director).
// A level can also give a floor height (env.floor(x, z), e.g. the city's rooftops over a street far
// below): you stand on it, fall off its edges, and can't walk into anything more than a step higher.
export const WALK = { radius: 7, floor: null };
export const floorAt = (x, z) => (WALK.floor ? WALK.floor(x, z) : 0);
const STEP = 0.45; // m you can step up without jumping

const MOVE_SPEED = 2.5; // m/s
const SNAP_ANGLE = Math.PI / 6;
const DESKTOP_EYE = 1.6;
const ARC_POINTS = 40;

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export class Player {
  constructor(renderer, camera, scene) {
    this.renderer = renderer;
    this.camera = camera;
    this.rig = new THREE.Group();
    scene.add(this.rig);
    this.rig.add(camera);
    camera.position.set(0, DESKTOP_EYE, 0);
    this.rig.position.set(0, 0, 3);

    this.yaw = 0;
    this.pitch = 0;
    this.keys = new Set();
    this.locked = false;
    this.inXR = false;

    // One hand per side. Each has a gun anchor: child of the camera on desktop,
    // child of that controller in XR. Triggers are edge-detected (semi-auto).
    this.hands = { right: makeHand('right'), left: makeHand('left') };
    this._attachGunsDesktop();
    this._mouse = { right: false, left: false };

    // Floating
    this.airborne = false;
    this.fuel = 1; // flying fuel (0..1): drains while you fly, refilled by FUEL pickups
    this.vy = 0;
    this.headVel = 0;
    this._prevH = null;
    this.standH = 0;
    this.crouchMin = 0;
    this._pushing = false;
    this.glide = 1; // 0 = tucked, 1 = arms fully out (for HUD/debug)

    this.controllers = [];
    this.right = null; // { controller, source }
    this.left = null;
    this._setupXR(scene);
    this._setupDesktop();
    this._setupTeleport(scene);
  }

  // ---------- desktop ----------
  _attachGunsDesktop() {
    for (const h of Object.values(this.hands)) {
      this.camera.add(h.anchor);
      h.anchor.position.set(h.name === 'right' ? 0.22 : -0.22, -0.22, -0.45);
      h.anchor.rotation.set(0, 0, 0);
    }
  }

  _setupDesktop() {
    const el = this.renderer.domElement;
    const start = document.getElementById('start');
    const cross = document.getElementById('crosshair');
    start.addEventListener('click', () => el.requestPointerLock());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      start.classList.toggle('hidden', this.locked || this.inXR);
      cross.classList.toggle('hidden', !this.locked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch -= e.movementY * 0.0022;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch));
    });
    // Left click = right gun, right click = left gun.
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this._mouse.right = true;
      if (e.button === 2) this._mouse.left = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this._mouse.right = false;
      if (e.button === 2) this._mouse.left = false;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat) this._jumpKey = true;
      this.keys.add(e.code);
    });
    document.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  // ---------- XR ----------
  _setupXR() {
    const xr = this.renderer.xr;
    for (let i = 0; i < 2; i++) {
      const controller = xr.getController(i);
      this.rig.add(controller);
      const entry = { controller, source: null, prevX: 0 };
      this.controllers.push(entry);
      controller.addEventListener('connected', (e) => {
        entry.source = e.data;
        const hand = e.data.handedness === 'left' ? this.hands.left : this.hands.right;
        if (hand.name === 'left') this.left = entry;
        else this.right = entry;
        hand.entry = entry;
        controller.add(hand.anchor);
        hand.anchor.position.set(0, 0, 0);
      });
      controller.addEventListener('disconnected', () => {
        if (this.right === entry) this.right = null;
        if (this.left === entry) this.left = null;
        for (const h of Object.values(this.hands)) if (h.entry === entry) h.entry = null;
        entry.source = null;
      });
    }
    xr.addEventListener('sessionstart', () => {
      this.inXR = true;
      this._prevH = null;
      document.getElementById('start').classList.add('hidden');
      document.getElementById('crosshair').classList.add('hidden');
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(0, 0, 0);
    });
    xr.addEventListener('sessionend', () => {
      this.inXR = false;
      this.right = this.left = null;
      for (const h of Object.values(this.hands)) h.entry = null;
      this.camera.position.set(0, DESKTOP_EYE, 0);
      this._attachGunsDesktop();
      document.getElementById('start').classList.remove('hidden');
    });
  }

  _setupTeleport(scene) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    this.arc = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x66ffff, transparent: true, opacity: 0.8 }));
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    scene.add(this.arc);
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.25, 0.32, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x66ffff, transparent: true, opacity: 0.9 }),
    );
    this.marker.visible = false;
    scene.add(this.marker);
    this.teleportAiming = false;
    this.teleportTarget = new THREE.Vector3();
  }

  // ---------- aim + haptics (used by the gun) ----------
  // Aim ray of a hand's gun. On desktop both guns aim at the crosshair.
  getAim(origin, dir, hand = this.hands.right) {
    if (this.inXR) {
      hand.anchor.getWorldPosition(origin);
      hand.anchor.getWorldQuaternion(_q);
      dir.set(0, 0, -1).applyQuaternion(_q);
    } else {
      this.camera.getWorldPosition(origin);
      this.camera.getWorldDirection(dir);
    }
  }

  haptic(intensity, ms, hand = this.hands.right) {
    const act = hand.entry?.source?.gamepad?.hapticActuators?.[0];
    if (act?.pulse) act.pulse(intensity, ms);
  }

  // ---------- per-frame ----------
  update(dt) {
    if (this.inXR) this._updateXR(dt);
    else this._updateDesktop(dt);
    for (const h of Object.values(this.hands)) {
      const down = this.inXR ? !!h.entry?.source?.gamepad?.buttons[0]?.pressed : this._mouse[h.name];
      h.triggerPressed = down && !h.triggerDown;
      h.triggerDown = down;
      // Grip (the button under the middle finger; desktop: hold G for the right hand) places wedges.
      const grip = this.inXR ? !!h.entry?.source?.gamepad?.buttons[1]?.pressed : h.name === 'right' && this.keys.has('KeyG');
      h.gripPressed = grip && !h.gripDown;
      h.gripReleased = !grip && h.gripDown;
      h.gripDown = grip;
      // Thumbstick click (desktop: Q = left gun, E = right gun) drops that gun back a tier.
      const stick = this.inXR ? !!h.entry?.source?.gamepad?.buttons[3]?.pressed : this.keys.has(h.name === 'right' ? 'KeyE' : 'KeyQ');
      h.stickPressed = stick && !h.stickDown;
      h.stickDown = stick;
      // Hand velocity.
      h.anchor.getWorldPosition(_v);
      if (h.hasPrev && dt > 0) h.vel.subVectors(_v, h.pos).divideScalar(dt);
      h.pos.copy(_v);
      h.hasPrev = true;
    }
    this._updateFloat(dt);
    this._floor(dt);
  }

  // Rooftops (levels with env.floor): walls block, and walking off an edge drops you.
  _floor() {
    const r = this.rig.position;
    this.camera.getWorldPosition(_v);
    if (!WALK.floor) { this._px = _v.x; this._pz = _v.z; return; }
    let f = WALK.floor(_v.x, _v.z);
    if (f > r.y + STEP && this._px !== undefined) { // a wall: back to where you were
      r.x += this._px - _v.x;
      r.z += this._pz - _v.z;
      f = WALK.floor(this._px, this._pz);
    } else { this._px = _v.x; this._pz = _v.z; }
    if (!this.airborne) {
      if (f < r.y - 0.05) { this.airborne = true; this.vy = Math.min(this.vy, 0); } // off the edge
      else r.y = f; // a small step up (or flat)
    }
  }

  // ---------- floating ----------
  // Launch from head-height velocity (a knee bend then a quick push up, no real
  // jump needed). In the air: low gravity, and the glide depends on how far the
  // hands are from the chest (a sphere, so direction doesn't matter).
  _updateFloat(dt) {
    const F = T.float;
    if (dt <= 0) return;
    if (this.inXR) {
      const h = this.camera.position.y; // head height above the floor (local-floor space)
      if (this._prevH === null) { this._prevH = h; this._warm = 1; }
      let v = (h - this._prevH) / dt;
      this._prevH = h;
      if (this._warm > 0 || Math.abs(v) > 5) {
        // First second of a session (pose settling) or a tracking jump: just calibrate.
        this._warm -= dt;
        v = 0;
        this.headVel = 0;
        this.standH = this.crouchMin = h;
      }
      this.headVel += (v - this.headVel) * Math.min(1, dt * 25);
      if (h > this.standH) this.standH = h;
      else this.standH -= dt * 0.01; // slowly re-calibrates if the player sits/kneels
      this.crouchMin = Math.min(this.crouchMin, h);
      this.crouchMin += (h - this.crouchMin) * Math.min(1, dt * 1.5); // crouch "memory" fades in ~0.7 s
      // A push starts when the head rises fast out of a crouch. Measure its peak
      // speed, then launch as it eases off, so a harder push goes higher.
      if (!this.airborne) {
        if (!this._pushing && this.headVel > F.launchVel && this.standH - this.crouchMin > F.crouchDepth) {
          this._pushing = true;
          this._pushPeak = this.headVel;
          this._pushT = 0;
        }
        if (this._pushing) {
          this._pushPeak = Math.max(this._pushPeak, this.headVel);
          this._pushT += dt;
          if (this.headVel < this._pushPeak * 0.8 || this._pushT > 0.3) {
            this._pushing = false;
            this._launch(F.launchBase + F.launchGain * (this._pushPeak - F.launchVel));
          }
        }
      }
    } else if (this._jumpKey && !this.airborne) {
      this._launch(6);
    } else if (this._jumpKey && (!T.fuel.enabled || this.fuel > 0)) {
      this.vy = Math.min(Math.max(this.vy, 0) + F.flapDesktop, F.flapMaxVy); // desktop flap: Space in the air
      if (T.fuel.enabled) this.fuel = Math.max(0, this.fuel - T.fuel.desktopFlap);
    }
    this._jumpKey = false;
    this._updateFlap(dt);
    if (!this.airborne) return;

    // Glide amount from the hand-to-chest distance.
    let ext = 1;
    if (this.inXR) {
      this.camera.getWorldPosition(_v);
      _v.y -= 0.3; // chest is ~30 cm below the eyes
      let sum = 0, n = 0;
      for (const hand of Object.values(this.hands)) {
        if (!hand.entry) continue;
        sum += hand.pos.distanceTo(_v);
        n++;
      }
      if (n) ext = THREE.MathUtils.clamp((sum / n - F.chestIn) / (F.chestOut - F.chestIn), 0, 1);
    } else if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) ext = 0;
    this.glide = ext;

    // Flying burns fuel; with none left the arms can't hold you up: you float down at fuel.emptyFall.
    const empty = T.fuel.enabled && this.fuel <= 0;
    if (T.fuel.enabled) this.fuel = Math.max(0, this.fuel - T.fuel.drain * dt);
    // Rising uses low gravity (launch height comes from the push); the arms only shape the fall.
    const g = this.vy > 0 ? F.gravityRise : THREE.MathUtils.lerp(F.gravityTucked, F.gravityGlide, ext);
    let maxFall = THREE.MathUtils.lerp(F.fallTucked, F.fallGlide, ext);
    if (empty) maxFall = Math.max(maxFall, T.fuel.emptyFall);
    this.vy = Math.max(this.vy - g * dt, -maxFall);
    this._prevY = this.rig.position.y;
    this.rig.position.y += this.vy * dt;
    if (this.rig.position.y > F.maxHeight) { this.rig.position.y = F.maxHeight; this.vy = Math.min(this.vy, 0); }
    this.camera.getWorldPosition(_v);
    const floor = floorAt(_v.x, _v.z);
    const wasAbove = this._prevY === undefined || this._prevY >= floor - STEP; // else it's a wall, not a landing
    if (this.rig.position.y <= floor && this.vy <= 0 && wasAbove) {
      this.rig.position.y = floor;
      this.vy = 0;
      this.airborne = false;
      this.crouchMin = this.standH; // landing dip shouldn't relaunch
      for (const hand of Object.values(this.hands)) this.haptic(0.4, 40, hand);
    }
  }

  // Flapping: in the air, a downstroke of the arms (hand speed relative to the
  // head, so the body's own rise/fall doesn't count) adds lift. Faster strokes
  // add more, so hard flapping climbs; stop and you glide down.
  _updateFlap(dt) {
    const F = T.float;
    this.camera.getWorldPosition(_v);
    let lift = 0;
    for (const hand of Object.values(this.hands)) {
      const rel = hand.pos.y - _v.y;
      const ok = this.inXR && hand.entry && hand.flapPrev !== undefined;
      const v = ok ? (rel - hand.flapPrev) / dt : 0;
      hand.flapPrev = rel;
      hand.flapVel = (hand.flapVel || 0) + (v - (hand.flapVel || 0)) * Math.min(1, dt * 30);
      if (!this.airborne || Math.abs(v) > 12) continue; // tracking glitch guard
      const down = -hand.flapVel - F.flapMin;
      if (down > 0) lift += F.flapGain * down;
    }
    if (T.fuel.enabled && this.fuel <= 0) lift = 0; // out of fuel: flapping does nothing
    if (lift > 0 && this.vy < F.flapMaxVy) {
      if (T.fuel.enabled) this.fuel = Math.max(0, this.fuel - lift * dt * T.fuel.flapCost);
      this.vy = Math.min(F.flapMaxVy, Math.max(this.vy, -1) + lift * dt); // a stroke also arrests a fall
      this.flapping = 0.25;
    }
    this.flapping = Math.max(0, (this.flapping || 0) - dt);
  }

  _launch(vy) {
    this.airborne = true;
    this.vy = Math.min(T.float.launchMax, vy);
    this.teleportAiming = false;
    this.arc.visible = this.marker.visible = false;
    for (const hand of Object.values(this.hands)) this.haptic(0.7, 80, hand);
  }

  _updateDesktop(dt) {
    this.rig.rotation.y = this.yaw;
    this.camera.rotation.set(this.pitch, 0, 0);
    let f = 0, s = 0;
    if (this.keys.has('KeyW')) f += 1;
    if (this.keys.has('KeyS')) f -= 1;
    if (this.keys.has('KeyD')) s += 1;
    if (this.keys.has('KeyA')) s -= 1;
    if (f || s) {
      const len = Math.hypot(f, s);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      const dx = (s * cos - f * sin) / len;
      const dz = (-s * sin - f * cos) / len;
      const sp = MOVE_SPEED * (this.airborne ? T.float.airMoveBoost : 1);
      this.rig.position.x += dx * sp * dt;
      this.rig.position.z += dz * sp * dt;
    }
    this._clampToCove();
  }

  _updateXR(dt) {
    const left = this.left?.source?.gamepad;
    const right = this.right?.source?.gamepad;

    // Left stick: smooth locomotion relative to head yaw.
    if (left) {
      const x = left.axes[2] || 0, y = left.axes[3] || 0;
      if (Math.abs(x) > 0.15 || Math.abs(y) > 0.15) {
        this.camera.getWorldDirection(_v);
        _v.y = 0;
        _v.normalize();
        _v2.crossVectors(_v, UP); // right
        const sp = MOVE_SPEED * (this.airborne ? T.float.airMoveBoost : 1);
        this.rig.position.addScaledVector(_v, -y * sp * dt);
        this.rig.position.addScaledVector(_v2, x * sp * dt);
      }
    }

    if (right) {
      const x = right.axes[2] || 0, y = right.axes[3] || 0;

      // Right stick forward: aim teleport arc; release to jump.
      if (y < -0.7 && !this.airborne) this.teleportAiming = true;
      if (this.teleportAiming) {
        this._updateArc();
        if (Math.abs(y) < 0.3) {
          this._teleport(this.teleportTarget);
          this.teleportAiming = false;
        }
      }
      this.arc.visible = this.marker.visible = this.teleportAiming;

      // Right stick sideways: snap turn (edge-triggered).
      if (!this.teleportAiming) {
        const prev = this.right.prevX;
        if (x > 0.7 && prev <= 0.7) this._snapTurn(-SNAP_ANGLE);
        if (x < -0.7 && prev >= -0.7) this._snapTurn(SNAP_ANGLE);
      }
      this.right.prevX = x;
    }
    this._clampToCove();
  }

  _updateArc() {
    const pos = this.arc.geometry.attributes.position;
    const o = _v, d = _v2;
    this.getAim(o, d);
    const speed = 9, g = 9.8;
    let landed = false;
    let last = 0;
    for (let i = 0; i < ARC_POINTS; i++) {
      const t = i * 0.04;
      const px = o.x + d.x * speed * t;
      let py = o.y + d.y * speed * t - 0.5 * g * t * t;
      const pz = o.z + d.z * speed * t;
      const fy = floorAt(px, pz);
      if (!landed && py <= fy) {
        landed = true;
        py = fy;
        this.teleportTarget.set(px, fy, pz);
      }
      if (landed) {
        pos.setXYZ(i, this.teleportTarget.x, this.teleportTarget.y, this.teleportTarget.z);
      } else {
        pos.setXYZ(i, px, py, pz);
        last = i;
      }
    }
    if (!landed) this.teleportTarget.set(pos.getX(last), 0, pos.getZ(last));
    clampXZ(this.teleportTarget);
    this.teleportTarget.y = floorAt(this.teleportTarget.x, this.teleportTarget.z);
    pos.needsUpdate = true;
    this.marker.position.set(this.teleportTarget.x, this.teleportTarget.y + 0.02, this.teleportTarget.z);
  }

  _teleport(target) {
    this.camera.getWorldPosition(_v);
    this.rig.position.x += target.x - _v.x;
    this.rig.position.z += target.z - _v.z;
    if (WALK.floor && !this.airborne) this.rig.position.y = target.y; // onto another roof
    this._px = undefined;
  }

  _snapTurn(angle) {
    this.camera.getWorldPosition(_v);
    this.rig.position.sub(_v).applyAxisAngle(UP, angle).add(_v);
    this.rig.rotation.y += angle;
  }

  _clampToCove() {
    this.camera.getWorldPosition(_v);
    const dx = _v.x - WALK_CENTER.x, dz = _v.z - WALK_CENTER.y;
    const d = Math.hypot(dx, dz);
    if (d > WALK.radius) {
      const k = (d - WALK.radius) / d;
      this.rig.position.x -= dx * k;
      this.rig.position.z -= dz * k;
    }
  }
}

function makeHand(name) {
  return {
    name,
    anchor: new THREE.Group(),
    entry: null,
    triggerDown: false,
    triggerPressed: false,
    gripDown: false,
    gripPressed: false,
    gripReleased: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    hasPrev: false,
  };
}

function clampXZ(p) {
  const dx = p.x - WALK_CENTER.x, dz = p.z - WALK_CENTER.y;
  const d = Math.hypot(dx, dz);
  if (d > WALK.radius) {
    p.x = WALK_CENTER.x + (dx / d) * WALK.radius;
    p.z = WALK_CENTER.y + (dz / d) * WALK.radius;
  }
}
