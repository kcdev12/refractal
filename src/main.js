import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { Player } from './player/player.js';
import { createWorld } from './world/world.js';
import { Particles } from './fx/particles.js';
import { Gun } from './game/gun.js';
import { Bullets } from './fx/bullets.js';
import { T } from './game/tuning.js';
import { initAudio, musicPlaying } from './core/audio.js';
import { Game } from './game/game.js';
import { Hud } from './ui/hud.js';
import { Callout } from './ui/callout.js';
import { SettingsMenu } from './ui/settings.js';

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

const particles = new Particles(scene);
const hands = [player.hands.right, player.hands.left];
const bullets = new Bullets(scene);
const guns = hands.map((h) => new Gun(h.anchor, bullets, particles));
const game = new Game(scene, particles, player, world.skyUniforms);
const hud = new Hud(player.hands.right.anchor);
const callout = new Callout(scene, camera);
const settings = new SettingsMenu(scene, player);
game.combo.onTier = (threshold) => callout.show(threshold);
// Debug handle for the console and screenshot scripts.
window.refractal = { T, bullets, player, world, scene, renderer, particles, guns, game, callout, musicPlaying, settings };

// Audio needs a user gesture; any click (start overlay or Enter VR) unlocks it.
window.addEventListener('pointerdown', initAudio);
renderer.xr.addEventListener('sessionstart', initAudio);

const aimO = new THREE.Vector3();
const aimD = new THREE.Vector3();

function pointScale() {
  // Converts particle size in metres to pixels at 1 m distance.
  if (renderer.xr.isPresenting) return 900;
  const h = renderer.domElement.height;
  return (h * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
}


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

  settings.update();
  for (let i = 0; i < 2; i++) {
    const hand = hands[i], gun = guns[i];
    if (!settings.open && gun.wantsFire(dt, hand.triggerPressed)) {
      player.getAim(aimO, aimD, hand);
      const hitDist = game.shoot(aimO, aimD, hand); // a hit does its own, stronger haptic
      if (hitDist === null) player.haptic(0.5, 30, hand);
      gun.fire(aimO, aimD, hitDist, game.combo.value);
    }
    gun.update(dt);
  }
  bullets.update(dt);
  game.checkPunches();
  game.update(dt, t);
  hud.update(dt, game);
  callout.update(dt);
  particles.update(dt, pointScale());
  renderer.render(scene, camera);
});
