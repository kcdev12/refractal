import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { Kit, disposeTree, rng } from './util.js';
import { playSample } from '../core/audio.js';

// Level 3: a fleet battle. You stand on the upper deck of a capital ship among a
// fleet of big red-and-white warships (original designs: lofted multi-faceted
// hulls with panel seams, bridge towers, turrets, engine pods, hangar cutouts,
// antennas and greebles, each ship one draw call). Both fleets trade laser
// fire; ships take hits, burn, and blow apart into big explosions of polygon
// debris; reinforcements warp in to keep the battle going all around you.
const KEY = new THREE.Vector3(0.5, 0.7, 0.4);
const OURS = { top: 0xe8e4de, alt: 0xd6d1c8, low: 0xc4232a, lowAlt: 0xa81d24, trim: 0xc4232a, dark: 0x30333b, glow: 0xffc890, laser: new THREE.Color(1.0, 0.8, 0.55) };
const THEIRS = { top: 0x8e939c, alt: 0x7d828b, low: 0x6e1418, lowAlt: 0x5a1014, trim: 0xd8d2c8, dark: 0x1c1e24, glow: 0xff5040, laser: new THREE.Color(1.0, 0.22, 0.18) };
const SEAM = 0x2a2c33, GREY = 0x9a9ea8, WIN = 0xffe6b0;

// Hull cross-section (x, y), going round: flat top, bevels, slab sides, a keel.
const SEC = [[-1, 0.15], [-0.75, 0.7], [-0.3, 1], [0.3, 1], [0.75, 0.7], [1, 0.15], [0.6, -0.7], [0.2, -1], [-0.2, -1], [-0.6, -0.7]];
const _p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _n = new THREE.Vector3(), _o = new THREE.Vector3(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3();

// Loft a hull through stations {z, w, h, y}: every band gets its own shade (panels) and a thin
// dark seam at each station, upper faces in the top colours and lower ones in the hull red.
function loft(kit, st, C) {
  const pt = (s, j, out) => out.set(s.x || 0, s.y, s.z).add(_t1.set(SEC[j][0] * s.w, SEC[j][1] * s.h, 0));
  const lerpS = (a, b, k) => ({ z: a.z + (b.z - a.z) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k, y: a.y + (b.y - a.y) * k });
  const band = (s0, s1, seam, idx) => {
    for (let j = 0; j < SEC.length; j++) {
      const j1 = (j + 1) % SEC.length;
      pt(s0, j, _p[0]); pt(s0, j1, _p[1]); pt(s1, j1, _p[2]); pt(s1, j, _p[3]);
      const up = SEC[j][1] + SEC[j1][1] > 0.2;
      const col = seam ? SEAM : up ? ((idx + j) % 3 === 0 ? C.alt : C.top) : (idx % 2 ? C.lowAlt : C.low);
      // Wind outward.
      _n.subVectors(_p[1], _p[0]).cross(_t2.subVectors(_p[3], _p[0]));
      _o.set((_p[0].x + _p[2].x) / 2 - (s0.x || 0), (_p[0].y + _p[2].y) / 2 - (s0.y + s1.y) / 2, 0);
      if (_n.dot(_o) < 0) kit.quad(_p[0].clone(), _p[1].clone(), _p[2].clone(), _p[3].clone(), col);
      else kit.quad(_p[0].clone(), _p[3].clone(), _p[2].clone(), _p[1].clone(), col);
    }
  };
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1], len = b.z - a.z;
    const seam = Math.min(0.25, 0.004 / Math.max(1e-4, len));
    if (i > 0) band(a, lerpS(a, b, seam), true, i);
    band(i > 0 ? lerpS(a, b, seam) : a, b, false, i);
  }
  // Stern cap.
  const s = st[st.length - 1];
  for (let j = 1; j < SEC.length - 1; j++) {
    pt(s, 0, _p[0]); pt(s, j, _p[1]); pt(s, j + 1, _p[2]);
    kit.tri(_p[0].clone(), _p[2].clone(), _p[1].clone(), C.dark);
  }
}

// Hull station at z (interpolated), for placing parts on the surface.
function stationAt(st, z) {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    if (z >= a.z && z <= b.z) {
      const k = (z - a.z) / (b.z - a.z);
      return { w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  return st[st.length - 1];
}

// One capital ship, length 1 along z (nose toward -z). Returns { geo, turrets: local positions }.
function warship(seed, C) {
  const r = rng(seed);
  const kit = new Kit({ key: KEY });
  const W = 0.12 + r() * 0.05, H = 0.045 + r() * 0.02;
  const hammer = r() < 0.4; // a wide forward hammerhead instead of a long wedge
  const st = [
    { z: -0.5, w: 0.004, h: 0.003, y: 0 },
    { z: -0.42, w: W * (hammer ? 0.6 : 0.3), h: H * 0.45, y: 0 },
    { z: -0.3, w: W * (hammer ? 0.9 : 0.6), h: H * 0.7, y: 0 },
    { z: -0.22, w: W * (hammer ? 0.55 : 0.72), h: H * 0.75, y: 0 },
    { z: -0.05, w: W * 0.85, h: H * 0.85, y: 0 },
    { z: 0.06, w: W * 0.9, h: H * 0.9, y: 0 },
    { z: 0.07, w: W * 1.02, h: H, y: H * 0.12 }, // step up into the main hull
    { z: 0.3, w: W * 1.06, h: H * 1.1, y: H * 0.12 },
    { z: 0.42, w: W, h: H * 1.05, y: H * 0.08 },
    { z: 0.5, w: W * 0.88, h: H * 0.9, y: 0 },
  ];
  loft(kit, st, C);
  const turrets = [];
  const top = (z) => { const s = stationAt(st, z); return s.y + s.h; };

  // Dorsal turrets along the spine: base, housing, twin barrels.
  const nT = 3 + Math.floor(r() * 3);
  for (let i = 0; i < nT; i++) {
    const z = -0.3 + i * (0.42 / nT);
    const y = top(z);
    kit.cyl(0.016, 0.02, 0.008, 6, [0, y + 0.004, z], GREY);
    kit.box(0.026, 0.01, 0.03, [0, y + 0.012, z], C.top);
    kit.box(0.02, 0.003, 0.004, [0, y + 0.018, z + 0.012], C.trim);
    for (const sx of [-1, 1]) kit.box(0.003, 0.003, 0.04, [sx * 0.006, y + 0.012, z - 0.032], GREY);
    turrets.push(new THREE.Vector3(0, y + 0.012, z - 0.05));
  }
  // Broadside turrets on the hull shoulders.
  for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) {
    const z = 0.12 + i * 0.12, s = stationAt(st, z), x = sx * s.w * 0.75, y = s.y + s.h * 0.72;
    kit.box(0.02, 0.008, 0.024, [x, y + 0.004, z], C.top);
    kit.box(0.003, 0.003, 0.03, [x + sx * 0.004, y + 0.006, z - 0.02], GREY);
    turrets.push(new THREE.Vector3(x, y + 0.006, z - 0.03));
  }

  // Bridge tower: stepped, chamfered tiers with a lit window band, masts and a dish on top.
  const bz = 0.3 + r() * 0.06;
  let by = top(bz), bw = W * 0.55, bl = 0.11;
  const tiers = 3 + Math.floor(r() * 2);
  for (let i = 0; i < tiers; i++) {
    const th = 0.018 + r() * 0.01;
    kit.box(bw, th, bl, [0, by + th / 2, bz + i * 0.008], i % 2 ? C.top : C.alt);
    kit.box(bw * 1.02, th * 0.18, bl * 0.9, [0, by + th * 0.62, bz + i * 0.008 - bl * 0.06], WIN, undefined, true); // window band
    kit.box(bw * 0.7, th * 0.3, bl * 1.05, [0, by + th * 0.15, bz + i * 0.008], C.trim);
    by += th; bw *= 0.74; bl *= 0.82;
  }
  for (let i = 0; i < 3; i++) kit.box(0.0025, 0.05 + r() * 0.06, 0.0025, [(i - 1) * bw * 0.4, by + 0.035, bz + 0.01 * i], GREY);
  kit.geo(new THREE.ConeGeometry(0.014, 0.008, 8, 1, true), GREY, [bw * 0.3, by + 0.006, bz - 0.02], [Math.PI, 0, 0]);
  kit.box(0.003, 0.003, 0.08, [0, by + 0.05, bz], GREY); // spar

  // Hangar cutouts and window rows along both flanks.
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const z = -0.02 + i * 0.13 + r() * 0.03, s = stationAt(st, z);
      kit.box(0.006, s.h * 0.45, 0.07, [sx * s.w * 0.99, s.y + s.h * 0.05, z], C.dark);
      kit.box(0.007, s.h * 0.05, 0.06, [sx * s.w * 1.0, s.y + s.h * 0.24, z], C.glow, undefined, true);
    }
    for (let z = -0.25; z < 0.42; z += 0.018) {
      if (r() < 0.25) continue;
      const s = stationAt(st, z);
      kit.box(0.004, 0.0035, 0.007, [sx * s.w * 0.9, s.y + s.h * 0.42, z], WIN, undefined, true);
    }
    // Sponson: a chamfered block on the flank with a red cheek.
    const sz = 0.18 + r() * 0.1, ss = stationAt(st, sz);
    kit.box(0.04, ss.h * 0.7, 0.12, [sx * (ss.w + 0.012), ss.y - ss.h * 0.1, sz], C.alt, [0, 0, sx * 0.25]);
    kit.box(0.042, ss.h * 0.2, 0.11, [sx * (ss.w + 0.014), ss.y - ss.h * 0.38, sz], C.low, [0, 0, sx * 0.25]);
  }

  // Engine pods at the stern: ribbed nacelles with glowing nozzles.
  const pods = r() < 0.5 ? [[-1, 0], [1, 0]] : [[-1, 0.4], [1, 0.4], [-0.55, -0.6], [0.55, -0.6]];
  const se = stationAt(st, 0.46);
  for (const [px, py] of pods) {
    const x = px * se.w * 0.85, y = se.y + py * se.h, rr = 0.026 + r() * 0.01;
    kit.cyl(rr, rr * 1.1, 0.16, 8, [x, y, 0.44], C.top, 'z');
    for (let k = 0; k < 3; k++) kit.cyl(rr * 1.15, rr * 1.15, 0.008, 8, [x, y, 0.39 + k * 0.035], C.low, 'z');
    kit.cyl(rr * 0.85, rr * 0.85, 0.004, 8, [x, y, 0.522], C.glow, 'z', true);
    kit.cyl(rr * 0.45, rr * 0.45, 0.004, 8, [x, y, 0.525], 0xfff4e0, 'z', true);
  }
  // Main engine block with three nozzles.
  kit.box(W * 1.1, H * 1.1, 0.03, [0, H * 0.1, 0.51], C.dark);
  for (let i = -1; i <= 1; i++) kit.cyl(H * 0.32, H * 0.32, 0.004, 8, [i * W * 0.35, H * 0.1, 0.527], C.glow, 'z', true);

  // Dorsal and ventral fins (sharp triangles), and a long sensor spike off the nose.
  const fz = 0.36, fy = top(fz);
  const fin = (y0, dy, col) => {
    const a = new THREE.Vector3(0, y0, fz - 0.06), b = new THREE.Vector3(0, y0, fz + 0.12), c = new THREE.Vector3(0, y0 + dy, fz + 0.12);
    const off = new THREE.Vector3(0.002, 0, 0);
    kit.tri(a.clone().add(off), b.clone().add(off), c.clone().add(off), col);
    kit.tri(a.clone().sub(off), c.clone().sub(off), b.clone().sub(off), col);
  };
  fin(fy, 0.05 + r() * 0.04, C.low);
  fin(-H * 0.9, -(0.04 + r() * 0.03), C.low);
  kit.box(0.002, 0.002, 0.08, [0, 0, -0.54], GREY);

  // Greebles: vents, blocks and conduits scattered over the top and flanks.
  for (let i = 0; i < 70; i++) {
    const z = -0.32 + r() * 0.72, s = stationAt(st, z);
    const onTop = r() < 0.65;
    const w = 0.004 + r() * 0.014, h = 0.002 + r() * 0.006, d = 0.006 + r() * 0.03;
    const col = [C.top, C.alt, GREY, C.trim, SEAM][Math.floor(r() * 5)];
    if (onTop) kit.box(w, h, d, [(r() - 0.5) * s.w * 0.6, s.y + s.h + h / 2, z], col);
    else {
      const sx = r() < 0.5 ? -1 : 1;
      kit.box(h, w, d, [sx * s.w * 0.97, s.y - s.h * (0.1 + r() * 0.4), z], r() < 0.5 ? C.low : SEAM);
    }
  }
  // Trim stripes down the spine.
  for (const sx of [-1, 1]) kit.box(0.004, 0.0015, 0.5, [sx * W * 0.22, top(0.15) + 0.001, 0.15], C.trim);
  return { geo: kit.build(), turrets };
}

// Our own capital ship: the deck you stand on (panelled plates with seams, hatches, vents,
// rails, light strips, deck guns) with the bow ahead and the bridge tower behind.
function ownShip() {
  const kit = new Kit({ key: KEY });
  const C = OURS, PLATE = 0x4a4e58, PLATE2 = 0x535762, BASE = 0x1e2026;
  kit.box(22, 1, 30, [0, -0.52, 4], BASE);
  // Deck plates with dark seams between them.
  for (let x = -10; x < 10; x += 2.5) for (let z = -11; z < 19; z += 2.5) {
    const alt = (Math.round(x / 2.5) + Math.round(z / 2.5)) % 3 === 0;
    kit.box(2.42, 0.06, 2.42, [x + 1.25, -0.03, z + 1.25], alt ? PLATE2 : PLATE);
  }
  // Landing / walkway markings.
  for (let z = -10; z < 18; z += 3) kit.box(0.25, 0.005, 1.4, [0, 0.003, z], 0xc8a040);
  kit.box(6, 0.005, 0.2, [0, 0.003, 3 - 3], 0xc8a040);
  // Hatches and vents.
  for (const [x, z] of [[-6, -6], [6, -6], [-6, 10], [6, 10], [-3, 14], [3, 14]]) {
    kit.box(1.6, 0.12, 1.6, [x, 0.06, z], 0x60646e);
    kit.box(1.3, 0.04, 1.3, [x, 0.14, z], BASE);
    for (let k = -2; k <= 2; k++) kit.box(1.25, 0.03, 0.08, [x, 0.17, z + k * 0.24], 0x70747e);
  }
  // Raised conduits along both sides.
  for (const sx of [-1, 1]) {
    kit.cyl(0.18, 0.18, 30, 6, [sx * 8.6, 0.18, 4], 0x5a5e68, 'z');
    kit.cyl(0.1, 0.1, 30, 6, [sx * 8.1, 0.1, 4], C.low, 'z');
    for (let z = -10; z < 19; z += 4) kit.box(0.5, 0.35, 0.3, [sx * 8.4, 0.17, z], 0x3a3d46);
  }
  // Railings, edge light strips and red edge stripes.
  for (const sx of [-1, 1]) {
    kit.box(1.2, 0.12, 30, [sx * 10.4, 0.04, 4], C.low);
    kit.box(0.08, 0.06, 30, [sx * 10.95, 0.12, 4], C.glow, undefined, true);
    kit.box(0.06, 0.06, 30, [sx * 9.6, 1.05, 4], GREY);
    for (let z = -11; z <= 19; z += 1.5) kit.box(0.06, 1.05, 0.06, [sx * 9.6, 0.52, z], GREY);
  }
  // Deck guns on both sides, toward the bow: base, armoured housing, long twin barrels.
  const guns = [];
  for (const sx of [-1, 1]) for (const z of [-7, 1]) {
    kit.cyl(1.0, 1.2, 0.5, 8, [sx * 6, 0.25, z], 0x5a5e68);
    kit.box(1.6, 0.8, 2.0, [sx * 6, 0.9, z], C.top, [0, -sx * 0.4, 0]);
    kit.box(1.62, 0.18, 1.4, [sx * 6, 1.15, z + 0.2], C.low, [0, -sx * 0.4, 0]);
    for (const k of [-0.3, 0.3]) kit.box(0.14, 0.14, 3.2, [sx * 6 + k - sx * 0.7, 1.0, z - 1.7], GREY, [0, -sx * 0.4, 0]);
    guns.push(new THREE.Vector3(sx * 6 - sx * 1.6, 1.0, z - 3.2));
  }
  // The bow: a lofted wedge out ahead, below the deck line, with seams and a keel.
  const bow = [
    { z: -100, w: 0.5, h: 0.4, y: -4 },
    { z: -80, w: 5, h: 2.5, y: -4 },
    { z: -50, w: 9, h: 3.5, y: -4.5 },
    { z: -25, w: 11, h: 4, y: -5 },
    { z: -11, w: 11.5, h: 4.4, y: -5 },
  ];
  loft(kit, bow, C);
  for (let z = -78; z < -14; z += 6) for (const sx of [-1, 1]) {
    const s = stationAt(bow, z);
    kit.box(0.6, 0.4, 2.2, [sx * s.w * 0.25, s.y + s.h + 0.2, z], (z / 6) % 2 ? GREY : 0x5a5e68);
    kit.box(0.3, 0.25, 0.5, [sx * s.w * 0.9, s.y + s.h * 0.4, z], WIN, undefined, true);
  }
  // Stern: the main superstructure and the bridge tower with lit windows and masts.
  const stern = [
    { z: 19, w: 15, h: 5, y: -4 },
    { z: 50, w: 16, h: 5.5, y: -4 },
    { z: 60, w: 13, h: 5, y: -4 },
  ];
  loft(kit, stern, C);
  let y = 0, w = 9, d = 7;
  for (let i = 0; i < 4; i++) {
    const h = 2.4 + i * 0.3;
    kit.box(w, h, d, [0, y + h / 2, 24 + i * 0.8], i % 2 ? C.top : C.alt);
    kit.box(w * 1.01, 0.45, d * 0.8, [0, y + h * 0.65, 24 + i * 0.8 - d * 0.1], WIN, undefined, true);
    kit.box(w * 0.8, 0.5, d * 1.02, [0, y + 0.4, 24 + i * 0.8], C.low);
    y += h; w *= 0.78; d *= 0.85;
  }
  for (let i = -1; i <= 1; i++) kit.box(0.15, 6 + Math.abs(i) * 2, 0.15, [i * 1.2, y + 3, 26], GREY);
  kit.box(0.12, 0.12, 6, [0, y + 4, 26], GREY);
  return { geo: kit.build(), guns };
}

// Camera-facing additive billboard: a fireball (mode 0) or an expanding shock ring (mode 1).
const flashVert = /* glsl */ `
varying vec2 vQ;
void main() {
  vQ = position.xy;
  vec4 v = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
  v.xy += position.xy * length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * v;
}`;
const flashFrag = /* glsl */ `
uniform float uA, uRing, uK;
uniform vec3 uC;
varying vec2 vQ;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  vec3 c;
  if (uRing > 0.5) {
    c = uC * exp(-pow((r - 0.85) / 0.06, 2.0)) * 1.5;
  } else {
    // Billowing fireball: noisy edge, white-hot core cooling to the flame colour.
    float a = atan(vQ.y, vQ.x);
    float edge = 0.62 + 0.3 * n2(vec2(a * 2.5, uK * 3.0)) + 0.1 * n2(vQ * 9.0 + uK * 5.0);
    float body = smoothstep(edge, edge - 0.25, r);
    float core = exp(-r * r * 10.0);
    c = (vec3(1.0, 0.95, 0.85) * core * 1.4 + uC * body * (0.6 + 0.5 * n2(vQ * 6.0 - uK * 4.0)));
  }
  gl_FragColor = vec4(c * uA, 1.0);
}`;

export function buildBattle(scene) {
  const group = new THREE.Group();
  const sky = createStarSky({ base: 0x040206, nebA: 0x3a0a12, nebB: 0x2a1840, neb: 1.0 });
  group.add(sky.mesh);
  const vc = new THREE.MeshBasicMaterial({ vertexColors: true });

  const own = ownShip();
  group.add(new THREE.Mesh(own.geo, vc));

  // Two fleets, three designs each. Ours sail alongside (heading -z); theirs come at us
  // from ahead and across. Everything stays in front and to the sides, so the battle
  // is always in view.
  const designs = {
    ours: [warship(3, OURS), warship(8, OURS), warship(21, OURS)],
    theirs: [warship(5, THEIRS), warship(13, THEIRS), warship(34, THEIRS)],
  };
  const R = rng(11);
  const ships = [];
  const place = (s, fresh) => {
    const ours = s.team === 'ours';
    const side = R() < 0.5 ? -1 : 1;
    if (ours) s.m.position.set(side * (70 + R() * 160), -30 + R() * 80, -40 - R() * 260);
    else s.m.position.set(side * (60 + R() * 300), -20 + R() * 120, -260 - R() * 260);
    s.m.scale.setScalar(ours ? 70 + R() * 110 : 60 + R() * 100);
    s.m.rotation.set(0, ours ? (R() - 0.5) * 0.4 : Math.PI + side * (0.4 + R() * 0.6), (R() - 0.5) * 0.2);
    s.v.set(0, 0, -1).applyEuler(s.m.rotation).multiplyScalar(1 + R() * 1.5);
    s.hp = s.maxHp = 8 + Math.round(s.m.scale.x / 18);
    s.state = 'alive'; s.t = 0; s.fire = 0.5 + R() * 1.5; s.burn = 0;
    s.m.visible = true;
    if (fresh) s.warp = 1; // reinforcements arrive with a flash
  };
  for (let i = 0; i < 12; i++) {
    const team = i % 2 ? 'theirs' : 'ours';
    const d = designs[team][Math.floor(i / 2) % 3];
    const s = { m: new THREE.Mesh(d.geo, vc), team, turrets: d.turrets, v: new THREE.Vector3(), warp: 0 };
    group.add(s.m);
    place(s, false);
    ships.push(s);
  }

  // Laser bolts: glowing core + outer glow, one instanced mesh (a box stretched along the bolt).
  const LMAX = 64;
  const lasers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }), LMAX * 2);
  lasers.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(LMAX * 6), 3);
  lasers.frustumCulled = false;
  lasers.count = 0;
  group.add(lasers);
  const bolts = []; // {a, b, t, life, color, from, to, beam}

  // Debris: ambient drifting chunks plus bursts from ships blowing apart (one instanced mesh).
  const AMB = 110, BURST = 260, DEB = AMB + BURST;
  const dk = new Kit({ key: KEY });
  dk.geo(new THREE.TetrahedronGeometry(1, 0), 0xffffff, [0, 0, 0], [0, 0, 0], [1, 0.35, 1.6]);
  dk.geo(new THREE.BoxGeometry(0.8, 0.25, 1.2), 0xffffff, [0.6, 0.1, 0.4], [0.3, 0.5, 0]);
  const debris = new THREE.InstancedMesh(dk.build(), new THREE.MeshBasicMaterial({ vertexColors: true }), DEB);
  debris.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DEB * 3), 3);
  debris.frustumCulled = false;
  const deb = [];
  const _c = new THREE.Color();
  for (let i = 0; i < DEB; i++) {
    const d = { p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Euler(R() * 6, R() * 6, R() * 6), w: new THREE.Vector3((R() - 0.5) * 1.5, (R() - 0.5) * 1.5, (R() - 0.5) * 1.5), s: 0, life: Infinity, max: 1 };
    if (i < AMB) {
      d.p.set((R() - 0.5) * 300, (R() - 0.3) * 120, -30 - R() * 250);
      if (d.p.length() < 40) d.p.multiplyScalar(40 / d.p.length());
      d.v.set((R() - 0.5) * 3, (R() - 0.5) * 1, (R() - 0.2) * 3);
      d.s = 0.4 + R() * 3;
      debris.setColorAt(i, R() < 0.25 ? _c.set(OURS.low) : _c.setScalar(0.6 + R() * 0.5));
    } else d.life = 0;
    deb.push(d);
  }
  let burstNext = AMB;
  group.add(debris);
  const burstDebris = (pos, scale, C) => {
    const n = 40 + Math.floor(scale / 4);
    for (let k = 0; k < n; k++) {
      const idx = burstNext, d = deb[idx];
      burstNext = burstNext + 1 >= DEB ? AMB : burstNext + 1;
      d.p.copy(pos).add(_v.set(R() - 0.5, (R() - 0.5) * 0.3, R() - 0.5).multiplyScalar(scale * 0.8));
      d.v.set(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(scale * (0.08 + R() * 0.3));
      d.w.set((R() - 0.5) * 4, (R() - 0.5) * 4, (R() - 0.5) * 4);
      d.s = scale * (0.015 + R() * R() * 0.08);
      d.life = d.max = 8 + R() * 8;
      const pick = R();
      debris.setColorAt(idx, _c.set(pick < 0.45 ? C.top : pick < 0.75 ? C.low : pick < 0.9 ? C.dark : C.glow));
    }
    debris.instanceColor.needsUpdate = true;
  };

  // Explosions: a pool of fireball / ring billboards.
  const flashes = [];
  for (let i = 0; i < 28; i++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 }, uRing: { value: 0 }, uK: { value: 0 }, uC: { value: new THREE.Color(1, 0.4, 0.1) } },
      vertexShader: flashVert, fragmentShader: flashFrag,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    f.visible = false;
    f.frustumCulled = false;
    group.add(f);
    flashes.push({ f, t: 1, life: 1, size: 1, delay: 0, grow: 1 });
  }
  const boom = (pos, size, life, color, { ring = false, delay = 0, grow = 1 } = {}) => {
    const fl = flashes.find((x) => x.t >= x.life && x.delay <= 0) || flashes[Math.floor(Math.random() * flashes.length)];
    fl.f.position.copy(pos);
    fl.t = 0; fl.life = life; fl.size = size; fl.delay = delay; fl.grow = grow;
    const u = fl.f.material.uniforms;
    u.uC.value.copy(color); u.uRing.value = ring ? 1 : 0; u.uK.value = Math.random() * 10; u.uA.value = 0;
    fl.f.visible = false;
  };
  const FIRE = new THREE.Color(1, 0.45, 0.12), HOT = new THREE.Color(1, 0.75, 0.35), RING = new THREE.Color(1, 0.85, 0.7), WARP = new THREE.Color(0.7, 0.8, 1);
  scene.add(group);

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
  const _z = new THREE.Vector3(0, 0, 1);
  const shipPoint = (s, out) => out.set((Math.random() - 0.5) * 0.25, (Math.random() - 0.3) * 0.08, (Math.random() - 0.5) * 0.8).applyQuaternion(s.m.quaternion).multiplyScalar(s.m.scale.x).add(s.m.position);
  const sound = (pos, base) => {
    const d = pos.length();
    playSample('boom', { gain: Math.min(0.5, base * 120 / Math.max(80, d)), rate: 0.75 + Math.random() * 0.3, when: Math.min(1.2, d / 600) });
  };
  const fireAt = (s) => {
    const foes = ships.filter((o) => o.team !== s.team && o.state === 'alive' && o.warp <= 0);
    if (!foes.length) return;
    const tgt = foes[Math.floor(Math.random() * foes.length)];
    const a = s.turrets[Math.floor(Math.random() * s.turrets.length)].clone().applyMatrix4(s.m.matrixWorld);
    const b = shipPoint(tgt, new THREE.Vector3());
    const C = s.team === 'ours' ? OURS : THEIRS;
    const dist = a.distanceTo(b);
    const beam = Math.random() < 0.12; // now and then a heavy beam instead of a bolt
    const n = beam ? 1 : 1 + Math.floor(Math.random() * 3); // bolts come in salvos
    for (let k = 0; k < n; k++) {
      if (bolts.length >= LMAX) break;
      bolts.push({ a: a.clone(), b: b.clone().add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(tgt.m.scale.x * 0.05)), t: -k * 0.12, life: beam ? 1.3 : dist / 450, color: C.laser, tgt, beam, width: beam ? 2.2 : 1.0 });
    }
  };
  // Our deck guns join in now and then.
  const deckFire = () => {
    const foes = ships.filter((o) => o.team === 'theirs' && o.state === 'alive' && o.warp <= 0);
    if (!foes.length || bolts.length >= LMAX - 2) return;
    const tgt = foes[Math.floor(Math.random() * foes.length)];
    const a = own.guns[Math.floor(Math.random() * own.guns.length)];
    const b = shipPoint(tgt, new THREE.Vector3());
    bolts.push({ a: a.clone(), b, t: 0, life: a.distanceTo(b) / 450, color: OURS.laser, tgt, beam: false, width: 0.5 });
    sound(a.clone().multiplyScalar(30), 0.12); // a dull thump from the deck
  };
  let deckT = 3;

  const destroy = (s) => {
    s.state = 'dying'; s.t = 0;
  };

  let last = 0;
  return {
    group,
    sky: sky.uniforms,
    crawlRadius: 10, // crawlers climb on at the deck's edge
    ambience: [{ name: 'battle', pos: new THREE.Vector3(0, 10, -60), gain: 0.55, ref: 60, rolloff: 0.3 }],
    update(t) {
      const dt = Math.min(0.1, Math.max(0, t - last));
      last = t;
      sky.uniforms.uTime.value = t;

      // Ships: move, fire, burn, die, and come back as reinforcements.
      for (const s of ships) {
        if (s.state === 'gone') {
          s.t -= dt;
          if (s.t <= 0) {
            place(s, true);
            boom(s.m.position, s.m.scale.x * 0.9, 0.9, WARP);
            boom(s.m.position, s.m.scale.x * 1.4, 1.0, WARP, { ring: true });
          }
          continue;
        }
        s.m.position.addScaledVector(s.v, dt);
        // Drifted out of the battle (or too close to us): jump back in somewhere else.
        const sp = s.m.position;
        if (s.state === 'alive' && (sp.z > -30 || sp.z < -700 || Math.abs(sp.x) < 50 && sp.z > -120)) { place(s, true); continue; }
        if (s.warp > 0) { // warping in: stretch out of the flash
          s.warp = Math.max(0, s.warp - dt * 1.2);
          s.m.scale.z = s.m.scale.x * (1 + s.warp * 4);
        }
        if (s.state === 'alive') {
          s.fire -= dt;
          if (s.fire <= 0) { s.fire = 0.5 + Math.random() * 1.4; fireAt(s); }
          if (s.hp < s.maxHp * 0.5 && Math.random() < dt * 2) { // damaged ships burn
            boom(shipPoint(s, _w), s.m.scale.x * 0.08, 0.6, FIRE);
          }
        } else if (s.state === 'dying') {
          // Chain of blasts along the hull, then the big one: fireball, shock ring, debris.
          s.t += dt;
          s.m.rotation.z += dt * 0.15;
          if (Math.random() < dt * 9) boom(shipPoint(s, _w), s.m.scale.x * (0.12 + Math.random() * 0.15), 0.7 + Math.random() * 0.5, Math.random() < 0.5 ? FIRE : HOT);
          if (Math.random() < dt * 2) sound(s.m.position, 0.18);
          if (s.t > 2.4) {
            const C = s.team === 'ours' ? OURS : THEIRS, p = s.m.position, sc = s.m.scale.x;
            boom(p, sc * 1.1, 2.6, HOT, { grow: 1.5 });
            boom(p, sc * 0.7, 1.6, FIRE, { delay: 0.15 });
            for (let k = 0; k < 4; k++) boom(shipPoint(s, _w), sc * (0.35 + Math.random() * 0.3), 1.8 + Math.random(), FIRE, { delay: 0.1 + k * 0.18 });
            boom(p, sc * 2.4, 2.2, RING, { ring: true, delay: 0.05 });
            burstDebris(p, sc, C);
            sound(p, 0.5);
            s.m.visible = false;
            s.state = 'gone';
            s.t = 4 + Math.random() * 6;
          }
        }
      }
      deckT -= dt;
      if (deckT <= 0) { deckT = 2.5 + Math.random() * 4; deckFire(); }

      // Laser bolts fly from turret to target; beams sweep for a moment.
      let li = 0;
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.t += dt;
        if (b.t < 0) continue;
        const k = b.t / b.life;
        if (k >= 1) {
          if (b.tgt.state === 'alive') {
            boom(b.b, b.tgt.m.scale.x * (b.beam ? 0.12 : 0.06), 0.5, HOT);
            b.tgt.hp -= b.beam ? 4 : 1;
            if (Math.random() < 0.15) sound(b.b, 0.08);
            if (b.tgt.hp <= 0) destroy(b.tgt);
          }
          bolts.splice(i, 1);
          continue;
        }
        let p0, p1;
        if (b.beam) { p0 = b.a; p1 = b.b; } else {
          const len = Math.min(40, b.a.distanceTo(b.b) * 0.12);
          p1 = _v.lerpVectors(b.a, b.b, k).clone();
          p0 = _w.copy(p1).addScaledVector(_s.subVectors(b.b, b.a).normalize(), -len).clone();
        }
        const L = p0.distanceTo(p1);
        _q.setFromUnitVectors(_z, _s.subVectors(p1, p0).normalize());
        const mid = _v.addVectors(p0, p1).multiplyScalar(0.5);
        const flick = b.beam ? 0.7 + 0.3 * Math.sin(t * 60 + i) : 1;
        const fade = b.beam ? Math.min(1, (1 - k) * 4, k * 8) : 1;
        _m.compose(mid, _q, _s.set(b.width * 0.35 * flick, b.width * 0.35 * flick, L));
        lasers.setMatrixAt(li, _m); lasers.setColorAt(li++, _c.setRGB(1, 1, 1).lerp(b.color, 0.3).multiplyScalar(fade));
        _m.compose(mid, _q, _s.set(b.width * flick, b.width * flick, L * 1.02));
        lasers.setMatrixAt(li, _m); lasers.setColorAt(li++, _c.copy(b.color).multiplyScalar(0.55 * fade));
      }
      lasers.count = li;
      lasers.instanceMatrix.needsUpdate = true;
      if (lasers.instanceColor) lasers.instanceColor.needsUpdate = true;

      // Debris.
      for (let i = 0; i < DEB; i++) {
        const d = deb[i];
        if (d.life <= 0) { if (d.s) { d.s = 0; debris.setMatrixAt(i, _m.makeScale(0, 0, 0)); } continue; }
        d.p.addScaledVector(d.v, dt);
        d.q.x += d.w.x * dt; d.q.y += d.w.y * dt; d.q.z += d.w.z * dt;
        let sc = d.s;
        if (d.life !== Infinity) { d.life -= dt; sc *= Math.min(1, d.life / 2); }
        _m.compose(d.p, _q.setFromEuler(d.q), _s.setScalar(sc));
        debris.setMatrixAt(i, _m);
      }
      debris.instanceMatrix.needsUpdate = true;

      // Explosion billboards.
      for (const fl of flashes) {
        if (fl.delay > 0) { fl.delay -= dt; continue; }
        if (fl.t >= fl.life) { fl.f.visible = false; continue; }
        fl.t += dt;
        fl.f.visible = true;
        const k = Math.min(1, fl.t / fl.life);
        const u = fl.f.material.uniforms;
        if (u.uRing.value > 0.5) {
          fl.f.scale.setScalar(fl.size * (0.1 + Math.sqrt(k)));
          u.uA.value = Math.pow(1 - k, 1.5);
        } else {
          fl.f.scale.setScalar(fl.size * (0.3 + Math.sqrt(k) * fl.grow));
          u.uA.value = Math.min(1, k * 12) * Math.pow(1 - k, 2);
          u.uK.value += dt * 0.6;
        }
      }
    },
    follow(pos) { sky.mesh.position.set(pos.x, 0, pos.z); },
    dispose() {
      for (const list of Object.values(designs)) for (const d of list) d.geo.dispose();
      disposeTree(group);
    },
  };
}
