import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { disposeTree, flatShade, merge, rng } from './util.js';
import { playSample } from '../core/audio.js';

// Level 3: a fleet battle. You stand on the upper deck of a capital ship among
// a fleet of big flat-shaded red-and-white warships (original designs built
// from wedges and slabs), with explosions blooming in the distance and
// polygon debris tumbling past.
const WHITE = 0xe8e4de, RED = 0xc4232a, DARK = 0x3a3d46;
const KEY = new THREE.Vector3(0.5, 0.7, 0.4);

// One warship: an arrowhead hull with a white top and a red keel, a stepped
// bridge tower, side sponsons and engine blocks. Seeded for variety.
function warship(seed) {
  const r = rng(seed);
  const len = 1, w = 0.22 + r() * 0.12, h = 0.08 + r() * 0.05;
  const parts = [];
  const sh = (g, c) => parts.push(flatShade(g, c, { key: KEY }));
  // Hull: a long wedge (pointed nose toward -z), white upper and red lower halves.
  const top = new THREE.CylinderGeometry(0, w, len, 4, 1).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4).scale(1, h * 6, 1);
  sh(top.clone().translate(0, h * 0.5, 0), WHITE);
  sh(top.clone().scale(0.85, 0.6, 0.95).translate(0, -h * 0.4, 0.02), RED);
  // Stepped bridge tower toward the stern.
  let y = h * 1.5, tw = w * 0.5;
  for (let i = 0; i < 2 + Math.floor(r() * 3); i++) {
    sh(new THREE.BoxGeometry(tw, h * 0.9, tw * 0.9).translate(0, y, 0.22 + i * 0.02), i % 2 ? RED : WHITE);
    y += h * 0.8; tw *= 0.72;
  }
  // Sponsons and a dorsal fin.
  for (const sx of [-1, 1]) sh(new THREE.BoxGeometry(w * 0.4, h * 0.6, 0.3).translate(sx * w * 0.75, 0, 0.15 + r() * 0.1), r() < 0.5 ? WHITE : RED);
  sh(new THREE.BoxGeometry(0.01, h * 2.5, 0.25).translate(0, h * 2, 0.35), RED);
  // Engine block.
  sh(new THREE.BoxGeometry(w * 1.1, h * 1.4, 0.08).translate(0, 0, 0.5), DARK);
  return merge(parts);
}

const flashVert = /* glsl */ `
varying vec2 vQ;
void main() {
  vQ = position.xy;
  vec4 v = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
  v.xy += position.xy * length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * v;
}`;
const flashFrag = /* glsl */ `
uniform float uA;
uniform vec3 uC;
varying vec2 vQ;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float core = exp(-r * r * 9.0), shell = exp(-pow((r - 0.7) / 0.12, 2.0)) * 0.5;
  gl_FragColor = vec4((vec3(1.0, 0.95, 0.85) * core + uC * (core + shell)) * uA, 1.0);
}`;

export function buildBattle(scene) {
  const group = new THREE.Group();
  const sky = createStarSky({ base: 0x040206, nebA: 0x3a0a12, nebB: 0x2a1840, neb: 1.0 });
  group.add(sky.mesh);

  // Our capital ship: the deck you stand on, the bow stretching ahead, a tower behind.
  const own = [];
  const sh = (g, c) => own.push(flatShade(g, c, { key: KEY }));
  sh(new THREE.BoxGeometry(22, 1, 30).translate(0, -0.5, 4), DARK);
  sh(new THREE.BoxGeometry(22.2, 0.2, 30.2).translate(0, -0.08, 4), 0x50545e);
  sh(new THREE.CylinderGeometry(0, 11, 70, 4).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 0.5, 1).translate(0, -3, -45), WHITE);
  sh(new THREE.CylinderGeometry(0, 9, 64, 4).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 0.35, 1).translate(0, -7, -42), RED);
  sh(new THREE.BoxGeometry(30, 6, 40).translate(0, -4, 30), WHITE);
  sh(new THREE.BoxGeometry(28, 3, 38).translate(0, -8.5, 30), RED);
  sh(new THREE.BoxGeometry(8, 7, 6).translate(0, 3.5, 22), WHITE);
  sh(new THREE.BoxGeometry(6, 3, 4.5).translate(0, 8, 22), RED);
  sh(new THREE.BoxGeometry(4, 2, 3).translate(0, 10.5, 22), WHITE);
  for (const sx of [-1, 1]) {
    sh(new THREE.BoxGeometry(2, 1.2, 2).translate(sx * 9, 0.6, -6), 0x50545e);
    sh(new THREE.BoxGeometry(0.4, 0.4, 4).translate(sx * 9, 1.0, -8), 0x50545e);
    sh(new THREE.BoxGeometry(1.5, 0.15, 30).translate(sx * 10.2, 0.05, 4), RED); // deck edge stripes
  }
  group.add(new THREE.Mesh(merge(own), new THREE.MeshBasicMaterial({ vertexColors: true })));

  // The fleet: a few distinct designs, many instances, drifting slowly.
  const r = rng(11);
  const ships = [];
  const designs = [warship(3), warship(8), warship(21)];
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(designs[i % 3], mat);
    const a = -Math.PI * 0.85 + r() * Math.PI * 1.7, d = 120 + r() * 320, s = 60 + r() * 120;
    m.position.set(Math.sin(a) * d, -20 + r() * 90, -Math.cos(a) * d * 0.9 + 20);
    m.scale.setScalar(s);
    m.rotation.y = a + Math.PI * (r() < 0.5 ? 0.5 : -0.5) + (r() - 0.5) * 0.6;
    m.rotation.z = (r() - 0.5) * 0.25;
    group.add(m);
    ships.push({ m, v: new THREE.Vector3(0, 0, -1).applyEuler(m.rotation).multiplyScalar(1.5 + r() * 2) });
  }

  // Polygon debris: tumbling flat-shaded shards, one instanced mesh.
  const DEB = 160;
  const debGeo = flatShade(new THREE.TetrahedronGeometry(1, 0).scale(1, 0.4, 1.6), 0x8a8e98, { key: KEY });
  const debris = new THREE.InstancedMesh(debGeo, new THREE.MeshBasicMaterial({ vertexColors: true }), DEB);
  debris.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DEB * 3), 3);
  const deb = [];
  for (let i = 0; i < DEB; i++) {
    const p = new THREE.Vector3((r() - 0.5) * 300, (r() - 0.3) * 120, -30 - r() * 250);
    if (p.length() < 40) p.multiplyScalar(40 / p.length());
    deb.push({ p, v: new THREE.Vector3((r() - 0.5) * 3, (r() - 0.5) * 1, (r() - 0.2) * 3), q: new THREE.Euler(r() * 6, r() * 6, r() * 6), w: new THREE.Vector3((r() - 0.5) * 1.5, (r() - 0.5) * 1.5, (r() - 0.5) * 1.5), s: 0.4 + r() * 3 });
    const c = r() < 0.25 ? new THREE.Color(RED) : new THREE.Color(1, 1, 1).multiplyScalar(0.6 + r() * 0.5);
    debris.setColorAt(i, c);
  }
  group.add(debris);

  // Distant explosions: a pool of flash billboards.
  const flashes = [];
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 }, uC: { value: new THREE.Color(1, 0.4, 0.1) } }, vertexShader: flashVert, fragmentShader: flashFrag,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    f.visible = false;
    f.frustumCulled = false;
    group.add(f);
    flashes.push({ f, t: 1, life: 1, size: 1 });
  }
  let nextBoom = 1.5;
  scene.add(group);

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
  let last = 0;
  return {
    group,
    sky: sky.uniforms,
    ambience: [{ name: 'battle', pos: new THREE.Vector3(0, 10, -60), gain: 0.55, ref: 60, rolloff: 0.3 }],
    update(t) {
      const dt = Math.min(0.1, Math.max(0, t - last));
      last = t;
      sky.uniforms.uTime.value = t;
      for (const s of ships) s.m.position.addScaledVector(s.v, dt);
      for (let i = 0; i < DEB; i++) {
        const d = deb[i];
        d.p.addScaledVector(d.v, dt);
        d.q.x += d.w.x * dt; d.q.y += d.w.y * dt; d.q.z += d.w.z * dt;
        _m.compose(d.p, _q.setFromEuler(d.q), _s.setScalar(d.s));
        debris.setMatrixAt(i, _m);
      }
      debris.instanceMatrix.needsUpdate = true;
      // A far-off ship takes a hit every couple of seconds: a flash, then a quiet boom.
      nextBoom -= dt;
      if (nextBoom <= 0) {
        nextBoom = 1.2 + Math.random() * 2.5;
        const fl = flashes.find((x) => x.t >= x.life);
        if (fl) {
          const s = ships[Math.floor(Math.random() * ships.length)].m;
          fl.f.position.copy(s.position).add(_s.set((Math.random() - 0.5) * s.scale.x * 0.6, (Math.random() - 0.2) * s.scale.x * 0.2, (Math.random() - 0.5) * s.scale.x * 0.6));
          fl.t = 0; fl.life = 1.2 + Math.random() * 1.5; fl.size = 8 + Math.random() * 22;
          fl.f.material.uniforms.uC.value.setRGB(1, 0.3 + Math.random() * 0.4, 0.1);
          fl.f.visible = true;
          playSample('boom', { gain: 0.12 + Math.random() * 0.15, rate: 0.8 + Math.random() * 0.3, when: 0.2 + Math.random() * 0.6 });
        }
      }
      for (const fl of flashes) {
        if (fl.t >= fl.life) { fl.f.visible = false; continue; }
        fl.t += dt;
        const k = fl.t / fl.life;
        fl.f.scale.setScalar(fl.size * (0.3 + Math.sqrt(k)));
        fl.f.material.uniforms.uA.value = Math.min(1, k * 12) * Math.pow(1 - k, 2);
      }
    },
    follow(pos) { sky.mesh.position.set(pos.x, 0, pos.z); },
    dispose() { disposeTree(group); },
  };
}
