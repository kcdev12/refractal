import * as THREE from 'three';

// Three setting suns low over the sea (the sea is toward -Z).
// Shared by sky, ocean and planets so lighting agrees.
const DEFS = [
  { az: -0.55, el: 0.10, size: 0.045, color: new THREE.Color(1.0, 0.55, 0.25), phase: 0.0 },
  { az: 0.12, el: 0.05, size: 0.075, color: new THREE.Color(1.0, 0.3, 0.55), phase: 2.0 },
  { az: 0.7, el: 0.16, size: 0.028, color: new THREE.Color(0.55, 0.95, 1.0), phase: 4.0 },
];

export const suns = DEFS.map((d) => ({ ...d, dir: new THREE.Vector3() }));

export function updateSuns(t) {
  for (const s of suns) {
    // Very slow bob around the horizon: they always feel like they are setting.
    const el = s.el + 0.05 * Math.sin(t * 0.012 + s.phase);
    const az = s.az + 0.03 * Math.sin(t * 0.007 + s.phase);
    s.dir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  }
}
updateSuns(0);
