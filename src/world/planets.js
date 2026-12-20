import * as THREE from 'three';
import { suns } from './suns.js';

const vert = /* glsl */ `
varying vec3 vN;
varying vec3 vLocal;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform float uBands;
uniform vec3 uSun;
uniform float uTime;
varying vec3 vN;
varying vec3 vLocal;
void main() {
  vec3 p = normalize(vLocal);
  float b = sin(p.y * uBands + sin(p.x * 3.0 + uTime * 0.05) * 1.5);
  vec3 col = mix(uA, uB, 0.5 + 0.5 * b);
  float lit = smoothstep(-0.15, 0.5, dot(vN, uSun));
  gl_FragColor = vec4(col * (0.08 + lit * 0.95), 1.0);
}`;

const ringFrag = /* glsl */ `
uniform vec3 uCol;
varying vec2 vUv;
varying vec3 vLocal;
void main() {
  float r = length(vLocal.xy);
  float bands = 0.5 + 0.5 * sin(r * 0.9);
  float a = smoothstep(0.0, 0.1, bands) * 0.55;
  gl_FragColor = vec4(uCol * (0.6 + bands), a);
}`;
const ringVert = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocal;
void main() { vUv = uv; vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// Each body travels along a tilted great circle around the player, very slowly.
const BODIES = [
  { r: 70, dist: 620, a: 0x6a3cff, b: 0xff8ad8, bands: 14, speed: 0.0035, start: -0.9, tilt: 0.55, height: 0.35, ring: 0xffc6a0 },
  { r: 22, dist: 560, a: 0x9ad8ff, b: 0x2a5f9a, bands: 6, speed: 0.008, start: 0.6, tilt: 0.3, height: 0.5 },
  { r: 10, dist: 500, a: 0xdddddd, b: 0x888899, bands: 3, speed: 0.015, start: 1.8, tilt: 0.8, height: 0.25 },
  { r: 6, dist: 480, a: 0xffe0a0, b: 0xa06030, bands: 9, speed: 0.022, start: -2.2, tilt: 0.2, height: 0.6 },
];

export function createPlanets() {
  const group = new THREE.Group();
  const bodies = BODIES.map((d) => {
    const uniforms = {
      uA: { value: new THREE.Color(d.a) },
      uB: { value: new THREE.Color(d.b) },
      uBands: { value: d.bands },
      uSun: { value: suns[1].dir },
      uTime: { value: 0 },
    };
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(d.r, 32, 16),
      new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, depthWrite: false }),
    );
    mesh.renderOrder = -9;
    if (d.ring) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(d.r * 1.4, d.r * 2.3, 64),
        new THREE.ShaderMaterial({
          uniforms: { uCol: { value: new THREE.Color(d.ring) } },
          vertexShader: ringVert, fragmentShader: ringFrag,
          transparent: true, side: THREE.DoubleSide, depthWrite: false,
        }),
      );
      ring.rotation.x = 1.25;
      ring.rotation.y = 0.3;
      ring.renderOrder = -8;
      mesh.add(ring);
    }
    group.add(mesh);
    return { d, mesh, uniforms };
  });

  function update(t) {
    for (const { d, mesh, uniforms } of bodies) {
      const a = d.start + t * d.speed;
      // Arc across the sky in front of the player (toward -Z), dipping below the horizon.
      const el = d.height * Math.cos(a) + 0.05;
      const az = Math.sin(a) * 1.6 + d.tilt * Math.sin(a * 0.5);
      mesh.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(d.dist);
      mesh.rotation.y = t * 0.02;
      uniforms.uTime.value = t;
    }
  }
  update(0);
  return { group, update };
}
