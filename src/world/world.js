import { createSky } from './sky.js';
import { createPlanets } from './planets.js';
import { createOcean } from './ocean.js';
import { createBeach } from './beach.js';
import { updateSuns } from './suns.js';

export function createWorld(scene) {
  const sky = createSky();
  const planets = createPlanets(sky.uniforms);
  scene.add(sky.mesh, planets.group, createOcean(sky.uniforms), createBeach());
  return {
    skyUniforms: sky.uniforms,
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
  };
}
