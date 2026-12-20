import * as THREE from 'three';

// Walkable cove: a circle on the sand. Head position is clamped inside it.
export const WALK_CENTER = new THREE.Vector2(0, 1);
export const WALK_RADIUS = 7;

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

    // Gun anchor: child of camera on desktop, child of the right controller in XR.
    this.gunAnchor = new THREE.Group();
    this._attachGunDesktop();

    this.triggerDown = false;
    this.triggerPressed = false; // rising edge this frame
    this._prevTrigger = false;

    this.controllers = [];
    this.right = null; // { controller, source }
    this.left = null;
    this._setupXR(scene);
    this._setupDesktop();
    this._setupTeleport(scene);
  }

  // ---------- desktop ----------
  _attachGunDesktop() {
    this.camera.add(this.gunAnchor);
    this.gunAnchor.position.set(0.22, -0.22, -0.45);
    this.gunAnchor.rotation.set(0, 0, 0);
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
    document.addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 0) this._mouseDown = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this._mouseDown = false;
    });
    document.addEventListener('keydown', (e) => this.keys.add(e.code));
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
        if (e.data.handedness === 'left') this.left = entry;
        else {
          this.right = entry;
          controller.add(this.gunAnchor);
          this.gunAnchor.position.set(0, 0, 0);
        }
      });
      controller.addEventListener('disconnected', () => {
        if (this.right === entry) this.right = null;
        if (this.left === entry) this.left = null;
        entry.source = null;
      });
    }
    xr.addEventListener('sessionstart', () => {
      this.inXR = true;
      document.getElementById('start').classList.add('hidden');
      document.getElementById('crosshair').classList.add('hidden');
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(0, 0, 0);
    });
    xr.addEventListener('sessionend', () => {
      this.inXR = false;
      this.right = this.left = null;
      this.camera.position.set(0, DESKTOP_EYE, 0);
      this._attachGunDesktop();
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
  getAim(origin, dir) {
    if (this.inXR) {
      this.gunAnchor.getWorldPosition(origin);
      this.gunAnchor.getWorldQuaternion(_q);
      dir.set(0, 0, -1).applyQuaternion(_q);
    } else {
      this.camera.getWorldPosition(origin);
      this.camera.getWorldDirection(dir);
    }
  }

  haptic(intensity, ms) {
    const act = this.right?.source?.gamepad?.hapticActuators?.[0];
    if (act?.pulse) act.pulse(intensity, ms);
  }

  // ---------- per-frame ----------
  update(dt) {
    let trigger = false;
    if (this.inXR) trigger = this._updateXR(dt);
    else {
      this._updateDesktop(dt);
      trigger = !!this._mouseDown;
    }
    this.triggerPressed = trigger && !this._prevTrigger;
    this.triggerDown = trigger;
    this._prevTrigger = trigger;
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
      this.rig.position.x += dx * MOVE_SPEED * dt;
      this.rig.position.z += dz * MOVE_SPEED * dt;
    }
    this._clampToCove();
  }

  _updateXR(dt) {
    let trigger = false;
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
        this.rig.position.addScaledVector(_v, -y * MOVE_SPEED * dt);
        this.rig.position.addScaledVector(_v2, x * MOVE_SPEED * dt);
      }
    }

    if (right) {
      trigger = !!right.buttons[0]?.pressed;
      const x = right.axes[2] || 0, y = right.axes[3] || 0;

      // Right stick forward: aim teleport arc; release to jump.
      if (y < -0.7) this.teleportAiming = true;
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
    return trigger;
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
      if (!landed && py <= 0) {
        landed = true;
        py = 0;
        this.teleportTarget.set(px, 0, pz);
      }
      if (landed) {
        pos.setXYZ(i, this.teleportTarget.x, 0, this.teleportTarget.z);
      } else {
        pos.setXYZ(i, px, py, pz);
        last = i;
      }
    }
    if (!landed) this.teleportTarget.set(pos.getX(last), 0, pos.getZ(last));
    clampXZ(this.teleportTarget);
    pos.needsUpdate = true;
    this.marker.position.set(this.teleportTarget.x, 0.02, this.teleportTarget.z);
  }

  _teleport(target) {
    this.camera.getWorldPosition(_v);
    this.rig.position.x += target.x - _v.x;
    this.rig.position.z += target.z - _v.z;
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
    if (d > WALK_RADIUS) {
      const k = (d - WALK_RADIUS) / d;
      this.rig.position.x -= dx * k;
      this.rig.position.z -= dz * k;
    }
  }
}

function clampXZ(p) {
  const dx = p.x - WALK_CENTER.x, dz = p.z - WALK_CENTER.y;
  const d = Math.hypot(dx, dz);
  if (d > WALK_RADIUS) {
    p.x = WALK_CENTER.x + (dx / d) * WALK_RADIUS;
    p.z = WALK_CENTER.y + (dz / d) * WALK_RADIUS;
  }
}
