import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { Player } from './player/player.js';
import { createWorld } from './world/world.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 2000);

const player = new Player(renderer, camera, scene);

const world = createWorld(scene);

// Debug handle for the console and screenshot scripts.
window.refractal = { player, world, scene, renderer };

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const timer = new THREE.Timer();
timer.connect(document);
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 1 / 30);
  const t = timer.getElapsed();
  player.update(dt);
  world.update(t);
  world.follow(player.rig.position);
  renderer.render(scene, camera);
});
