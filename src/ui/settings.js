import * as THREE from 'three';
import { forget, press, wayText } from './quit.js';
import { T } from '../game/tuning.js';
import { applyVolumes } from '../core/audio.js';

// Live tuning menu. Every entry reads/writes a value in tuning.js (T) by path.
// VR: Y or B opens it in front of you; point the right controller and pull the
// trigger to flip toggles / drag sliders. Desktop: Tab opens an HTML panel.
// Changes persist in localStorage. Add an entry here for every new tunable feature.
export const SETTINGS = [
  { section: 'Difficulty' },
  { key: 'difficulty', label: 'Difficulty (custom = your own sliders below)', type: 'slider', min: 0, max: 3, step: 1, labels: ['EASY', 'MEDIUM', 'HARD', 'CUSTOM'], apply: () => applyDifficulty() },
  { key: 'damageMult', label: 'Damage you take (×)', type: 'slider', min: 0.2, max: 3, step: 0.05 },
  { key: 'level.enemyCalm', label: 'Critters + crawlers: spawn rate at the start of a level', type: 'slider', min: 0, max: 3, step: 0.05 },
  { key: 'level.enemyPeak', label: 'Critters + crawlers: spawn rate at the peak', type: 'slider', min: 0, max: 4, step: 0.05 },
  { section: 'Combo + chain reactions' },
  { key: 'missKeep', label: 'Combo kept after a miss (0.5 = half)', type: 'slider', min: 0, max: 0.9, step: 0.05 },
  { key: 'chainCountsCombo', label: 'Chain kills count toward combo', type: 'toggle' },
  { key: 'callouts.combo', label: 'Combo callouts (5, 10, 15, 20, 30...)', type: 'toggle' },
  { key: 'callouts.chain', label: 'Chain reaction callouts', type: 'toggle' },
  { key: 'callouts.level', label: '"Level clear / prepare for warp" voice', type: 'toggle' },
  { key: 'chainMin', label: 'Announce chain reactions from', type: 'slider', min: 5, max: 50, step: 5 },
  { key: 'comboWindow', label: 'Combo timeout (s, 0 = never)', type: 'slider', min: 0, max: 5, step: 0.1 },
  { key: 'supernovaCombo', label: 'Sky detonates every N combo', type: 'slider', min: 10, max: 60, step: 5 },
  { section: 'Style points' },
  { key: 'style.enabled', label: 'Style + air bonus', type: 'toggle' },
  { key: 'style.gain', label: 'Style shot adds (combo)', type: 'slider', min: 1, max: 5, step: 1 },
  { key: 'style.airMult', label: 'Airborne hit multiplier', type: 'slider', min: 1, max: 4, step: 1 },
  { key: 'style.cross', label: 'Cross-body: hand past middle (m)', type: 'slider', min: 0, max: 0.4, step: 0.02 },
  { key: 'style.backDot', label: 'Behind-you aim (lower = stricter)', type: 'slider', min: -0.9, max: 0.2, step: 0.05 },
  { key: 'style.hipDrop', label: 'Hip shot: below eyes (m)', type: 'slider', min: 0.2, max: 0.9, step: 0.05 },
  { key: 'style.hipNear', label: 'Hip shot: close to body (m)', type: 'slider', min: 0.15, max: 0.6, step: 0.05 },
  { section: 'Explosions' },
  { key: 'explosionScale', label: 'Explosion power x', type: 'slider', min: 0.3, max: 3, step: 0.1 },
  { key: 'lightningScale', label: 'Lightning size x', type: 'slider', min: 0.3, max: 3, step: 0.1 },
  { key: 'chainKeep', label: 'Chain power kept per hop', type: 'slider', min: 0.3, max: 1, step: 0.05 },
  { key: 'bolt.length', label: 'Lightning bolt length (m)', type: 'slider', min: 2, max: 15, step: 0.5 },
  { key: 'bulb.size', label: 'Mandelbulb burst size (m)', type: 'slider', min: 1, max: 10, step: 0.2 },
  { key: 'bulb.stepEvery', label: 'Next fractal version every N combo', type: 'slider', min: 1, max: 20, step: 1 },
  { key: 'bulb.life', label: 'Mandelbulb burst time (s)', type: 'slider', min: 0.8, max: 5, step: 0.1 },
  { key: 'splash.count', label: 'Paint splash blobs', type: 'slider', min: 4, max: 48, step: 1 },
  { section: 'Black hole' },
  { key: 'blackhole.weight', label: 'Spawn weight (others = 1)', type: 'slider', min: 0, max: 1, step: 0.05 },
  { key: 'blackhole.radius', label: 'Well radius (m)', type: 'slider', min: 3, max: 25, step: 1 },
  { key: 'blackhole.radiusPerPower', label: 'Well radius growth per tier power', type: 'slider', min: 0, max: 8, step: 0.5 },
  { key: 'blackhole.pull', label: 'Well pull', type: 'slider', min: 2, max: 40, step: 1 },
  { key: 'blackhole.life', label: 'Well duration (s)', type: 'slider', min: 1, max: 10, step: 0.5 },
  { section: 'Guns + pickups' },
  { key: 'pickups.gunEvery', label: 'Gun pickup every (s)', type: 'slider', min: 5, max: 180, step: 1 },
  { key: 'guns.ammo', label: 'Power-up ammo (shots)', type: 'slider', min: 5, max: 100, step: 1 },
  { key: 'start.launch', label: 'START launch speed (0 = off)', type: 'slider', min: 0, max: 12, step: 0.2 },
  { key: 'shield.enabled', label: 'Shield power-up', type: 'toggle' },
  { key: 'shield.share', label: 'Shield share of pickup drops', type: 'slider', min: 0, max: 1, step: 0.05 },
  { key: 'shield.radius', label: 'Shield block size (m)', type: 'slider', min: 0.05, max: 0.3, step: 0.01 },
  { key: 'wedge.perShield', label: 'Sky wedges per shield', type: 'slider', min: 0, max: 8, step: 1 },
  { key: 'wedge.auto', label: 'Sky walls go up automatically (off: aim with grip)', type: 'toggle' },
  { key: 'wedge.max', label: 'Sky wedges standing at once', type: 'slider', min: 1, max: 24, step: 1 },
  { key: 'wedge.width', label: 'Sky wedge width (degrees)', type: 'slider', min: 5, max: 45, step: 1 },
  { key: 'wedge.hp', label: 'Sky wedge hits to break', type: 'slider', min: 2, max: 60, step: 1 },
  { key: 'wedge.ramShare', label: 'Enemies that ram wedges (share)', type: 'slider', min: 0, max: 1, step: 0.05 },
  { key: 'wedge.radius', label: 'Sky wedge distance (m)', type: 'slider', min: 4, max: 16, step: 0.5 },
  { key: 'pickups.pair', label: 'Gun pickups per drop', type: 'slider', min: 1, max: 3, step: 1 },
  { key: 'pickups.weights.grenade', label: 'Grenade launcher drop weight', type: 'slider', min: 0, max: 1, step: 0.02 },
  { key: 'pickups.weights.beam', label: 'Beam drop weight', type: 'slider', min: 0, max: 1, step: 0.02 },
  { key: 'pickups.weights.trap', label: 'Polygon trap drop weight', type: 'slider', min: 0, max: 1, step: 0.02 },
  { key: 'trap.nodes', label: 'Polygon trap: nodes per net', type: 'slider', min: 3, max: 8, step: 1 },
  { key: 'trap.speed', label: 'Polygon trap: node speed (m/s)', type: 'slider', min: 3, max: 25, step: 1 },
  { key: 'trap.blast', label: 'Polygon trap: blast radius per node (m)', type: 'slider', min: 1, max: 10, step: 0.5 },
  { key: 'trap.life', label: 'Polygon trap: net lasts (s)', type: 'slider', min: 10, max: 120, step: 5 },
  { key: 'pickups.falloff', label: 'Drops follow the progression (lower = stricter)', type: 'slider', min: 0.1, max: 1, step: 0.05 },
  { key: 'pickups.dupBonus', label: 'Points for a pickup neither gun can use', type: 'slider', min: 0, max: 500, step: 10 },
  { key: 'pickups.stay', label: 'Pickups hover for (s)', type: 'slider', min: 4, max: 40, step: 1 },
  { key: 'guns.spreadDeg', label: 'Double/triple spread (deg)', type: 'slider', min: 0.5, max: 8, step: 0.5 },
  { key: 'guns.scatterDeg', label: 'Scatter cone (deg)', type: 'slider', min: 2, max: 20, step: 1 },
  { key: 'guns.scatterPellets', label: 'Scatter pellets', type: 'slider', min: 3, max: 16, step: 1 },
  { key: 'guns.beamTime', label: 'Beam duration (s)', type: 'slider', min: 0.3, max: 3, step: 0.1 },
  { key: 'grenade.radius', label: 'Grenade shockwave radius (m)', type: 'slider', min: 2, max: 15, step: 0.5 },
  { key: 'grenade.groundScale', label: 'Grenade ground pulse width x', type: 'slider', min: 1, max: 3, step: 0.1 },
  { key: 'grenade.refraction', label: 'Shockwave refraction (extra render)', type: 'toggle' },
  { key: 'grenade.refractRes', label: 'Refraction resolution', type: 'slider', min: 0.25, max: 1, step: 0.05 },
  { key: 'grenade.refract', label: 'Refraction strength', type: 'slider', min: 0, max: 0.2, step: 0.01 },
  { key: 'guns.beamHitRadius', label: 'Beam hit width (m)', type: 'slider', min: 0.2, max: 2, step: 0.1 },
  { section: 'Enemies + health' },
  { key: 'fuel.enabled', label: 'Flying fuel (off: fly forever)', type: 'toggle' },
  { key: 'fuel.drain', label: 'Fuel used per second in the air', type: 'slider', min: 0, max: 0.06, step: 0.002 },
  { key: 'fuel.flapCost', label: 'Fuel used per flap', type: 'slider', min: 0, max: 0.02, step: 0.0005 },
  { key: 'fuel.refill', label: 'Fuel pickup refill (1 = full tank)', type: 'slider', min: 0.1, max: 1, step: 0.05 },
  { key: 'fuel.every', label: 'Fuel pickup every (s)', type: 'slider', min: 10, max: 120, step: 5 },
  { key: 'enemySpeed', label: 'Enemy speed (×)', type: 'slider', min: 0.5, max: 2, step: 0.05 },
  { key: 'enemies.every', label: 'Critter every (s, 0 = none)', type: 'slider', min: 0, max: 120, step: 5 },
  { key: 'enemies.max', label: 'Max critters at once', type: 'slider', min: 1, max: 4, step: 1 },
  { key: 'enemies.hopDist', label: 'Critter hop distance (m)', type: 'slider', min: 0.1, max: 3, step: 0.1 },
  { key: 'enemies.hopEvery', label: 'Critter hops every (s)', type: 'slider', min: 0.5, max: 6, step: 0.25 },
  { key: 'prism.length', label: 'Prism crystal: ray length (m)', type: 'slider', min: 4, max: 30, step: 1 },
  { key: 'spore.seeds', label: 'Spore crystal: seeds', type: 'slider', min: 2, max: 12, step: 1 },
  { key: 'spore.reach', label: 'Spore crystal: seed reach (m)', type: 'slider', min: 3, max: 20, step: 1 },
  { key: 'gyro.radius', label: 'Gyro crystal: ring size (m)', type: 'slider', min: 3, max: 18, step: 0.5 },
  { key: 'burrow.enabled', label: 'Sand burrowers (sand levels)', type: 'toggle' },
  { key: 'burrow.damage', label: 'Burrower bite damage', type: 'slider', min: 1, max: 15, step: 1 },
  { key: 'burrow.popEvery', label: 'Burrowers pop up every (s)', type: 'slider', min: 1, max: 10, step: 0.5 },
  { key: 'burrow.popTime', label: 'Burrowers stay up for (s)', type: 'slider', min: 0.5, max: 4, step: 0.1 },
  { key: 'burrow.max', label: 'Burrowers at once (max)', type: 'slider', min: 1, max: 8, step: 1 },
  { key: 'bomb.enabled', label: 'Freeze and nuke bombs', type: 'toggle' },
  { key: 'bomb.freezeTime', label: 'Freeze lasts (s)', type: 'slider', min: 2, max: 15, step: 0.5 },
  { key: 'bomb.safeWide', label: 'Freeze: arms out past (m)', type: 'slider', min: 0.25, max: 0.7, step: 0.01 },
  { key: 'bomb.nukeHold', label: 'Nuke: hold hands up for (s)', type: 'slider', min: 0.3, max: 3, step: 0.1 },
  { key: 'bomb.nukeRadius', label: 'Nuke blast radius (m)', type: 'slider', min: 15, max: 100, step: 5 },
  { key: 'bomb.nukeBoss', label: 'Nuke: hits on a boss', type: 'slider', min: 0, max: 10, step: 1 },
  { key: 'bomb.freezeEvery', label: 'Freeze pickup every (s)', type: 'slider', min: 20, max: 180, step: 5 },
  { key: 'bomb.nukeEvery', label: 'Nuke pickup every (s)', type: 'slider', min: 30, max: 300, step: 10 },
  { key: 'clap.every', label: 'Connect pickup every (s)', type: 'slider', min: 10, max: 180, step: 5 },
  { key: 'clap.charges', label: 'Connects per pickup', type: 'slider', min: 1, max: 5, step: 1 },
  { key: 'clap.speed', label: 'Connect: hands closing speed (m/s)', type: 'slider', min: 0.4, max: 3, step: 0.1 },
  { key: 'clap.dist', label: 'Connect: hands together within (m)', type: 'slider', min: 0.06, max: 0.3, step: 0.01 },
  { key: 'clap.radius', label: 'Overhead connect blast radius (m)', type: 'slider', min: 4, max: 30, step: 1 },
  { key: 'clap.width', label: 'Connect beam width (m)', type: 'slider', min: 0.5, max: 4, step: 0.1 },
  { key: 'clap.beamTime', label: 'Connect beam length of time (s)', type: 'slider', min: 1, max: 8, step: 0.25 },
  { key: 'crawlers.every', label: 'Crawler every (s, 0 = none)', type: 'slider', min: 0, max: 120, step: 2 },
  { key: 'crawlers.max', label: 'Max crawlers at once', type: 'slider', min: 1, max: 4, step: 1 },
  { key: 'crawlers.speed', label: 'Crawler speed (m/s)', type: 'slider', min: 0.3, max: 3, step: 0.1 },
  { key: 'spatial.crawlers', label: '3D crawler sound', type: 'slider', min: 0, max: 2, step: 0.05 },
  { key: 'city.toxic', label: 'City: toxic street damage per second', type: 'slider', min: 0, max: 20, step: 1 },
  { key: 'spider.enabled', label: 'Mech spider boss at the end of the city level', type: 'toggle' },
  { key: 'spider.hp', label: 'Spider: eye hits to defeat', type: 'slider', min: 3, max: 60, step: 1 },
  { key: 'spider.landDamage', label: 'Spider: damage when it lands on you', type: 'slider', min: 0, max: 50, step: 1 },
  { key: 'spider.perchTime', label: 'Spider: perches for (s)', type: 'slider', min: 0.5, max: 8, step: 0.5 },
  { key: 'spider.windup', label: 'Spider: pounce warning (s)', type: 'slider', min: 0.3, max: 3, step: 0.1 },
  { key: 'boss.enabled', label: 'Boss at the end of the warp level', type: 'toggle' },
  { key: 'boss.hp', label: 'Boss: head hits to defeat', type: 'slider', min: 3, max: 60, step: 1 },
  { key: 'boss.fireEvery', label: 'Boss fires every (s)', type: 'slider', min: 0.5, max: 6, step: 0.1 },
  { key: 'boss.bendEvery', label: 'Boss bends forward every (s)', type: 'slider', min: 3, max: 20, step: 0.5 },
  { key: 'boss.modeEvery', label: 'Boss stands upright for (s) between four-limb runs', type: 'slider', min: 3, max: 30, step: 1 },
  { key: 'boss.crawlTime', label: 'Boss on four limbs for (s)', type: 'slider', min: 0, max: 20, step: 1 },
  { key: 'boss.bendAngle', label: 'Boss bend angle (rad)', type: 'slider', min: 0.2, max: 1.4, step: 0.05 },
  { key: 'boss.speed', label: 'Boss advance speed (m/s)', type: 'slider', min: 0, max: 1.5, step: 0.05 },
  { key: 'serpent.enabled', label: 'Crystal serpent at the end of the desert', type: 'toggle' },
  { key: 'serpent.hp', label: 'Serpent: core hits to defeat', type: 'slider', min: 3, max: 80, step: 1 },
  { key: 'serpent.openTime', label: 'Serpent: jaws open (s)', type: 'slider', min: 1, max: 8, step: 0.1 },
  { key: 'serpent.underTime', label: 'Serpent: rumble before it surfaces (s)', type: 'slider', min: 1, max: 8, step: 0.1 },
  { key: 'serpent.rageAt', label: 'Serpent: spits crystals below (health share)', type: 'slider', min: 0, max: 1, step: 0.05 },
  { key: 'serpent.refraction', label: 'Serpent: refracting core', type: 'toggle' },
  { key: 'health.damage', label: 'Damage per critter hit', type: 'slider', min: 0, max: 100, step: 5 },
  { key: 'touch.damage', label: 'Damage per crystal touch', type: 'slider', min: 0, max: 10, step: 1 },
  { key: 'health.heal', label: 'Heart heals', type: 'slider', min: 5, max: 100, step: 5 },
  { key: 'pickups.heartEvery', label: 'Heart every (s, while hurt)', type: 'slider', min: 5, max: 120, step: 5 },
  { section: 'Bullets' },
  { key: 'bullet.tracer', label: 'Tracer glow (0 = plain thin line)', type: 'slider', min: 0, max: 2, step: 0.1 },
  { key: 'bullet.speed', label: 'Bullet speed (m/s)', type: 'slider', min: 40, max: 600, step: 10 },
  { key: 'bullet.trailPerCombo', label: 'Trail growth per combo (m)', type: 'slider', min: 0, max: 1, step: 0.05 },
  { key: 'bullet.trailMax', label: 'Max trail length (m)', type: 'slider', min: 1, max: 30, step: 1 },
  { key: 'bullet.colorSpan', label: 'Combo to reach the top bullet colour', type: 'slider', min: 5, max: 100, step: 5 },
  { section: 'Aim' },
  { key: 'sights.dot', label: 'Red dot sight', type: 'toggle' },
  { key: 'sights.laser', label: 'Laser aiming line', type: 'toggle' },
  { key: 'aimAssist', label: 'Aim assist', type: 'slider', min: 0, max: 0.08, step: 0.005 },
  { section: 'Levels' },
  { key: 'desert.wind', label: 'Desert wind (sand + sound)', type: 'slider', min: 0, max: 1.5, step: 0.05 },
  { key: 'mono.asteroids', label: 'Black-and-white level: asteroids', type: 'toggle' },
  { key: 'mono.crashEvery', label: 'Asteroid crash every (s)', type: 'slider', min: 3, max: 30, step: 1 },
  { key: 'level.startAt', label: 'Level select: start the game at level (next game; always played in order)', type: 'slider', min: 1, max: 7, step: 1 },
  { key: 'level.duration', label: 'Level length (s)', type: 'slider', min: 30, max: 400, step: 10 },
  { key: 'level.finale', label: 'Chaotic finale (s)', type: 'slider', min: 0, max: 90, step: 5 },
  { key: 'level.calmAlive', label: 'Crystals in the sky at the start', type: 'slider', min: 2, max: 30, step: 1 },
  { key: 'level.peakAlive', label: 'Crystals in the sky at the peak', type: 'slider', min: 8, max: 48, step: 1 },
  { key: 'level.rampTime', label: 'Ramp to peak (s)', type: 'slider', min: 5, max: 180, step: 5 },
  { key: 'field.rMax', label: 'Crystal field radius (m)', type: 'slider', min: 8, max: 30, step: 1 },
  { key: 'level.warp', label: 'Warp tunnel (s)', type: 'slider', min: 4, max: 20, step: 1 },
  { key: 'visitorChance', label: 'Visitors (come close)', type: 'slider', min: 0, max: 0.5, step: 0.02 },
  { section: 'Floating' },
  { key: 'float.launchVel', label: 'Launch: push speed (m/s)', type: 'slider', min: 0.4, max: 2, step: 0.05 },
  { key: 'float.crouchDepth', label: 'Launch: knee dip (m)', type: 'slider', min: 0.05, max: 0.4, step: 0.01 },
  { key: 'float.gravityRise', label: 'Gravity going up', type: 'slider', min: 1, max: 10, step: 0.25 },
  { key: 'float.fallGlide', label: 'Glide fall speed (m/s)', type: 'slider', min: 0.2, max: 3, step: 0.1 },
  { key: 'float.flapMin', label: 'Flap: stroke speed needed (m/s)', type: 'slider', min: 0.3, max: 3, step: 0.1 },
  { key: 'float.flapGain', label: 'Flap: lift strength', type: 'slider', min: 0, max: 10, step: 0.25 },
  { key: 'float.flapMaxVy', label: 'Flap: max climb speed (m/s)', type: 'slider', min: 1, max: 12, step: 0.5 },
  { key: 'float.maxHeight', label: 'Max flight height (m)', type: 'slider', min: 10, max: 80, step: 5 },
  { section: 'Audio' },
  { key: 'sfxVolume', label: 'Effects volume', type: 'slider', min: 0, max: 1, step: 0.05, apply: applyVolumes },
  { key: 'musicVolume', label: 'Music volume', type: 'slider', min: 0, max: 1, step: 0.02, apply: applyVolumes },
  { key: 'music.xfade', label: 'Music crossfade (s)', type: 'slider', min: 1, max: 15, step: 0.5 },
  { key: 'spatial.crystals', label: '3D crystal hums', type: 'slider', min: 0, max: 1.5, step: 0.05 },
  { key: 'spatial.critters', label: '3D critter pulse', type: 'slider', min: 0, max: 2, step: 0.05 },
  { key: 'spatial.ambience', label: '3D level ambience', type: 'slider', min: 0, max: 1.5, step: 0.05 },
  { action: 'reset', label: 'Reset all to defaults' },
];

const STORE = 'refractal.tuning.v2'; // v2: round 3 renamed/re-tuned keys, start clean

function getPath(path) {
  return path.split('.').reduce((o, k) => o[k], T);
}
function setPath(path, v) {
  const ks = path.split('.');
  const last = ks.pop();
  ks.reduce((o, k) => o[k], T)[last] = v;
}

const DEFAULTS = Object.fromEntries(SETTINGS.filter((s) => s.key).map((s) => [s.key, getPath(s.key)]));

// Apply saved overrides as early as possible (imported by main before the game is built).
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  for (const s of SETTINGS) if (s.key && s.key in saved) setPath(s.key, saved[s.key]);
} catch { /* ignore bad storage */ }

// ---------- difficulty presets ----------
// Easy / medium / hard set enemy speed, the damage you take, how often critters and crawlers come
// and the bosses' health from the defaults times a multiplier; custom uses your own sliders for
// them. Moving one of those sliders while on a preset switches to custom (starting from the preset).
export const DIFFS = ['EASY', 'MEDIUM', 'HARD', 'CUSTOM'];
const PRESET = [
  { speed: 0.8, damage: 0.6, spawn: 0.7, hp: 0.7 },
  { speed: 1, damage: 1, spawn: 1, hp: 1 },
  { speed: 1.25, damage: 1.5, spawn: 1.35, hp: 1.4 },
];
const PRESET_KEYS = {
  enemySpeed: 'speed', damageMult: 'damage', 'level.enemyCalm': 'spawn', 'level.enemyPeak': 'spawn',
  'boss.hp': 'hp', 'serpent.hp': 'hp', 'spider.hp': 'hp',
};
const custom = {}; // your own values for the preset-controlled sliders (used on custom)
for (const k in PRESET_KEYS) custom[k] = getPath(k);
const isCustom = () => Math.round(T.difficulty) === 3;
export function applyDifficulty() {
  for (const k in PRESET_KEYS) {
    if (isCustom()) { setPath(k, custom[k]); continue; }
    const m = PRESET[Math.round(T.difficulty)]?.[PRESET_KEYS[k]] ?? 1;
    const v = DEFAULTS[k] * m;
    setPath(k, k.endsWith('.hp') ? Math.max(1, Math.round(v)) : +v.toFixed(3));
  }
}
applyDifficulty();

export function saveSettings() { save(); }

function save() {
  const out = {};
  for (const s of SETTINGS) {
    if (!s.key) continue;
    const v = s.key in PRESET_KEYS ? custom[s.key] : getPath(s.key); // presets aren't saved over your own values
    if (v !== DEFAULTS[s.key]) out[s.key] = v;
  }
  localStorage.setItem(STORE, JSON.stringify(out));
}

function setValue(s, v) {
  if (s.type === 'slider') {
    v = Math.min(s.max, Math.max(s.min, Math.round(v / s.step) * s.step));
    v = +v.toFixed(4);
  }
  if (s.key in PRESET_KEYS) {
    if (!isCustom()) { // start custom from the preset's values
      for (const k in PRESET_KEYS) custom[k] = getPath(k);
      T.difficulty = 3;
    }
    custom[s.key] = v;
  }
  setPath(s.key, v);
  s.apply?.();
  save();
}

// Pick a difficulty (the start screen buttons).
export function setDifficulty(i) {
  T.difficulty = i;
  applyDifficulty();
  save();
}

function resetAll() {
  for (const k in PRESET_KEYS) custom[k] = DEFAULTS[k];
  for (const s of SETTINGS) if (s.key) { setPath(s.key, DEFAULTS[s.key]); s.apply?.(); }
  save();
}

const fmt = (s, v) => (s.type === 'toggle' ? (v ? 'ON' : 'OFF') : s.labels ? s.labels[Math.round(v)] : (+v.toFixed(3)).toString());

// ---------- VR panel ----------
const W = 1024, ROW = 52, PAD = 24;
const PANEL_W = 0.9; // metres
const PAGE_ROWS = 14; // VR shows the settings in pages so the panel stays ~0.8 m tall

// Split the list into pages, breaking at section headers where possible.
function paginate(list) {
  const pages = [[]];
  let i = 0;
  while (i < list.length) {
    let j = i + 1; // this section's extent
    if (list[i].section) while (j < list.length && !list[j].section && !list[j].action) j++;
    const chunk = list.slice(i, j);
    let page = pages[pages.length - 1];
    if (page.length && page.length + chunk.length > PAGE_ROWS) pages.push((page = []));
    for (const row of chunk) {
      if (page.length >= PAGE_ROWS) pages.push((page = []));
      page.push(row);
    }
    i = j;
  }
  return pages;
}

export class SettingsMenu {
  constructor(scene, player) {
    this.player = player;
    this.open = false;
    this.pages = paginate(SETTINGS);
    this.page = 0;
    this.H = PAD * 2 + ROW * (PAGE_ROWS + 3); // rows + page buttons + ways out + hint
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = this.H;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const h = PANEL_W * (this.H / W);
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_W, h),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.panel.renderOrder = 30;
    this.panel.visible = false;
    scene.add(this.panel);
    this.panelH = h;

    // Pointer: laser line + dot.
    const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    this.laser = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0x88ffff, depthTest: false }));
    this.laser.renderOrder = 31;
    this.laser.visible = false;
    this.laser.frustumCulled = false;
    scene.add(this.laser);
    this.hover = -1;
    this.drag = -1;
    this.dirty = true;
    this._prevBtn = false;
    this._ray = new THREE.Raycaster();
    this._o = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._buildDom();
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') { e.preventDefault(); this.toggle(); }
    });
  }

  get rows() { return this.pages[this.page]; }

  toggle() {
    this.open = !this.open;
    forget();
    if (this.player.inXR) {
      this.panel.visible = this.open;
      this.laser.visible = this.open;
      if (this.open) this._placePanel();
      this.dirty = true;
    } else {
      this.dom.style.display = this.open ? 'block' : 'none';
      if (this.open) { document.exitPointerLock?.(); this._syncDom(); }
    }
  }

  _placePanel() {
    const cam = this.player.camera;
    cam.getWorldPosition(this._o);
    cam.getWorldDirection(this._d);
    this._d.y = 0;
    this._d.normalize();
    this.panel.position.copy(this._o).addScaledVector(this._d, 1.1);
    this.panel.position.y -= 0.1;
    this.panel.lookAt(this._o.x, this.panel.position.y, this._o.z);
  }

  update() {
    // Y (left) or B (right) opens/closes in VR.
    if (this.player.inXR) {
      let btn = false;
      for (const h of Object.values(this.player.hands)) btn ||= !!h.entry?.source?.gamepad?.buttons[5]?.pressed;
      if (btn && !this._prevBtn) this.toggle();
      this._prevBtn = btn;
    } else if (this.panel.visible) {
      this.panel.visible = this.laser.visible = false;
    }
    if (!this.open || !this.player.inXR) return;

    const hand = this.player.hands.right.entry ? this.player.hands.right : this.player.hands.left;
    this.player.getAim(this._o, this._d, hand);
    this._ray.set(this._o, this._d);
    const hit = this._ray.intersectObject(this.panel, false)[0];
    this.laser.position.copy(this._o);
    this.laser.lookAt(this._o.clone().add(this._d));
    this.laser.scale.set(1, 1, hit ? hit.distance : 3);
    let row = -1, u = 0;
    if (hit) {
      const px = hit.uv.x * W, py = (1 - hit.uv.y) * this.H;
      row = Math.floor((py - PAD) / ROW);
      u = px;
    }
    const side = row === PAGE_ROWS + 1 && u >= W / 2 ? 1 : 0; // which of the two ways out
    if (side !== this.side) { this.side = side; this.dirty = true; }
    if (row !== this.hover) { this.hover = row; this.dirty = true; }
    const s = row < PAGE_ROWS ? this.rows[row] : null;
    if (hand.triggerPressed && row === PAGE_ROWS) { // page buttons
      const n = this.pages.length;
      this.page = (this.page + (u < W / 2 ? n - 1 : 1)) % n;
      this.drag = -1;
      this.dirty = true;
    }
    if (hand.triggerPressed && row === PAGE_ROWS + 1) {
      press(WAYS[side], this.player.renderer, () => { this.dirty = true; });
      this.dirty = true;
    }
    if (hand.triggerPressed && s) {
      if (s.type === 'toggle') setValue(s, !getPath(s.key));
      else if (s.type === 'slider') this.drag = row;
      else if (s.action === 'reset') resetAll();
      this.dirty = true;
    }
    if (!hand.triggerDown) this.drag = -1;
    if (this.drag >= 0 && hit) {
      const d = this.rows[this.drag];
      const f = THREE.MathUtils.clamp((u - SLIDER_X) / SLIDER_W, 0, 1);
      setValue(d, d.min + f * (d.max - d.min));
      this.dirty = true;
    }
    if (this.dirty) this._draw();
  }

  _draw() {
    this.dirty = false;
    const g = this.ctx;
    g.clearRect(0, 0, W, this.H);
    g.fillStyle = 'rgba(12,4,30,0.92)';
    g.fillRect(0, 0, W, this.H);
    g.strokeStyle = '#ff4ff0';
    g.lineWidth = 4;
    g.strokeRect(2, 2, W - 4, this.H - 4);
    g.textBaseline = 'middle';
    this.rows.forEach((s, i) => {
      const y = PAD + i * ROW;
      if (i === this.hover && !s.section) { g.fillStyle = 'rgba(120,255,255,0.12)'; g.fillRect(8, y, W - 16, ROW); }
      if (s.section) {
        g.fillStyle = '#ffe36b'; g.font = 'bold 30px system-ui, sans-serif';
        g.fillText(s.section, PAD, y + ROW / 2 + 4);
        return;
      }
      g.fillStyle = '#e8e8ff'; g.font = '26px system-ui, sans-serif';
      g.fillText(s.label, PAD + 12, y + ROW / 2);
      if (s.action) return;
      const v = getPath(s.key);
      if (s.type === 'toggle') {
        g.fillStyle = v ? '#3dff9a' : '#663355';
        g.fillRect(SLIDER_X, y + 10, 90, ROW - 20);
        g.fillStyle = '#000'; g.font = 'bold 24px system-ui';
        g.fillText(v ? 'ON' : 'OFF', SLIDER_X + 18, y + ROW / 2);
      } else {
        const f = (v - s.min) / (s.max - s.min);
        g.fillStyle = '#332255'; g.fillRect(SLIDER_X, y + ROW / 2 - 6, SLIDER_W, 12);
        g.fillStyle = '#9ff'; g.fillRect(SLIDER_X, y + ROW / 2 - 6, SLIDER_W * f, 12);
        g.beginPath(); g.arc(SLIDER_X + SLIDER_W * f, y + ROW / 2, 14, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.font = '24px system-ui';
        g.fillText(fmt(s, v), SLIDER_X + SLIDER_W + 22, y + ROW / 2);
      }
    });
    // Page buttons.
    const ny = PAD + PAGE_ROWS * ROW;
    g.fillStyle = this.hover === PAGE_ROWS ? '#5a2a8a' : '#2a1450';
    g.fillRect(PAD, ny + 6, W - PAD * 2, ROW - 12);
    g.fillStyle = '#ffe36b'; g.font = 'bold 26px system-ui';
    g.textAlign = 'center';
    g.fillText(`◀ prev      page ${this.page + 1} / ${this.pages.length}      next ▶`, W / 2, ny + ROW / 2);
    // Ways out of the game, on every page.
    WAYS.forEach((way, i) => {
      const w = (W - PAD * 3) / 2, x = PAD + i * (w + PAD), y = ny + ROW;
      g.fillStyle = this.hover === PAGE_ROWS + 1 && this.side === i ? '#8a2a5a' : '#4a1438';
      g.fillRect(x, y + 6, w, ROW - 12);
      g.fillStyle = '#fff'; g.fillText(wayText(way), x + w / 2, y + ROW / 2);
    });
    g.textAlign = 'left';
    g.fillStyle = '#aaa'; g.font = '22px system-ui';
    g.fillText('Point + trigger to change.  Y / B to close.', PAD, this.H - PAD - ROW / 2);
    this.tex.needsUpdate = true;
  }

  // ---------- desktop HTML panel ----------
  _buildDom() {
    const d = (this.dom = document.createElement('div'));
    d.style.cssText = 'position:fixed;top:40px;right:20px;width:420px;max-height:85vh;overflow:auto;display:none;' +
      'background:rgba(12,4,30,0.94);border:2px solid #ff4ff0;color:#eef;font:14px system-ui;padding:12px 16px;z-index:10';
    this.inputs = [];
    for (const s of SETTINGS) {
      const row = document.createElement('div');
      row.style.cssText = 'margin:6px 0;display:flex;align-items:center;gap:8px';
      if (s.section) {
        row.innerHTML = `<b style="color:#ffe36b;margin-top:8px">${s.section}</b>`;
      } else if (s.action === 'reset') {
        const b = document.createElement('button');
        b.textContent = s.label;
        b.onclick = () => { resetAll(); this._syncDom(); };
        row.appendChild(b);
      } else {
        const label = document.createElement('span');
        label.textContent = s.label;
        label.style.flex = '1';
        const input = document.createElement('input');
        const val = document.createElement('span');
        val.style.width = '48px';
        if (s.type === 'toggle') {
          input.type = 'checkbox';
          input.onchange = () => { setValue(s, input.checked); this._syncDom(); };
        } else {
          Object.assign(input, { type: 'range', min: s.min, max: s.max, step: s.step });
          input.style.width = '130px';
          input.oninput = () => { setValue(s, +input.value); this._syncDom(); };
        }
        row.append(label, input, val);
        this.inputs.push({ s, input, val });
      }
      d.appendChild(row);
    }
    const hint = document.createElement('div');
    hint.style.cssText = 'color:#aaa;margin-top:10px';
    hint.textContent = 'Tab to close, then click the game to resume.';
    d.appendChild(hint);
    document.body.appendChild(d);
  }

  _syncDom() {
    for (const { s, input, val } of this.inputs) {
      const v = getPath(s.key);
      if (s.type === 'toggle') input.checked = v;
      else input.value = v;
      val.textContent = fmt(s, v);
    }
    this.dirty = true;
  }
}

const WAYS = ['box', 'page'];
const SLIDER_X = 600;
const SLIDER_W = 300;
