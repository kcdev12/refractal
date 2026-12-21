import * as THREE from 'three';
import { suns } from './suns.js';

// Photoreal planets: real texture maps (Solar System Scope, CC BY 4.0, see CREDITS.md),
// lit softly by all three suns. The big ringed planet gets ring shadows on its
// surface and casts its own shadow onto the rings. Everything drifts very slowly.
const base = import.meta.env.BASE_URL;
const loader = new THREE.TextureLoader();
function tex(name) {
  const t = loader.load(`${base}textures/${name}`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const sunUniforms = () => ({
  uSunDir: { value: suns.map((s) => s.dir) },
  uSunCol: { value: suns.map((s) => s.color) },
});

const planetVert = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const planetFrag = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uRing;
uniform vec3 uSunDir[3];
uniform vec3 uSunCol[3];
uniform vec3 uCenter;
uniform vec3 uRingN;
uniform float uRadius;
uniform vec2 uRingR; // inner, outer (in planet radii); 0 = no ring
uniform vec3 uAtmo;
uniform float uTrip;
uniform float uTime;
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;

float ringShadow(vec3 p, vec3 l) {
  if (uRingR.y <= 0.0) return 1.0;
  float d = dot(l, uRingN);
  if (abs(d) < 1e-4) return 1.0;
  float t = dot(uCenter - p, uRingN) / d;
  if (t <= 0.0) return 1.0;
  float r = length(p + l * t - uCenter) / uRadius;
  if (r < uRingR.x || r > uRingR.y) return 1.0;
  float a = texture2D(uRing, vec2((r - uRingR.x) / (uRingR.y - uRingR.x), 0.5)).a;
  return 1.0 - a * 0.85;
}

void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vW);
  vec3 albedo = texture2D(uMap, vUv).rgb;
  albedo = pow(albedo, vec3(2.2)); // to linear
  vec3 light = vec3(0.012, 0.008, 0.02); // faint sky fill on the night side
  for (int i = 0; i < 3; i++) {
    float ndl = dot(n, uSunDir[i]);
    float soft = smoothstep(-0.12, 0.45, ndl) * max(ndl * 0.6 + 0.4, 0.0); // soft terminator
    light += uSunCol[i] * soft * ringShadow(vW, uSunDir[i]) * (i == 1 ? 0.9 : 0.55);
  }
  vec3 col = albedo * light;
  // Thin atmosphere: limb glow on the lit side.
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float lit = clamp(dot(n, uSunDir[1]) + 0.3, 0.0, 1.0);
  col += uAtmo * rim * lit * 0.35;
  col = pow(col, vec3(1.0 / 2.2));
  if (uTrip > 0.001) col = mix(col, 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + vUv.y * 3.0 - uTime * 0.4)), uTrip * 0.6);
  gl_FragColor = vec4(col, 1.0);
}`;

const ringVert = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const ringFrag = /* glsl */ `
uniform sampler2D uRing;
uniform vec3 uSunDir[3];
uniform vec3 uSunCol[3];
uniform vec3 uCenter;
uniform float uRadius;
uniform vec2 uRingR;
varying vec3 vW;

float planetShadow(vec3 p, vec3 l) {
  vec3 oc = p - uCenter;
  float b = dot(oc, l);
  float c = dot(oc, oc) - uRadius * uRadius;
  float h = b * b - c;
  if (h < 0.0 || b > 0.0) return 1.0; // ray misses the planet, or planet is behind the sun ray
  return 0.08;
}

void main() {
  float r = length(vW - uCenter) / uRadius;
  float u = (r - uRingR.x) / (uRingR.y - uRingR.x);
  if (u < 0.0 || u > 1.0) discard;
  vec4 t = texture2D(uRing, vec2(u, 0.5));
  vec3 albedo = pow(t.rgb, vec3(2.2)) * 2.8; // map is stored dark; lift to Saturn-like brightness
  vec3 light = vec3(0.04);
  vec3 toCam = normalize(cameraPosition - vW);
  for (int i = 0; i < 3; i++) {
    // Ring particles scatter strongly forward: backlit rings glow instead of going black.
    float fwd = pow(max(dot(-toCam, uSunDir[i]), 0.0), 4.0);
    light += uSunCol[i] * planetShadow(vW, uSunDir[i]) * (0.55 + 1.4 * fwd) * (i == 1 ? 1.0 : 0.6);
  }
  vec3 col = pow(albedo * light, vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, t.a * 0.95);
}`;

// Each body travels along a slow arc across the sky in front of the player.
const BODIES = [
  { r: 70, dist: 620, map: '2k_saturn.jpg', atmo: 0xffd9a0, speed: 0.0012, start: -0.9, tilt: 0.55, height: 0.35, axial: [0.42, 0.25], ring: [1.24, 2.27] },
  { r: 22, dist: 560, map: '2k_neptune.jpg', atmo: 0x7fb8ff, speed: 0.0022, start: 0.6, tilt: 0.3, height: 0.5, axial: [0.2, 0.0] },
  { r: 10, dist: 500, map: '2k_moon.jpg', atmo: 0x000000, speed: 0.0035, start: 1.8, tilt: 0.8, height: 0.25, axial: [0.1, 0.0] },
  { r: 6, dist: 480, map: '2k_mars.jpg', atmo: 0xffa070, speed: 0.005, start: -2.2, tilt: 0.2, height: 0.6, axial: [0.3, 0.0] },
];

export function createPlanets(skyUniforms) {
  const group = new THREE.Group();
  const ringTex = tex('2k_saturn_ring_alpha.png');
  const _n = new THREE.Vector3();
  const _q = new THREE.Quaternion();

  const bodies = BODIES.map((d) => {
    const tiltGroup = new THREE.Group(); // axial tilt; planet spins inside it, ring stays put
    tiltGroup.rotation.set(d.axial[0], 0, d.axial[1]);
    const uniforms = {
      ...sunUniforms(),
      uMap: { value: tex(d.map) },
      uRing: { value: ringTex },
      uCenter: { value: new THREE.Vector3() },
      uRingN: { value: new THREE.Vector3(0, 1, 0) },
      uRadius: { value: d.r },
      uRingR: { value: new THREE.Vector2(d.ring ? d.ring[0] : 0, d.ring ? d.ring[1] : 0) },
      uAtmo: { value: new THREE.Color(d.atmo) },
      uTrip: skyUniforms.uTrip,
      uTime: skyUniforms.uTime,
    };
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(d.r, 64, 32),
      new THREE.ShaderMaterial({ uniforms, vertexShader: planetVert, fragmentShader: planetFrag }),
    );
    planet.renderOrder = -9;
    tiltGroup.add(planet);
    let ring = null;
    if (d.ring) {
      ring = new THREE.Mesh(
        new THREE.RingGeometry(d.r * d.ring[0], d.r * d.ring[1], 128, 1),
        new THREE.ShaderMaterial({
          uniforms: {
            ...sunUniforms(),
            uRing: { value: ringTex },
            uCenter: uniforms.uCenter,
            uRadius: uniforms.uRadius,
            uRingR: uniforms.uRingR,
          },
          vertexShader: ringVert, fragmentShader: ringFrag,
          transparent: true, side: THREE.DoubleSide, depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2; // ring plane = tilt group's equator
      ring.renderOrder = -8;
      tiltGroup.add(ring);
    }
    group.add(tiltGroup);
    return { d, tiltGroup, planet, ring, uniforms };
  });

  function update(t) {
    for (const { d, tiltGroup, planet, uniforms } of bodies) {
      const a = d.start + t * d.speed;
      const el = d.height * Math.cos(a) + 0.05;
      const az = Math.sin(a) * 1.6 + d.tilt * Math.sin(a * 0.5);
      tiltGroup.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(d.dist);
      planet.rotation.y = t * 0.004;
      tiltGroup.updateMatrixWorld(true);
      planet.getWorldPosition(uniforms.uCenter.value);
      uniforms.uRingN.value.copy(_n.set(0, 1, 0).applyQuaternion(tiltGroup.getWorldQuaternion(_q)));
    }
  }
  update(0);
  return { group, update };
}
