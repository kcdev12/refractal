import * as THREE from 'three';
import { createSky } from '../world/sky.js';
import { createPlanets } from '../world/planets.js';
import { createOcean, createSurf, SURF } from '../world/ocean.js';
import { createBeach } from '../world/beach.js';
import { updateSuns } from '../world/suns.js';
import { disposeTree } from './util.js';

// Level 1: the alien beach. Setting suns, drifting photoreal planets, rolling
// surf breaking on a real-textured sand cove, the sea's sound at the shoreline.
export function buildBeach(scene) {
  const group = new THREE.Group();
  const sky = createSky();
  const planets = createPlanets(sky.uniforms);
  group.add(sky.mesh, planets.group, createOcean(sky.uniforms), createSurf(sky.uniforms), createBeach(sky.uniforms));
  scene.add(group);
  return {
    group,
    sky: sky.uniforms,
    ambience: [{ name: 'ocean', pos: new THREE.Vector3(0, 0.3, SURF.shore - 1.5), gain: 1.0, ref: 5, rolloff: 0.8 }],
    update(t) {
      updateSuns(t);
      planets.update(t);
      sky.uniforms.uTime.value = t;
    },
    // Sky and planets are centred on the player so the backdrop never shows parallax or an edge.
    follow(pos) {
      sky.mesh.position.set(pos.x, 0, pos.z);
      planets.group.position.set(pos.x, 0, pos.z);
    },
    dispose() { disposeTree(group); },
  };
}
