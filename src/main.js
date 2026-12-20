import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { Player } from './player/player.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x100820);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 2000);

const player = new Player(renderer, camera, scene);

// Placeholder ground until the world lands.
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(10, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x3a2a40 }),
);
scene.add(ground);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 1 / 30);
  player.update(dt);
  renderer.render(scene, camera);
});
