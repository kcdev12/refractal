import * as THREE from 'three';
import { lensGLSL, lensUniforms } from '../world/sky.js';

// Deep-space sky for levels 2-4: a dark base, soft two-tone nebula clouds, a
// faint galactic band and stars, all lensed by wells and black holes.
const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const frag = /* glsl */ `
uniform float uTime;
uniform vec3 uBase, uNebA, uNebB, uStar;
uniform float uNeb, uStars;
${lensGLSL}
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  vec3 d = normalize(vDir);
  float ring, dark;
  d = lens(d, ring, dark);
  float n = vnoise(d * 2.5) * 0.55 + vnoise(d * 5.5) * 0.3 + vnoise(d * 12.0) * 0.15;
  float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.9, -0.2))) / 0.25, 2.0));
  vec3 col = uBase + mix(uNebA, uNebB, smoothstep(0.35, 0.7, vnoise(d * 1.7 + 3.0))) * smoothstep(0.4, 0.85, n) * uNeb;
  col += uNebB * band * 0.12 * uNeb;
  vec3 q = floor(d * 420.0);
  float s = step(1.0 - 0.003 * uStars * (1.0 + band * 2.0), hash(q));
  col += uStar * s * (0.5 + 0.5 * hash(q + 7.0)) * (0.7 + 0.3 * sin(uTime * 2.0 + hash(q) * 30.0));
  col = col * (1.0 - dark) + vec3(1.0, 0.85, 0.7) * ring * 0.35;
  gl_FragColor = vec4(col, 1.0);
}`;

export function createStarSky({ base = 0x020208, nebA = 0x1a0a40, nebB = 0x0a3050, neb = 1, star = 0xffffff, stars = 1 } = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uBase: { value: new THREE.Color(base) }, uNebA: { value: new THREE.Color(nebA) }, uNebB: { value: new THREE.Color(nebB) },
    uStar: { value: new THREE.Color(star) }, uNeb: { value: neb }, uStars: { value: stars },
    ...lensUniforms(),
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24),
    new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false }));
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
