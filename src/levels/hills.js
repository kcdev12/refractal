import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { disposeTree, rng } from './util.js';

// Digital hills: green rolling hills that feel computer-made. The ground is one mesh whose shader
// draws a glowing grid (lines every 2 m, laid over the hill shape) on a dark green surface shaded by
// slope, with pulses of light running out across the grid and the far hills fading into a green haze.
// Your spot is flat; the hills rise around it. Overhead: a dark sky with a green aurora (the shared
// star sky, so black holes lens it), a huge striped wireframe sun sitting on the horizon, and
// wireframe polyhedra floating and turning in the distance (one instanced draw, barycentric wire).
// All original. Draws: ground, sun, horizon glow, shapes, sky.
const CX = 0, CZ = 1; // the flat spot you stand on
const FLAT = 9; // metres of flat ground around it

// Height of the hills at (x, z): smooth rolling waves that grow with distance from your spot.
export function hillHeight(x, z) {
  const dx = x - CX, dz = z - CZ, d = Math.hypot(dx, dz);
  // You stand on a flat plateau; beyond its edge the ground rolls away below you in green hills
  // (mostly lower than you, so you look down over them), rising again into far ridges.
  const ramp = THREE.MathUtils.smoothstep(d, FLAT, FLAT + 16);
  const h = 3.2 * Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.038 - 0.4)
    + 2.0 * Math.sin((x + z) * 0.071 + 2.1)
    + 1.3 * Math.cos(x * 0.11 - z * 0.06)
    + 0.6 * Math.sin(x * 0.21 + z * 0.17);
  const drop = -7 * THREE.MathUtils.smoothstep(d, FLAT, FLAT + 20) + 10 * THREE.MathUtils.smoothstep(d, 120, 300);
  return ramp * h * 1.3 + drop;
}

const groundVert = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const groundFrag = /* glsl */ `
uniform float uTime; uniform vec3 uCenter;
varying vec3 vW;
float gridLine(vec2 p, float spacing, float width) {
  vec2 g = abs(fract(p / spacing - 0.5) - 0.5) * spacing;
  vec2 fw = fwidth(p) * width;
  vec2 l = 1.0 - smoothstep(vec2(0.0), fw, g);
  return max(l.x, l.y);
}
void main() {
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  if (n.y < 0.0) n = -n;
  float light = 0.35 + 0.65 * max(0.0, dot(n, normalize(vec3(-0.4, 0.8, -0.5))));
  float d = length(vW.xz - uCenter.xz);
  vec3 base = vec3(0.01, 0.07, 0.035) * light;
  // the grid: fine lines every 0.75 m, brighter major lines every 3 m
  float fine = gridLine(vW.xz, 0.75, 1.1);
  float major = gridLine(vW.xz, 3.0, 1.6);
  // fade the fine grid out with distance (it would shimmer), keep the major one longer
  float fade = 1.0 - smoothstep(18.0, 60.0, d);
  float fadeM = 1.0 - smoothstep(50.0, 160.0, d);
  // pulses of light running outward over the grid
  float pulse = pow(0.5 + 0.5 * sin(d * 0.35 - uTime * 2.2), 14.0) * (1.0 - smoothstep(10.0, 120.0, d));
  // contour lines along the hill height
  float contour = (1.0 - smoothstep(0.0, fwidth(vW.y) * 1.5, abs(fract(vW.y / 1.5) - 0.5) * 1.5 - 0.7)) * step(0.3, abs(vW.y)) * 0.25;
  vec3 lineCol = vec3(0.25, 1.0, 0.45);
  vec3 col = base + lineCol * (fine * 0.45 * fade + major * 0.9 * fadeM + contour * fade) * (0.75 + 1.4 * pulse)
           + vec3(0.1, 0.6, 0.3) * pulse * 0.08;
  // green haze in the distance
  float haze = smoothstep(60.0, 300.0, d);
  col = mix(col, vec3(0.02, 0.16, 0.08), haze);
  gl_FragColor = vec4(col, 1.0);
}`;

// The ground: a square grid of rings, dense near you and coarse far away (a radial mesh).
function groundGeometry() {
  const rings = [0, 3, 6, 9];
  for (let r = 10.5; r < 340; r *= 1.06) rings.push(r);
  const SEG = 128, pos = [], idx = [];
  for (let i = 0; i < rings.length; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = (j / SEG) * Math.PI * 2, x = CX + Math.cos(a) * rings[i], z = CZ + Math.sin(a) * rings[i];
      pos.push(x, hillHeight(x, z), z);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < SEG; j++) {
    const a = i * SEG + j, b = i * SEG + (j + 1) % SEG, c = a + SEG, d = b + SEG;
    idx.push(a, b, c, b, d, c); // wound to face up (seen from above)
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// A huge wireframe sun on the horizon: a glowing disc cut by horizontal stripes, brighter at the top.
const sunFrag = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float y = vUv.y;
  float stripes = step(0.5, fract(y * 14.0 - uTime * 0.25)) * smoothstep(0.62, 0.3, y) + step(0.62, y);
  float rim = smoothstep(0.93, 1.0, r);
  vec3 col = mix(vec3(0.1, 0.9, 0.45), vec3(0.75, 1.0, 0.55), y) * (stripes * 0.85 + rim * 0.6);
  gl_FragColor = vec4(col * (1.0 - smoothstep(0.98, 1.0, r) * 0.5), 1.0);
}`;
const uvVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// Floating wireframe polyhedra (barycentric wire shader, instanced).
const wireVert = /* glsl */ `
attribute vec3 aBary;
varying vec3 vBary;
void main() {
  vBary = aBary;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const wireFrag = /* glsl */ `
varying vec3 vBary;
void main() {
  vec3 w = fwidth(vBary);
  vec3 e = smoothstep(vec3(0.0), w * 1.4, vBary);
  float line = 1.0 - min(min(e.x, e.y), e.z);
  if (line < 0.02) discard;
  gl_FragColor = vec4(vec3(0.3, 1.0, 0.55) * line, 1.0);
}`;

function withBary(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1;
  g.setAttribute('aBary', new THREE.BufferAttribute(b, 3));
  return g;
}

export function buildHills(scene) {
  const group = new THREE.Group();
  const R = rng(61);
  const sky = createStarSky({ base: 0x010604, nebA: 0x06401c, nebB: 0x03303a, neb: 0.9, star: 0xc8ffd8, stars: 0.8 });
  const time = { value: 0 }, center = { value: new THREE.Vector3(CX, 0, CZ) };
  const ground = new THREE.Mesh(groundGeometry(), new THREE.ShaderMaterial({
    uniforms: { uTime: time, uCenter: center }, vertexShader: groundVert, fragmentShader: groundFrag,
  }));
  ground.frustumCulled = false;

  // The sun: low on the horizon ahead and a little to the left.
  const sunMat = new THREE.ShaderMaterial({ uniforms: { uTime: time }, vertexShader: uvVert, fragmentShader: sunFrag, depthWrite: false });
  const sun = new THREE.Mesh(new THREE.CircleGeometry(90, 64), sunMat);
  sun.position.set(-120, 30, -520);
  sun.lookAt(0, 30, 0);
  sun.renderOrder = -9;
  // A glow band hugging the horizon all the way round.
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(600, 600, 120, 64, 1, true), new THREE.ShaderMaterial({
    vertexShader: uvVert,
    fragmentShader: /* glsl */ `varying vec2 vUv; void main() { float a = pow(1.0 - vUv.y, 3.0); gl_FragColor = vec4(vec3(0.05, 0.4, 0.2) * a, 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.BackSide,
  }));
  glow.position.y = 50;
  glow.renderOrder = -9;

  // Wireframe shapes floating over the hills, turning slowly.
  const shapes = [new THREE.IcosahedronGeometry(1, 0), new THREE.OctahedronGeometry(1, 0), new THREE.DodecahedronGeometry(1, 0), new THREE.TetrahedronGeometry(1, 0)];
  const N = 22;
  const wire = new THREE.ShaderMaterial({ vertexShader: wireVert, fragmentShader: wireFrag, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const meshes = shapes.map((s) => { const m = new THREE.InstancedMesh(withBary(s), wire, N); m.count = 0; m.frustumCulled = false; return m; });
  const floaters = [];
  for (let i = 0; i < N * 2; i++) {
    const a = R() * Math.PI * 2, d = 45 + R() * 160;
    const x = CX + Math.cos(a) * d, z = CZ + Math.sin(a) * d;
    floaters.push({ m: meshes[i % 4], x, z, y: hillHeight(x, z) + 8 + R() * 25, s: 2 + R() * 7, spin: (R() - 0.5) * 0.4, ph: R() * 6 });
  }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

  group.add(sky.mesh, glow, sun, ground, ...meshes);
  scene.add(group);
  return {
    group,
    sky: sky.uniforms,
    ground: hillHeight, // crawlers, grenades and the START pad follow the hills
    ambience: [],
    update(t) {
      time.value = t;
      sky.uniforms.uTime.value = t;
      for (const m of meshes) m.count = 0;
      for (const f of floaters) {
        const i = f.m.count++;
        _e.set(t * f.spin + f.ph, t * f.spin * 0.7, f.ph);
        f.m.setMatrixAt(i, _m.compose(_p.set(f.x, f.y + Math.sin(t * 0.4 + f.ph) * 1.5, f.z), _q.setFromEuler(_e), _s.setScalar(f.s)));
      }
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    },
    follow(p) { sky.mesh.position.set(p.x, 0, p.z); glow.position.x = p.x; glow.position.z = p.z; },
    dispose() { disposeTree(group); },
  };
}
