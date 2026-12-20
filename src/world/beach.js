import * as THREE from 'three';
import { suns } from './suns.js';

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

export function createBeach() {
  const group = new THREE.Group();

  const geo = new THREE.PlaneGeometry(60, 50, 60, 50).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)));
  bake(geo, new THREE.Color(0.85, 0.7, 0.9), new THREE.Color(1.0, 0.85, 0.95));
  // Darken wet sand near the waterline.
  const col = geo.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const wet = smooth(0.4, -0.3, p.getY(i)) * 0.55;
    col.setXYZ(i, col.getX(i) * (1 - wet), col.getY(i) * (1 - wet), col.getZ(i) * (1 - wet * 0.6));
  }
  group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true })));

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
