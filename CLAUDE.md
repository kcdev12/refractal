# Refractal

A surreal, trippy WebXR shooter for the Meta Quest 2 browser. Mood: Tetris Effect, not a realistic shooter. You stand on an alien beach and shoot floating crystals that shatter into glowing shards. The shards set off chain reactions.

## Tech
- Three.js + WebXR, built with Vite. Deployed on Vercel (repo `refractal`, branch `main` auto-deploys).
- Must run well on Quest 2. Aim for a steady 72–90 fps. Dropped frames are a bug.
- Desktop fallback in the same page: mouse look, click to shoot, WASD. In VR, show an "Enter VR" button.
- Dev uses Windows and tests in the headset at the Vercel https URL. Use the Meta Immersive Web Emulator for desktop VR testing.
- Directory names: all lowercase, no camelCase.
- Assets: real files only (no synthesized sounds). Use CC0 / royalty-free / CC BY sources, keep the source files in `assets/`, build the game files with a script in `scripts/`, and credit everything in `CREDITS.md`.
- Gameplay knobs live in `src/game/tuning.js`.

## Level 1 (current scope)
- **World:** a small walkable cove on a sci-fi alien beach. Several setting suns, plus planets and moons that drift very slowly across the sky. The big ringed planet is photorealistic: real texture maps, soft lighting from the suns, ring shadows on the planet and the planet's shadow on the rings. The far ocean and sky are a cheap backdrop that can look endless. Keep the walkable area small and the up-close detail light.
- **Movement:** thumbstick smooth locomotion plus teleport, plus floating (below).
- **Guns:** a gun in each hand; each trigger fires its own gun. Semi-auto only: one shot per trigger pull. Shooting has to feel crisp: a glassy, punchy sound (sharp crack, then a quick shimmering ring, like a laser zipping through crystal), a haptic buzz, a muzzle flash, and a pop when a crystal breaks.
- **Punching:** hitting a crystal that drifts close with either controller shatters it and counts as a direct hit. Some crystals come down to hover within reach.
- **Crystals:** glowing crystalline entities that drift and move overhead. They should read as moving crystals, not animals. Possible ways they move: flagellum-like strands, or sputtering out small crystals that push them along.
- **Shatter + chain reaction (the core hook):**
  - A hit crystal fractures and throws out shard projectiles.
  - Direct hits from either gun, plus punches, build one shared combo. A crystal destroyed by a chain reaction does not add to the combo and does not reset it. A miss resets it.
  - Combo tiers at 3, 5, 10, 15 and 20, then every 10 up to 100. Each tier is a big, obvious jump in explosion size and power (multipliers in `tuning.js`). Chains lose power each hop.
  - Tier callout, Tempest 2000 style: big "5 COMBO" text flies toward the player with a trail and dissolves quickly so it never blocks the view, plus a dreamy high-pitched voice ("five combo"), generated with offline TTS.
  - A single hit rarely chains. Several quick hits start a cascade.
  - Every 20 combo detonates the whole sky; clearing the sky ends in a big psychedelic plume. This is the reward moment, so spend the visual budget here.
- **Waves:** long and steady. A wave sends hundreds of crystals while keeping the sky topped up (capped for Quest), so a combo of 20+ is realistic.
- **Performance:** cap the total shard count, fade old shards quickly, and use instanced meshes and particles.
- **Audio:** real samples only. Each crystal type has its own break sound. A soothing, dreamy ambient synth loop plays quietly under the effects, starting on the first click or Enter VR.
- **No music sync yet.** That comes later.

## Build priorities
1. Mechanics first: shooting, shatter, combo, chain. Visuals can stay rough.
2. Exceptions made early for motivation: a decent sky (suns and planets) and a shatter effect that already looks good.
3. Change one thing at a time. Make small, reviewable commits.

## Crystal types
The shape and color of a crystal tell the player what explosion it will make. Every explosion gets visibly bigger and stronger with the combo tier.
- **Lightning:** a sharp, spiky jagged star, electric blue-white. Moves in quick, jerky darts that throw off sparks. Explodes into 3–4 obvious jagged lightning bolts at random angles that jump fast and far to nearby crystals (longer, thicker bolts at higher tiers). Sound: the crackle of sparks at the end of a firework, no whistle.
- **Mandelbrot:** rounder and spiral-faceted like a nautilus shell, deep purple and teal. Drifts slowly while spinning. Explodes slowly, with 3–4 Mandelbrot-fractal leaves unfurling outward and pulling nearby crystals inward (larger at higher tiers).
- **Paint:** a soft teardrop with shifting rainbow swirls. Wobbles and bobs along, leaving a faint smear. Explodes into smeared multicolor paint splashes thrown out to the sides in the crystal's colors; short range, wide spread (wider at higher tiers).

## Floating / flight
- Bend your knees, then push up quickly (no real jump needed) to launch into the air. A faster push-off sends you higher. Detect it from head-height velocity.
- Low gravity while airborne.
- Glide rate depends on how far the controllers are from the chest. Model this as a sphere centered on the chest, so direction doesn't matter: arms out to the side, forward or overhead all keep you floating, and that includes aiming while you shoot. Pulling the guns in toward the chest makes you fall faster.

## Later ideas (not now)
- A propulsion mode for the left gun for moving through the air (both guns currently shoot).
- Grab glove: point at an object and flick your wrist back to pull it to your hand (like the Half-Life: Alyx gravity gloves), then throw it. Throwing a shard should be able to start a chain.
- More guns and shard effects. A gravity vortex crystal that pulls others in; if you don't shoot them first, something happens.
- A dome or grid that gets chunked and blocked off, for a puzzle-ish Tetris feel (level 2).
- Music sync: targets spawn on the beat, visuals pulse with the track, and shattered crystals play notes in key.
- More levels to pick from.
