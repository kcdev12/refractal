import { ControlsHelp } from './ui/controls.js';
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { keepVr } from './core/keepvr.js';
import { Player } from './player/player.js';
import { Particles } from './fx/particles.js';
import { Gun, LEVELS, MAX_LEVEL } from './game/gun.js';
import { Bullets } from './fx/bullets.js';
import { T } from './game/tuning.js';
import { initAudio, playSample, playFor } from './core/audio.js';
import { music, musicPlaying } from './core/music.js';
import { Game } from './game/game.js';
import { Refraction } from './fx/refract.js';
import { Hud } from './ui/hud.js';
import { ComboHud } from './ui/combohud.js';
import { Callout } from './ui/callout.js';
import { SettingsMenu, saveSettings, setDifficulty, DIFFS } from './ui/settings.js';
import { Status } from './ui/status.js';
import { GameOver } from './ui/gameover.js';
import { Spatial } from './core/spatial.js';
import { Director, LEVELS as STAGES } from './game/director.js';
import { Tally } from './ui/tally.js';
import { tableHTML } from './ui/highscores.js';
import { styleOf } from './game/style.js';
import { StyleTags } from './ui/styletags.js';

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

const particles = new Particles(scene);
const hands = [player.hands.right, player.hands.left];
const bullets = new Bullets(scene);
const guns = hands.map((h) => new Gun(h.anchor, bullets, particles, scene, camera));
const game = new Game(scene, particles, player, {});
const refraction = new Refraction(renderer, scene);
game.initWaves(refraction);
const hud = new Hud(hands, guns);
const comboHud = new ComboHud(scene, camera);
// Boss health bar along the bottom of the combo HUD while the boss is up.
comboHud.extras.push((g, W) => {
  const bar = game.bossBar();
  if (!bar) return;
  const f = bar.hp / bar.max, x = 60, w = W - 120, y = 196;
  g.fillStyle = 'rgba(0,20,6,0.7)';
  g.beginPath(); g.roundRect(x - 6, y - 6, w + 12, 44, 12); g.fill();
  g.fillStyle = '#ff3a2a';
  g.shadowColor = '#ff5a3a'; g.shadowBlur = 14;
  g.fillRect(x, y, w * f, 32);
  g.shadowBlur = 0;
  g.strokeStyle = '#5aff70'; g.lineWidth = 3;
  g.strokeRect(x, y, w, 32);
  g.fillStyle = '#d8ffd8'; g.font = 'bold 24px system-ui'; g.textAlign = 'center';
  g.fillText(bar.label, W / 2, y + 25);
});
// Bombs held, and the freeze countdown.
comboHud.extras.push((g, W) => {
  const B = game.bombs;
  g.font = 'bold 24px system-ui'; g.textAlign = 'center';
  if (B.freeze) { g.fillStyle = '#bfeaff'; g.fillText(`FREEZE ×${B.freeze}`, W * 0.2, 160); }
  if (B.nuke) { g.fillStyle = '#ffd36b'; g.fillText(`NUKE ×${B.nuke}`, W * 0.8, 160); }
  if (B.frozen) { g.fillStyle = '#e0f6ff'; g.font = 'bold 30px system-ui'; g.fillText(`FROZEN ${B.freezeT.toFixed(1)}`, W / 2, 130); }
});
// Clap charges: small glowing hand icons between the two combos.
comboHud.extras.push((g, W) => {
  const n = game.clap.charges;
  for (let i = 0; i < T.clap.charges; i++) {
    const x = W / 2 + (i - (T.clap.charges - 1) / 2) * 92, y = 92, on = i < n;
    g.save();
    g.translate(x, y);
    g.fillStyle = on ? '#e8fbff' : 'rgba(255,255,255,0.15)';
    g.shadowColor = '#bff4ff';
    g.shadowBlur = on ? 18 : 0;
    g.beginPath(); g.roundRect(-22, -12, 44, 46, 10); g.fill(); // palm
    for (let f = 0; f < 4; f++) { g.beginPath(); g.roundRect(-21 + f * 11, -44 + Math.abs(f - 1.5) * 5, 9, 36, 4); g.fill(); }
    g.beginPath(); g.roundRect(-38, -2, 22, 10, 4); g.fill(); // thumb
    g.restore();
  }
  if (T.clap.charges) { g.fillStyle = n ? '#bff4ff' : 'rgba(255,255,255,0.3)'; g.font = 'bold 26px system-ui'; g.textAlign = 'center'; g.fillText('CONNECT', W / 2, 160); }
});
const callout = new Callout(scene, camera);
const styleTags = new StyleTags(scene, camera);
const settings = new SettingsMenu(scene, player);
game.onChain = (n) => { if (T.callouts.chain) callout.showChain(n); }; // a chain reaction of 5+ settled
game.onComboTier = (n) => { if (T.callouts.combo) callout.showCombo(n); }; // a gun's combo hit 5, 10, 15, 20, 30...
game.guns = guns;
// Style / air hits: a small tag at the hit, plus a sparkle (pitched up for air).
game.onStyle = (pos, st) => {
  styleTags.show(pos, st.kind, st.air, st.gain);
  playSample('style', { gain: 0.7, rate: st.air ? (st.kind ? 1.3 : 1.15) : 1 });
};
// A collected gun pickup lands on the gun that shot it and upgrades it (or the other gun if that one is maxed).
const status = new Status(camera, renderer);
const spatial = new Spatial(scene, camera);
const gameOver = new GameOver(scene, player, renderer, () => { game.reset(); startTable(); }, callout);
// Desktop: a Controls button, H to toggle, Esc pauses and shows them (not while settings or game over are up).
const controlsHelp = new ControlsHelp(renderer, player, () => settings.open || gameOver.open, () => { game.clap._keys.front = game.clap._keys.up = false; });
const tally = new Tally(camera, renderer, scene);
// Levels: environments, ramp to a chaotic finale, warp tunnel + score tally between levels.
const director = new Director({ scene, game, player, spatial, tally, guns, callout });
game.onReset = () => director.restart();
// Music follows the level; a level change crossfades across the warp.
director.onLevel = (def) => music.set(def.music);
director.onWarp = (next) => music.set(next.music, T.level.warp * 0.6);
music.set(director.def.music);
game.director = director;
game.onDamage = (light) => status.damage(light);
// The end: dying, or VICTORY ACHIEVED after the desert. Final score, then the high score entry.
const endGame = (victory) => {
  if (!victory) playSample('gameover', { gain: 0.9 });
  callout.say('gameOver');
  gameOver.show({ score: game.score, bestCombo: Math.max(game.combos.right.best, game.combos.left.best), bestChain: game.bestChain, level: director.index + 1, victory });
};
game.onGameOver = () => endGame(false);
director.onVictory = () => endGame(true);
// The high score table on the start screen.
function startTable() {
  const el = document.getElementById('start-hs');
  if (el) el.innerHTML = tableHTML();
}
startTable();
// Level select on the start screen: the levels in the order the game plays them. Picking one starts
// a fresh game there (it carries on in order); the choice is kept (settings: level select).
function levelSelect() {
  const el = document.getElementById('levels');
  if (!el) return;
  // Difficulty: easy / medium / hard presets, or custom (your own settings sliders).
  el.innerHTML = '<b>DIFFICULTY</b>';
  const row = document.createElement('div');
  row.className = 'diff';
  DIFFS.forEach((name, i) => {
    const b = document.createElement('button');
    b.textContent = name;
    b.className = Math.round(T.difficulty) === i ? 'on' : '';
    b.title = i === 3 ? 'your own sliders in settings (Tab)' : 'enemy speed, damage, spawn rate and boss health';
    b.onclick = (e) => { e.stopPropagation(); setDifficulty(i); levelSelect(); };
    row.appendChild(b);
  });
  el.appendChild(row);
  el.insertAdjacentHTML('beforeend', '<b>LEVEL SELECT</b>');
  STAGES.forEach((def, i) => {
    const b = document.createElement('button');
    b.textContent = `${i + 1}. ${def.name}${def.boss ? '  ·  boss' : ''}`;
    b.className = director.startIndex === i ? 'on' : '';
    b.onclick = () => { // the click carries on to the start screen and starts the game
      T.level.startAt = i + 1;
      saveSettings();
      game.reset();
      levelSelect();
    };
    el.appendChild(b);
  });
}
levelSelect();
game.pickups.onCollect = (p, hand) => {
  if (p.kind === 'heart') {
    game.heal(T.health.heal);
    player.haptic(0.8, 150, hand);
    playSample('upgrade', { gain: 0.6, rate: 1.25 });
    return;
  }
  if (p.kind === 'shield') { // energy shields on both forearms
    game.shield.give();
    game.wedges.give();
    // Say what you got and how it works.
    director.banner.show('SHIELD UP', {
      sub: player.inXR ? 'raise an arm to block   ·   sky walls go up in front of you' : 'sky walls go up in front of you',
      hold: 3.5, dist: 3.4, follow: true,
    });
    for (const h of hands) player.haptic(0.8, 150, h);
    playSample('upgrade', { gain: 0.8, rate: 0.9 });
    return;
  }
  if (p.kind === 'freeze' || p.kind === 'nuke') { // bombs: held until used
    game.bombs.give(p.kind);
    for (const h of hands) player.haptic(0.8, 150, h);
    playSample('upgrade', { gain: 0.8, rate: p.kind === 'nuke' ? 0.6 : 1.1 });
    director.banner.show(p.kind === 'nuke' ? 'NUKE READY' : 'FREEZE READY', {
      sub: p.kind === 'nuke' ? 'both hands over your head, hold both triggers 1 s' : 'cross your arms, then sweep them out (safe!)',
      hold: 3, dist: 3.4, follow: true,
    });
    return;
  }
  if (p.kind === 'fuel') { // flying fuel
    player.fuel = Math.min(1, player.fuel + T.fuel.refill);
    for (const h of hands) player.haptic(0.7, 120, h);
    playSample('upgrade', { gain: 0.7, rate: 0.75 });
    return;
  }
  if (p.kind === 'clap') { // claps for this level (icons in the combo HUD)
    game.clap.give();
    for (const h of hands) player.haptic(0.8, 150, h);
    playSample('upgrade', { gain: 0.8, rate: 0.85 });
    return;
  }
  if (!p.kind.startsWith('gun')) return;
  // 'gun:<tier>': goes to the gun that shot it if it's an upgrade there, else to the other gun if it's
  // an upgrade there (no downgrades), else it's ignored for a few bonus points.
  let i = hands.indexOf(hand);
  const tier = LEVELS.indexOf(p.kind.split(':')[1]);
  if (tier <= guns[i].level) i = 1 - i;
  if (tier <= guns[i].level) {
    game.score += T.pickups.dupBonus;
    styleTags.showText(p.pos, `+${T.pickups.dupBonus} BONUS`, 0.2);
    playSample('style', { gain: 0.6, rate: 1.1 });
    return;
  }
  guns[i].setLevel(tier);
  guns[i].recoil = 1.5;
  player.haptic(1.0, 200, hands[i]);
  playSample('upgrade', { gain: 0.8 });
};
// Debug handle for the console and screenshot scripts.
window.refractal = { director, tally, spatial, T, bullets, gameOver, status, player, world: { update: (t) => director.env?.update(t, 0) }, scene, renderer, particles, guns, game, callout, musicPlaying, music, settings };

// Audio needs a user gesture; any click (start overlay or Enter VR) unlocks it.
window.addEventListener('pointerdown', initAudio);
renderer.xr.addEventListener('sessionstart', initAudio);
// Coming from 2AM Cartridge in VR. The button must not try on its own as well.
Object.defineProperty(VRButton, 'xrSessionIsGranted', { get: () => false, set() {} });
keepVr(renderer, async () => { await renderer.xr.setSession(await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'layers'] })); }, initAudio);

const aimO = new THREE.Vector3();
const aimD = new THREE.Vector3();
const pellets = [];

// One trigger pull: every pellet is its own ray; the pull is a miss only if none hit.
function pull(hand, gun, t) {
  player.getAim(aimO, aimD, hand);
  // Arriving in a level: only the start button can be shot (no score, no combo either way).
  if (director.ready) {
    const tb = director.pad.raycast(aimO, aimD);
    gun.bullet(aimO, aimD, tb, 0);
    gun.fireFx(aimD, 0);
    if (tb !== null) director.padHit();
    return;
  }
  game.stats.shots++;
  const chain = game.beginShot(hand);
  const combo = game.comboOf(hand);
  game.setStyle(hand, styleOf(player, hand, aimD)); // style / air bonus for every hit of this pull
  gun.spend();
  if (gun.weapon === 'grenade') { // one round; hit or miss is judged when it bursts
    gun.muzzle.getWorldPosition(aimO);
    game.grenades.fire(aimO, aimD, { hand, chain, style: game.shotStyle[hand.name] });
    gun.fireFx(aimD, combo.value);
    return;
  }
  if (gun.weapon === 'trap') { // a node flies out while the trigger is held; the net judges hits
    gun.muzzle.getWorldPosition(aimO);
    if (!game.traps.fire(aimO, aimD, hand, chain)) gun.ammo++; // still holding the last node: no shot
    gun.fireFx(aimD, combo.value);
    return;
  }
  if (LEVELS[gun.level] === 'beam') {
    gun.startBeam();
    gun.beamChain = chain;
    gun.beamSound = playFor('beam', T.guns.beamTime, { gain: 0.9 });
    return;
  }
  let hit = false;
  for (const d of gun.pattern(aimD, pellets)) {
    const dist = game.shootRay(aimO, d, hand, chain);
    if (dist !== null) hit = true;
    gun.bullet(aimO, d, dist, combo.value);
  }
  if (!hit) { combo.miss(); player.haptic(0.5, 30, hand); }
  gun.fireFx(aimD, combo.value);
}

window.refractal.pull = pull;

// Beam: sweeps for ~1 s; everything it passes through is a direct hit. No hit at all = a miss.
function beam(dt, t, hand, gun) {
  player.getAim(aimO, aimD, hand);
  gun.beamHits += game.beamSweep(aimO, aimD, T.guns.beamHitRadius, hand, gun.beamChain);
  if (!gun.updateBeam(dt, t, aimD, game.comboOf(hand).value)) {
    if (!gun.beamHits) game.comboOf(hand).miss();
  } else if (Math.random() < 0.5) player.haptic(0.6, 20, hand);
}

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
// One frame of everything but rendering (also driven by the test scripts via refractal.frame).
function frame(dt, t) {
  player.update(dt);
  director.update(dt, t);
  music.update();

  settings.update();
  const over = gameOver.update(dt);
  for (let i = 0; i < 2; i++) {
    const hand = hands[i], gun = guns[i];
    if (!settings.open && !over && (director.playing || director.ready) && gun.wantsFire(dt, hand.triggerPressed) && !game.bombs.blocksFire()) pull(hand, gun, t);
    if (gun.beamT > 0) beam(dt, t, hand, gun);
    if (hand.stickPressed && !settings.open && !over && gun.beamT <= 0 && gun.dropTier()) { // back to the previous gun
      playSample('upgrade', { gain: 0.6, rate: 0.7 });
      player.haptic(0.5, 60, hand);
    }
    gun.update(dt, t);
    if (T.sights.dot || T.sights.laser) {
      player.getAim(aimO, aimD, hand);
      gun.updateSights(aimO, aimD, game.peek(aimO, aimD));
    } else gun.updateSights(aimO, aimD, null);
  }
  bullets.update(dt);
  game.update(dt, t);
  hud.update(dt, game);
  comboHud.update(dt, [game.combos.left, game.combos.right], `${game.clap.charges}|${game.bossBar()?.hp ?? -1}|${game.bombs.freeze}|${game.bombs.nuke}|${game.bombs.frozen ? Math.ceil(game.bombs.freezeT * 10) : 0}`);
  game.pixelScale = renderer.xr.isPresenting ? 800 // Quest 2 eye buffer
    : renderer.domElement.height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  status.update(dt, game, t);
  spatial.update(dt, game);
  callout.update(dt);
  styleTags.update(dt);
  particles.update(dt, pointScale());
}
window.refractal.frame = frame;
window.refractal.refraction = refraction;
// HUD bits aren't part of the world: keep them out of the refracted copy.
refraction.hide.push(comboHud.mesh, status.panel, status.vignette, ...guns.map((g) => g.model));

renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 1 / 30);
  if (!controlsHelp.paused) frame(dt, timer.getElapsed()); // paused while the controls screen is up
  refraction.prepass(camera); // only while a shockwave is alive
  renderer.render(scene, camera);
});
