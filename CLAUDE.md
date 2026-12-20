# Refractal

A surreal, trippy WebXR shooter for the Meta Quest 2 browser. Mood: Tetris Effect, not a realistic shooter. You stand on an alien beach and shoot floating crystals that shatter into glowing shards. The shards set off chain reactions.

## Tech
- Three.js + WebXR, built with Vite. Deployed on Vercel (repo `refractal`, branch `main` auto-deploys).
- Must run well on Quest 2. Aim for a steady 72–90 fps. Dropped frames are a bug.
- Desktop fallback in the same page: mouse look, click to shoot, WASD. In VR, show an "Enter VR" button.
- Dev uses Windows and tests in the headset at the Vercel https URL. Use the Meta Immersive Web Emulator for desktop VR testing.
- Directory names: all lowercase, no camelCase.

## Level 1 (current scope)
- **World:** a small walkable cove on a sci-fi alien beach. Several setting suns, plus planets and moons that slowly move across the sky. The far ocean and sky are a cheap backdrop that can look endless. Keep the walkable area small and the up-close detail light.
- **Movement:** thumbstick smooth locomotion plus teleport.
- **Gun:** one gun on the right controller. Shooting has to feel crisp: a sharp sound, a haptic buzz, a muzzle flash, and a pop when a crystal breaks.
- **Crystals:** glowing crystalline entities that drift and move overhead. They should read as moving crystals, not animals. Possible ways they move: flagellum-like strands, or sputtering out small crystals that push them along.
- **Shatter + chain reaction (the core hook):**
  - A hit crystal fractures and throws out shard projectiles.
  - Hits in a row build a combo. A higher combo means bigger blasts and more and faster shards, so chains get more likely.
  - A single hit rarely chains. Several quick hits start a cascade.
  - Enough combo, or shooting fast enough, can clear the whole sky, which ends in a big psychedelic plume. This is the reward moment, so spend the visual budget here.
- **Performance:** cap the total shard count, fade old shards quickly, and use instanced meshes and particles.
- **No music sync yet.** That comes later.

## Build priorities
1. Mechanics first: shooting, shatter, combo, chain. Visuals can stay rough.
2. Exceptions made early for motivation: a decent sky (suns and planets) and a shatter effect that already looks good.
3. Change one thing at a time. Make small, reviewable commits.

## Crystal types (after the first one feels good)
- **Lightning:** sharp, zigzag bolts that jump fast and far to nearby crystals.
- **Rainbow paint splash:** smaller, short-range, wide spread.
- **Mandelbrot fractal:** a shader burst that sits between the other two in feel and pulls things inward.

## Floating / flight (planned)
- Bend your knees, then push up quickly (no real jump needed) to launch into the air. A faster push-off sends you higher. Detect it from head-height velocity.
- Low gravity while airborne.
- Glide rate depends on how far the controllers are from the chest. Model this as a sphere centered on the chest, so direction doesn't matter: arms out to the side, forward or overhead all keep you floating, and that includes aiming while you shoot. Pulling the guns in toward the chest makes you fall faster.

## Later ideas (not now)
- Two guns: the right hand shoots projectiles and the left hand is a propulsion gun for moving through the air.
- Grab glove: point at an object and flick your wrist back to pull it to your hand (like the Half-Life: Alyx gravity gloves), then throw it. Throwing a shard should be able to start a chain.
- More guns and shard effects. A gravity vortex crystal that pulls others in; if you don't shoot them first, something happens.
- A dome or grid that gets chunked and blocked off, for a puzzle-ish Tetris feel (level 2).
- Music sync: targets spawn on the beat, visuals pulse with the track, and shattered crystals play notes in key.
- More levels to pick from.
