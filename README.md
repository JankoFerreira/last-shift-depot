# Last Shift

A fast, arcade first-person shooter for desktop browsers. The security drones and patrol robots at a rain-soaked freight terminal have gone rogue. Fight through three arenas with the gun of your choice.

Built with React, TypeScript, Three.js and Vite. Every texture and sound is generated in code at startup, so nothing is downloaded at runtime and the game works offline.

## Quick start

You need Node.js 18 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173, pick a difficulty and a primary weapon, then click **PLAY**.

### Playable build

```bash
npm run build          # multi-file build in dist/
npm run preview        # serves dist/ at http://localhost:4173
npm run build:single   # one self-contained file: dist-single/index.html (opens by double-click)
```

A `Dockerfile` and `nginx.conf` are included for hosting the build as a static site (used for the Coolify deploy).

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse | Look |
| Left click | Fire (semi-autos: one click = one shot; automatics fire while held) |
| Right click | Aim down sights (scope on the marksman rifle) |
| Space | Jump |
| Shift | Sprint |
| C | Crouch (hold). Sprint + C = slide |
| Ctrl | Also crouches, but only in fullscreen (see below) |
| R | Reload |
| G | Throw grenade |
| 1 / 2, Q, mouse wheel | Switch between primary and pistol |
| Esc | Pause (click **Resume** to recapture the mouse) |

**About Ctrl+W:** a normal web page cannot block browser shortcuts, so Ctrl+W always closes the tab. The game therefore uses **C** to crouch. In fullscreen mode (on by default, with a toggle on the menu), Chrome lets the page lock the keyboard. Ctrl then also crouches, and Ctrl+W no longer closes the tab. While the keyboard is locked, press and hold Esc to leave fullscreen.

## Weapons

| Gun | Type | Notes |
| --- | --- | --- |
| P-12 **Nightjar** | Pistol (always carried) | 12 rounds, semi-auto, accurate |
| VX-9 **Hornet** | SMG | 32 rounds, 900 rpm, reflex sight |
| M-88 **Breacher** | Pump shotgun | 6 shells, 10 pellets, devastating up close |
| AR-7 **Vanguard** | Assault rifle | 30 rounds, full-auto, holo sight |
| LR-50 **Longshot** | Bolt-action marksman | 6 rounds, scoped, one-shot robot headshots |

You pick your primary on the menu, and can swap it in the **Armory** between arenas. Spare ammo is unlimited. Aiming tightens your spread, zooms in and slows your movement. Moving, jumping and sustained fire widen your spread, and the crosshair shows by how much.

**Grenades:** you start with 3 (max 4). You get +1 per wave cleared, and the amber crate in each arena refills you to 4. They bounce, blink faster as the fuse runs out, and their blast damages everything in about 6.5 m, you included.

## Enemies

- **Rusher drone (red):** fast and fragile. It weaves in and rams you.
- **Heavy drone (amber):** keeps its distance, then flashes amber and charges in a straight line. Sidestep it, then shoot it while it sputters, when hits do double damage.
- **Patrol robot (white, cyan visor):** walks the arena using pathfinding, hunts for a firing position with line of sight, and paints you with a **red laser** before firing a 3-shot burst of bolts. You can dodge the bolts. Breaking line of sight (crouching behind cover counts) cancels the shot. Headshots do double damage.

Enemies come only through gates. A gate's lamps flash and its alarm sounds before each spawn.

## Arenas

1. **Freight Depot:** loading dock, an abandoned forklift, a container loop, and a dock-to-container leap.
2. **Rail Yard:** two tracks of boxcars with gaps to cross, flatcars to jump onto, a station platform, and a gantry crane.
3. **Dockside Terminal:** a container maze under a ship-to-shore crane, a raised catwalk, and the quay edge.

Each arena has 3 waves with a short breather between them. Clear an arena to reach the Armory (guns refilled, +25 health), then deploy to the next. Clear all three to win.

## Difficulty

| | Easy | Moderate | Hard | Expert |
| --- | --- | --- | --- | --- |
| Enemy count | ×0.7 | ×1 | ×1.25 | ×1.5 |
| Enemy health | ×0.75 | ×1 | ×1.3 | ×1.6 |
| Damage to you | ×0.5 | ×1 | ×1.4 | ×2 |
| Robot accuracy / reaction | low / slow | medium | high | very high / fast |
| Score multiplier | ×0.75 | ×1 | ×1.5 | ×2 |

Best scores are saved separately for each difficulty in `localStorage`.

## Automated playtest

`tests/playtest.mjs` drives the real game in Chrome with real keyboard and mouse input. It covers:

- the menu pickers and the first fight within 5 s
- movement: collisions, jumps, the dock-to-container leap, crouch, slide, and Ctrl being blocked without keyboard lock
- guns: full-auto, ADS zoom, switching, pistol single shots, last round, dry fire and reload, the scope, and shotgun pellets
- robots: laser telegraph, bolts, headshots, and crouching behind cover
- grenades and the refill crate
- the heavy drone's charge, the dodge, and the recovery double damage
- the medkit, pause, and death with one-click restart
- difficulty scaling
- progression through all three arenas via the Armory to victory

```bash
npx playwright install chromium   # one-time browser download for the test runner
npm run build && npm run preview  # terminal 1
npm test                          # terminal 2 — screenshots land in test-shots/
```

Optional environment variables: `GAME_URL`, `CHROME_PATH` and `SHOTS_DIR`. The test adds `?test=1` to the URL, which skips mouse capture and fullscreen (headless browsers can't do either) and exposes `window.__lastShift`.

## Project layout

```
src/
  App.tsx            React UI: menu (difficulty + loadout), HUD, pause, armory, victory / game over
  styles.css
  game/
    Game.ts          renderer, post-processing, loop, arenas, waves, shooting, grenades, scoring, fullscreen/keyboard lock
    arenas.ts        the three arena layouts, palettes and wave plans
    World.ts         arena builder: colliders, gates, floodlights, rain, pickups
    Player.ts        movement, jump, crouch, slide, collisions, camera feel
    Viewmodel.ts     first-person guns: switching, firing modes, ADS, recoil springs, reloads
    weapons.ts       weapon stats and procedural gun models
    Enemies.ts       rusher + heavy drone AI
    Robots.ts        patrol robots: nav grid + A*, cover-seeking, laser telegraph, bolts
    Grenades.ts      grenade physics and blasts
    difficulty.ts    Easy / Moderate / Hard / Expert tuning
    Effects.ts       sparks, smoke, tracers, bullet holes, explosions
    Audio.ts         synthesised sound effects, positional audio, reverb
    textures.ts      procedural canvas textures
    physics.ts       AABB / ray / sphere helpers
tests/playtest.mjs   automated playtest
```
