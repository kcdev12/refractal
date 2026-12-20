import * as THREE from 'three';
import { suns } from './suns.js';

const vert = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const frag = /* glsl */ `
uniform float uTime;
uniform float uTrip;
uniform vec3 uSunDir[3];
uniform vec3 uSunCol[3];
varying vec3 vWorld;
void main() {
  vec3 toFrag = vWorld - cameraPosition;
  float dist = length(toFrag.xz);
  vec3 v = normalize(toFrag);
  vec2 p = vWorld.xz;
  float amp = 1.0 / (1.0 + dist * 0.04); // calm far away to avoid shimmer
  vec3 n = normalize(vec3(
    (sin(p.x * 0.8 + uTime * 1.3) * 0.05 + sin(p.y * 1.7 - uTime * 0.9 + p.x * 0.3) * 0.03) * amp,
    1.0,
    (sin(p.y * 0.6 + uTime) * 0.05 + sin((p.x + p.y) * 1.3 + uTime * 1.7) * 0.03) * amp));
  vec3 r = reflect(v, n);
  vec3 horizon = vec3(1.0, 0.42, 0.32);
  vec3 sky = mix(horizon, vec3(0.25, 0.06, 0.28), smoothstep(0.0, 0.35, max(r.y, 0.0)));
  float fres = pow(1.0 - max(dot(-v, n), 0.0), 4.0);
  vec3 col = mix(vec3(0.02, 0.03, 0.09), sky, 0.12 + 0.75 * fres);
  for (int i = 0; i < 3; i++) {
    float c = max(dot(r, uSunDir[i]), 0.0);
    col += uSunCol[i] * (pow(c, 400.0) * 4.0 + pow(c, 24.0) * 0.18);
  }
  if (uTrip > 0.001) {
    vec3 rainbow = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + dist * 0.02 - uTime * 0.5));
    col += rainbow * uTrip * (0.25 + fres);
  }
  col = mix(col, horizon * 0.9, smoothstep(150.0, 800.0, dist));
  gl_FragColor = vec4(col, 1.0);
}`;

export function createOcean(skyUniforms) {
  const uniforms = {
    uTime: skyUniforms.uTime,
    uTrip: skyUniforms.uTrip,
    uSunDir: { value: suns.map((s) => s.dir) },
    uSunCol: { value: suns.map((s) => s.color) },
  };
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(850, 64).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag }),
  );
  mesh.position.y = 0.0;
  return mesh;
}
