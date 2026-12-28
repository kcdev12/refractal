import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { Kit, disposeTree, rng } from './util.js';

// City rooftops at night (all original). You start on a rooftop in a block of buildings with gaps
// between them; jump or glide from roof to roof (roofs differ by a few metres). The street is far
// below and toxic: a glowing green haze that eats your health while you're down there
// (`city.toxic` per second), so stay up on the roofs (flap to climb back). Buildings: one merged
// mesh whose shader draws the windows (lit at random, warm and cool), dark roofs with a glowing
// neon trim along every roof edge (so you can see where it ends) and a skyline of towers all
// around. Roof props (AC units, vents, water towers, antenna masts, billboard frames) are one Kit
// mesh; the billboards and mast lights one glow mesh. Draws: buildings, props, glow, street, haze, sky.
export const STREET = -14; // street level (your start roof is at 0)
const SPACING = 13;

const bldVert = /* glsl */ `
attribute float aTop; attribute float aSeed;
varying vec3 vW; varying vec3 vN; varying float vTop; varying float vSeed;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normal; vTop = aTop; vSeed = aSeed;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const bldFrag = /* glsl */ `
uniform float uTime; uniform vec3 uTrim; uniform vec3 uWarm; uniform vec3 uCool;
varying vec3 vW; varying vec3 vN; varying float vTop; varying float vSeed;
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  vec3 n = normalize(vN);
  float key = 0.25 + 0.25 * max(0.0, dot(n, normalize(vec3(0.3, 0.6, 0.5))));
  if (n.y > 0.5) {
    // roof: dark concrete panels, a neon trim near the edge
    vec2 g = abs(fract(vW.xz / 2.0) - 0.5);
    float seam = smoothstep(0.47, 0.5, max(g.x, g.y));
    vec3 c = vec3(0.07, 0.07, 0.09) * (1.0 - 0.3 * seam);
    gl_FragColor = vec4(c, 1.0);
    return;
  }
  // walls: a grid of windows, 1.6 m wide, 3 m floors; a few lit
  vec2 uv = vec2(abs(n.x) > 0.5 ? vW.z : vW.x, vW.y);
  vec2 cell = floor(uv / vec2(1.6, 3.0));
  vec2 f = fract(uv / vec2(1.6, 3.0));
  float win = step(0.18, f.x) * step(f.x, 0.82) * step(0.3, f.y) * step(f.y, 0.82);
  float r = h21(cell + vSeed * 17.0);
  float lit = step(0.62, r) * (0.85 + 0.15 * sin(uTime * 0.5 + r * 40.0));
  vec3 wc = mix(uWarm, uCool, step(0.85, r));
  vec3 c = vec3(0.04, 0.045, 0.06) + vec3(0.03) * key;
  c = mix(c, mix(vec3(0.05, 0.06, 0.09), wc * 1.2, lit), win);
  // the neon trim just under the roof edge
  float trim = smoothstep(0.35, 0.0, abs(vW.y - (vTop - 0.25)));
  c += uTrim * trim * 1.6;
  // street-level glow from the toxic haze below
  c += vec3(0.25, 0.55, 0.1) * smoothstep(${STREET + 8}.0, ${STREET}.0, vW.y) * 0.5;
  float fog = smoothstep(80.0, 400.0, length(vW.xz - cameraPosition.xz));
  gl_FragColor = vec4(mix(c, vec3(0.05, 0.03, 0.09), fog), 1.0);
}`;

const streetFrag = /* glsl */ `
uniform float uTime;
varying vec2 vUv; varying vec3 vW;
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(12.9, 78.2))) * 43758.5), b = fract(sin(dot(i + vec2(1, 0), vec2(12.9, 78.2))) * 43758.5);
  float c = fract(sin(dot(i + vec2(0, 1), vec2(12.9, 78.2))) * 43758.5), d = fract(sin(dot(i + vec2(1, 1), vec2(12.9, 78.2))) * 43758.5);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
void main() {
  vec2 p = vW.xz * 0.12;
  float s = n2(p + uTime * 0.05) * 0.6 + n2(p * 2.3 - uTime * 0.08) * 0.4;
  vec3 c = mix(vec3(0.02, 0.06, 0.01), vec3(0.35, 0.85, 0.12), pow(s, 2.5));
  gl_FragColor = vec4(c, 1.0);
}`;
const hazeFrag = /* glsl */ `
uniform float uTime;
varying vec2 vUv; varying vec3 vW;
void main() {
  float s = sin(vW.x * 0.08 + uTime * 0.3) * sin(vW.z * 0.07 - uTime * 0.25);
  float d = length(vW.xz - cameraPosition.xz);
  float a = (0.18 + 0.1 * s) * (1.0 - smoothstep(60.0, 260.0, d));
  gl_FragColor = vec4(vec3(0.3, 0.7, 0.1) * a, 1.0);
}`;
const planeVert = /* glsl */ `
varying vec2 vUv; varying vec3 vW;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

// Box with per-vertex top height and a seed (for the window pattern).
function pushBox(list, x, z, w, d, top, bottom, seed) {
  const g = new THREE.BoxGeometry(w, top - bottom, d).toNonIndexed();
  g.translate(x, (top + bottom) / 2, z);
  const n = g.attributes.position.count;
  g.setAttribute('aTop', new THREE.Float32BufferAttribute(new Float32Array(n).fill(top), 1));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(n).fill(seed), 1));
  g.deleteAttribute('uv');
  list.push(g);
}

function mergeAll(list) {
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['aTop', 1], ['aSeed', 1]]) {
    const a = new Float32Array(count * size);
    let o = 0;
    for (const g of list) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  out.computeBoundingSphere();
  return out;
}

export function buildCity(scene) {
  const group = new THREE.Group();
  const R = rng(29);
  const roofs = []; // { x, z, w, d, h }
  const heights = [-2.5, -1.5, -0.8, 0, 0.8, 1.6, 2.4];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const centre = i === 0 && j === 0;
    const x = i * SPACING + (centre ? 0 : (R() - 0.5) * 1.5), z = 1 + j * SPACING + (centre ? 0 : (R() - 0.5) * 1.5);
    const w = centre ? 11 : 8 + R() * 2.2, d = centre ? 11 : 8 + R() * 2.2;
    roofs.push({ x, z, w, d, h: centre ? 0 : heights[Math.floor(R() * heights.length)] });
  }
  const floor = (x, z) => {
    let h = STREET;
    for (const r of roofs) if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2 && r.h > h) h = r.h;
    return h;
  };

  // Buildings: the walkable block plus a skyline of towers all around.
  const boxes = [];
  roofs.forEach((r, k) => pushBox(boxes, r.x, r.z, r.w, r.d, r.h, STREET - 1, k));
  for (let k = 0; k < 150; k++) {
    const a = R() * Math.PI * 2, dist = 42 + Math.pow(R(), 0.7) * 230;
    const x = Math.cos(a) * dist, z = 1 + Math.sin(a) * dist;
    const w = 8 + R() * 14, d = 8 + R() * 14;
    const top = STREET + 10 + Math.pow(R(), 1.6) * (dist > 90 ? 110 : 40) + (dist > 90 ? 20 : 0);
    pushBox(boxes, x, z, w, d, top, STREET - 1, 100 + k);
    if (R() < 0.3) pushBox(boxes, x, z, w * 0.6, d * 0.6, top + 6 + R() * 14, top, 300 + k); // setback tier
  }
  const bu = { uTime: { value: 0 }, uTrim: { value: new THREE.Color(1.0, 0.25, 0.75) }, uWarm: { value: new THREE.Color(1.0, 0.72, 0.4) }, uCool: { value: new THREE.Color(0.4, 0.85, 1.0) } };
  const buildings = new THREE.Mesh(mergeAll(boxes), new THREE.ShaderMaterial({ uniforms: bu, vertexShader: bldVert, fragmentShader: bldFrag }));
  buildings.frustumCulled = false;

  // Roof props.
  const kit = new Kit({ ambient: 0.3 }), glow = new Kit();
  const grey = new THREE.Color(0.22, 0.22, 0.26), dark = new THREE.Color(0.12, 0.12, 0.15), rust = new THREE.Color(0.35, 0.22, 0.18);
  const neon = [new THREE.Color(1, 0.3, 0.8), new THREE.Color(0.3, 0.9, 1), new THREE.Color(1, 0.75, 0.3)];
  roofs.forEach((r, k) => {
    const centre = k === 12;
    // a parapet lip around the edge (low, so you can step off)
    for (const [dx, dz, w, d] of [[0, r.d / 2, r.w, 0.25], [0, -r.d / 2, r.w, 0.25], [r.w / 2, 0, 0.25, r.d], [-r.w / 2, 0, 0.25, r.d]]) kit.box(w, 0.3, d, [r.x + dx, r.h + 0.15, r.z + dz], dark);
    if (centre) return; // keep your start roof clear
    const n = 2 + Math.floor(R() * 3);
    for (let i = 0; i < n; i++) {
      const px = r.x + (R() - 0.5) * (r.w - 3), pz = r.z + (R() - 0.5) * (r.d - 3), t = R();
      if (t < 0.45) { kit.box(1.4, 0.9, 1.0, [px, r.h + 0.45, pz], grey); kit.cyl(0.35, 0.35, 0.1, 10, [px, r.h + 0.95, pz], dark); }
      else if (t < 0.7) { kit.cyl(0.25, 0.25, 1.4, 8, [px, r.h + 0.7, pz], grey); kit.box(0.7, 0.2, 0.7, [px, r.h + 1.45, pz], dark); }
      else if (t < 0.85) { // water tower
        for (const [lx, lz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) kit.box(0.12, 2.2, 0.12, [px + lx, r.h + 1.1, pz + lz], dark);
        kit.cyl(1.0, 1.0, 1.8, 12, [px, r.h + 3.1, pz], rust); kit.cyl(0.1, 1.1, 0.6, 12, [px, r.h + 4.3, pz], rust);
      } else { // antenna mast with a red light
        kit.cyl(0.06, 0.1, 5, 6, [px, r.h + 2.5, pz], grey);
        glow.box(0.22, 0.22, 0.22, [px, r.h + 5.1, pz], new THREE.Color(1, 0.15, 0.1), undefined, true);
      }
    }
    if (R() < 0.45) { // a billboard frame along one edge, its panel glowing
      const side = R() < 0.5 ? 1 : -1, c = neon[Math.floor(R() * 3)];
      kit.box(0.15, 3.2, 0.15, [r.x - 2, r.h + 1.6, r.z + side * (r.d / 2 - 0.4)], dark);
      kit.box(0.15, 3.2, 0.15, [r.x + 2, r.h + 1.6, r.z + side * (r.d / 2 - 0.4)], dark);
      glow.box(4.6, 1.8, 0.08, [r.x, r.h + 2.6, r.z + side * (r.d / 2 - 0.4)], c, undefined, true);
    }
  });
  const props = new THREE.Mesh(kit.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  const glows = new THREE.Mesh(glow.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));

  // The toxic street and a haze layer above it.
  const time = bu.uTime;
  const street = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { uTime: time }, vertexShader: planeVert, fragmentShader: streetFrag }));
  street.position.set(0, STREET, 1);
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uTime: time }, vertexShader: planeVert, fragmentShader: hazeFrag, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  haze.position.set(0, STREET + 3, 1);

  const sky = createStarSky({ base: 0x05020c, nebA: 0x2a0838, nebB: 0x081a3a, neb: 0.7, star: 0xffffff, stars: 0.5 });
  group.add(sky.mesh, buildings, props, glows, street, haze);
  scene.add(group);

  return {
    group,
    sky: sky.uniforms,
    roofs,
    floor, // you stand on the roofs (player WALK.floor)
    ground: floor, // crawlers, grenades and the START pad too
    walkRadius: 34,
    crawlRadius: 30,
    ambience: [],
    update(t) { time.value = t; sky.uniforms.uTime.value = t; },
    follow(p) { sky.mesh.position.set(p.x, 0, p.z); },
    // The toxic street: health drains while you're down there.
    tick(dt, player, game, T) {
      if (!game.active || player.airborne) return;
      if (player.rig.position.y > STREET + 0.5) return;
      this._acc = (this._acc || 0) + dt * T.city.toxic;
      if (this._acc >= 1) { const n = Math.floor(this._acc); this._acc -= n; game.damage(n, { light: true }); }
      if (!this._warned) { this._warned = true; game.director?.banner.show('TOXIC STREET', { sub: 'get back up on a roof: jump and flap', hold: 3, dist: 3.4, follow: true }); }
    },
    dispose() { disposeTree(group); },
  };
}
