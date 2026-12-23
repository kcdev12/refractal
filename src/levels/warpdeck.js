import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { disposeTree, rng, Kit } from './util.js';

// Level 2: standing on the open deck of an alien warship at warp speed. An ornate, heavily
// detailed ship (all original): a wide open arena deck in the middle (kept clear for the robot boss
// fight; you can walk around it) inlaid with panels and glowing seams, ringed by a bevelled bulwark
// with posts and light strips; gun turrets on sponsons that track the sky; a long armoured bow with a
// dorsal spine, stepped plates, fins and twin heavy cannons; a stepped bridge tower behind with lit
// windows, masts and a radar dish; wings with heat-sink fins, missile racks, pipes and engine pods;
// four big engines at the stern. Stars stream past in every direction.
// Draws: hull (one flat-shaded Kit mesh), glow (one additive mesh), turrets (one instanced mesh),
// running lights (2), engine glows (1), streaks (1), sky.
const STARS = 1600;
const streakVert = /* glsl */ `
attribute vec3 seed;   // x, y: position across the flow, z: phase along it
attribute float end;   // 0 = head, 1 = tail of the streak
uniform float uTime, uSpeed, uLen;
varying float vA;
void main() {
  float L = 700.0;
  float z = mod(seed.z + uTime * uSpeed, L) - L * 0.6;   // flows toward +z (past you)
  vec3 p = vec3(seed.xy, z - end * uLen);
  vA = (1.0 - end) * smoothstep(-L * 0.6, -L * 0.45, z) * (1.0 - smoothstep(L * 0.3, L * 0.4, z));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const streakFrag = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() { gl_FragColor = vec4(uColor * vA, 1.0); }`;

export function makeStreaks(count, rMin, rMax, color, seedN = 3) {
  const r = rng(seedN);
  const seed = new Float32Array(count * 2 * 3), end = new Float32Array(count * 2), pos = new Float32Array(count * 2 * 3);
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, rad = rMin + Math.pow(r(), 0.6) * (rMax - rMin);
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad, z = r() * 700;
    for (let j = 0; j < 2; j++) { seed.set([x, y, z], (i * 2 + j) * 3); end[i * 2 + j] = j; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSpeed: { value: 220 }, uLen: { value: 40 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: streakVert, fragmentShader: streakFrag,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  m.frustumCulled = false;
  return m;
}


const HULL = 0x2a3550, PLATE = 0x3a4a6a, PLATE2 = 0x33415e, TRIM = 0x8fa8c8, DARK = 0x151b2a, ACCENT = 0x5a6c94, BRASS = 0xa08a5a;
const CYAN = 0x66ccff, WARM = 0xffc070, HOT = 0x9fe8ff;
const DECK_R = 15; // the deck's radius around (0, 1); the arena inside it stays clear
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

// A face (3 or 4 points) wound so its normal points along `out` (lighting and culling come out right).
function face(k, pts, color, glow, out) {
  const [a, b, c] = pts;
  const n = _v3.subVectors(c, b).cross(_v1.subVectors(a, b));
  if (n.dot(out) < 0) pts = [...pts].reverse();
  if (pts.length === 3) k.tri(pts[0], pts[1], pts[2], color, glow);
  else k.quad(pts[0], pts[1], pts[2], pts[3], color, glow);
}
const UPV = new THREE.Vector3(0, 1, 0);

// A bevelled (chamfered) box: w x h x d, edges cut by b.
function bevel(k, w, h, d, b, pos, color, rot = [0, 0, 0]) {
  const s = new THREE.Shape();
  const x = w / 2 - b, y = h / 2 - b;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.lineTo(-x, -y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(d - 2 * b) / 2);
  k.geo(g, color, pos, rot);
}

// A hull lofted through cross-sections: [{ z, pts: [[x, y], ...] }], all with the same point count
// (a closed loop). Faces point away from each section's centre; ends capped.
function loft(k, secs, color, caps = true) {
  const n = secs[0].pts.length;
  const P = secs.map((s) => s.pts.map(([x, y]) => new THREE.Vector3(x, y, s.z)));
  const ctr = (ps) => ps.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / ps.length);
  for (let i = 0; i < secs.length - 1; i++) {
    const c = ctr(P[i]).add(ctr(P[i + 1])).multiplyScalar(0.5);
    for (let j = 0; j < n; j++) {
      const a = P[i][j], b = P[i][(j + 1) % n], cc = P[i + 1][(j + 1) % n], d = P[i + 1][j];
      const m = new THREE.Vector3().add(a).add(b).add(cc).add(d).multiplyScalar(0.25);
      face(k, [a, b, cc, d], color, false, m.sub(c));
    }
  }
  if (caps) for (const [ps, dir] of [[P[0], -1], [P[P.length - 1], 1]]) {
    const c = ctr(ps);
    const zs = dir * Math.sign(secs[secs.length - 1].z - secs[0].z);
    for (let j = 0; j < n; j++) face(k, [c, ps[j], ps[(j + 1) % n]], DARK, false, _v2.set(0, 0, zs));
  }
}

// A cross-section: a flat-topped, bevelled octagon w wide from y top down to y bottom.
function oct(w, top, bot, chamfer = 0.25) {
  const h = top - bot, cx = w / 2, c = Math.min(w, h) * chamfer;
  return [[-cx + c, top], [cx - c, top], [cx, top - c], [cx, bot + c * 1.6], [cx - c * 1.6, bot], [-cx + c * 1.6, bot], [-cx, bot + c * 1.6], [-cx, top - c]];
}

// A flat glowing strip on the deck (y just above the floor) from a to b, w wide.
function strip(g, ax, az, bx, bz, w, y, color) {
  const dx = bz - az, dz = -(bx - ax), l = Math.hypot(dx, dz) || 1, ox = (dx / l) * w / 2, oz = (dz / l) * w / 2;
  face(g, [new THREE.Vector3(ax - ox, y, az - oz), new THREE.Vector3(ax + ox, y, az + oz), new THREE.Vector3(bx + ox, y, bz + oz), new THREE.Vector3(bx - ox, y, bz - oz)], color, true, UPV);
}

function ship() {
  const k = new Kit({ key: new THREE.Vector3(0.4, 0.8, 0.35), ambient: 0.26 });
  const g = new Kit(); // glow (unlit, drawn additive)
  const R = rng(77);
  const CZ = 1; // deck centre z

  // --- Deck: a 24-sided plate inlaid with panel rings (a dark seam between panels), glowing seams.
  const N = 48;
  const at = (r, a, y = 0) => new THREE.Vector3(Math.sin(a) * r, y, CZ - Math.cos(a) * r);
  const rings = [[0, 1.4, PLATE2], [1.5, 3.0, PLATE], [3.1, 4.5, PLATE2], [4.6, 6.3, PLATE], [6.4, 8.0, PLATE2], [8.1, 9.6, PLATE], [9.7, 11.2, PLATE2], [11.3, 13.1, PLATE], [13.2, DECK_R - 0.1, PLATE2]];
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, m = 0.025;
    for (const [r0, r1, col] of rings) {
      if (r1 < 4.6 && i % 2) continue; // inner rings use double-width panels (drawn by the even ones)
      const a1x = r1 < 4.6 ? ((i + 2) / N) * Math.PI * 2 : a1;
      const c = (i * 7 + Math.round(r0) * 3) % 5 === 0 ? ACCENT : col;
      face(k, [at(r0, a0 + (r0 ? m / r0 : 0), 0.01), at(r1, a0 + m / r1, 0.01), at(r1, a1x - m / r1, 0.01), at(r0, a1x - (r0 ? m / r0 : 0), 0.01)], r0 === 0 ? DARK : c, false, UPV);
      if (r0 > 8 && (i + Math.round(r0)) % 4 === 0) { const q = at(r1 - 0.15, a0 + 0.3 / r1, 0.02); g.box(0.07, 0.01, 0.07, [q.x, q.y, q.z], r0 > 11 ? WARM : CYAN, [0, 0, 0], true); }
    }
  }
  bevel(k, DECK_R * 2.1, 0.8, DECK_R * 2.1, 0.3, [0, -0.42, CZ], DARK, [0, Math.PI / 8, 0]); // the seams' dark base
  // glowing rings and spokes in the seams
  for (const [r, w] of [[1.45, 0.05], [8.05, 0.07], [11.25, 0.04]]) {
    for (let i = 0; i < 64; i++) {
      const a0 = (i / 64) * Math.PI * 2, a1 = ((i + 1) / 64) * Math.PI * 2;
      face(g, [at(r - w, a0, 0.02), at(r + w, a0, 0.02), at(r + w, a1, 0.02), at(r - w, a1, 0.02)], CYAN, true, UPV);
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const p0 = at(1.5, a), p1 = at(8.0, a);
    strip(g, p0.x, p0.z, p1.x, p1.z, 0.05, 0.02, CYAN);
  }
  // warning chevrons just inside the outer ring
  for (let i = 0; i < 96; i++) {
    if (i % 4 === 3) continue;
    const a0 = (i / 96) * Math.PI * 2, a1 = a0 + 0.035;
    face(g, [at(12.2, a0, 0.02), at(12.5, a0 + 0.02, 0.02), at(12.5, a1 + 0.02, 0.02), at(12.2, a1, 0.02)], WARM, true, UPV);
  }
  // a hexagonal emblem in the middle
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2, a1 = ((i + 1) / 6) * Math.PI * 2;
    face(g, [at(0.9, a0, 0.025), at(1.05, a0, 0.025), at(1.05, a1, 0.025), at(0.9, a1, 0.025)], WARM, true, UPV);
    face(g, [at(0, 0, 0.026), at(0.35, a0, 0.026), at(0.35, a1, 0.026)], WARM, true, UPV);
  }
  // low floor hatches and vents around the arena (flat, nothing to trip over)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const p = at(9.7, a);
    bevel(k, 1.6, 0.08, 1.0, 0.03, [p.x, 0.03, p.z], TRIM, [0, -a, 0]);
    for (let j = -2; j <= 2; j++) { const q = at(9.7, a + j * 0.03); strip(g, q.x, q.z, q.x + Math.sin(a) * 0.4, q.z - Math.cos(a) * 0.4, 0.04, 0.08, WARM); }
  }

  // --- Bulwark: a bevelled wall around the deck edge with posts, a light strip and a top rail.
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2;
    const r0 = DECK_R, r1 = DECK_R + 0.7;
    const o = at(1, am).sub(new THREE.Vector3(0, 0, CZ)).setY(0);
    face(k, [at(r0, a0, 0), at(r0, a1, 0), at(r0, a1, 0.9), at(r0, a0, 0.9)], HULL, false, o.clone().negate());
    face(k, [at(r0, a0, 0.9), at(r0, a1, 0.9), at(r0 + 0.25, a1, 1.15), at(r0 + 0.25, a0, 1.15)], TRIM, false, o.clone().negate().setY(1));
    face(k, [at(r0 + 0.25, a0, 1.15), at(r0 + 0.25, a1, 1.15), at(r1, a1, 1.15), at(r1, a0, 1.15)], PLATE, false, UPV);
    face(k, [at(r1, a0, -1.2), at(r1, a1, -1.2), at(r1, a1, 1.15), at(r1, a0, 1.15)], HULL, false, o);
    face(g, [at(r0 - 0.01, a0 + 0.01, 0.55), at(r0 - 0.01, a1 - 0.01, 0.55), at(r0 - 0.01, a1 - 0.01, 0.62), at(r0 - 0.01, a0 + 0.01, 0.62)], CYAN, true, o.clone().negate());
    const p = at(r0 + 0.3, a0);
    bevel(k, 0.45, 1.6, 0.45, 0.08, [p.x, 0.8, p.z], ACCENT, [0, -a0, 0]);
    g.box(0.12, 0.12, 0.12, [p.x, 1.66, p.z], i % 2 ? CYAN : WARM, [0, 0, 0], true);
  }

  // --- The hull under and around the deck, the bow ahead (-z) and the stern behind (+z).
  loft(k, [
    { z: -150, pts: oct(1.2, -2.6, -3.6) },
    { z: -125, pts: oct(8, -1.4, -6.5) },
    { z: -95, pts: oct(18, -0.8, -9.5) },
    { z: -60, pts: oct(28, -0.6, -12) },
    { z: -30, pts: oct(36, -0.5, -13) },
    { z: -14, pts: oct(40, -0.45, -13.5) },
  ], HULL, false);
  loft(k, [
    { z: -14, pts: oct(40, -0.45, -13.5) },
    { z: 18, pts: oct(44, -0.45, -14) },
    { z: 48, pts: oct(46, 1.5, -13) },
    { z: 70, pts: oct(42, 2.5, -11) },
  ], HULL, true);
  // a dorsal spine down the bow with stepped armour plates
  for (let i = 0; i < 9; i++) {
    const z = -26 - i * 11, w = 7 - i * 0.6, h = 5.5 - i * 0.55;
    bevel(k, w, h, 9.6, 0.5, [0, -0.6 + h / 2 - i * 0.12, z], i % 2 ? PLATE : ACCENT);
    bevel(k, w * 0.55, 0.8, 7, 0.3, [0, -0.6 + h - i * 0.12 + 0.3, z + 0.5], TRIM);
    g.box(w * 0.7, 0.08, 0.15, [0, -0.6 + h * 0.6 - i * 0.12, z - 4.85], CYAN, [0, 0, 0], true);
    for (const sx of [-1, 1]) g.box(0.05, 0.3, 6, [sx * (w / 2 + 0.01), -0.6 + h * 0.75 - i * 0.12, z], WARM, [0, 0, 0], true);
  }
  for (const sx of [-1, 1]) {
    // armour plates along the bow's flanks, fins and twin heavy cannons
    for (let i = 0; i < 7; i++) {
      const z = -22 - i * 13, x = sx * (15 - i * 1.8);
      bevel(k, 6, 1.0, 10, 0.3, [x, -0.5, z], i % 2 ? PLATE : PLATE2, [0, sx * 0.18, sx * 0.1]);
      for (let j = 0; j < 3; j++) k.box(0.6, 0.4, 0.6, [x + sx * (j - 1) * 1.4, 0.1, z + 2.5], DARK);
    }
    k.geo(new THREE.CylinderGeometry(0.05, 3.5, 0.6, 3), ACCENT, [sx * 20, -3, -40], [0, 0, sx * 1.2], [1, 1, 6]);
    bevel(k, 3, 1.6, 6, 0.4, [sx * 5.5, 0.4, -34], ACCENT);
    k.cyl(1.1, 1.1, 1.2, 10, [sx * 5.5, 1.6, -34], TRIM);
    k.cyl(0.55, 0.65, 16, 10, [sx * 5.5, 1.9, -43], PLATE, 'z');
    k.cyl(0.8, 0.8, 1.6, 10, [sx * 5.5, 1.9, -50.5], DARK, 'z');
    g.cyl(0.5, 0.5, 0.1, 10, [sx * 5.5, 1.9, -51.35], HOT, 'z', true);
    for (let j = 0; j < 4; j++) k.cyl(0.72, 0.72, 0.25, 10, [sx * 5.5, 1.9, -37 - j * 3], BRASS, 'z');
  }
  // a sensor array at the bow tip
  k.cyl(0.3, 0.6, 14, 6, [0, -2.4, -155], TRIM, 'z');
  g.geo(new THREE.OctahedronGeometry(0.9), HOT, [0, -2.4, -162.5], [0, 0, 0], [1, 1, 1], true);
  for (let i = 0; i < 4; i++) k.geo(new THREE.CylinderGeometry(0.02, 1.4, 0.1, 3), ACCENT, [0, -2.4, -150 + i * 1.5], [Math.PI / 2, (i * Math.PI) / 4, 0]);

  // --- Sponsons with gun turrets around the deck (the turrets themselves are instanced, below).
  const turrets = [];
  for (const a of [-2.4, -1.35, -0.45, 0.45, 1.35, 2.4]) {
    const p = at(DECK_R + 3.2, a), r = 3.0;
    bevel(k, r * 2, 1.4, r * 2, 0.5, [p.x, -0.3, p.z], PLATE, [0, -a, 0]);
    k.cyl(r * 0.95, r * 0.7, 2.5, 8, [p.x, -1.9, p.z], HULL);
    k.cyl(1.7, 1.9, 0.7, 12, [p.x, 0.75, p.z], ACCENT);
    k.cyl(1.1, 1.5, 2.6, 8, [p.x, 2.3, p.z], HULL);
    k.cyl(1.6, 1.6, 0.35, 12, [p.x, 3.6, p.z], BRASS);
    for (let j = 0; j < 4; j++) k.box(0.3, 2.4, 0.5, [p.x + Math.cos(j * 1.57 + a) * 1.3, 2.2, p.z + Math.sin(j * 1.57 + a) * 1.3], TRIM, [0, -(j * 1.57 + a), 0]);
    for (let j = 0; j < 12; j++) {
      const q = at(DECK_R + 3.2 + 2.6 * Math.cos((j / 12) * 6.283), a + (2.6 * Math.sin((j / 12) * 6.283)) / (DECK_R + 3.2), 0.42);
      if (j % 2) g.box(0.14, 0.06, 0.14, [q.x, q.y, q.z], WARM, [0, 0, 0], true);
    }
    turrets.push(new THREE.Vector3(p.x, 3.8, p.z));
  }

  // --- Wings: big angled slabs out to each side with heat-sink fins, missile racks, pipes, engine pods.
  for (const sx of [-1, 1]) {
    bevel(k, 26, 1.6, 26, 0.6, [sx * 32, -3.5, 14], HULL, [0, 0, sx * -0.12]);
    bevel(k, 20, 1.0, 18, 0.4, [sx * 33, -2.3, 14], PLATE2, [0, 0, sx * -0.12]);
    for (let f = 0; f < 14; f++) k.box(0.15, 1.4, 7, [sx * (25 + f * 1.0), -1.2 - f * 0.12 * 1.0, 9], f % 3 ? TRIM : ACCENT, [0, 0, sx * -0.12]);
    for (let m = 0; m < 4; m++) for (let n = 0; n < 3; n++) {
      k.cyl(0.32, 0.32, 3.4, 6, [sx * (35 + m * 0.8), -1.4 - m * 0.1 + n * 0.0, 18 + n * 0.8], PLATE, 'z');
      g.cyl(0.2, 0.2, 0.05, 6, [sx * (35 + m * 0.8), -1.4 - m * 0.1, 16.28 + n * 0.8], WARM, 'z', true);
    }
    for (let p = 0; p < 3; p++) k.cyl(0.25, 0.25, 22, 6, [sx * 33, -2.0 + p * 0.0, 4 + p * 1.0], BRASS, 'x');
    // engine pod at the wingtip
    k.cyl(2.6, 2.6, 26, 10, [sx * 46, -5, 14], ACCENT, 'z');
    k.cyl(1.6, 2.6, 4, 10, [sx * 46, -5, -1], TRIM, 'z');
    k.cyl(2.9, 2.9, 1.2, 10, [sx * 46, -5, 6], BRASS, 'z');
    k.cyl(2.9, 2.9, 1.2, 10, [sx * 46, -5, 20], BRASS, 'z');
    k.cyl(3.0, 2.4, 3, 10, [sx * 46, -5, 28.5], DARK, 'z');
    for (let r = 0; r < 6; r++) k.box(0.2, 2.2, 8, [sx * 46 + Math.cos((r / 6) * 6.283) * 2.6, -5 + Math.sin((r / 6) * 6.283) * 2.6, 14], TRIM, [0, 0, (r / 6) * 6.283]);
    // wingtip lights (the running lights blink, below)
  }

  // --- Two gun towers flanking the bow, ahead of the deck (outside the boss's path).
  for (const sx of [-1, 1]) {
    const x = sx * 13, z = -24;
    bevel(k, 7, 6, 8, 0.8, [x, 2.4, z], HULL);
    bevel(k, 5, 3.5, 6, 0.6, [x, 7, z + 0.5], PLATE);
    bevel(k, 3.4, 1.4, 4.4, 0.4, [x, 9.4, z + 0.5], ACCENT);
    k.cyl(0.35, 0.45, 7, 8, [x - sx * 0.7, 9.4, z - 4.5], TRIM, 'z');
    k.cyl(0.35, 0.45, 7, 8, [x + sx * 0.7, 9.4, z - 4.5], TRIM, 'z');
    for (let j = 0; j < 5; j++) g.box(0.9, 0.3, 0.02, [x - 2.4 + j * 1.2, 7.5, z - 2.52], j % 2 ? CYAN : WARM, [0, 0, 0], true);
    for (let j = 0; j < 4; j++) g.box(0.02, 0.25, 0.7, [x - sx * 3.52, 3 + j * 0.9, z], CYAN, [0, 0, 0], true);
    k.cyl(0.08, 0.12, 5, 5, [x + sx * 1.2, 12.5, z + 1.5], TRIM);
    g.box(0.25, 0.25, 0.25, [x + sx * 1.2, 15.05, z + 1.5], WARM, [0, 0, 0], true);
  }
  // --- Two ornate arches spanning the ship fore and aft of the deck: ribbed, with lights along them.
  for (const [z, span, rise] of [[-17.5, 24, 15], [21, 26, 17]]) {
    const S = 22;
    for (let i = 0; i < S; i++) {
      const a0 = (i / S) * Math.PI, a1 = ((i + 1) / S) * Math.PI, am = (a0 + a1) / 2;
      const x = -Math.cos(am) * span, y = Math.sin(am) * rise;
      const len = Math.hypot(Math.cos(a0) * span - Math.cos(a1) * span, Math.sin(a1) * rise - Math.sin(a0) * rise) + 0.15;
      const ang = Math.atan2(Math.cos(am) * rise, Math.sin(am) * span);
      bevel(k, len, 1.4, 1.8, 0.35, [x, y, z], i % 2 ? ACCENT : PLATE, [0, 0, ang]);
      if (i % 2) bevel(k, 0.6, 2.2, 2.4, 0.2, [x, y, z], BRASS, [0, 0, ang]);
      g.box(len * 0.6, 0.12, 0.05, [x - Math.sin(ang) * 0.71, y + Math.cos(ang) * 0.71, z - 0.92], i % 3 ? CYAN : WARM, [0, 0, ang], true);
    }
    for (const sx of [-1, 1]) bevel(k, 3, 3, 3, 0.5, [sx * span, 1, z], HULL);
  }
  // --- Spires on the wings: tall faceted pylons with glowing tips.
  for (const sx of [-1, 1]) for (const [x, z, h] of [[24, 4, 10], [30, 22, 14], [38, 8, 9], [27, -6, 7]]) {
    k.geo(new THREE.CylinderGeometry(0.15, 1.1, h, 6), ACCENT, [sx * x, -1.6 + h / 2, z]);
    k.cyl(1.4, 1.4, 0.5, 6, [sx * x, -1.4, z], BRASS);
    g.geo(new THREE.OctahedronGeometry(0.4), R() < 0.5 ? CYAN : WARM, [sx * x, -1.6 + h + 0.4, z], [0, 0, 0], [1, 1.6, 1], true);
  }

  // --- Bridge tower behind the deck: stepped tiers, lit windows, masts and a radar dish.
  const BZ = 34;
  bevel(k, 26, 8, 18, 1.0, [0, 3, BZ], HULL);
  bevel(k, 18, 5, 13, 0.8, [0, 9.5, BZ + 1], PLATE);
  bevel(k, 12, 4, 9, 0.6, [0, 14, BZ + 1.5], ACCENT);
  bevel(k, 16, 2.2, 5, 0.5, [0, 17, BZ - 0.5], PLATE2);
  for (const [w, y, z] of [[24, 4.5, BZ - 9.02], [16, 10.5, BZ - 5.52], [10, 14.7, BZ - 3.02], [14, 17.2, BZ - 3.02]]) {
    for (let i = 0; i < Math.floor(w / 1.2); i++) {
      if (R() < 0.18) continue;
      g.box(0.8, 0.35, 0.02, [-w / 2 + 0.6 + i * 1.2, y, z], R() < 0.3 ? CYAN : WARM, [0, 0, 0], true);
    }
  }
  // buttresses, bands and side pods break up the tower's faces
  for (let i = 0; i < 7; i++) bevel(k, 1.0, 7.4, 1.2, 0.3, [-11 + i * (22 / 6), 3, BZ - 9.2], i % 2 ? ACCENT : TRIM);
  for (let i = 0; i < 5; i++) bevel(k, 0.8, 4.4, 0.9, 0.25, [-7.5 + i * 3.75, 9.5, BZ - 5.6], ACCENT);
  for (const [w, y, z] of [[26.4, 6.6, BZ - 9.1], [18.4, 11.7, BZ - 5.6], [12.4, 15.8, BZ - 3.1]]) bevel(k, w, 0.35, 0.5, 0.1, [0, y, z], BRASS);
  for (const sx of [-1, 1]) {
    bevel(k, 4, 5, 10, 0.6, [sx * 15, 2.5, BZ], PLATE);
    for (let j = 0; j < 6; j++) k.box(0.15, 3.6, 0.5, [sx * 17.1, 2.6, BZ - 4 + j * 1.6], TRIM);
    k.cyl(0.5, 0.5, 9, 8, [sx * 13.5, 6.5, BZ - 2], BRASS, 'z');
  }
  k.cyl(0.25, 0.4, 12, 6, [-4, 24, BZ + 2], TRIM);
  k.cyl(0.18, 0.3, 9, 6, [4.5, 22.5, BZ + 3], TRIM);
  for (let i = 0; i < 4; i++) k.box(3 - i * 0.5, 0.12, 0.12, [-4, 20 + i * 1.6, BZ + 2], TRIM);
  k.geo(new THREE.SphereGeometry(3, 10, 4, 0, Math.PI * 2, 0, 1.0), ACCENT, [1, 19.5, BZ + 4], [-0.9, 0, 0]);
  k.cyl(0.15, 0.15, 2.2, 5, [1, 19.4, BZ + 3.2], TRIM, 'z');
  g.box(0.3, 0.3, 0.3, [-4, 30.1, BZ + 2], WARM, [0, 0, 0], true);
  g.box(0.25, 0.25, 0.25, [4.5, 27.1, BZ + 3], CYAN, [0, 0, 0], true);
  // stairs and walkways down to the deck behind you
  for (let i = 0; i < 6; i++) k.box(5, 0.25, 0.8, [0, 0.15 + i * 0.4, 21.5 + i * 0.8], i % 2 ? TRIM : PLATE);

  // --- Stern: engine block and four big nozzles (their glows are a separate animated mesh).
  bevel(k, 40, 12, 14, 1.2, [0, -3, 64], PLATE2);
  const nozzles = [[-15, -4], [-6, -6], [6, -6], [15, -4]];
  for (const [x, y] of nozzles) {
    k.cyl(4.6, 3.8, 8, 12, [x, y, 74], ACCENT, 'z');
    k.cyl(5.0, 5.0, 1.0, 12, [x, y, 71], BRASS, 'z');
    k.cyl(3.4, 4.4, 1.2, 12, [x, y, 78.4], DARK, 'z');
  }

  // --- Greebles: small boxes, vents and pipes scattered over the hull outside the walkable deck.
  for (let i = 0; i < 260; i++) {
    let x, z;
    do { x = (R() - 0.5) * 70; z = -110 + R() * 175; } while (Math.hypot(x, z - CZ) < DECK_R + 6 || Math.abs(x) > 22 - Math.max(0, -z - 30) * 0.17);
    const top = z < -14 ? -0.6 - Math.max(0, -z - 30) * 0.02 : z > 48 ? 2 : -0.4;
    const w = 0.4 + R() * 2.2, h = 0.2 + R() * 1.1, d = 0.4 + R() * 2.6;
    if (R() < 0.15) k.cyl(0.2 + R() * 0.3, 0.2 + R() * 0.3, d * 2, 6, [x, top + 0.3, z], BRASS, R() < 0.5 ? 'x' : 'z');
    else k.box(w, h, d, [x, top + h / 2, z], [PLATE, TRIM, ACCENT, PLATE2, DARK][Math.floor(R() * 5)]);
    if (R() < 0.12) g.box(w * 0.6, 0.05, 0.05, [x, top + h + 0.03, z], R() < 0.5 ? CYAN : WARM, [0, 0, 0], true);
  }
  return { hull: k.build(), glow: g.build(), turrets, nozzles };
}

// A twin-barrelled gun turret (built once, drawn instanced): faces -z.
function turretGeometry() {
  const k = new Kit({ ambient: 0.3 });
  bevel(k, 2.4, 1.2, 2.8, 0.35, [0, 0.6, 0], PLATE);
  bevel(k, 1.6, 0.6, 1.4, 0.2, [0, 1.45, 0.4], ACCENT);
  for (const sx of [-0.45, 0.45]) {
    k.cyl(0.16, 0.2, 4.2, 8, [sx, 0.75, -3.3], TRIM, 'z');
    k.cyl(0.26, 0.26, 0.5, 8, [sx, 0.75, -5.2], DARK, 'z');
    k.cyl(0.24, 0.24, 0.3, 8, [sx, 0.75, -1.8], BRASS, 'z');
  }
  k.box(0.6, 0.3, 0.1, [0, 1.5, -0.3], 0x9fe8ff, [0, 0, 0], true);
  return k.build();
}

function engineGlows(nozzles) {
  const g = new Kit();
  for (const [x, y] of nozzles) {
    g.cyl(3.3, 3.3, 0.05, 14, [x, y, 78.9], HOT, 'z', true);
    g.geo(new THREE.CylinderGeometry(3.2, 1.0, 14, 14, 1, true), CYAN, [x, y, 86], [-Math.PI / 2, 0, 0], [1, 1, 1], true);
  }
  for (const sx of [-1, 1]) g.cyl(2.0, 2.0, 0.05, 12, [sx * 46, -5, 30.05], HOT, 'z', true);
  return g.build();
}

export function buildWarpDeck(scene) {
  const group = new THREE.Group();
  const sky = createStarSky({ base: 0x01020a, nebA: 0x120a40, nebB: 0x06264a, neb: 0.8 });
  const parts = ship();
  const hull = new THREE.Mesh(parts.hull, new THREE.MeshBasicMaterial({ vertexColors: true }));
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const glowMesh = new THREE.Mesh(parts.glow, glow);
  // Gun turrets on the sponsons, slowly sweeping the sky (one instanced draw).
  const turrets = new THREE.InstancedMesh(turretGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), parts.turrets.length);
  const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), te = new THREE.Euler(), ts = new THREE.Vector3(1.5, 1.5, 1.5);
  // Engine glows and the blinking running lights (red to port, green to starboard).
  const engMat = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const engines = new THREE.Mesh(engineGlows(parts.nozzles), engMat);
  const lights = [0xff3030, 0x30ff60].map((c, i) => {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.7), new THREE.MeshBasicMaterial({ color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    m.position.set((i ? 1 : -1) * 46, -1.8, 14);
    return m;
  });
  group.add(sky.mesh, hull, glowMesh, turrets, engines, ...lights);
  // Stars streaming past in every direction: a cylinder of streaks around the flight axis.
  const streaks = makeStreaks(STARS, 6, 260, 0xcfe6ff, 5);
  group.add(streaks);
  scene.add(group);
  return {
    group,
    sky: sky.uniforms,
    crawlRadius: DECK_R - 1, // crawlers climb on at the deck's edge
    walkRadius: DECK_R - 1.5, // you can walk the whole deck
    ambience: [{ name: 'shipdeck', pos: new THREE.Vector3(0, -1, 12), gain: 0.7, ref: 8, rolloff: 0.5 }],
    update(t) {
      sky.uniforms.uTime.value = t;
      const u = streaks.material.uniforms;
      u.uTime.value = t;
      u.uSpeed.value = 220 + 30 * Math.sin(t * 0.3);
      glow.opacity = 0.8 + 0.2 * Math.sin(t * 2.0);
      engMat.opacity = 0.75 + 0.15 * Math.sin(t * 17) + 0.1 * Math.sin(t * 23);
      lights[0].material.opacity = lights[1].material.opacity = (t % 1.4) < 0.15 ? 1 : 0.08;
      parts.turrets.forEach((p, i) => {
        te.set(0, Math.sin(t * 0.25 + i * 1.7) * 1.2 + Math.atan2(-p.x, -(p.z - 1)), 0);
        turrets.setMatrixAt(i, tm.compose(p, tq.setFromEuler(te), ts));
      });
      turrets.instanceMatrix.needsUpdate = true;
    },
    follow(pos) { sky.mesh.position.set(pos.x, 0, pos.z); },
    dispose() { disposeTree(group); },
  };
}
