# refractal

Surreal WebXR crystal shooter for the Quest 2 browser. See `CLAUDE.md` for the design brief.

```
npm install
npm run dev      # https not included: use the Vercel URL in the headset
npm run build
```

Desktop: click to lock the mouse, mouse look, WASD. Left click fires the right gun, right click the left gun.
Space launches into the air (Space again in the air flaps), hold Shift to tuck and drop.
H or Esc shows the controls and pauses the game.
Tab opens the settings menu (live tuning sliders/toggles). Enter or the Restart button restarts after game over.
VR: each trigger fires its gun (one shot per pull). Left stick moves,
right stick forward = teleport arc (release to jump), right stick left/right = snap turn.
Bend your knees and push up fast to launch; flap your arms to climb, arms out glides, guns to the chest drops.
Y or B opens the settings menu in front of you: point with the right controller and pull the trigger to flip
toggles and drag sliders. After game over, pull a trigger to restart.

Five ~3-minute levels (alien beach, warp speed, space battle, black and white, alien desert) linked by a warp tunnel that tallies the score.
Each level waits until you shoot the glowing START pad on the floor in front of you. The warp-speed level ends in a boss fight
(shoot the red top of its head). Clap power-up on desktop: C = clap in front (beam), V = clap overhead (blast).

Asset build scripts: `scripts/make_sfx.sh`, `scripts/make_loops.sh`, `scripts/make_music.sh`, `scripts/make_voice.sh`,
`scripts/make_textures.sh`, plus `tools/make_fractals.mjs` for the Mandelbulb point clouds (sources in `assets/`, credits in `CREDITS.md`).

Gameplay knobs live in `src/game/tuning.js`. `window.refractal` exposes the game objects in the console.
