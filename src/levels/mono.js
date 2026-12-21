import * as THREE from 'three';
import { createStarSky } from './starsky.js';
import { disposeTree, rng } from './util.js';

// Level 4: black and white. Everything is black with white outlines (edge
// lines over black fills); the crystals switch to outline mode via the
// palette's uMono. The only colour comes from the explosions.
function outlined(geo, group, { fill = 0x000000, line = 0xffffff, threshold = 20 } = {}) {
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: fill, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, threshold), new THREE.LineBasicMaterial({ color: line }));
  mesh.add(edges);
  group.add(mesh);
  return mesh;
}

export function buildMono(scene) {
  const group = new THREE.Group();
  const sky = createStarSky({ base: 0x000000, nebA: 0x000000, nebB: 0x000000, neb: 0, star: 0xffffff, stars: 1.2 });
  group.add(sky.mesh);
  // Floor: a black disc with a white grid and rim, fading out with distance.
  outlined(new THREE.CylinderGeometry(12, 12, 0.4, 48).translate(0, -0.2, 1), group);
  const grid = new THREE.GridHelper(24, 24, 0xffffff, 0xffffff);
  grid.position.set(0, 0.01, 1);
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  group.add(grid);
  // White-edged monoliths, slabs and a far wireframe arch around the arena.
  const r = rng(17);
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2, d = 18 + r() * 45;
    const h = 3 + r() * 14, w = 1 + r() * 3;
    const g = r() < 0.5 ? new THREE.BoxGeometry(w, h, w * (0.3 + r())) : new THREE.CylinderGeometry(0, w, h, 3 + Math.floor(r() * 3));
    const m = outlined(g, group);
    m.position.set(Math.sin(a) * d, h / 2 - 1 - r() * 3, 1 - Math.cos(a) * d);
    m.rotation.set((r() - 0.5) * 0.3, r() * 6, (r() - 0.5) * 0.3);
  }
  const arch = outlined(new THREE.TorusGeometry(70, 3, 6, 40, Math.PI), group, { threshold: 1 });
  arch.position.set(0, -10, -110);
  const ring = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.TorusGeometry(160, 1, 4, 64)), new THREE.LineBasicMaterial({ color: 0x888888 }));
  ring.rotation.x = Math.PI / 2 - 0.25;
  ring.position.y = 40;
  group.add(ring);
  scene.add(group);
  return {
    group,
    sky: sky.uniforms,
    ambience: [],
    update(t) {
      sky.uniforms.uTime.value = t;
      ring.rotation.z = t * 0.01;
    },
    follow(pos) { sky.mesh.position.set(pos.x, 0, pos.z); },
    dispose() { disposeTree(group); },
  };
}
