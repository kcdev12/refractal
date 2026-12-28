import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL, gradient } from './palette.js';
import { playSample, playFor } from '../core/audio.js';

// Bombs: FREEZE and NUKE pickups (one charge each, kept until used; a new game starts with none).
//   Freeze: the umpire's "safe" call. Cross your arms in front of your chest, then sweep them out to
//     the sides. Everything (crystals, critters, crawlers, bosses and their shots) stops dead for
//     T.bomb.freezeTime s while you keep shooting. Desktop: F.
//   Nuke: both hands above your head with both triggers held for T.bomb.nukeHold s (a ring charges up
//     over you; your guns don't fire while you hold it). A huge blast: a white flash, a shockwave
//     out to T.bomb.nukeRadius that shatters everything (one chain reaction), and T.bomb.nukeBoss hits
//     on a boss. Desktop: N.
const _head = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _a = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(1, 1, 1);
const ICE = new THREE.Color(0.6, 0.9, 1);

const additive = (color, side = THREE.FrontSide) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side });

export class Bombs {
  constructor(scene, particles, game) {
    Object.assign(this, { particles, game });
    this.freeze = 0; // charges
    this.nuke = 0;
    this.freezeT = 0; // time left frozen
    this.crossedT = -9; // when the arms were last crossed at the chest
    this.hold = 0; // nuke charge-up progress (s)
    this.chargeSnd = null;
    // nuke: the charging ring over your head, a white flash around you and a ring racing out
    this.charge = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.03, 6, 48).rotateX(Math.PI / 2), additive(new THREE.Color(1, 0.9, 0.6)));
    this.flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), additive(WHITE, THREE.BackSide));
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 6, 128).rotateX(Math.PI / 2), additive(WHITE));
    this.frost = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 96).rotateX(Math.PI / 2), additive(ICE));
    for (const m of [this.charge, this.flash, this.ring, this.frost]) { m.visible = false; m.frustumCulled = false; scene.add(m); }
    this.nukeT = -1;
    this.frostT = -1;
    this.pos = new THREE.Vector3();
    this._keys = { freeze: false, nuke: false };
    document.addEventListener('keydown', (e) => {
      if (e.repeat || e.target?.tagName === 'INPUT') return;
      if (e.code === 'KeyF') this._keys.freeze = true;
      if (e.code === 'KeyN') this._keys.nuke = true;
    });
  }

  get frozen() { return this.freezeT > 0; }

  give(kind) {
    if (kind === 'freeze') this.freeze = Math.min(T.bomb.maxFreeze, this.freeze + 1);
    else this.nuke = Math.min(T.bomb.maxNuke, this.nuke + 1);
  }

  reset() { this.freeze = this.nuke = 0; this.clear(); }

  // Both hands raised with a nuke ready: the triggers charge the nuke instead of firing.
  blocksFire() {
    const P = this.game.player;
    return P.inXR && this.nuke > 0 && this._handsUp();
  }

  _handsUp() {
    const P = this.game.player;
    P.camera.getWorldPosition(_head);
    const L = P.hands.left, R = P.hands.right;
    return !!(L.entry && R.entry && L.pos.y > _head.y + T.bomb.nukeUp && R.pos.y > _head.y + T.bomb.nukeUp);
  }

  // Hand position in the body frame: x to the right, y up from the head, z forward.
  _local(h, out) {
    _a.subVectors(h.pos, _head);
    return out.set(_a.dot(_r), _a.y, _a.dot(_f));
  }

  _detectFreeze(t) {
    const P = this.game.player;
    const L = P.hands.left, R = P.hands.right;
    if (!L.entry || !R.entry) return false;
    P.camera.getWorldPosition(_head);
    P.camera.getWorldDirection(_f);
    _f.y = 0;
    if (_f.lengthSq() < 1e-4) return false;
    _f.normalize();
    _r.crossVectors(_f, UP).normalize();
    const l = this._local(L, new THREE.Vector3()), r = this._local(R, new THREE.Vector3());
    const chest = (v) => v.y < -0.05 && v.y > -0.8;
    // crossed: each hand past the middle onto the other side, in front of the chest
    if (r.x < -0.02 && l.x > 0.02 && chest(l) && chest(r) && l.z > 0 && r.z > 0) this.crossedT = t;
    // safe: soon after, both arms swept wide to their own sides at about the same height
    const wide = T.bomb.safeWide;
    if (t - this.crossedT < T.bomb.safeWindow && r.x > wide && l.x < -wide && Math.abs(r.y - l.y) < 0.4 && r.y < 0.15 && l.y < 0.15) {
      this.crossedT = -9;
      return true;
    }
    return false;
  }

  update(dt, t) {
    const g = this.game, P = g.player;
    const live = g.director?.playing !== false && !g.over;
    const k = this._keys;
    // FREEZE
    let doFreeze = false;
    if (P.inXR) doFreeze = this._detectFreeze(t);
    else doFreeze = k.freeze;
    if (doFreeze && this.freeze > 0 && live && !this.frozen) this._freeze();
    // NUKE
    let doNuke = false;
    if (P.inXR) {
      const charging = this.nuke > 0 && live && this._handsUp() && P.hands.left.triggerDown && P.hands.right.triggerDown;
      if (charging) {
        if (this.hold === 0) this.chargeSnd = playFor('nukecharge', T.bomb.nukeHold + 0.3, { gain: 0.9, fade: 0.15 });
        this.hold += dt;
        for (const h of [P.hands.left, P.hands.right]) P.haptic(0.2 + 0.8 * Math.min(1, this.hold / T.bomb.nukeHold), 30, h);
        if (this.hold >= T.bomb.nukeHold) { doNuke = true; this.hold = 0; }
      } else if (this.hold > 0) { this.hold = 0; this.chargeSnd?.stop?.(); }
    } else doNuke = k.nuke;
    k.freeze = k.nuke = false;
    if (doNuke && this.nuke > 0 && live) this._nuke();
    this._updateCharge(t);
    this._updateFx(dt);
    if (this.freezeT > 0) {
      this.freezeT -= dt;
      // frost sparkles on a few frozen crystals
      const list = g.crystals.list;
      for (let i = 0; i < 3 && list.length; i++) {
        const c = list[(Math.random() * list.length) | 0];
        this.particles.emit(c.pos.x + (Math.random() - 0.5) * c.radius * 2, c.pos.y + (Math.random() - 0.5) * c.radius * 2, c.pos.z + (Math.random() - 0.5) * c.radius * 2, 0, 0.2, 0, i ? ICE : WHITE, 0.12, 0.5, 0);
      }
    }
  }

  _updateCharge(t) {
    const m = this.charge;
    m.visible = this.hold > 0;
    if (!m.visible) return;
    const P = this.game.player;
    const f = Math.min(1, this.hold / T.bomb.nukeHold);
    m.position.addVectors(P.hands.left.pos, P.hands.right.pos).multiplyScalar(0.5);
    m.scale.setScalar(0.4 + 1.6 * f + 0.05 * Math.sin(t * 40));
    m.material.opacity = 0.3 + 0.7 * f;
  }

  _freeze() {
    const g = this.game;
    this.freeze--;
    this.freezeT = T.bomb.freezeTime;
    playSample('freeze', { gain: 1 });
    for (const h of Object.values(g.player.hands)) g.player.haptic(0.9, 200, h);
    g.player.camera.getWorldPosition(this.pos);
    this.frostT = 0;
    g.onBomb?.('freeze');
  }

  _nuke() {
    const g = this.game;
    this.nuke--;
    this.chargeSnd?.stop?.();
    playSample('nuke', { gain: 1.2 });
    for (const h of Object.values(g.player.hands)) g.player.haptic(1, 500, h);
    g.player.camera.getWorldPosition(this.pos);
    const chain = g.beginShot(g.player.hands.right); // one big chain reaction
    g.killSphere(this.pos, T.bomb.nukeRadius, T.bomb.nukeTime, chain);
    for (let i = 0; i < T.bomb.nukeBoss; i++) {
      if (g.boss.active) g.boss.hit();
      if (g.spider.active && g.spider.state !== 'dying') g.spider.hit();
      if (g.serpent.active) g.serpent.hit();
    }
    this.nukeT = 0;
    const col = gradient(PAL.cur.bullet, 1, new THREE.Color());
    this.ring.material.color.copy(col).lerp(WHITE, 0.5);
    const p = this.pos;
    for (let i = 0; i < 160; i++) {
      _a.set(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize();
      const s = 18 + Math.random() * 30;
      this.particles.emit(p.x + _a.x * 2, p.y + _a.y * 2, p.z + _a.z * 2, _a.x * s, _a.y * s, _a.z * s, i % 3 ? col : WHITE, 0.4 + Math.random() * 0.5, 1.2, 0);
    }
    g.onBomb?.('nuke');
  }

  _updateFx(dt) {
    const p = this.pos;
    if (this.nukeT >= 0) {
      this.nukeT += dt;
      const kf = this.nukeT / 1.4, kr = this.nukeT / T.bomb.nukeTime;
      this.flash.visible = kf < 1;
      this.game.player.camera.getWorldPosition(_head);
      this.flash.position.copy(_head);
      this.flash.scale.setScalar(2 + 10 * kf);
      this.flash.material.opacity = 0.95 * Math.pow(Math.max(0, 1 - kf), 1.6);
      this.ring.visible = kr < 1;
      this.ring.position.copy(p).setY(p.y - 0.5);
      this.ring.scale.setScalar(1 + T.bomb.nukeRadius * (1 - Math.pow(1 - Math.min(1, kr), 2.2)));
      this.ring.material.opacity = Math.max(0, 1 - kr);
      if (kf >= 1 && kr >= 1) this.nukeT = -1;
    }
    if (this.frostT >= 0) {
      this.frostT += dt;
      const k = this.frostT / 1.2;
      this.frost.visible = k < 1;
      this.frost.position.copy(p).setY(p.y - 0.6);
      this.frost.scale.setScalar(1 + 40 * (1 - Math.pow(1 - Math.min(1, k), 2)));
      this.frost.material.opacity = 0.9 * Math.max(0, 1 - k);
      if (k >= 1) this.frostT = -1;
    }
  }

  clear() {
    this.freezeT = 0;
    this.hold = 0;
    this.chargeSnd?.stop?.();
    this.nukeT = this.frostT = -1;
    for (const m of [this.charge, this.flash, this.ring, this.frost]) m.visible = false;
  }
}
