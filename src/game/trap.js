import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL } from './palette.js';
import { playSample } from '../core/audio.js';

// Polygon trap (the top gun tier). Hold the trigger: a glowing node flies out along the aim; let go
// and it stops where it is. Each pull sends out another node (up to `trap.nodes`), and the nodes are
// joined in order by glowing lines; from three nodes on, the loop closes and a shimmering membrane
// fills it (a fan of triangles from the centre), a huge net in the sky. Anything that touches the net
// (a crystal, critter, crawler, serpent segment or boss shot) detonates it: a blast at every node
// (a shockwave of `trap.blast` m each) plus everything on the membrane shatters, as chain kills of
// one chain reaction. A pull with the net full detonates it by hand. One net per gun; it goes off by
// itself after `trap.life` s. Draws: nodes (one instanced sprite draw), lines + membrane (one each).
const MAXN = 8;

const nodeVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 c = viewMatrix * modelMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  c.xy += position.xy * length(instanceMatrix[0].xyz);
  gl_Position = projectionMatrix * c;
}`;
const nodeFrag = /* glsl */ `
uniform vec3 uCol; uniform float uTime;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  float core = pow(max(0.0, 1.0 - r), 3.0);
  float ring = smoothstep(0.08, 0.0, abs(r - 0.55 - 0.05 * sin(uTime * 8.0)));
  float a = atan(vUv.y, vUv.x);
  float spikes = pow(max(0.0, cos(a * 3.0 + uTime * 2.0)), 24.0) * (1.0 - r);
  gl_FragColor = vec4((uCol * (core * 1.4 + ring * 0.9 + spikes * 0.6) + vec3(core * core)), 1.0);
}`;
const memVert = /* glsl */ `
attribute float aEdge;
varying float vEdge; varying vec3 vW;
void main() {
  vEdge = aEdge;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const memFrag = /* glsl */ `
uniform vec3 uCol; uniform float uTime; uniform float uArm;
varying float vEdge; varying vec3 vW;
void main() {
  // hex-ish shimmer across the membrane, brighter toward its rim
  float s = sin(vW.x * 3.1 + uTime * 2.0) * sin(vW.y * 2.7 - uTime * 1.6) * sin(vW.z * 2.9 + uTime * 1.3);
  float grid = smoothstep(0.75, 1.0, abs(s));
  float a = (0.05 + 0.18 * grid + 0.25 * pow(vEdge, 4.0)) * uArm;
  gl_FragColor = vec4(uCol * a, 1.0);
}`;

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _s = new THREE.Vector3();

// Squared distance from p to the triangle a b c (closest point, Ericson's method).
function triDist2(p, a, b, c) {
  const ab = _v.subVectors(b, a), ac = _w.subVectors(c, a), ap = _c.subVectors(p, a);
  const d1 = ab.dot(ap), d2 = ac.dot(ap);
  if (d1 <= 0 && d2 <= 0) return ap.lengthSq();
  const bp = p.clone().sub(b), d3 = ab.dot(bp), d4 = ac.dot(bp);
  if (d3 >= 0 && d4 <= d3) return bp.lengthSq();
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); return ap.sub(ab.multiplyScalar(t)).lengthSq(); }
  const cp = p.clone().sub(c), d5 = ab.dot(cp), d6 = ac.dot(cp);
  if (d6 >= 0 && d5 <= d6) return cp.lengthSq();
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const t = d2 / (d2 - d6); return ap.sub(ac.multiplyScalar(t)).lengthSq(); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const t = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return bp.sub(_w.subVectors(c, b).multiplyScalar(t)).lengthSq();
  }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return ap.sub(ab.multiplyScalar(v)).sub(ac.multiplyScalar(w)).lengthSq();
}

class Net {
  constructor(scene, hand) {
    this.hand = hand;
    this.nodes = []; // { pos, vel, flying, t }
    this.life = 0;
    this.chain = null;
    this.col = new THREE.Color();
    const u = { uCol: { value: this.col }, uTime: { value: 0 }, uArm: { value: 0 } };
    this.u = u;
    this.nodeMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({ uniforms: u, vertexShader: nodeVert, fragmentShader: nodeFrag, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), MAXN);
    this.nodeMesh.count = 0;
    this.nodeMesh.frustumCulled = false;
    // lines: the loop as a line strip (closed when armed)
    this.linePos = new Float32Array((MAXN + 1) * 3);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: this.col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.line.frustumCulled = false;
    // membrane: a triangle fan from the centre (centre vertex has aEdge 0, rim 1)
    this.memPos = new Float32Array(MAXN * 3 * 3);
    this.memEdge = new Float32Array(MAXN * 3);
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(this.memPos, 3));
    mg.setAttribute('aEdge', new THREE.BufferAttribute(this.memEdge, 1));
    this.mem = new THREE.Mesh(mg, new THREE.ShaderMaterial({ uniforms: u, vertexShader: memVert, fragmentShader: memFrag, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mem.frustumCulled = false;
    this.center = new THREE.Vector3();
    scene.add(this.nodeMesh, this.line, this.mem);
    this.hide();
  }

  get armed() { return this.nodes.filter((n) => !n.flying).length >= 3; }
  get full() { return this.nodes.length >= T.trap.nodes && !this.nodes.some((n) => n.flying); }

  hide() { this.nodeMesh.count = 0; this.line.visible = false; this.mem.visible = false; }

  layout(t) {
    const N = this.nodes.length;
    this.u.uTime.value = t;
    this.col.copy(PAL.cur.bullet[2]);
    for (let i = 0; i < N; i++) {
      const n = this.nodes[i];
      const s = (n.flying ? 0.5 : 0.75) * (1 + 0.15 * Math.sin(t * 6 + i));
      this.nodeMesh.setMatrixAt(i, _m.compose(n.pos, _q, _s.setScalar(s)));
    }
    this.nodeMesh.count = N;
    this.nodeMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < N; i++) this.nodes[i].pos.toArray(this.linePos, i * 3);
    const closed = this.armed;
    if (closed) this.nodes[0].pos.toArray(this.linePos, N * 3);
    this.line.geometry.setDrawRange(0, N + (closed ? 1 : 0));
    this.line.geometry.attributes.position.needsUpdate = true;
    this.line.visible = N >= 2;
    // membrane
    this.center.set(0, 0, 0);
    for (const n of this.nodes) this.center.add(n.pos);
    if (N) this.center.multiplyScalar(1 / N);
    if (closed) {
      for (let i = 0; i < N; i++) {
        const a = this.nodes[i].pos, b = this.nodes[(i + 1) % N].pos, o = i * 9;
        this.center.toArray(this.memPos, o); a.toArray(this.memPos, o + 3); b.toArray(this.memPos, o + 6);
        this.memEdge[i * 3] = 0; this.memEdge[i * 3 + 1] = 1; this.memEdge[i * 3 + 2] = 1;
      }
      this.mem.geometry.setDrawRange(0, N * 3);
      this.mem.geometry.attributes.position.needsUpdate = true;
      this.mem.geometry.attributes.aEdge.needsUpdate = true;
      this.u.uArm.value = Math.min(1, this.u.uArm.value + 0.05);
    } else this.u.uArm.value = 0;
    this.mem.visible = closed;
  }

  // Does a sphere at p (radius r) touch the net (a line or the membrane)?
  touches(p, r) {
    const N = this.nodes.length;
    if (!this.armed) return false;
    const r2 = (r + T.trap.thick) ** 2;
    for (let i = 0; i < N; i++) if (triDist2(p, this.center, this.nodes[i].pos, this.nodes[(i + 1) % N].pos) <= r2) return true;
    return false;
  }
}

export class Traps {
  constructor(scene, particles, game) {
    this.game = game;
    this.particles = particles;
    this.nets = new Map(); // hand name -> Net
    this.scene = scene;
  }

  net(hand) {
    let n = this.nets.get(hand.name);
    if (!n) { n = new Net(this.scene, hand); this.nets.set(hand.name, n); }
    return n;
  }

  // A trigger pull with the trap gun: launch the next node (or set the full net off by hand).
  fire(origin, dir, hand, chain) {
    const net = this.net(hand);
    if (net.full) { this.detonate(net, null); return 'detonate'; }
    if (net.nodes.some((n) => n.flying)) return null; // still holding the last one
    if (!net.nodes.length) { net.life = 0; net.chain = chain; }
    net.nodes.push({ pos: origin.clone(), vel: dir.clone().multiplyScalar(T.trap.speed), flying: true, t: 0 });
    playSample('upgrade', { gain: 0.45, rate: 1.5 + net.nodes.length * 0.08 });
    return 'node';
  }

  // Let go of the trigger: the flying node stops where it is.
  release(hand) {
    const net = this.nets.get(hand.name);
    if (!net) return;
    for (const n of net.nodes) if (n.flying) this._stop(net, n);
  }

  _stop(net, n) {
    n.flying = false;
    playSample('wedgeplace', { gain: 0.5, rate: 1.6 });
    this.game.player.haptic(0.6, 50, net.hand);
    for (let i = 0; i < 10; i++) this.particles.emit(n.pos.x, n.pos.y, n.pos.z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, net.col, 0.25, 0.4);
  }

  update(dt, t) {
    for (const net of this.nets.values()) {
      if (!net.nodes.length) continue;
      net.life += dt;
      for (const n of net.nodes) if (n.flying) {
        n.pos.addScaledVector(n.vel, dt);
        n.t += dt;
        const gy = this.game.groundY(n.pos.x, n.pos.z) + 0.3;
        if (n.pos.y < gy) n.pos.y = gy;
        if (n.t * T.trap.speed >= T.trap.range || !net.hand.triggerDown) this._stop(net, n);
      }
      net.layout(t);
      if (net.life > T.trap.life) { this.detonate(net, null); continue; }
      if (!net.armed) continue;
      // anything touching the net sets it off
      const g = this.game;
      let hit = null;
      for (const c of g.crystals.list) if (c.pending <= 0 && net.touches(c.pos, c.radius)) { hit = c.pos; break; }
      if (!hit) for (const e of g.targetsForGrenade()) if (net.touches(e.pos, e.radius)) { hit = e.pos; break; }
      if (!hit && g.boss.active) for (const s of g.boss.shots) if (net.touches(s.pos, 0.3)) { hit = s.pos; break; }
      if (hit) this.detonate(net, hit);
    }
  }

  // Set the net off: everything on the membrane shatters and every node bursts into a shockwave.
  detonate(net, at) {
    const g = this.game, hand = net.hand;
    const chain = net.chain && g.chains.has(net.chain) ? net.chain : g.beginShot(hand);
    chain.last = g.now;
    const power = Math.max(g.comboOf(hand).power, 2 * T.explosionScale);
    const prev = g._ctx;
    g._ctx = chain;
    if (net.armed) {
      const list = g.crystals.list;
      for (let i = list.length - 1; i >= 0; i--) {
        const c = list[i];
        if (c.pending > 0 || !net.touches(c.pos, c.radius)) continue;
        g.shatter(c, power * T.chainKeep, _v.subVectors(c.pos, net.center).normalize().clone(), true, chain);
      }
      for (const e of [...g.targetsForGrenade()]) {
        if (!net.touches(e.pos, e.radius)) continue;
        g._killTarget(e, _v.subVectors(e.pos, net.center).normalize().clone(), hand);
        chain.count++;
      }
    }
    g._ctx = prev;
    for (const n of net.nodes) if (!n.flying || net.nodes.length === 1) g.killSphere(n.pos, T.trap.blast, 0.55, chain);
    if (at) g._comboHit(hand, 1); // tripped by something: a direct hit for that gun's combo
    playSample('shockwave', { gain: 1.1, rate: 0.9 });
    playSample('grenade', { gain: 0.7, rate: 0.7 });
    g.player.haptic(1, 200, hand);
    net.nodes.length = 0;
    net.chain = null;
    net.hide();
  }

  clear() { for (const n of this.nets.values()) { n.nodes.length = 0; n.chain = null; n.hide(); } }
}
