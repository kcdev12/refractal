import * as THREE from 'three';
import { suns } from './suns.js';
import { surfGLSL } from './ocean.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Ground height. Flat cove where you walk, walls rising behind/beside, sand dipping into the sea at -Z.
export function groundHeight(x, z) {
  const r = Math.hypot(x, z - 2);
  const wall = smooth(9, 17, r) * 5 * smooth(-10, 0, z);
  const sea = -2.2 * smooth(-6, -15, z);
  const ripple = 0.04 * Math.sin(x * 0.9 + z * 0.4) * Math.sin(z * 0.7);
  return 0.12 + wall + sea + ripple;
}

// Bake simple sun lighting into vertex colours so the material is MeshBasic (cheapest on Quest).
function bake(geo, base, tint) {
  geo.computeVertexNormals();
  const n = geo.attributes.normal, p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const _n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    _n.fromBufferAttribute(n, i);
    c.copy(base).multiplyScalar(0.25);
    for (const s of suns) c.add(tint.clone().multiply(s.color).multiplyScalar(Math.max(0, _n.dot(s.dir)) * 0.45));
    c.add(new THREE.Color(0.12, 0.05, 0.2).multiplyScalar(Math.max(0, _n.y))); // sky fill
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// Sand: a real photo texture (grain) with its normal map, procedural wind
// ripples on the dry sand, lit by the three low suns (grazing light makes the
// ripples read), darker wet sand at the shoreline, and the swash: a thin sheet
// of water with a foam edge running up the beach in sync with the surf.
const sandVert = /* glsl */ `
varying vec3 vWorld; varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const sandFrag = /* glsl */ `
uniform float uTime;
uniform sampler2D uSand, uSandN;
uniform vec3 uSunDir[3];
uniform vec3 uSunCol[3];
varying vec3 vWorld; varying vec3 vN;
${surfGLSL}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vWorld.xz;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 v = toCam / dist;
  vec2 uv = p / vec2(1.6, 1.07);                     // ~1.6 m per tile (texture is 3:2)
  vec3 alb = texture2D(uSand, uv).rgb;
  alb *= 0.85 + 0.3 * texture2D(uSand, p / 23.0).r;  // large-scale mottling
  alb = pow(alb, vec3(1.25)) * vec3(1.05, 0.86, 0.68) * 1.25; // warm sand, not snow
  vec3 tn = texture2D(uSandN, uv).xyz * 2.0 - 1.0;

  // Shoreline: damp sand, and the swash running up and back each wave.
  float u = surfU(vec2(p.x, S_SHORE), uTime);
  float run = smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.22, 0.85, u)); // rush up fast, drain slowly
  float front = S_SHORE + 1.7 * run + 0.15 * (noise(vec2(p.x * 0.9, uTime * 0.5)) - 0.5);
  float sheet = 1.0 - smoothstep(front - 0.05, front + 0.02, p.y);  // under the water sheet
  float damp = 1.0 - smoothstep(S_SHORE + 0.4, S_SHORE + 2.4, p.y);
  float wet = max(damp * 0.75, sheet);

  // Wind ripples on the dry, flat sand (fade with distance to avoid shimmer).
  float level = smoothstep(0.85, 0.97, vN.y);
  float rAmp = level * (1.0 - wet) * (1.0 - smoothstep(2.5, 9.0, dist)) * 0.09;
  vec2 dir = normalize(vec2(0.35, 1.0));
  float ph = dot(p, dir) * 20.0 + 3.0 * sin(dot(p, vec2(-dir.y, dir.x)) * 0.9) + 2.5 * noise(p * 0.7);
  float slope = cos(ph) + 0.35 * cos(2.0 * ph + 0.8);  // asymmetric ripple profile
  vec3 n = normalize(vN + vec3(dir.x, 0.0, dir.y) * slope * rAmp + vec3(tn.x, 0.0, -tn.y) * 0.35 * (1.0 - sheet));

  vec3 light = vec3(0.24, 0.15, 0.28) * (0.6 + 0.4 * n.y);  // purple sky fill
  for (int i = 0; i < 3; i++) light += uSunCol[i] * max(dot(n, uSunDir[i]) * 0.8 + 0.06, 0.0) * 1.5; // a little wrap: no black troughs
  vec3 col = alb * mix(vec3(1.0), vec3(0.6, 0.52, 0.55), wet) * light;
  // Wet sand / water sheet reflects the sky and suns.
  vec3 r = reflect(-v, normalize(vN + vec3(tn.x, 0.0, -tn.y) * 0.05));
  vec3 sky = mix(vec3(1.0, 0.42, 0.32), vec3(0.25, 0.06, 0.28), smoothstep(0.0, 0.35, max(r.y, 0.0)));
  float fres = pow(1.0 - max(dot(v, vN), 0.0), 4.0);
  vec3 refl = sky * (0.18 + 0.6 * fres);
  for (int i = 0; i < 3; i++) refl += uSunCol[i] * pow(max(dot(r, uSunDir[i]), 0.0), 120.0) * 2.0;
  col += refl * wet * (0.35 + 0.65 * sheet);
  // Foam line at the front of the swash, thinning out as it drains.
  float edge = exp(-pow((p.y - front) / 0.12, 2.0)) * (0.35 + 0.65 * run);
  float lace = sheet * (1.0 - run) * 0.0 + sheet * smoothstep(0.55, 0.8, noise(p * vec2(3.0, 6.0) + uTime * 0.2)) * 0.6 * run;
  float foam = clamp((edge + lace) * (0.5 + 0.8 * noise(p * vec2(2.5, 5.0) - vec2(0.0, uTime * 0.4))), 0.0, 1.0);
  col = mix(col, vec3(0.95, 0.88, 0.9) * (0.55 + 0.45 * light.r), foam);
  col = mix(col, vec3(1.0, 0.42, 0.32) * 0.9, smoothstep(60.0, 140.0, dist)); // haze
  gl_FragColor = vec4(col, 1.0);
}`;

export function createBeach(skyUniforms) {
  const group = new THREE.Group();

  const geo = new THREE.PlaneGeometry(60, 50, 60, 50).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const loader = new THREE.TextureLoader();
  const tex = (f, srgb) => {
    const t = loader.load(`${import.meta.env.BASE_URL}textures/${f}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const sand = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: {
      uTime: skyUniforms.uTime,
      uSand: { value: tex('sand.jpg', false) }, uSandN: { value: tex('sand_n.jpg', false) },
      uSunDir: { value: suns.map((s) => s.dir) }, uSunCol: { value: suns.map((s) => s.color) },
    },
    vertexShader: sandVert, fragmentShader: sandFrag,
  }));
  group.add(sand);

  // Crystal spires on the cove walls: one merged, vertex-coloured mesh.
  const spires = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const a = -0.35 * Math.PI + rnd() * 1.7 * Math.PI; // around the back and sides
    const r = 11 + rnd() * 6;
    const x = Math.sin(a) * r, z = 2 + Math.cos(a) * r;
    if (z < -6) continue;
    const h = 2 + rnd() * 6;
    const g = new THREE.ConeGeometry(0.4 + rnd() * 0.9, h, 5, 1).toNonIndexed();
    g.translate(0, h / 2 - 0.3, 0);
    g.rotateZ((rnd() - 0.5) * 0.5);
    g.rotateX((rnd() - 0.5) * 0.5);
    g.translate(x, groundHeight(x, z), z);
    spires.push(g);
  }
  const merged = mergeNonIndexed(spires);
  bake(merged, new THREE.Color(0.35, 0.25, 0.6), new THREE.Color(0.9, 0.7, 1.0));
  group.add(new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ vertexColors: true })));
  return group;
}

function mergeNonIndexed(geos) {
  let count = 0;
  for (const g of geos) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o);
    o += g.attributes.position.array.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return out;
}
