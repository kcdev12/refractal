# Refractal

A surreal, trippy WebXR shooter for the Meta Quest 2 browser. Mood: Tetris Effect, not a realistic shooter. You stand on an alien beach and shoot floating crystals that shatter into glowing shards. The shards set off chain reactions.

## Tech
- Three.js + WebXR, built with Vite. Deployed on Vercel (repo `refractal`, branch `main` auto-deploys).
- Must run well on Quest 2. Aim for a steady 72–90 fps. Dropped frames are a bug.
- Desktop fallback in the same page: mouse look, click to shoot, WASD. In VR, show an "Enter VR" button.
- Dev uses Windows and tests in the headset at the Vercel https URL. Use the Meta Immersive Web Emulator for desktop VR testing.
- Directory names: all lowercase, no camelCase.
- Assets: real files only (no synthesized sounds). Use CC0 / royalty-free / CC BY sources, keep the source files in `assets/`, build the game files with a script in `scripts/`, and credit everything in `CREDITS.md`.
- Gameplay knobs live in `src/game/tuning.js`. Every tunable feature also gets a toggle or slider in the settings menu (`src/ui/settings.js`): Y/B in VR, Tab on desktop. Changes persist in localStorage.

## Game (current scope)
- **Levels:** four levels in order (`src/game/director.js`, `src/levels/`), each about 3 min (`level.duration`): it starts with a few crystals, ramps up fast (busy within the first ~40 s, `level.rampTime`), then stays at a high count for most of the level; the last `level.finale` s add clustered spawns and chain reactions everywhere. When the clock runs out the sky detonates, "LEVEL CLEAR" shows, then a warp tunnel (streaking light, hyperspace feel, palette colors only) plays while the score tallies (level score, best combo, best streak, accuracy, clear bonus). After level 4 it loops back to L1, each loop 1.25× harder (`level.loopScale`). Only one level's assets are loaded at a time: the old level is torn down during the warp and the next one is built hidden behind the tunnel.
  - Crystal types come in gradually: L1 lightning + paint; Mandelbrot joins in L2; black holes in L3; L4 has everything with more black holes.
  - Critters: none in L1, from halfway through L2, from 15% into L3, and 1.3× as often in L4.
  - **L1 Alien beach:** the cove below. Real sand texture with ripples, grain and a darker wet shoreline; animated waves roll in, break with foam and wash up the sand; looping ocean ambience at the shoreline.
  - **L2 Warp deck:** the open deck of an alien ship at warp, stars streaming past in every direction.
  - **L3 Space battle:** on a capital ship among a fleet of big flat-shaded red/white original warships, with background explosions and polygon debris.
  - **L4 Mono:** black and white with white outlines; only the explosions have color.
- **World (L1):** a small walkable cove on a sci-fi alien beach. Several setting suns, plus planets and moons that drift very slowly across the sky. The big ringed planet is photorealistic: real texture maps, soft lighting from the suns, ring shadows on the planet and the planet's shadow on the rings. The far ocean and sky are a cheap backdrop that can look endless. Keep the walkable area small and the up-close detail light.
- **Movement:** thumbstick smooth locomotion plus teleport, plus floating (below).
- **Guns:** a gun in each hand; each trigger fires its own gun. Semi-auto only: one shot per trigger pull. Shooting has to feel crisp: a glassy, punchy sound (sharp crack, then a quick shimmering ring, like a laser zipping through crystal), a haptic buzz, a muzzle flash, and a pop when a crystal breaks. Bullets evolve with that gun's streak: their color walks the level palette's bullet gradient (no rainbow) and their trail gets longer.
- **Gun power-ups:** occasionally a floating gun pickup drifts in; shoot it to collect it, and it flies onto the gun that shot it. Each gun upgrades in order: double shot → triple shot → scatter (3D shotgun spread) → beam. The beam is big and wide, lasts about 1 s per trigger pull, has its own hum, and every crystal it sweeps through is a streak hit. A trigger pull is a miss only if none of its pellets hit. Power-ups are temporary (about 20 s each, `guns.powerTime`): a glow on the gun fades as the timer runs out (flickers in the last 3 s), then the gun drops back to the base gun. A new pickup on that gun upgrades it one more step and restarts the timer. A critter hit strips both guns' power-ups immediately. Gun pickups come often (first at ~14 s, then about every 26 s).
- **Crystal touch (no punching):** some crystals come down to hover close to the player. A crystal touching your head or a controller deals small damage (1 per touch, tunable; per-crystal cooldown) and gets knocked away. It is NOT a hit: no streak, no score, no break. Punching was removed.
- **Crystals:** glowing crystalline entities that drift and move overhead. They should read as moving crystals, not animals. Possible ways they move: flagellum-like strands, or sputtering out small crystals that push them along.
- **Shatter + chain reaction (the core hook):**
  - A hit crystal fractures and throws out shard projectiles.
  - **Streak** = consecutive direct hits, kept per gun. A miss with one gun resets only that gun's streak. Each gun shows "STREAK" and its number on the gun itself; there is no streak counter in the HUD and no streak callouts. A gun's streak drives the explosion size, bullet color/trail and black hole size for that gun's shots. "Chain kills count toward streak" is a setting, default OFF (off: chain kills neither add to nor reset it).
  - Streak tiers at 3, 5, 10, 15 and 20, then every 10 up to 100. Each tier is a big, obvious jump in explosion size and power (multipliers in `tuning.js`). Chains lose power each hop. All explosions run at 0.8× size/reach (`explosionScale`), except lightning bolts, which keep their earlier size and reach (`lightningScale`).
  - **Combo** = the size of one chain reaction: how many crystals one trigger pull sets off (it settles once the chain goes quiet). Only a new best combo for the current level is announced (minimum 5, tunable in settings): Tempest 2000 style, big "COMBO 7" text flies toward the player with a trail and dissolves quickly, plus a dreamy high-pitched voice ("Combo seven") from offline TTS. Matching or beating a lower number is silent. The level best resets each level.
  - A single hit rarely chains. Several quick hits start a cascade.
  - Every 20 streak (per gun) detonates the whole sky in a rippling cascade. There is no end-of-level rainbow plume (removed); the sky never stays lit.
- **No rainbows:** no rainbow or hue-cycling effects anywhere. Every color in play comes from the current level's palette (`src/game/palette.js`: paint colors, shell colors, bullet gradient), shared with the shaders as uniforms.
- **Spawning:** steady, no waves. The director ramps the number of crystals kept alive and the spawn rate from calm to peak in the first ~40 s, then holds the peak (capped for Quest), so a streak of 20+ is realistic. Crystals live all around the player (`field`: a ring around the start point, sides, behind and overhead), not just in front, and fly in from the horizon in every direction. Visitors come down on any side.
- **Performance:** cap the total shard count, fade old shards quickly, and use instanced meshes and particles.
- **Audio:** real samples only. Each crystal type has its own break sound. Positional 3D audio (THREE.PositionalAudio on the shared AudioContext): every crystal type has its own quiet looping hum, played by a small pool of voices (8, cheap equal-power panning) that follow the nearest crystals; each critter has the most distinct sound, a low menacing heartbeat-like pulse (HRTF) that gets louder and quicker as it closes in. Levels can add fixed ambience emitters (the shoreline). Volumes in settings (`spatial.*`). Music (`src/core/music.js`): real CC0 tracks per level, quieter than the effects, starting on the first click or Enter VR. L1 rotates several dreamy ambient tracks with crossfades; L2 driving, spacey ambient; L3 cinematic, orchestral-leaning sci-fi; L4 stark and minimal. A level change crossfades across the warp. Tracks are streamed through `<audio>` elements (not decoded buffers, to save Quest memory), and only the current level's tracks are loaded. Crossfade length in settings (`music.xfade`).
- **Enemies (voxel critters):** an original chunky voxel pixel-alien (one big eye, curled horns, back spikes, three tentacles) glowing menacing red. Fairly common once a level turns them on (first ~25 s after, then about every 20 s, up to 4 at once). Mostly hangs in the air but lurches toward the player. Shooting it destroys it (voxel burst) and counts as a streak hit. Chain reactions don't hurt it.
- **Health:** 100, shown with a heart icon in a head-locked HUD (upper right; DOM box on desktop). A critter reaching you takes 25 and resets both streaks. Glowing hearts float in occasionally while you're hurt; shoot one for +25 (capped at 100). At 0: game over screen with the final score, best streak and best combo; pull a trigger (VR) or press Restart/Enter (desktop) to start over.
- **Score:** upper right of the HUD. Every kill scores the shooting gun's current streak (minimum 1): crystals, chain kills, black holes, critters and pickups (gun and heart).
- **No music sync yet.** That comes later.

## Build priorities
1. Mechanics first: shooting, shatter, streak, combo, chain. Visuals can stay rough.
2. Exceptions made early for motivation: a decent sky (suns and planets) and a shatter effect that already looks good.
3. Change one thing at a time. Make small, reviewable commits.

## Crystal types
The shape and color of a crystal tell the player what explosion it will make. Every explosion gets visibly bigger and stronger with the gun's streak tier, and every explosion is fully 3D (it bursts out in all directions, not in a flat plane).
- **Lightning:** a sharp, spiky jagged star, electric blue-white. Moves in quick, jerky darts that throw off sparks. Explodes into 3–4 obvious jagged lightning bolts at random angles that jump fast and far to nearby crystals (longer, thicker bolts at higher tiers). Sound: the crackle of sparks at the end of a firework, no whistle.
- **Mandelbrot:** rounder and spiral-faceted like a nautilus shell, in the palette's two shell colors (violet and teal on the beach). Drifts slowly while spinning. Explodes into a real 3D Mandelbulb that blooms outward from the center: point clouds precomputed offline by `tools/make_fractals.mjs` (power 8, five versions from simple to detailed, with baked ambient occlusion and normals) and played back as glowing beads in a shader, with no fractal math per frame. Every 5 streak on the shooting gun (`bulb.stepEvery`) switches to the next, bigger and more detailed version. Pulls nearby crystals inward (larger at higher tiers). Sound: a sharp crack followed by a rustle of shards skittering and settling, no ringing.
- **Paint:** a soft teardrop with shifting swirls of the palette's three paint colors. Wobbles and bobs along, leaving a faint smear. Explodes into smeared paint splashes thrown out in all directions in the crystal's colors; short range, wide spread (wider at higher tiers).
- **Black hole:** a realistic gravitationally lensed look (no Saturn-style ring): a black shadow with a thin photon ring; the accretion disk seen nearly edge-on as a band crossing in front, its far side bent up over the top of the shadow and wrapped thinly underneath; the side turning toward you Doppler-brightened. Drawn as a camera-facing billboard shader, and it lenses the sky behind it. Rarer than the others. Shooting it opens a gravity well that pulls nearby crystals in and bunches them up; it destroys nothing. The well shows a visible space-warp distortion (inward-falling ripples, a dark core, an Einstein ring, and real lensing of the sky behind it in the sky shader) that grows stronger the more crystals it is pulling in. Well radius and pull grow with the shooting gun's streak. Hitting it counts as a streak hit.

## Floating / flight
- Bend your knees, then push up quickly (no real jump needed) to launch into the air. A faster push-off sends you higher. Detect it from head-height velocity.
- Low gravity while airborne.
- Glide rate depends on how far the controllers are from the chest. Model this as a sphere centered on the chest, so direction doesn't matter: arms out to the side, forward or overhead all keep you floating, and that includes aiming while you shoot. Pulling the guns in toward the chest makes you fall faster.
- Flapping: while airborne, flap your arms (fast downstrokes, measured relative to the head) to get lift. A stronger flap gives more lift, so you can climb higher. Stop flapping and you glide down with the chest-sphere glide. Desktop: Space in the air flaps.

## Later ideas (not now)
- A propulsion mode for the left gun for moving through the air (both guns currently shoot).
- Grab glove: point at an object and flick your wrist back to pull it to your hand (like the Half-Life: Alyx gravity gloves), then throw it. Throwing a shard should be able to start a chain.
- More guns and shard effects. A gravity vortex crystal that pulls others in and does something if you don't shoot them first (the black hole well is the start of this).
- A dome or grid that gets chunked and blocked off, for a puzzle-ish Tetris feel.
- Music sync: targets spawn on the beat, visuals pulse with the track, and shattered crystals play notes in key.
- A level select.
