import * as THREE from 'three';
import { suns } from './suns.js';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // pin to far plane
}`;

const frag = /* glsl */ `
uniform float uTime;
uniform float uTrip;
uniform vec3 uSunDir[3];
uniform vec3 uSunCol[3];
uniform float uSunSize[3];
uniform vec3 uLensDir[6];  // gravitational lenses (wells, black holes): direction from the viewer
uniform float uLensE[6];   // ... and angular Einstein radius (0 = off)
varying vec3 vDir;

float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

void main() {
  vec3 d = normalize(vDir);
  // Point-lens mapping: a pixel at angle th from a lens sees the sky at th - e^2/th
  // (inside the Einstein ring that flips to the other side), plus a bright ring.
  float ring = 0.0, dark = 0.0;
  for (int i = 0; i < 6; i++) {
    float e = uLensE[i];
    if (e <= 0.0) continue;
    float c = dot(d, uLensDir[i]);
    if (c < cos(min(1.5, e * 7.0))) continue;
    float th = acos(clamp(c, -1.0, 1.0));
    vec3 ax = d - uLensDir[i] * c;
    float al = length(ax);
    ax = al > 1e-5 ? ax / al : vec3(0.0, 1.0, 0.0);
    float b = max(-1.2, th - e * e / max(th, 1e-4));
    d = normalize(cos(b) * uLensDir[i] + sin(b) * ax);
    ring += exp(-pow((th - e) / (e * 0.06), 2.0));
    dark = max(dark, 1.0 - smoothstep(e * 0.35, e * 0.7, th));
  }
  float h = d.y;
  vec3 horizon = vec3(1.0, 0.42, 0.32);
  vec3 mid = vec3(0.5, 0.12, 0.45);
  vec3 zenith = vec3(0.03, 0.02, 0.1);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.18, h));
  col = mix(col, zenith, smoothstep(0.15, 0.7, h));
  col = mix(col, vec3(0.08, 0.03, 0.1), smoothstep(0.0, -0.2, h));

  for (int i = 0; i < 3; i++) {
    float c = dot(d, uSunDir[i]);
    float r = uSunSize[i];
    float disc = smoothstep(cos(r), cos(r * 0.85), c);
    float cc = max(c, 0.0);
    float glow = pow(cc, 400.0 / (r * 40.0)) * 0.6 + pow(cc, 6.0) * 0.12;
    col += uSunCol[i] * (disc * 1.3 + glow);
  }

  // Stars, fading in toward the zenith.
  vec3 q = floor(d * 380.0);
  float s = step(0.9975, hash(q));
  float tw = 0.6 + 0.4 * sin(uTime * 3.0 + hash(q + 1.0) * 40.0);
  col += vec3(s * tw) * smoothstep(0.15, 0.6, h);

  // Reward plume: swirling kaleidoscope across the whole sky.
  if (uTrip > 0.001) {
    float a = atan(d.x, -d.z);
    float r = acos(clamp(d.y, -1.0, 1.0));
    float k = abs(mod(a * 3.0 / 3.14159, 2.0) - 1.0); // kaleidoscope fold
    float w = sin(r * 18.0 - uTime * 5.0 + sin(k * 9.0 + uTime) * 3.0);
    vec3 rainbow = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + r * 1.5 + k * 0.6 - uTime * 0.35));
    vec3 trip = rainbow * (0.55 + 0.45 * w) * 1.4;
    col = mix(col, col * 0.3 + trip, uTrip);
  }
  col = col * (1.0 - dark) + vec3(1.0, 0.8, 0.6) * ring * 0.35;
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky() {
  const uniforms = {
    uTime: { value: 0 },
    uTrip: { value: 0 },
    uSunDir: { value: suns.map((s) => s.dir) },
    uSunCol: { value: suns.map((s) => s.color) },
    uSunSize: { value: suns.map((s) => s.size) },
    uLensDir: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 1, 0)) },
    uLensE: { value: new Array(6).fill(0) },
  };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(900, 48, 24),
    new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false }),
  );
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
