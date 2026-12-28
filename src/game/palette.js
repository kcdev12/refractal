import * as THREE from 'three';

// Per-level colour palettes. No rainbows: every colour in play comes from the
// current level's palette. Shaders read the shared uniforms in PAL.u (updated in
// place by setPalette), JS reads PAL.cur.
const C = (r, g, b) => new THREE.Color(r, g, b);
export const PALETTES = {
  // Alien beach at sunset: magenta, coral and gold, with violet/teal shells.
  beach: {
    paint: [C(1.0, 0.2, 0.55), C(1.0, 0.5, 0.2), C(1.0, 0.82, 0.35)],
    shell: [C(0.42, 0.08, 0.75), C(0.08, 0.85, 0.78)],
    bullet: [C(0.35, 0.95, 1.0), C(1.0, 0.35, 0.75), C(1.0, 0.8, 0.3)], // low -> high combo
  },
  // Alien desert at sunset: burnt orange, gold and turquoise, with rose/teal shells.
  desert: {
    paint: [C(1.0, 0.42, 0.12), C(1.0, 0.8, 0.35), C(0.15, 0.8, 0.85)],
    shell: [C(0.62, 0.12, 0.35), C(0.12, 0.72, 0.66)],
    bullet: [C(0.5, 0.95, 1.0), C(1.0, 0.6, 0.25), C(1.0, 0.95, 0.7)],
  },
  // Ship at warp: icy blue, cyan and violet.
  warp: {
    paint: [C(0.25, 0.55, 1.0), C(0.5, 0.95, 1.0), C(0.7, 0.4, 1.0)],
    shell: [C(0.25, 0.12, 0.85), C(0.4, 0.95, 1.0)],
    bullet: [C(0.55, 0.85, 1.0), C(0.5, 0.45, 1.0), C(0.95, 0.95, 1.0)],
  },
  // Space battle: hot red, orange and steel white.
  battle: {
    paint: [C(1.0, 0.15, 0.1), C(1.0, 0.55, 0.15), C(0.95, 0.9, 0.85)],
    shell: [C(0.7, 0.05, 0.1), C(1.0, 0.75, 0.4)],
    bullet: [C(1.0, 0.85, 0.6), C(1.0, 0.45, 0.15), C(1.0, 0.15, 0.1)],
  },
  // Digital hills: neon green, lime and cyan, with emerald/aqua shells.
  digital: {
    paint: [C(0.15, 1.0, 0.45), C(0.75, 1.0, 0.25), C(0.2, 0.9, 1.0)],
    shell: [C(0.05, 0.6, 0.3), C(0.3, 1.0, 0.85)],
    bullet: [C(0.45, 1.0, 0.6), C(0.3, 0.95, 1.0), C(0.95, 1.0, 0.7)],
  },
  // City rooftops at night: neon magenta, cyan and amber, with violet/teal shells.
  city: {
    paint: [C(1.0, 0.25, 0.75), C(0.3, 0.9, 1.0), C(1.0, 0.7, 0.25)],
    shell: [C(0.5, 0.1, 0.8), C(0.1, 0.8, 0.85)],
    bullet: [C(0.4, 0.95, 1.0), C(1.0, 0.35, 0.8), C(1.0, 0.85, 0.4)],
  },
  // Black and white: crystals are drawn white; only explosions bring colour.
  mono: {
    paint: [C(1.0, 0.25, 0.1), C(1.0, 0.75, 0.2), C(0.2, 0.85, 1.0)],
    shell: [C(0.85, 0.15, 0.25), C(0.2, 0.8, 1.0)],
    bullet: [C(1, 1, 1), C(1, 1, 1), C(1, 1, 1)],
  },
};

export const PAL = {
  name: 'beach',
  cur: PALETTES.beach,
  u: {
    uPalA: { value: new THREE.Color() }, uPalB: { value: new THREE.Color() }, uPalC: { value: new THREE.Color() },
    uShellA: { value: new THREE.Color() }, uShellB: { value: new THREE.Color() },
    uMono: { value: 0 }, // 1 in the black-and-white level: crystals render as white outlines
  },
};

export function setPalette(name) {
  PAL.name = name;
  PAL.cur = PALETTES[name];
  const p = PAL.cur, u = PAL.u;
  u.uPalA.value.copy(p.paint[0]); u.uPalB.value.copy(p.paint[1]); u.uPalC.value.copy(p.paint[2]);
  u.uShellA.value.copy(p.shell[0]); u.uShellB.value.copy(p.shell[1]);
  u.uMono.value = name === 'mono' ? 1 : 0;
}
setPalette('beach');

// A point on a closed loop through the three paint colours (t wraps).
export function paintColor(t, out) {
  const p = PAL.cur.paint;
  const x = (((t % 1) + 1) % 1) * 3, i = Math.floor(x), f = x - i;
  return out.copy(p[i % 3]).lerp(p[(i + 1) % 3], f);
}

// Along an open gradient of colours (t clamped 0..1).
export function gradient(stops, t, out) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x));
  return out.copy(stops[i]).lerp(stops[i + 1], x - i);
}

// GLSL for the same paint loop (needs uPalA/B/C).
export const paintLoopGLSL = /* glsl */ `
vec3 paintLoop(float t) {
  float x = fract(t) * 3.0;
  if (x < 1.0) return mix(uPalA, uPalB, x);
  if (x < 2.0) return mix(uPalB, uPalC, x - 1.0);
  return mix(uPalC, uPalA, x - 2.0);
}`;
