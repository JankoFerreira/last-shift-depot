# Last Shift

A fast, arcade first-person shooter for desktop browsers. It's after dark at a rain-soaked freight depot, and the security drones have gone rogue. Hold out for five waves with a 12-round pistol.

Built with React, TypeScript, Three.js and Vite. Every texture and sound is generated in code at startup, so nothing is downloaded at runtime and the game works offline.

## Quick start

You need Node.js 18 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and click **PLAY**. The first drone comes through the north gate in front of you about a second later.

### Playable build

```bash
npm run build          # multi-file build in dist/
npm run preview        # serves dist/ at http://localhost:4173
```

```bash
npm run build:single   # one self-contained file: dist-single/index.html
```

`dist-single/index.html` opens by double-click with no server. You can also host it anywhere as a single static file.

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse | Look |
| Space | Jump |
| Shift | Sprint (hold, moving forward) |
| Left click | Fire (one click = one shot) |
| R | Reload |
| Esc | Pause (click **Resume** to recapture the mouse) |

Mouse sensitivity is on the pause screen and is remembered between sessions.

## How it plays

- **Pistol (P-12):** 12-round magazine with unlimited spare mags. The slide locks back on the last round. Pressing R or clicking on an empty mag plays a 1.3 s reload, and the counter refills when it finishes. On a hit you get a hitmarker (it turns red on a kill), a tick sound, sparks and a white flash on the drone.
- **Rusher (red):** small, fast and fragile (2 hits). It weaves toward you and rams for 10 damage.
- **Heavy (amber):** keeps its distance, then **flashes amber** while winding up and charges in a straight line for 28 damage. Sidestep the charge. Afterwards it sputters and drifts for a couple of seconds, and hits do **double damage** in that window. Killing it then gives a counter bonus. If it slams into a wall, it's stunned for longer.
- **Gates:** drones only enter through the north, east and south gates. Each gate's red lamps flash and its alarm sounds about 1.4 s before a drone comes through. Off-screen heavies winding up get an amber arrow at the edge of your screen.
- **Waves:** five waves, each harder than the last, with a 6-second breather and +15 health between them.
- **Medkit:** gives +50 health, sits by the east containers and respawns 18 s after pickup. A green marker points to it when you're at 60 health or below.
- **Arena:** the loop runs around the centre container stack. There are barriers and crates to jump over or onto, steps up the loading dock, and a **shortcut where you leap from the dock onto the container row** along the north side.
- **Scoring:** rusher 100, heavy 300, counter kill +150, wave clear 250 × wave number, and a victory bonus of remaining health × 10. Your best score is saved in `localStorage`.

## Automated playtest

`tests/playtest.mjs` drives the real game in Chrome with real keyboard and mouse input. It checks 35 things, including:

- first fight within 5 s of Play
- collisions, jumping a barrier and onto a crate
- the dock-to-container leap
- sprint, and that holding the button doesn't auto-fire
- firing the last round, dry fire, auto-reload and R-reload
- heavy drone windup, dodge and recovery double damage
- the medkit
- pause and resume
- death, game over, best score and one-click restart
- all five waves through to victory and play again

```bash
npx playwright install chromium   # one-time browser download for the test runner
npm run build && npm run preview  # terminal 1
npm test                          # terminal 2 — screenshots land in test-shots/
```

Optional environment variables: `GAME_URL` (default `http://localhost:4173`), `CHROME_PATH` (use an installed Chrome instead), and `SHOTS_DIR`.

The test adds `?test=1` to the URL. This skips mouse capture, which headless browsers can't do, and exposes `window.__lastShift` for aiming.

## Project layout

```
src/
  App.tsx            React UI: menu, HUD, pause, victory / game over
  styles.css
  game/
    Game.ts          renderer, post-processing, game loop, waves, shooting, scoring, pointer lock
    World.ts         the depot: layout, colliders, gates, floodlights, rain, medkit
    Player.ts        movement, jumping, step-up / mantle, collisions, camera feel
    Pistol.ts        first-person model, firing, kick springs, reload animation
    Enemies.ts       rusher + heavy drone AI, steering, collisions
    Effects.ts       sparks, smoke, tracers, bullet holes, explosions
    Audio.ts         synthesised sound effects, positional audio, reverb
    textures.ts      procedural canvas textures
    physics.ts       AABB / ray / sphere helpers
tests/playtest.mjs   automated playtest
```
