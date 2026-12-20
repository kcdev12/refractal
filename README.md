# refractal

Surreal WebXR crystal shooter for the Quest 2 browser. See `CLAUDE.md` for the design brief.

```
npm install
npm run dev      # https not included: use the Vercel URL in the headset
npm run build
```

Desktop: click to lock the mouse, mouse look, click to shoot (hold to auto-fire), WASD.
VR: right trigger shoots, left stick moves, right stick forward = teleport arc (release to jump), right stick left/right = snap turn.

Gameplay knobs live in `src/game/tuning.js`. `window.refractal` exposes the game objects in the console.
