// All gameplay knobs in one place. Tune these while playtesting.
export const T = {
  // Audio
  musicVolume: 0.28,
  music: { xfade: 6 }, // seconds a track crossfades into the next (level changes fade across the warp)
  sfxVolume: 0.7,
  // Quiet looping 3D sounds: crystal hums (nearest few), critter pulse, level ambience (e.g. shoreline).
  spatial: { crystals: 0.5, critters: 1.0, crawlers: 1.0, ambience: 0.8, range: 30 },

  // Floating / flight. Launch: bend your knees, then push up quickly.
  // Flying fuel (0..1, full at the start of a game, carried between levels): drains `drain` per s in
  // the air plus flapCost per unit of flap lift (desktopFlap per Space flap). Empty: flapping does
  // nothing and you float down at emptyFall m/s. FUEL pickups (every ~`every` s while below 70%) add `refill`.
  fuel: { enabled: true, drain: 0.012, flapCost: 0.0045, desktopFlap: 0.025, emptyFall: 2.2, refill: 0.6, every: 30, first: 25 },
  float: {
    launchVel: 0.9, // head must rise faster than this (m/s) ...
    crouchDepth: 0.15, // ... after dipping at least this far below standing height (m)
    launchBase: 3.5, // launch speed at the threshold (m/s)
    launchGain: 3, // extra launch speed per m/s of push-off above the threshold
    launchMax: 8,
    gravityRise: 3.5, // m/s^2 on the way up (low gravity)
    gravityGlide: 2.0, // m/s^2 with arms fully out (any direction)
    gravityTucked: 9, // m/s^2 with the guns pulled in to the chest
    fallGlide: 0.7, // max fall speed with arms out (m/s)
    fallTucked: 12, // max fall speed tucked
    chestIn: 0.25, // hand-to-chest distance (m) that counts as fully tucked
    chestOut: 0.55, // ... and as fully extended
    maxHeight: 45,
    // Flapping (airborne): arm downstroke speed (m/s, relative to the head) above flapMin adds
    // lift = flapGain * (speed - flapMin) per hand per second, up to flapMaxVy climb speed.
    flapMin: 1.2, flapGain: 3.5, flapMaxVy: 6, flapDesktop: 2.5,
    airMoveBoost: 1.5, // thumbstick speed multiplier while airborne
  },

  // Where crystals live (metres): a ring all around the player's start (x, z = cx, cz), between rMin and
  // rMax away horizontally and minY..maxY up, so they come from the sides, behind and overhead too.
  field: { cx: 0, cz: 3, rMin: 4, rMax: 20, minY: 3.5, maxY: 15 },
  crystalRadius: [0.6, 1.1],
  crystalSpeed: [0.6, 1.5],
  // Levels: each lasts `duration` s. It starts with calmAlive crystals and ramps (smoothly) to peakAlive
  // over the first rampTime s, then stays busy for the rest of the level; the last `finale` s also clump
  // crystals together and spark chain reactions on their own. Between levels: a `warp` s tunnel.
  // After the last level it loops with everything `loopScale` times harder.
  level: {
    startAt: 1, // level select: a new game starts at this level (1 = the beach) and plays on in order
    duration: 180, finale: 30, warp: 9, calmAlive: 6, peakAlive: 42, calmInterval: 0.9, peakInterval: 0.15,
    rampTime: 40, sparkEvery: 1.2, sparkPower: 1.6, enemyCalm: 0.6, enemyPeak: 1.6, loopScale: 1.25,
    // Level clear: "Level N clear", then clearVoiceGap s later "Prepare for warp speed", then clearPause s
    // after that line the warp launches.
    clearVoiceGap: 2.1, clearPause: 1.1,
    statsAt: 3.8, // s after STAGE CLEARED before the stats and the WARP pad appear
    victoryTime: 5, // s of VICTORY ACHIEVED after the last level before the game over screen
  },
  maxCrystals: 48, // hard cap (Quest perf)
  entrySpeed: 6, // extra m/s while flying in from the horizon / down to the player
  visitorChance: 0.12, // share of crystals that come down close to the player (touching one hurts)
  visitorHold: 5, // seconds a visitor hovers near the player
  aimAssist: 0.025, // extra hit radius per metre of distance
  sights: { dot: false, laser: false }, // aim assists: red-dot sight, laser line from the barrel
  // A crystal touching your head or hands: small damage (not a hit, no combo), then it's knocked away.
  touch: { damage: 1, cooldown: 1.0, headRadius: 0.25, handRadius: 0.1, push: 5 },

  // Combo = consecutive direct hits, per gun (callouts at 5, 10, 15, 20, then every 10).
  // Chain reaction = how many crystals one shot sets off (callouts every 5, from chainMin up to 100).
  // Style shots (direct gun hits only): cross-body, behind the back / over the shoulder, or from the hip
  // add `gain` to the combo instead of 1; hits while airborne multiply the gain by airMult (stacks).
  // Detection: cross = how far past the middle (m) the gun's hand must cross; backDot = aim direction
  // vs facing below which a shot counts as backward; hipDrop = how far below the eyes (m) and
  // hipNear = how close to the body axis (m) the gun must be for a hip shot.
  style: { enabled: true, gain: 2, airMult: 1, cross: 0.1, backDot: -0.3, hipDrop: 0.5, hipNear: 0.35 },
  missKeep: 0.5, // a miss keeps this share of that gun's combo, rounded down (0.5: 20 -> 10, 7 -> 3; 0 = reset)
  chainCountsCombo: false, // chain-reaction kills add to the shooting gun's combo (OFF: they neither add nor reset)
  chainMin: 5, // smallest chain reaction that gets announced (at least 5)
  callouts: { combo: true, chain: true, level: true }, // flying text + voice for combo tiers / chain reactions
  chainSettle: 1.0, // a chain counts as finished after this long with no new breaks (s)
  explosionScale: 0.8, // global multiplier on every explosion's power (size, reach, chain strength)
  lightningScale: 1, // lightning bolt size/reach uses this instead of explosionScale (kept at the old strength)
  comboWindow: 0, // seconds to land the next hit before the combo drops; 0 = never times out
  tiers: [3, 5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  // Explosion power per combo tier: index 0 is below 3, index 1 is 3, ... index 13 is 100.
  // Every explosion size/strength below scales with this. Each tier should be a big, obvious jump.
  tierPower: [1, 1.7, 2.4, 3.3, 4.2, 5.2, 6.0, 6.8, 7.5, 8.2, 8.8, 9.4, 10, 11],
  supernovaCombo: 20, // every this many combo on one gun detonates everything in the sky
  chainKeep: 0.8, // a chained explosion has this fraction of the power of the one that set it off
  minChainPower: 0.6, // bolt and shard chains weaker than this fizzle (no further chaining)
  blastMinPower: 0.2, // Mandelbulb / paint blasts keep chaining down to this power (every crystal inside breaks)

  // Per-type explosion sizes at power 1. Each scales up with tierPower.
  bolt: { length: 7, width: 0.06, reach: 0.5 }, // lightning: metres
  // Mandelbrot: a real Mandelbulb point-cloud burst (baked offline). size = radius (m) at power 1;
  // the next, more detailed version every stepEvery combo; life (s); point = point size (m).
  bulb: { size: 4.2, stepEvery: 5, life: 2.2, point: 0.04 },
  // Paint: globs + droplets fly out in every direction; every crystal within reach (m, at power 1) breaks.
  splash: { count: 30, speed: 7, size: 0.2, reach: 3.6 },

  // Black hole crystal: rare; shooting it opens a gravity well that bunches crystals up (destroys nothing).
  // Radius / pull grow with explosion power (combo tier).
  blackhole: { weight: 0.15, life: 4, radius: 9, radiusPerPower: 3, pull: 14, pullPerPower: 3 },
  // Gun upgrades (pickups): single -> double -> triple -> scatter -> beam, per gun.
  // ammo: shots a power-up holds (one per trigger pull; a beam pull is one shot); at 0 it drops back to
  // the base gun. A glow on the gun fades as the ammo runs down.
  // Polygon trap (top gun tier): hold the trigger to send a node out at `speed` m/s (up to `range` m),
  // let go to stop it; up to `nodes` nodes make a net; from 3 it closes into a membrane. Anything
  // within `thick` m of it sets it off: a `blast` m shockwave at every node. It goes off after `life` s.
  trap: { nodes: 6, speed: 10, range: 30, thick: 0.25, blast: 4.5, life: 40 },
  guns: { ammo: 30, spreadDeg: 2.5, scatterDeg: 7, scatterPellets: 9, beamTime: 1.0, beamRadius: 0.5, beamHitRadius: 0.7 },
  // Grenade launcher: rounds fly at speed (m/s) with low gravity and burst on contact or after fuse s.
  // The shockwave's front reaches radius m (x(0.75 + 0.25 x tier power)) in time s; a round that lands
  // on the ground makes a low pulse groundScale times wider along the ground (and groundHeight m up).
  // refraction: bend the scene through the wave (an extra low-res render per eye while a wave is alive);
  // refractRes: that render's size vs the eye; refract: how hard it bends.
  grenade: { speed: 24, gravity: 5, fuse: 2.2, radius: 6, time: 0.9, groundScale: 1.6, groundHeight: 1.5, refraction: true, refractRes: 0.5, refract: 0.13 },
  // Floating pickups: the first pair of gun pickups after gunFirst s, then a pair (`pair` at a time) about
  // every gunEvery s; hearts about every heartEvery s while you're hurt. They hover for stay s.
  // Gun drops are named tiers (single < double < triple < scatter < grenade < beam): `weights` per tier,
  // times falloff for each step above the next tier your weaker gun needs. A pickup goes to the gun that
  // shot it if it's an upgrade there, else to the other gun if it's an upgrade there, else it's ignored
  // and gives `dupBonus` points.
  pickups: {
    gunFirst: 10, gunEvery: 16, pair: 2, heartEvery: 30, stay: 14, flyTime: 0.55,
    weights: { double: 1, triple: 0.9, scatter: 0.7, grenade: 0.22, beam: 0.32, trap: 0.3 }, falloff: 0.55, dupBonus: 50,
  },
  // Voxel critter enemies: hang in the air and lurch hopDist (m) toward you every hopEvery s.
  enemies: { first: 25, every: 20, max: 4, spawnDist: 28, hopEvery: 1.5, hopDist: 1.0, reachDist: 1.0 },
  // Hand clap power-up: a pickup gives `charges` claps for this level (first after `first` s, then about
  // every `every` s while you have none). A clap = the controllers coming together (within dist m) at
  // speed m/s or faster. Above your head (hands > overhead m above the eyes): an explosion sphere out to
  // radius m over blastTime s. In front: a beam `width` m wide for beamTime s, aimed by pointing both hands.
  // Newer crystal types. Prism: six straight rays `length` m (x sqrt(power)), `width` m thick, plus
  // `reach` m hit margin. Spore: `seeds` seeker seeds at `speed` m/s to the nearest crystals within
  // `reach` m. Gyro: three rings out to `radius` m over `time` s, `thick` m hit margin off the plane.
  prism: { length: 14, width: 0.12, reach: 0.35 },
  spore: { seeds: 6, reach: 9, speed: 16 },
  gyro: { radius: 7, time: 0.6, thick: 0.6 },
  // Sand burrowers (src/game/burrowers.js), sand levels only: tunnel at `speed` m/s leaving a track
  // (trackLife s), pop up for popTime s about every popEvery s (only then can you shoot them); a bite
  // within reachDist costs `damage`, then they back off for `retreat` s. First after `first` s, then
  // about every `every` s, up to `max`.
  burrow: { enabled: true, speed: 1.5, popEvery: 3.5, popTime: 1.3, reachDist: 0.7, damage: 3, retreat: 3, trackLife: 7, first: 8, every: 7, max: 6, spawnDist: 22 },
  // Bombs (src/game/bombs.js). Freeze: the umpire's "safe" (arms crossed at the chest, then swept out
  // past safeWide m to each side within safeWindow s) stops everything for freezeTime s. Nuke: both
  // hands nukeUp m above your head with both triggers held nukeHold s: a blast out to nukeRadius over
  // nukeTime s, plus nukeBoss hits on a boss. Pickups: first after *First s, then about every *Every s
  // while you hold none of that kind.
  bomb: { enabled: true, freezeTime: 6, safeWide: 0.42, safeWindow: 0.9, nukeHold: 1, nukeUp: 0.08, nukeRadius: 60, nukeTime: 2.4, nukeBoss: 4,
    freezeFirst: 45, freezeEvery: 55, nukeFirst: 80, nukeEvery: 100, maxFreeze: 2, maxNuke: 1 },
  clap: { charges: 2, first: 35, every: 50, dist: 0.16, speed: 1.2, overhead: 0.05, radius: 14, blastTime: 1.0, width: 2.0, beamTime: 4.5 },
  // Ground crawlers: creep along the ground toward you at speed m/s (stop-start), first after `first` s of
  // a level that has critters, then about every `every` s, up to max at once. One reaching you (while
  // you're on the ground) hurts like a critter. They spawn spawnDist m away (or at the level's deck edge).
  crawlers: { first: 20, every: 18, max: 3, speed: 1.1, spawnDist: 16, reachDist: 0.9 },
  // Enemy movement speed multiplier (critters' lurches, crawlers, the bosses): 1.2 = 20% faster.
  difficulty: 1, // 0 easy, 1 medium, 2 hard, 3 custom (src/ui/settings.js applies the presets)
  damageMult: 1, // damage you take (×)
  enemySpeed: 1.2,
  // Desert wind strength (1 = the original): blowing-sand speed and amount, and the wind volume.
  desert: { wind: 0.5 },
  // Shield power-up: `share` of each pickup pair slot is a shield instead of a gun (at most one per
  // pair). Shields sit on both forearms for the rest of the level; radius m around the forearm blocks.
  shield: { enabled: true, share: 0.35, radius: 0.12 },
  // Sky wedges (with the shield): perShield each pickup, at most max standing; a slice width degrees
  // wide of a dome radius m around you. raise: the hand must be above head height minus this (m).
  wedge: { auto: true, perShield: 3, max: 12, width: 15, radius: 9, raise: 0.25, hp: 20, ramShare: 0.5, windup: 0.9 },
  // START pad: shooting it launches you up at this speed (m/s; 7.8 is about 3x a normal jump, ~9 m up).
  start: { launch: 7.8 },
  // Black-and-white level: background asteroids; two crash together about every crashEvery s.
  mono: { asteroids: true, crashEvery: 9 },
  // Boss (end of the warp-speed level): hp = weak-spot hits to kill. It warps in startDist m ahead, hovers
  // toward you at speed m/s and stops stopDist m away; bends forward every ~bendEvery s for bendHold s
  // (bendAngle rad) to show its head top; fires `volley` green shots every ~fireEvery s (shotSpeed m/s,
  // shotDamage each); touching it costs touchDamage. weakRadius: size of the head-top target (m).
  // City rooftops: health lost per second while standing on the toxic street.
  city: { toxic: 4 },
  // City boss: the mech spider. hp = eye hits. It perches perchTime s, then pounces (chance pounce) or
  // leaps to another roof; a pounce crouches windup s with a ring on your spot, then a jumpTime s
  // leap (jumpHeight m arc); landing within landRadius m of you costs landDamage.
  spider: { enabled: true, hp: 24, perchTime: 3, pounce: 0.65, windup: 1.1, jumpTime: 1.3, jumpHeight: 7, landRadius: 3.2, landDamage: 20, touchDamage: 5, weakRadius: 0.5, crystals: 12, deathTime: 2.4 },
  boss: {
    enabled: true, hp: 20, startDist: 22, speed: 0.35, stopDist: 4.5, bendEvery: 7, bendHold: 2.5, bendAngle: 0.7, modeEvery: 9, crawlTime: 7,
    fireEvery: 1.8, volley: 2, shotSpeed: 6, shotDamage: 1, shotHitRadius: 0.35, touchDamage: 5, weakRadius: 0.4, crystals: 12, deathTime: 2.4,
  },
  // Final boss (end of the desert): the crystal sand serpent. hp = core hits to kill. It rumbles under
  // the sand for underTime s (positional), breaches breachDist m from you in breachTime s, rears up
  // height m over the dunes with its jaws open (jawOpen rad) for openTime s (the core, coreRadius m,
  // is the weak spot), then dives (diveTime s). Body: 22 segments spacing m apart (size m), which
  // shatter and chain along the body (chainDelay s per hop, blastReach m into nearby crystals) and
  // regrow after regrow s. Below rageAt of its health it spits spitCount crystals every spitEvery s
  // while open. Touching it costs touchDamage. crystals: how many stay in the sky during the fight.
  serpent: {
    enabled: true, hp: 25, underTime: 3.2, breachTime: 1.1, openTime: 3.4, diveTime: 1.4, breachDist: 14, height: 8, jawOpen: 0.75,
    coreRadius: 0.8, headScale: 1.7, spacing: 1.8, size: 1.9, headGap: 2.6, chainDelay: 0.09, blastReach: 3, regrow: 6, rageAt: 0.3, spitEvery: 0.45, spitCount: 2,
    touchDamage: 5, crystals: 14, deathTime: 2.6, refraction: true,
  },
  // Health: an enemy reaching you takes damage, resets both combos and strips both guns' power-ups;
  // hearts heal (capped at max).
  health: { max: 100, damage: 25, heal: 25 },
  // Bullets: colour walks the level palette's bullet gradient and the trail stretches as the gun's combo climbs.
  // tracer: how accentuated the bullet trails are (0 = plain thin line; thicker, hotter core + glow halo).
  bullet: { tracer: 1, speed: 220, trailBase: 0.9, trailPerCombo: 0.3, trailMax: 14, width: 0.009, widthPerCombo: 0.0003, colorSpan: 30 },
  shardHitRadius: 0.25,
  maxShards: 400,
};
