import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL } from './palette.js';
import { playSample } from '../core/audio.js';

// Final boss (end of the desert): a giant serpent of glass and crystal segments that dives in and
// out of the dunes all around you. Before it surfaces you hear it rumbling under the sand (a
// positional loop at the spot, see spatial.js), and dust starts to puff there. It bursts up in an
// arc, rears over you and opens its jaws on a glowing, refracting core: the only weak spot
// (T.serpent.hp core hits). Shooting its body segments shatters them and sets off chain reactions
// (they score and the shatter runs along the body, but it doesn't hurt the boss; segments regrow).
// Below ~30% health it spits crystals that drift up and pile into the sky, so the finale builds into
// one huge chain reaction. Touching it costs 5. Defeat: the body shatters from head to tail, then a
// huge crystal explosion.
//
// Draws: the body is one instanced draw (hex crystal segments, glass shader with flat facets);
// the head is two meshes (skull, jaw) sharing that look; the core is a small refracting sphere
// (uses the shockwave refraction pre-pass only while the jaws are open) plus a glow sprite.
const NSEG = 22;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c3 = new THREE.Vector3(), _q = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _head = new THREE.Vector3(), _col = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);

// A hex crystal segment along +z (length 2, radius ~0.6), flat facets.
function segmentGeometry() {
  const pts = [[0, -1], [0.45, -0.72], [0.62, -0.15], [0.6, 0.3], [0.38, 0.8], [0, 1]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 6).rotateX(Math.PI / 2).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

// The head: a faceted wedge of a skull with brow spikes (upper), and a lower jaw with fangs.
function headGeometries() {
  const skull = [];
  const add = (geo, arr, f) => { f(geo); arr.push(geo.index ? geo.toNonIndexed() : geo); };
  add(new THREE.ConeGeometry(0.9, 2.6, 6, 1), skull, (g) => g.rotateX(Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.25, 1.0));
  add(new THREE.OctahedronGeometry(0.9, 0), skull, (g) => g.scale(1, 0.7, 1.1).translate(0, 0.3, -0.1));
  for (const s of [-1, 1]) {
    add(new THREE.ConeGeometry(0.16, 1.2, 4), skull, (g) => g.rotateX(-1.0).rotateZ(s * 0.45).translate(s * 0.45, 0.9, -0.3)); // brow horns
    add(new THREE.ConeGeometry(0.1, 0.5, 4), skull, (g) => g.rotateX(Math.PI).translate(s * 0.42, -0.1, 1.7)); // upper fangs
  }
  const jaw = [];
  add(new THREE.ConeGeometry(0.75, 2.3, 6, 1), jaw, (g) => g.rotateX(Math.PI / 2).scale(1, 0.35, 1).translate(0, -0.22, 0.95));
  for (const s of [-1, 1]) add(new THREE.ConeGeometry(0.08, 0.4, 4), jaw, (g) => g.translate(s * 0.35, 0.05, 1.5));
  const merge = (list) => {
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) {
      const arr = [];
      for (const g of list) { g.computeVertexNormals(); arr.push(...g.attributes[name].array); }
      out.setAttribute(name, new THREE.Float32BufferAttribute(arr, 3));
    }
    return out;
  };
  return { skull: merge(skull), jaw: merge(jaw) };
}

// Glass/crystal look: flat facets from screen derivatives, a fresnel rim, bands of light running
// through the inside, a sun glint, palette shell colours. instanceColor: (flash, fade-in, tint).
const glassVert = /* glsl */ `
varying vec3 vW; varying vec3 vI; varying float vTint;
void main() {
  vec4 w;
#ifdef USE_INSTANCING
  w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vI = instanceColor;
#else
  w = modelMatrix * vec4(position, 1.0);
  vI = vec3(0.0, 1.0, 0.5);
#endif
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const glassFrag = /* glsl */ `
uniform vec3 uShellA, uShellB; uniform float uTime; uniform float uFlash;
varying vec3 vW; varying vec3 vI;
void main() {
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  vec3 v = normalize(cameraPosition - vW);
  if (dot(n, v) < 0.0) n = -n;
  float fres = pow(1.0 - abs(dot(n, v)), 2.5);
  float band = 0.5 + 0.5 * sin(dot(vW, vec3(0.9, 1.7, 0.6)) * 2.2 - uTime * 3.0);
  vec3 base = mix(uShellA, uShellB, clamp(vI.z + 0.3 * band, 0.0, 1.0));
  vec3 sun = normalize(vec3(-0.4, 0.35, -0.85));
  float glint = pow(max(0.0, dot(reflect(-v, n), sun)), 24.0);
  vec3 c = base * (0.18 + 0.35 * band) + mix(base, vec3(1.0), 0.6) * fres * 1.2 + vec3(1.0, 0.92, 0.8) * glint * 1.5;
  c = mix(c, vec3(1.0), max(vI.x, uFlash));
  gl_FragColor = vec4(c * vI.y, 1.0);
}`;
// The core: the scene behind it bent through a lens (refraction pre-pass), glowing from inside.
const coreVert = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(viewMatrix) * mat3(modelMatrix) * normal);
  vV = normalize((viewMatrix * vec4(cameraPosition - w.xyz, 0.0)).xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const coreFrag = /* glsl */ `
uniform sampler2D uSceneL; uniform sampler2D uSceneR;
uniform vec2 uRes; uniform float uStereo; uniform float uRefract;
uniform vec3 uGlow; uniform float uTime; uniform float uOpen; uniform float uHit;
varying vec3 vN; varying vec3 vV;
vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 n = normalize(vN);
  float facing = abs(dot(n, normalize(vV)));
  float rim = 1.0 - facing;
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 off = n.xy * (0.06 + 0.04 * sin(uTime * 5.0)) * (0.4 + rim);
  vec3 col = vec3(0.0);
  if (uRefract > 0.5) {
    if (uStereo > 0.5) {
      vec2 e = clamp(vec2(fract(uv.x * 2.0), uv.y) - off, vec2(0.002), vec2(0.998));
      col = uv.x >= 0.5 ? texture2D(uSceneR, e).rgb : texture2D(uSceneL, e).rgb;
    } else col = texture2D(uSceneL, clamp(uv - off, vec2(0.002), vec2(0.998))).rgb;
    col = toScreen(col);
  }
  float swirl = 0.5 + 0.5 * sin(atan(n.y, n.x) * 5.0 + uTime * 4.0 + facing * 9.0);
  float heart = pow(facing, 3.0) * (0.8 + 0.4 * sin(uTime * 7.0));
  vec3 glow = uGlow * (heart * 1.6 + rim * 0.9 + swirl * 0.35);
  gl_FragColor = vec4(mix(col * mix(vec3(1.0), uGlow, 0.35) + glow, vec3(1.0), uHit) * (0.4 + 0.6 * uOpen), 1.0);
}`;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Serpent {
  constructor(scene, particles, shards, player, game) {
    Object.assign(this, { scene, particles, shards, player, game });
    this.uniforms = { uShellA: PAL.u.uShellA, uShellB: PAL.u.uShellB, uTime: { value: 0 }, uFlash: { value: 0 } };
    const glass = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: glassVert, fragmentShader: glassFrag });
    this.body = new THREE.InstancedMesh(segmentGeometry(), glass, NSEG);
    this.body.setColorAt(0, _col.setRGB(0, 1, 0.5));
    this.body.frustumCulled = false;
    this.body.count = 0;
    const hg = headGeometries();
    this.headMat = new THREE.ShaderMaterial({ uniforms: { ...this.uniforms, uFlash: { value: 0 } }, vertexShader: glassVert, fragmentShader: glassFrag });
    this.head = new THREE.Group();
    this.skull = new THREE.Mesh(hg.skull, this.headMat);
    this.jawPivot = new THREE.Group();
    this.jawPivot.position.set(0, 0, -0.3);
    this.jaw = new THREE.Mesh(hg.jaw, this.headMat);
    this.jaw.position.set(0, 0, 0.3);
    this.jawPivot.add(this.jaw);
    this.coreMat = new THREE.ShaderMaterial({
      uniforms: { uSceneL: { value: null }, uSceneR: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uStereo: { value: 0 }, uRefract: { value: 0 },
        uGlow: { value: new THREE.Color(1, 0.6, 0.3) }, uTime: { value: 0 }, uOpen: { value: 0 }, uHit: { value: 0 } },
      vertexShader: coreVert, fragmentShader: coreFrag,
    });
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 2), this.coreMat);
    this.core.position.set(0, -0.05, 0.75);
    this.coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.coreGlow.position.copy(this.core.position);
    this.head.add(this.skull, this.jawPivot, this.core, this.coreGlow);
    this.head.visible = false;
    scene.add(this.body, this.head);
    this.segs = Array.from({ length: NSEG }, (_, i) => ({ i, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), broken: 0, grow: 1, flash: 0, size: 1, pending: -1, power: 0, chain: null, up: false }));
    this.trail = []; // head positions, newest first: { p, d } with cumulative distance d
    this.active = false;
    this.state = 'off';
    this.onDefeated = null;
    this.coreWorld = new THREE.Vector3();
    this.headDir = new THREE.Vector3();
    this.soundPos = new THREE.Vector3(); // the rumble emitter (spatial.js)
    this.soundGain = 0;
  }

  // Shared refraction uniforms (the same pre-pass as the shockwaves).
  useRefraction(refraction) {
    this.refraction = refraction;
    const u = this.coreMat.uniforms, r = refraction.uniforms;
    u.uSceneL = r.uSceneL; u.uSceneR = r.uSceneR; u.uRes = r.uRes; u.uStereo = r.uStereo; u.uRefract = r.uRefract;
    refraction.hide.push(this.core, this.coreGlow);
  }

  get pos() { return this.head.position; }
  get bar() { return this.active ? { hp: this.hp, max: T.serpent.hp } : null; }

  start() {
    this.hp = T.serpent.hp;
    this.active = true;
    this.head.visible = true;
    this.head.scale.setScalar(T.serpent.headScale);
    this.trail.length = 0;
    for (const s of this.segs) { s.broken = 0; s.grow = 1; s.flash = 0; s.pending = -1; }
    this.touchT = 0;
    this.hitFlash = 0;
    this.spitT = 0;
    this.open = 0;
    this.lastDive = null;
    this.head.position.set(0, -12, -30);
    this._pushTrail(true);
    this._plan(true);
  }

  clear() {
    this.active = false;
    this.state = 'off';
    this.head.visible = false;
    this.body.count = 0;
    this.soundGain = 0;
    if (this.refraction) this.refraction.extra = false;
  }

  _ground(x, z) { return this.game.groundY(x, z); }

  // Pick the next breach: somewhere around you (any side), the apex rearing up between it and you,
  // the dive point on the far side.
  _plan(first = false) {
    const S = T.serpent;
    this.player.camera.getWorldPosition(_head);
    const ang = Math.random() * Math.PI * 2, d = S.breachDist * (0.8 + Math.random() * 0.4);
    const px = _head.x + Math.cos(ang) * d, pz = _head.z + Math.sin(ang) * d;
    this.p0 = new THREE.Vector3(px, this._ground(px, pz) - 2.5, pz);
    // apex: part way toward you, high up
    const toward = new THREE.Vector3(_head.x - px, 0, _head.z - pz).normalize();
    const side = new THREE.Vector3(toward.z, 0, -toward.x).multiplyScalar((Math.random() - 0.5) * 4);
    this.apex = this.p0.clone().addScaledVector(toward, d * 0.38).add(side);
    this.apex.y = this._ground(this.apex.x, this.apex.z) + S.height * (0.85 + Math.random() * 0.3);
    // dive: past you, off to one side
    const dv = this.apex.clone().addScaledVector(toward, d * 0.9).addScaledVector(side, 1.5);
    this.dive = new THREE.Vector3(dv.x, this._ground(dv.x, dv.z) - 3, dv.z);
    this.under0 = this.head.position.clone();
    this.state = 'under';
    this.t = first ? -1.0 : 0;
  }

  _bez(a, c, b, t, out) {
    const u = 1 - t;
    return out.set(0, 0, 0).addScaledVector(a, u * u).addScaledVector(c, 2 * u * t).addScaledVector(b, t * t);
  }

  _pushTrail(force = false) {
    const p = this.head.position;
    const last = this.trail[0];
    if (!force && last && last.p.distanceToSquared(p) < 0.04) return;
    const step = last ? last.p.distanceTo(p) : 0;
    for (const e of this.trail) e.d += step;
    this.trail.unshift({ p: p.clone(), d: 0 });
    const L = NSEG * T.serpent.spacing + 4;
    while (this.trail.length > 2 && this.trail[this.trail.length - 2].d > L) this.trail.pop();
  }

  // A point dist metres back along the trail.
  _along(dist, out, dir) {
    const tr = this.trail;
    for (let i = 1; i < tr.length; i++) {
      if (tr[i].d >= dist) {
        const a = tr[i - 1], b = tr[i];
        const f = (dist - a.d) / Math.max(1e-4, b.d - a.d);
        out.lerpVectors(a.p, b.p, f);
        dir.subVectors(a.p, b.p).normalize();
        return out;
      }
    }
    const e = tr[tr.length - 1];
    out.copy(e.p);
    if (tr.length > 1) dir.subVectors(tr[tr.length - 2].p, e.p).normalize();
    return out;
  }

  update(dt, t) {
    if (!this.active) return;
    const S = T.serpent;
    this.uniforms.uTime.value = t;
    this.coreMat.uniforms.uTime.value = t;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    this.coreMat.uniforms.uHit.value = this.hitFlash * 0.7;
    this.player.camera.getWorldPosition(_head);
    const H = this.head.position;
    this.t += dt;
    const sp = T.enemySpeed;
    let wantOpen = 0;
    if (this.state === 'under') {
      // Travel underground to the breach point; the rumble swells there, dust starts puffing.
      const k = Math.max(0, Math.min(1, this.t / (S.underTime / sp)));
      H.lerpVectors(this.under0, this.p0, k);
      H.y = THREE.MathUtils.lerp(this.under0.y, this.p0.y - 2, k);
      this.headDir.subVectors(this.p0, this.under0).setY(0).normalize();
      this.soundPos.copy(this.p0).setY(this.p0.y + 2.5);
      this.soundGain = Math.min(1, k * 1.4);
      if (k > 0.4 && Math.random() < dt * 30 * k) {
        const gy = this.p0.y + 2.5;
        this.particles.emit(this.p0.x + (Math.random() - 0.5) * 2.5, gy, this.p0.z + (Math.random() - 0.5) * 2.5, (Math.random() - 0.5) * 2, 1 + Math.random() * 3 * k, (Math.random() - 0.5) * 2, _col.setRGB(0.85, 0.6, 0.38), 0.25 + 0.3 * k, 1.0, 1);
      }
      if (k > 0.75) for (const h of Object.values(this.player.hands)) if (Math.random() < dt * 4) this.player.haptic(0.2 * k, 30, h);
      if (k >= 1) { this.state = 'breach'; this.t = 0; this._burst(this.p0, 1); playSample('serpentroar', { gain: 0.8, rate: 0.95 + Math.random() * 0.15 }); }
    } else if (this.state === 'breach') {
      const k = Math.min(1, this.t / (S.breachTime / sp));
      const e = 1 - Math.pow(1 - k, 2);
      _c3.copy(this.p0).setY(this.apex.y + 1.5);
      _a.copy(H);
      this._bez(this.p0, _c3, this.apex, e, H);
      this.headDir.subVectors(H, _a).normalize();
      this.soundGain = Math.max(0, this.soundGain - dt * 2);
      if (k >= 1) { this.state = 'open'; this.t = 0; }
    } else if (this.state === 'open') {
      // Rear up over you, jaws open on the core; sway a little.
      const sw = Math.sin(this.t * 2.1) * 0.35;
      H.copy(this.apex).add(_a.set(sw, Math.sin(this.t * 1.6) * 0.25, 0));
      _a.subVectors(_head, H).normalize();
      this.headDir.lerp(_a, Math.min(1, dt * 4)).normalize();
      wantOpen = this.t > 0.35 && this.t < S.openTime - 0.3 ? 1 : 0;
      // Below the rage threshold: spit crystals that drift up into the sky and pile up.
      if (this.hp <= S.hp * S.rageAt && this.open > 0.6 && (this.spitT -= dt) <= 0) {
        this.spitT = S.spitEvery;
        this._spit();
      }
      if (this.t >= S.openTime) { this.state = 'dive'; this.t = 0; this.apex2 = H.clone(); }
    } else if (this.state === 'dive') {
      const k = Math.min(1, this.t / (S.diveTime / sp));
      _c3.copy(this.apex2).lerp(this.dive, 0.35).setY(this.apex2.y + 1.2);
      _a.copy(H);
      this._bez(this.apex2, _c3, this.dive, k * k, H);
      this.headDir.subVectors(H, _a).normalize();
      if (!this.dived && H.y < this._ground(H.x, H.z) + 0.5) { this.dived = true; this._burst(H, 0.7); }
      if (k >= 1) {
        // keep sliding down so the body pours into the sand behind the head
        this.under0 = H.clone().addScaledVector(this.headDir, 3);
        this.under0.y = this._ground(H.x, H.z) - 5;
        H.copy(this.under0);
        this.dived = false;
        this._plan();
      }
    } else if (this.state === 'dying') {
      this._dying(dt);
    }
    this.open += (wantOpen - this.open) * Math.min(1, dt * 6);
    this._pushTrail();
    // Head pose: along its travel direction; the jaw drops open.
    if (this.headDir.lengthSq() > 1e-4) this.head.quaternion.setFromUnitVectors(Z, this.headDir);
    this.jawPivot.rotation.x = this.open * S.jawOpen;
    this.headMat.uniforms.uFlash.value = this.hitFlash * 0.5;
    this.coreMat.uniforms.uOpen.value = this.open;
    this.coreGlow.material.opacity = 0.35 + 0.65 * this.open;
    this.coreGlow.scale.setScalar(1.1 + 0.6 * this.open + 0.15 * Math.sin(t * 7));
    this.coreMat.uniforms.uGlow.value.copy(PAL.cur.paint[1]).lerp(PAL.cur.paint[0], 0.3 + 0.3 * Math.sin(t * 3));
    this.coreGlow.material.color.copy(this.coreMat.uniforms.uGlow.value);
    if (this.refraction) this.refraction.extra = this.open > 0.05 && T.serpent.refraction;
    this.head.updateMatrixWorld(true);
    this.core.getWorldPosition(this.coreWorld);
    this._updateBody(dt);
    if (this.state !== 'dying') this._touch(dt);
  }

  _updateBody(dt) {
    const S = T.serpent;
    let n = 0;
    for (const s of this.segs) {
      // a scheduled shatter (the chain running along the body)
      if (s.pending > 0 && (s.pending -= dt) <= 0) { s.pending = -1; this.game.serpentSegmentBreak(s, s.power, s.chain); }
      this._along(S.headGap + s.i * S.spacing, s.pos, s.dir);
      s.size = S.size * (1 - 0.6 * (s.i / NSEG));
      const g = this._ground(s.pos.x, s.pos.z);
      s.up = s.pos.y + s.size * 0.5 > g;
      if (s.broken > 0) {
        if ((s.broken -= dt) <= 0) { s.broken = 0; s.grow = 0; }
        continue;
      }
      s.grow = Math.min(1, s.grow + dt * 1.5);
      s.flash = Math.max(0, s.flash - dt * 4);
      if (!s.up) continue;
      _q.setFromUnitVectors(Z, s.dir);
      const sc = s.size * (s.grow * s.grow * (3 - 2 * s.grow));
      this.body.setMatrixAt(n, _m.compose(s.pos, _q, _s.set(sc, sc, sc * S.spacing * 0.62 / s.size)));
      this.body.setColorAt(n, _col.setRGB(Math.max(s.flash, (1 - s.grow) * 0.8), 0.4 + 0.6 * s.grow, (s.i % 3) / 2));
      n++;
    }
    this.body.count = n;
    this.body.instanceMatrix.needsUpdate = true;
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
  }

  // Sand bursting up where it breaches or dives.
  _burst(p, k) {
    const g = this._ground(p.x, p.z);
    playSample('serpentburst', { gain: 0.9 * k, rate: 0.9 + Math.random() * 0.2 });
    for (let i = 0; i < 40 * k; i++) {
      _a.set(Math.random() - 0.5, 0.6 + Math.random(), Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 7);
      this.particles.emit(p.x, g + 0.3, p.z, _a.x, _a.y, _a.z, _col.setRGB(0.9, 0.65, 0.4), 0.3 + Math.random() * 0.4, 1.4, 6);
    }
    this.particles.emit(p.x, g + 0.5, p.z, 0, 0, 0, _col.setRGB(0.95, 0.75, 0.5), 5 * k, 0.6);
    for (const h of Object.values(this.player.hands)) this.player.haptic(0.6 * k, 120, h);
  }

  // Crystals spat from its mouth fly up and settle into the sky around you.
  _spit() {
    const cr = this.game.crystals;
    for (let k = 0; k < T.serpent.spitCount; k++) {
      const c = cr.spawn(false);
      if (!c) return;
      c.pos.copy(this.coreWorld).addScaledVector(this.headDir, 0.8);
      const f = T.field;
      const ang = Math.random() * Math.PI * 2, rad = f.rMin + Math.random() * (f.rMax - f.rMin) * 0.7;
      c.target = new THREE.Vector3(_head.x + Math.cos(ang) * rad, f.minY + Math.random() * (f.maxY - f.minY), _head.z + Math.sin(ang) * rad);
      c.visit = null;
    }
    playSample('bossshot', { gain: 0.5, rate: 1.4 });
    this.particles.emit(this.coreWorld.x, this.coreWorld.y, this.coreWorld.z, 0, 0, 0, this.coreGlow.material.color, 2.2, 0.25);
  }

  _touch(dt) {
    this.touchT = Math.max(0, this.touchT - dt);
    if (this.touchT > 0) return;
    const hit = (p, r) => p.distanceTo(_head) < r + 0.3;
    let touched = this.head.position.y > this._ground(this.head.position.x, this.head.position.z) && hit(this.head.position, 1.1 * T.serpent.headScale);
    for (const s of this.segs) if (!touched && s.up && !s.broken && hit(s.pos, s.size * 0.6)) touched = true;
    if (!touched) return;
    this.touchT = 1;
    this.game.damage(T.serpent.touchDamage, { light: true });
    _a.subVectors(_head, this.head.position).setY(0).normalize();
    this.player.rig.position.addScaledVector(_a, 0.8);
  }

  // Bullet test: { t, weak } for the core (jaws open, from the front), { t, seg } for a body segment.
  raycast(o, d) {
    if (!this.active || this.state === 'dying') return null;
    let best = null;
    if (this.open > 0.5) {
      _a.subVectors(this.coreWorld, o);
      const t = _a.dot(d);
      const r = T.serpent.coreRadius + Math.max(0, t) * T.aimAssist * 0.5;
      if (t > 0 && _a.lengthSq() - t * t < r * r && -d.dot(this.headDir) > 0.1) best = { t: t - 0.3, weak: true };
    }
    for (const s of this.segs) {
      if (!s.up || s.broken || s.grow < 0.5) continue;
      _a.subVectors(s.pos, o);
      const t = _a.dot(d);
      if (t < 0 || (best && t >= best.t)) continue;
      const r = s.size * 0.62 + t * T.aimAssist * 0.5;
      if (_a.lengthSq() - t * t < r * r) best = { t: t - s.size * 0.4, seg: s };
    }
    // the skull blocks shots at the core from behind
    _a.subVectors(this.head.position, o);
    const th = _a.dot(d);
    if (th > 0 && (!best || th < best.t) && _a.lengthSq() - th * th < 0.8 * T.serpent.headScale ** 2 && !(best?.weak)) best = { t: th, armour: true };
    return best;
  }

  // Grenade segment test: 'weak', a segment, or null.
  segmentHit(a, b) {
    _b.subVectors(b, a);
    const len = _b.length();
    if (!this.active || len < 1e-6) return null;
    _b.divideScalar(len);
    const r = this.raycast(a, _b);
    if (!r || r.t > len + 0.4) return null;
    return r.weak ? 'weak' : r.seg || null;
  }

  // Everything a wave or clap can break: live body segments above ground.
  targets(out) {
    if (!this.active || this.state === 'dying') return;
    for (const s of this.segs) if (s.up && !s.broken && s.grow >= 0.5 && s.pending < 0) out.push({ pos: s.pos, radius: s.size * 0.6, kind: 'segment', ref: s });
  }

  // A segment shattered: shards, a glassy break; it regrows after a while.
  breakSegment(s) {
    if (s.broken) return false;
    s.broken = T.serpent.regrow;
    s.pending = -1;
    const c = _col.copy(PAL.cur.shell[s.i % 2]).lerp(new THREE.Color(1, 1, 1), 0.3);
    for (let i = 0; i < 10; i++) {
      _a.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 5);
      this.shards.emit(s.pos.x, s.pos.y, s.pos.z, _a.x, _a.y, _a.z, c, 0, 0.6 + Math.random() * 0.4, 0.16);
    }
    this.particles.emit(s.pos.x, s.pos.y, s.pos.z, 0, 0, 0, c, s.size * 4, 0.3);
    return true;
  }

  // Chain along the body: the neighbours shatter a moment later, a little weaker.
  scheduleNeighbours(s, power, chain) {
    const p = power * T.chainKeep;
    if (p < T.blastMinPower) return;
    for (const j of [s.i - 1, s.i + 1]) {
      const o = this.segs[j];
      if (!o || o.broken || o.pending > 0 || !o.up) continue;
      o.pending = T.serpent.chainDelay;
      o.power = p;
      o.chain = chain;
      if (chain) chain.last = Math.max(chain.last, this.game.now + T.serpent.chainDelay);
    }
  }

  // A core hit.
  hit() {
    if (this.state === 'dying') return;
    this.hp = Math.max(0, this.hp - 1);
    this.hitFlash = 1;
    playSample('serpenthit', { gain: 1, rate: 0.85 + Math.random() * 0.3 });
    const p = this.coreWorld;
    for (let i = 0; i < 18; i++) {
      _a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 5);
      this.particles.emit(p.x, p.y, p.z, _a.x, _a.y, _a.z, this.coreGlow.material.color, 0.15, 0.5, 3);
    }
    if (this.hp <= 0) this._die();
    else if (this.hp === Math.floor(T.serpent.hp * T.serpent.rageAt)) playSample('serpentroar', { gain: 1, rate: 0.8 });
  }

  _die() {
    this.state = 'dying';
    this.t = 0;
    this.deathI = 0;
    this.apex2 = this.head.position.clone();
    playSample('serpentroar', { gain: 1, rate: 0.7 });
  }

  // The body shatters from head to tail, then one huge crystal explosion.
  _dying(dt) {
    const D = T.serpent.deathTime;
    this.head.position.copy(this.apex2 || this.head.position).add(_a.set((Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.15, 0));
    this.open = 1;
    const want = Math.floor((this.t / D) * NSEG);
    while (this.deathI < Math.min(NSEG, want)) {
      const s = this.segs[this.deathI++];
      if (!s.broken && s.up) { this.breakSegment(s); this.game.addKill(null); playSample('mandelbrot', { gain: 0.6, rate: 0.7 + Math.random() * 0.5 }); }
      s.broken = 1e9; // no regrowing now
    }
    if (this.t >= D) {
      const p = this.coreWorld.clone();
      playSample('serpentdeath', { gain: 1 });
      playSample('bossboom', { gain: 0.8, rate: 0.9 });
      this.particles.emit(p.x, p.y, p.z, 0, 0, 0, _col.setRGB(1, 1, 0.95), 24, 0.35);
      this.particles.emit(p.x, p.y, p.z, 0, 0, 0, PAL.cur.paint[0], 36, 0.9);
      const c = new THREE.Color();
      for (let i = 0; i < 120; i++) {
        _a.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(8 + Math.random() * 20);
        c.copy(PAL.cur.shell[i % 2]).lerp(new THREE.Color(1, 1, 1), Math.random() * 0.5);
        this.shards.emit(p.x, p.y, p.z, _a.x, _a.y, _a.z, c, 0, 1.0 + Math.random(), 0.25);
      }
      for (const h of Object.values(this.player.hands)) this.player.haptic(1, 600, h);
      // the shockwave too, and it breaks every crystal it reaches: the finale's chain reaction
      this.game.killSphere(p, 30, 1.6, this.game.beginShot(this.player.hands.right));
      this.clear();
      this.onDefeated?.();
    }
  }
}
