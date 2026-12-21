import * as THREE from 'three';
import { PAL } from '../palette.js';

export const rand = (a, b) => a + Math.random() * (b - a);

// Shared instanced-crystal vertex shader. Passes world normal, view vector,
// object-space position and the per-instance colour (types use it as params).
export const crystalVert = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
varying vec3 vI;
#ifdef USE_COLOR
varying vec3 vVC;
#endif
void main() {
  vI = instanceColor;
  vP = position;
#ifdef USE_COLOR
  vVC = color;
#endif
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export function crystalMaterial(fragmentShader, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, ...PAL.u }, // palette uniforms are shared objects: setPalette updates every crystal
    vertexShader: crystalVert,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    ...opts,
  });
}

// Random unit vector.
export function randDir(out) {
  const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return out.set(Math.cos(a) * s, u, Math.sin(a) * s);
}

// Two unit vectors perpendicular to n (and each other).
export function basis(n, a, b) {
  a.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize();
  b.crossVectors(n, a);
}
