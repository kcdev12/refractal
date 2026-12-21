# refractal

Surreal WebXR crystal shooter for the Quest 2 browser. See `CLAUDE.md` for the design brief.

```
npm install
npm run dev      # https not included: use the Vercel URL in the headset
npm run build
```

Desktop: click to lock the mouse, mouse look, WASD. Left click fires the right gun, right click the left gun.
F punches, Space launches into the air, hold Shift to tuck and drop.
VR: each trigger fires its gun (one shot per pull); punch crystals with either controller. Left stick moves,
right stick forward = teleport arc (release to jump), right stick left/right = snap turn.
Bend your knees and push up fast to launch; arms out glides, guns to the chest drops.

Asset build scripts: `scripts/make_sfx.sh`, `scripts/make_music.sh`, `scripts/make_voice.sh` (sources in `assets/`, credits in `CREDITS.md`).

Gameplay knobs live in `src/game/tuning.js`. `window.refractal` exposes the game objects in the console.
