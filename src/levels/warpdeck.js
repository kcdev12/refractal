import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { disposeTree, flatShade, merge, rng } from './util.js';

// Level 2: standing on the open deck of an alien ship at warp speed. A round
// deck with glowing rails, the hull's nose ahead and engine pods behind, and
// stars streaming past in every direction (one draw call of streak lines,
// animated in the vertex shader).
const STARS = 1600;
const streakVert = /* glsl */ `
attribute vec3 seed;   // x, y: position across the flow, z: phase along it
attribute float end;   // 0 = head, 1 = tail of the streak
uniform float uTime, uSpeed, uLen;
varying float vA;
void main() {
  float L = 700.0;
  float z = mod(seed.z + uTime * uSpeed, L) - L * 0.6;   // flows toward +z (past you)
  vec3 p = vec3(seed.xy, z - end * uLen);
  vA = (1.0 - end) * smoothstep(-L * 0.6, -L * 0.45, z) * (1.0 - smoothstep(L * 0.3, L * 0.4, z));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const streakFrag = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() { gl_FragColor = vec4(uColor * vA, 1.0); }`;

export function makeStreaks(count, rMin, rMax, color, seedN = 3) {
  const r = rng(seedN);
  const seed = new Float32Array(count * 2 * 3), end = new Float32Array(count * 2), pos = new Float32Array(count * 2 * 3);
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, rad = rMin + Math.pow(r(), 0.6) * (rMax - rMin);
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad, z = r() * 700;
    for (let j = 0; j < 2; j++) { seed.set([x, y, z], (i * 2 + j) * 3); end[i * 2 + j] = j; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSpeed: { value: 220 }, uLen: { value: 40 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: streakVert, fragmentShader: streakFrag,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  m.frustumCulled = false;
  return m;
}

function deck() {
  const parts = [];
  const hull = 0x2a3550, trim = 0x8fa8c8;
  // Round deck plate with a raised rim, the hull nose ahead (-Z) and two engine pods behind.
  parts.push(flatShade(new THREE.CylinderGeometry(9.5, 9, 0.6, 12).translate(0, -0.3, 1), hull));
  parts.push(flatShade(new THREE.CylinderGeometry(10.2, 10.2, 0.35, 12, 1, true).translate(0, 0.0, 1), trim));
  const nose = new THREE.ConeGeometry(7, 40, 6).rotateX(-Math.PI / 2).scale(1, 0.35, 1).translate(0, -1.6, -26);
  parts.push(flatShade(nose, hull));
  parts.push(flatShade(new THREE.BoxGeometry(26, 1.2, 14).translate(0, -1.4, 4), hull));
  for (const sx of [-1, 1]) {
    parts.push(flatShade(new THREE.CylinderGeometry(2.2, 2.8, 18, 8).rotateX(Math.PI / 2).translate(sx * 13, -1.2, 12), trim));
    parts.push(flatShade(new THREE.BoxGeometry(6, 0.5, 3).translate(sx * 9, -1.2, 9), hull));
  }
  // A couple of consoles on the deck edge.
  for (const [x, z, a] of [[-6, -4, 0.6], [6, -4, -0.6], [0, -6.5, 0]]) {
    const c = new THREE.BoxGeometry(1.4, 1.0, 0.6).rotateX(-0.3).rotateY(a).translate(x, 0.5, z);
    parts.push(flatShade(c, 0x3a4868));
  }
  return new THREE.Mesh(merge(parts), new THREE.MeshBasicMaterial({ vertexColors: true }));
}

export function buildWarpDeck(scene) {
  const group = new THREE.Group();
  const sky = createStarSky({ base: 0x01020a, nebA: 0x120a40, nebB: 0x06264a, neb: 0.8 });
  group.add(sky.mesh, deck());
  // Glowing rail ring, deck edge strip and engine glows.
  const glow = new THREE.MeshBasicMaterial({ color: 0x66ccff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const rail = new THREE.Mesh(new THREE.TorusGeometry(9.3, 0.05, 6, 64).rotateX(Math.PI / 2).translate(0, 1.0, 1), glow);
  const strip = new THREE.Mesh(new THREE.TorusGeometry(9.9, 0.08, 4, 64).rotateX(Math.PI / 2).translate(0, 0.18, 1), glow);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 5).translate(Math.cos(a) * 9.3, 0.5, 1 + Math.sin(a) * 9.3),
      new THREE.MeshBasicMaterial({ color: 0x8fa8c8 }));
    group.add(post);
  }
  const engines = new THREE.Group();
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.CircleGeometry(2.0, 16).translate(sx * 13, -1.2, 21.05),
      new THREE.MeshBasicMaterial({ color: 0x88ddff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    engines.add(e);
  }
  // Stars streaming past in every direction: a cylinder of streaks around the flight axis.
  const streaks = makeStreaks(STARS, 6, 260, 0xcfe6ff, 5);
  group.add(rail, strip, engines, streaks);
  scene.add(group);
  return {
    group,
    sky: sky.uniforms,
    crawlRadius: 8.5, // crawlers climb on at the deck's edge
    ambience: [{ name: 'shipdeck', pos: new THREE.Vector3(0, -1, 12), gain: 0.7, ref: 8, rolloff: 0.5 }],
    update(t) {
      sky.uniforms.uTime.value = t;
      const u = streaks.material.uniforms;
      u.uTime.value = t;
      u.uSpeed.value = 220 + 30 * Math.sin(t * 0.3);
      glow.opacity = 0.75 + 0.25 * Math.sin(t * 2.0);
      for (const e of engines.children) e.material.opacity = 0.7 + 0.3 * Math.sin(t * 17 + e.position.x);
    },
    follow(pos) { sky.mesh.position.set(pos.x, 0, pos.z); },
    dispose() { disposeTree(group); },
  };
}
