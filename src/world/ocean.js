import * as THREE from 'three';
import { suns } from './suns.js';

const vert = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// Water shading shared by the far ocean and the surf strip: sky/sun reflection.
export const waterGLSL = /* glsl */ `
uniform vec3 uSunDir[3];
uniform vec3 uSunCol[3];
vec3 ripples(vec2 p, float t, float amp) {
  return vec3(
    (sin(p.x * 0.8 + t * 1.3) * 0.05 + sin(p.y * 1.7 - t * 0.9 + p.x * 0.3) * 0.03) * amp,
    0.0,
    (sin(p.y * 0.6 + t) * 0.05 + sin((p.x + p.y) * 1.3 + t * 1.7) * 0.03) * amp);
}
vec3 water(vec3 v, vec3 n, float dist) {
  vec3 r = reflect(v, n);
  vec3 horizon = vec3(1.0, 0.42, 0.32);
  vec3 sky = mix(horizon, vec3(0.25, 0.06, 0.28), smoothstep(0.0, 0.35, max(r.y, 0.0)));
  float fres = pow(1.0 - max(dot(-v, n), 0.0), 4.0);
  vec3 col = mix(vec3(0.02, 0.03, 0.09), sky, 0.12 + 0.75 * fres);
  for (int i = 0; i < 3; i++) {
    float c = max(dot(r, uSunDir[i]), 0.0);
    col += uSunCol[i] * (pow(c, 400.0) * 4.0 + pow(c, 24.0) * 0.18);
  }
  return mix(col, horizon * 0.9, smoothstep(150.0, 800.0, dist));
}`;

// Surf: waves roll in toward the beach (+Z), steepen, break around z = -10 into
// foam and wash up the sand (the sand shader draws the swash in sync).
export const SURF = { period: 7.0, lambda: 8.0, zRef: -30.0, shore: -7.3, breakZ: -10.2 };
export const surfGLSL = /* glsl */ `
const float S_P = ${SURF.period.toFixed(2)}, S_L = ${SURF.lambda.toFixed(2)}, S_REF = ${SURF.zRef.toFixed(2)};
const float S_BREAK = ${SURF.breakZ.toFixed(2)}, S_SHORE = ${SURF.shore.toFixed(2)};
float surfU(vec2 p, float t) {   // 0 at a crest, rising behind it; ahead of a crest it's ~1
  float warp = 0.6 * sin(p.x * 0.15) + 0.3 * sin(p.x * 0.37 + 1.3);
  return fract(t / S_P - (p.y - S_REF + warp) / S_L);
}
float surfAmp(vec2 p) {
  float swell = 0.42 * smoothstep(-30.0, -14.0, p.y) * (1.0 - smoothstep(S_BREAK, S_BREAK + 1.8, p.y));
  float wash = 0.05 * smoothstep(S_BREAK, S_BREAK + 1.5, p.y) * (1.0 - smoothstep(S_SHORE - 0.6, S_SHORE + 0.3, p.y));
  return (swell + wash) * (1.0 - smoothstep(26.0, 38.0, abs(p.x)));
}
float surfH(vec2 p, float t) {
  float u = surfU(p, t);
  return surfAmp(p) * max(exp(-4.0 * u), smoothstep(0.86, 1.0, u)); // long back, steep face
}`;

const frag = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;
${waterGLSL}
void main() {
  vec3 toFrag = vWorld - cameraPosition;
  float dist = length(toFrag.xz);
  vec3 v = normalize(toFrag);
  vec2 p = vWorld.xz;
  float amp = 1.0 / (1.0 + dist * 0.04); // calm far away to avoid shimmer
  vec3 n = normalize(vec3(0.0, 1.0, 0.0) + ripples(p, uTime, amp));
  gl_FragColor = vec4(water(v, n, dist), 1.0);
}`;

const surfVert = /* glsl */ `
uniform float uTime;
varying vec3 vWorld; varying vec3 vN; varying float vU; varying float vAmp;
${surfGLSL}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec2 p = w.xz;
  float e = 0.25;
  float h = surfH(p, uTime);
  float hx = surfH(p + vec2(e, 0.0), uTime), hz = surfH(p + vec2(0.0, e), uTime);
  vN = normalize(vec3(h - hx, e, h - hz));
  w.y += h;
  vWorld = w.xyz;
  vU = surfU(p, uTime);
  vAmp = surfAmp(p);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const surfFrag = /* glsl */ `
uniform float uTime;
varying vec3 vWorld; varying vec3 vN; varying float vU; varying float vAmp;
${waterGLSL}
${surfGLSL}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 toFrag = vWorld - cameraPosition;
  float dist = length(toFrag.xz);
  vec3 v = normalize(toFrag);
  vec2 p = vWorld.xz;
  vec3 n = normalize(vN + ripples(p, uTime, 0.6));
  vec3 col = water(v, n, dist);
  // Water seen through the steep face of a wave glows a little (sunlit, translucent).
  col += vec3(0.25, 0.5, 0.45) * smoothstep(0.86, 0.99, vU) * smoothstep(0.08, 0.35, vAmp) * 0.35;
  // Foam: whitecaps on crests near the break, then a whitewater sheet rushing to shore.
  float nz = noise(p * vec2(1.3, 2.6) + vec2(0.0, -uTime * 0.6)) * 0.6 + noise(p * 5.0 - uTime * 0.3) * 0.4;
  float nearBreak = smoothstep(S_BREAK - 4.0, S_BREAK, p.y);
  float cap = smoothstep(0.93, 1.0, vU) * nearBreak * smoothstep(0.1, 0.3, vAmp);
  float sheet = (1.0 - smoothstep(0.0, 0.45, vU)) * smoothstep(S_BREAK - 0.5, S_BREAK + 0.8, p.y);
  float foam = clamp((cap * 1.4 + sheet) * (0.45 + 0.8 * nz) - 0.25, 0.0, 1.0);
  col = mix(col, vec3(0.95, 0.88, 0.9), foam);
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSurf(skyUniforms) {
  const uniforms = {
    uTime: skyUniforms.uTime,
    uSunDir: { value: suns.map((s) => s.dir) },
    uSunCol: { value: suns.map((s) => s.color) },
  };
  const geo = new THREE.PlaneGeometry(80, 26, 96, 64).rotateX(-Math.PI / 2).translate(0, 0, -30 + 13);
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: surfVert, fragmentShader: surfFrag }));
}

export function createOcean(skyUniforms) {
  const uniforms = {
    uTime: skyUniforms.uTime,
    uSunDir: { value: suns.map((s) => s.dir) },
    uSunCol: { value: suns.map((s) => s.color) },
  };
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(850, 64).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag }),
  );
  mesh.position.y = -0.03; // just under the surf strip, so they don't fight
  return mesh;
}
