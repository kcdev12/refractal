import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { disposeTree, rng } from './util.js';
import { playSample } from '../core/audio.js';
import { PALETTES } from '../game/palette.js';
import { T } from '../game/tuning.js';

// Asteroids drifting in the background: black rocks with white outlines (a barycentric wire
// shader, so the rocks and their debris are two instanced draws), now and then two of them
// steer into each other and crash: they break into tumbling outlined chunks, and the explosion is
// the only colour in the sky (palette paint colours on additive billboards, a third draw).
const rockVert = /* glsl */ `
attribute vec3 aBary;
varying vec3 vBary; varying float vShade;
void main() {
  vBary = aBary;
  vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vShade = 0.55 + 0.45 * max(0.0, dot(n, normalize(vec3(0.4, 0.8, 0.3))));
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const rockFrag = /* glsl */ `
uniform float uWidth;
varying vec3 vBary; varying float vShade;
void main() {
  vec3 w = fwidth(vBary);
  vec3 e = smoothstep(vec3(0.0), w * uWidth, vBary);
  float line = 1.0 - min(min(e.x, e.y), e.z);
  gl_FragColor = vec4(vec3(line * vShade), 1.0);
}`;
const flashVert = /* glsl */ `
varying vec2 vUv; varying vec3 vCol;
void main() {
  vUv = uv * 2.0 - 1.0;
  vCol = instanceColor;
  vec4 c = viewMatrix * modelMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  float s = length(instanceMatrix[0].xyz);
  c.xy += position.xy * s;
  gl_Position = projectionMatrix * c;
}`;
const flashFrag = /* glsl */ `
varying vec2 vUv; varying vec3 vCol;
void main() {
  float r = length(vUv);
  float a = atan(vUv.y, vUv.x);
  float spikes = pow(max(0.0, cos(a * 5.0)), 18.0) * (1.0 - r) * 0.6;
  float g = pow(max(0.0, 1.0 - r), 2.2) + spikes;
  gl_FragColor = vec4(vCol * g, 1.0);
}`;

// Low-poly rock: an icosahedron with its corners pushed in and out (shared corners move together).
function rockGeometry(seed, detail) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  if (g.index) g = g.toNonIndexed();
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const h = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719 + seed) * 43758.5453;
    v.multiplyScalar(0.72 + 0.4 * (h - Math.floor(h)));
    p.setXYZ(i, v.x, v.y * 0.8, v.z);
  }
  const bary = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) bary[i * 3 + (i % 3)] = 1;
  g.setAttribute('aBary', new THREE.BufferAttribute(bary, 3));
  g.computeVertexNormals();
  return g;
}

const N_ROCKS = 12, N_CHUNKS = 96, N_FLASH = 18;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _c = new THREE.Color();

function createAsteroids(group) {
  const r = rng(91);
  const mat = (width) => new THREE.ShaderMaterial({ uniforms: { uWidth: { value: width } }, vertexShader: rockVert, fragmentShader: rockFrag });
  const rocks = new THREE.InstancedMesh(rockGeometry(3, 1), mat(1.4), N_ROCKS);
  const chunks = new THREE.InstancedMesh(rockGeometry(7, 0), mat(1.2), N_CHUNKS);
  const flashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ vertexShader: flashVert, fragmentShader: flashFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), N_FLASH);
  flashes.setColorAt(0, _c.set(0, 0, 0));
  for (const m of [rocks, chunks, flashes]) { m.frustumCulled = false; group.add(m); }
  const center = new THREE.Vector3(0, 0, 1);
  const place = (a, far) => {
    const ang = r() * Math.PI * 2, d = 70 + r() * 70;
    a.pos.set(Math.sin(ang) * d, 8 + r() * 45, 1 - Math.cos(ang) * d);
    // drift sideways around the arena
    a.vel.set(Math.cos(ang), (r() - 0.5) * 0.2, Math.sin(ang)).multiplyScalar((r() < 0.5 ? -1 : 1) * (0.6 + r() * 1.4));
    a.size = 2.5 + r() * 5;
    a.axis.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    a.spin = (r() - 0.5) * 0.5;
    a.grow = far ? 0 : 1; // fades (scales) in when it respawns
    a.target = null;
    a.dead = 0;
  };
  const list = Array.from({ length: N_ROCKS }, () => {
    const a = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(), q: new THREE.Quaternion(), size: 1, spin: 0, grow: 1, dead: 0, target: null };
    place(a, false);
    return a;
  });
  const bits = [], fl = [];
  let crashT = 4;
  const explode = (a, b) => {
    const at = _v.copy(a.pos).lerp(b.pos, a.size / (a.size + b.size)).clone();
    const pal = PALETTES.mono.paint;
    const big = (a.size + b.size) * 0.85;
    const push = (size, life, col, delay) => { if (fl.length < N_FLASH) fl.push({ pos: at.clone(), size, life, t: -delay, col: col.clone() }); };
    push(big * 1.6, 0.5, _c.setRGB(1, 1, 0.92), 0);
    push(big * 3.2, 1.6, pal[1], 0.05);
    push(big * 4.6, 2.4, pal[0], 0.15);
    push(big * 2.4, 1.2, pal[2], 0.3);
    for (const k of [a, b]) {
      for (let i = 0; i < 9 && bits.length < N_CHUNKS; i++) {
        const dir = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
        bits.push({
          pos: k.pos.clone().addScaledVector(dir, k.size * 0.5), vel: dir.multiplyScalar(3 + r() * 7).addScaledVector(k.vel, 0.5),
          axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), spin: (r() - 0.5) * 3, q: new THREE.Quaternion(),
          size: k.size * (0.2 + r() * 0.3), life: 7 + r() * 5, t: 0,
        });
      }
      k.dead = 6 + r() * 6; // gone for a while, then a new one drifts in
    }
    playSample('boom', { gain: 0.35, rate: 0.55 + r() * 0.2, when: Math.min(0.6, at.length() / 340) });
  };
  return {
    update(dt) {
      const A = T.mono;
      // Every so often, send two visible rocks into each other.
      if (A.asteroids && (crashT -= dt) <= 0) {
        crashT = A.crashEvery * (0.7 + r() * 0.6);
        const live = list.filter((a) => !a.dead && !a.target && a.grow >= 1);
        let best = null, bd = Infinity;
        for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
          const d = live[i].pos.distanceTo(live[j].pos);
          if (d > 15 && d < bd) { bd = d; best = [live[i], live[j]]; }
        }
        if (best && bd < 90) { best[0].target = best[1]; best[1].target = best[0]; }
      }
      let n = 0;
      for (const a of list) {
        if (a.dead > 0) { if ((a.dead -= dt) <= 0) place(a, true); continue; }
        if (!A.asteroids) continue;
        a.grow = Math.min(1, a.grow + dt * 0.3);
        if (a.target) {
          const t = a.target;
          _v.subVectors(t.pos, a.pos);
          const d = _v.length();
          a.vel.lerp(_v.normalize().multiplyScalar(5), Math.min(1, dt * 0.8));
          if (d < (a.size + t.size) * 0.75) { a.target = t.target = null; explode(a, t); continue; }
        }
        a.pos.addScaledVector(a.vel, dt);
        if (a.pos.distanceTo(center) > 170) place(a, true);
        a.q.multiply(_q.setFromAxisAngle(a.axis, a.spin * dt));
        rocks.setMatrixAt(n++, _m.compose(a.pos, a.q, _s.setScalar(a.size * (a.grow * a.grow * (3 - 2 * a.grow)))));
      }
      rocks.count = n;
      rocks.instanceMatrix.needsUpdate = true;
      n = 0;
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.t += dt;
        if (b.t >= b.life) { bits.splice(i, 1); continue; }
        b.pos.addScaledVector(b.vel, dt);
        b.vel.multiplyScalar(1 - dt * 0.15);
        b.q.multiply(_q.setFromAxisAngle(b.axis, b.spin * dt));
        const f = Math.min(1, (b.life - b.t) / 1.5);
        chunks.setMatrixAt(n++, _m.compose(b.pos, b.q, _s.setScalar(b.size * f)));
      }
      chunks.count = n;
      chunks.instanceMatrix.needsUpdate = true;
      n = 0;
      for (let i = fl.length - 1; i >= 0; i--) {
        const f = fl[i];
        f.t += dt;
        if (f.t >= f.life) { fl.splice(i, 1); continue; }
        if (f.t < 0) continue;
        const k = f.t / f.life;
        const grow = 0.35 + 0.65 * (1 - Math.pow(1 - k, 3));
        flashes.setMatrixAt(n, _m.makeScale(f.size * grow, f.size * grow, 1).setPosition(f.pos));
        flashes.setColorAt(n, _c.copy(f.col).multiplyScalar(Math.pow(1 - k, 1.5) * 1.4));
        n++;
      }
      flashes.count = n;
      flashes.instanceMatrix.needsUpdate = true;
      if (flashes.instanceColor) flashes.instanceColor.needsUpdate = true;
    },
    crashNow() { crashT = 0; },
  };
}

// Level 4: black and white. Everything is black with white outlines (edge
// lines over black fills); the crystals switch to outline mode via the
// palette's uMono. The only colour comes from the explosions.
function outlined(geo, group, { fill = 0x000000, line = 0xffffff, threshold = 20 } = {}) {
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: fill, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, threshold), new THREE.LineBasicMaterial({ color: line }));
  mesh.add(edges);
  group.add(mesh);
  return mesh;
}

export function buildMono(scene) {
  const group = new THREE.Group();
  const sky = createStarSky({ base: 0x000000, nebA: 0x000000, nebB: 0x000000, neb: 0, star: 0xffffff, stars: 1.2 });
  group.add(sky.mesh);
  // Floor: a black disc with a white grid and rim, fading out with distance.
  outlined(new THREE.CylinderGeometry(12, 12, 0.4, 48).translate(0, -0.2, 1), group);
  const grid = new THREE.GridHelper(24, 24, 0xffffff, 0xffffff);
  grid.position.set(0, 0.01, 1);
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  group.add(grid);
  // White-edged monoliths, slabs and a far wireframe arch around the arena.
  const r = rng(17);
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2, d = 18 + r() * 45;
    const h = 3 + r() * 14, w = 1 + r() * 3;
    const g = r() < 0.5 ? new THREE.BoxGeometry(w, h, w * (0.3 + r())) : new THREE.CylinderGeometry(0, w, h, 3 + Math.floor(r() * 3));
    const m = outlined(g, group);
    m.position.set(Math.sin(a) * d, h / 2 - 1 - r() * 3, 1 - Math.cos(a) * d);
    m.rotation.set((r() - 0.5) * 0.3, r() * 6, (r() - 0.5) * 0.3);
  }
  const arch = outlined(new THREE.TorusGeometry(70, 3, 6, 40, Math.PI), group, { threshold: 1 });
  arch.position.set(0, -10, -110);
  const ring = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.TorusGeometry(160, 1, 4, 64)), new THREE.LineBasicMaterial({ color: 0x888888 }));
  ring.rotation.x = Math.PI / 2 - 0.25;
  ring.position.y = 40;
  group.add(ring);
  const asteroids = createAsteroids(group);
  scene.add(group);
  return {
    asteroids,
    group,
    sky: sky.uniforms,
    ambience: [],
    update(t, dt) {
      sky.uniforms.uTime.value = t;
      asteroids.update(Math.min(dt || 0, 0.1));
      ring.rotation.z = t * 0.01;
    },
    follow(pos) { sky.mesh.position.set(pos.x, 0, pos.z); },
    dispose() { disposeTree(group); },
  };
}
