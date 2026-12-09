# Last Shift

A first-person shooter for desktop browsers, solo or co-op for up to 4. The security drones and patrol robots at a freight terminal went rogue at the end of the night shift. Your goal: restore power, recover the data, hold the line, and get the last shift out alive across four arenas, each ending in an extraction.

Built with React, TypeScript, Three.js and Vite. Every texture and sound is generated in code at startup, so nothing is downloaded at runtime and the game works offline.

## Quick start

You need Node.js 18 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173, pick a difficulty and a primary weapon, then click **PLAY**.

For co-op in development, also run the game server in a second terminal: `npm run dev:server` (port 3001; Vite proxies `/ws` to it).

### Playable build

```bash
npm run build          # multi-file build in dist/
npm run preview        # Node server: serves dist/ plus the co-op WebSocket at http://localhost:4173
npm run build:single   # one self-contained file: dist-single/index.html (solo only; opens by double-click)
```

`npm start` runs the production server (`server/index.mjs`, port from `PORT`, default 80). The `Dockerfile` builds the game and runs that server, which is what the Coolify deploy uses.

## Co-op

Co-op needs a profile. Click **SIGN IN / CREATE PROFILE** (top right of the menu, or on the CO-OP tab) and sign up with your name, email and a password. This uses the Ferion Login Kit. Every new profile starts with **100 coins**. Coins, skins and guns live on the server, so they follow you to any device.

### Profiles, the store and upgrades

The **STORE** button (next to your coin balance) sells:

| Tab | Items |
| --- | --- |
| Skins | 15 camo patterns from 60 to 400: Desert Ops, Urban Grey, Woodland, Jungle Tiger, Digital Forest, Desert Digital, Multicam, Arctic, Snow Digital, Night Ops, Tiger Stripe, Volcanic, Reef Digital, Neon Runner (hex) and Gold Plated. Other players see your camo. |
| Gun skins | Carbon, Desert Tan, Woodland, Digital, Arctic, Tiger, Multicam, Dragon Red, Solid Gold (50–300). Other players see the gun you're holding in your skin. |
| Starting pistols | **Viper** 120 (full-auto machine pistol, 20 rounds), **Needle** 150 (55 damage, pin-point, extra headshot damage), **Ironclad .50** 180 (95 damage, one-shots most heads). All clearly beat the free Nightjar (28 damage). Replaces the Nightjar in your loadout and on every battle respawn. |
| Premium guns | Tempest AA-24 auto shotgun 750, Warden DMR-9 (full-auto battle rifle with a 4× scope) 1000, Hydra M-60X 100-round LMG 1100, Phantom SR-12 semi-auto sniper 1400, Reaper .338 heavy sniper 2000, Arc RX-1 railgun 3500. Yours for good: pick them as your primary in the menu; buying one makes it your favourite for the U swap (5 coins for a premium gun). |
| Gun upgrades | Per gun, kept for good (see below). |
| Favourite gun | Free. The gun you get from a quick swap. |

**More things to spend coins on:**

| Store tab | What |
| --- | --- |
| GARAGE & MAPS | **Raptor Quad Bike** 600 and **Marlin Speedboat** 450. In battles press **V** to call your vehicle beside you (every 45 s; the boat if you're near water), **V** or **E** to get in and out, **W/S** throttle, **A/D** steer, **Space** brake. Ramming people or animals at speed hurts them. Others see your vehicle. **Night maps** 400 and **Storm maps** 400: the host picks ☀ / ☾ / ⛈ in the lobby (night: dark, moonlight and a torch on your gun; storm: rain, fog, lightning and thunder). |
| LOOKS | Everyone in your match sees these: tracer colours (red, toxic, void, gold, rainbow), a kill-feed icon (☠ 🔥 ⚡ 👑 🐉), a kill effect on whoever you kill (confetti, lightning, inferno), a death sound (sad trombone, scream, robot shutdown, self destruct) and a dance (**B** in battles, and automatically when you win). |
| MYSTERY CRATES | 100 coins: coins (2% chance of a 1,000 jackpot), skins, gun skins, attachments, cosmetics, a small chance of a premium gun, and crate-only exclusives (Aurora, Inferno and Glitch shifting-colour skins, the 👻 icon, the Black Hole kill effect). Never something you already own. |
| MASTERY | Kills with a gun level it up and unlock its camos: Bronze 10, Silver 25, Gold 50, Diamond 100, Dark Matter 200 (animated). No skipping: camos are earned with kills only (old paid skips were undone and refunded). Mastery camos beat your gun skin on that gun, and others see them. |

**Call-ins** (battles, press **C** during the fight, then a number): 1 **UAV scan** 40 (everyone on your map for 20 s), 2 **Airdrop** 100 (a crate parachutes where you aim, red smoke marks it, it holds a premium gun with attachments plus supplies, and anyone can grab it), 3 **Mortar strike** 120 (six shells where you aim after 3 s), 4 **Attack drone** 200 (follows you for 45 s and shoots at anyone nearby), 5 **Bounty** (50 coins on a player, Shift for 100; whoever kills them collects it, and if they win they keep it).

**Gun upgrades** (STORE → GUN UPGRADES, pick a gun). Bought upgrades are always on that kind of gun, in missions and battles, and you can swap tiers or take them off for free:

| Upgrade | Tiers |
| --- | --- |
| Scope | Red Dot 40 (1.4×), Holo 2× 70, ACOG 4× 120, Sniper 8× 180. ACOG and up use the full scope view. |
| Grip | Vertical 40 (−25% recoil), Angled 80 (−45% recoil, tighter spread) |
| Silencer | Suppressor 50 (quiet, −8% damage), Pro Suppressor 100 (quiet, full damage) |
| Magazine | Extended 50 (+50% rounds), Drum 100 (double) |

Not every gun takes every tier: the rifle takes all four scopes, the SMG up to Holo, the shotgun a red dot, the Longshot only the 8× (it already has a 4×), and pistols take red dots, silencers and mags.

In a co-op match (mission or battle) press **U** for the upgrade menu, then a number key:

| Key | Upgrade | Coins |
| --- | --- | --- |
| 1 | Swap the gun you're holding for your favourite | 1 |
| 2 | The next scope up for this gun | 2 |
| 3 | The next silencer up | 2 |
| 4 | The next grip up | 2 |
| 5 | The next magazine up | 2 |

Other players appear as armoured operators: helmet and visor, plate carrier with pouches, backpack with a team-colour light, knee pads and boots, holding the real gun they have out. Camo is drawn into textures by `src/game/skins.ts`.

Attachments stay on that gun until you drop it. Picking up a gun in battle shows a reminder.

**CREATE ROOM**, then share the 4-letter code or the invite link (`/?room=CODE`). Up to 4 players. The host picks the game mode and starts.

### Mode 1: Mission (fight the machines)

The normal campaign, played together.

- The host's browser runs the enemies and objectives.
- Enemy pressure scales with squad size.
- If you go down, you spectate and respawn after 10 seconds. The mission fails only if the whole squad is down at once.
- Extraction needs every living player in the zone.
- **Coins:** each extraction pays every player 15, 25, 35 and 45 coins (arenas 1 to 4), plus 30 for finishing the mission.

### Mode 2: Battle (fight each other)

Last one standing, with a wager.

- The host picks a field:
  - **Ember Island:** huge, 576 m, with a river, a lake island, boats, four mountains, eleven buildings, five watchtowers and a volcano with a lava crater.
  - **Outskirts Farm:** small, for quick matches.
- Each player sets a **stake** from 0 to all their coins. Starting the match holds the stakes on the server, and the server **doubles the pot** when at least two players staked something: the winner takes twice what went in. (If only one player stakes, the pot isn't doubled, so you can't farm coins off a friend who stakes 0.)
- **Build phase (30 s):** walk around and spend coins on traps and cover. Nobody else sees what you place, and other players are hidden while you build.

  | Key | Item | Coins | What it does |
  | --- | --- | --- | --- |
  | 1 | Landmine | 15 | Buried; blows up whoever steps on it, you included |
  | 2 | Tripwire | 10 | 5 m wire with a grenade; jump over it to stay safe |
  | 3 | Bear trap | 12 | 35 damage and stuck for 3 seconds |
  | 4 | Spike pit | 12 | 50 damage and slowed |
  | 5 | Barricade | 8 | 4 m wooden wall |
  | 6 | Hideout | 25 | Small hut with a door and a window slit |
  | 7 | Sniper tower | 35 | 5 m platform with stairs |
  | 8 | Private stash | 30 | A crate only you can see: rifle, ammo and a medkit |

  Click places, R rotates, Z undoes (refunds) and Q puts it away. You can place up to 10 things. The server checks every purchase, and traps can't go right next to the loot centre.
- **Trap map:** when building ends, everyone goes back to their start point. A map flashes for about one second showing every trap on the field, so remember what you can. In the world, enemy traps stay hidden until you're right on top of them.
- **Radar:** every 30 seconds a radar map shows where everyone is. Hold **M** for your own map (you, your traps and the buildings).
- Everyone starts on the edge of the field with a **pistol and 7 rounds** and nothing spare. The good gear is at the **centre**: rifles, shotguns, SMGs, a marksman rifle, knives, spears, grenades and ammo. More is hidden around the map (watchtowers, the island shack, boats, cabins).
- **E** picks things up. **1–4** switch weapons.
  - The **knife** does double damage from behind.
  - **Spears** are thrown with a click and can be picked up again where they land.
- **3 lives** each. When you die:
  - Your guns and spears drop where you fell.
  - You respawn somewhere away from the others with a pistol and 7 rounds.
- Medkits and ammo boxes respawn. Water slows you down, and lava burns.
- **Leaving:**
  - If a player leaves mid-match, they forfeit their stake.
  - If the host leaves, the match is cancelled and every stake is refunded.

Profiles, sessions, coins and the coin ledger live in an SQLite database, `data/lastshift.db` (folder set by `DATA_DIR`; `/app/data` in Docker, which is a Coolify volume). The Login Kit back end (`server/auth/kit`) runs on Node through a small D1 shim (`server/auth/d1.ts`). The first profile created becomes the admin. The game API is `/api/game/profile`, `/api/game/buy` and `/api/game/equip`; in-match upgrades are bought over the WebSocket and checked on the server.

**Map rotation:** you start on the map the host picks. Every 7 minutes of fighting the map breaks apart: the ground cracks open with glowing fissures, the sky turns red and everything shakes for 20 seconds. Then everyone drops in from the sky (a slow, steerable fall, no damage) onto the next map, keeping their guns, attachments, health, lives, kills and bonus. Loot, traps, animals and treasure are fresh on each map. The order cycles through Ember Island, Dust Canyon, Frostpeak, Ghost Town and the Farm, starting from the one you picked.

| Map | Size | What's there |
| --- | --- | --- |
| Ember Island | 576 m | River, lake island, mountains, volcano, crash site |
| Dust Canyon | 440 m | Red mesas, a dry riverbed, an oasis, cacti, a mine camp with a water tower; lions and alligators |
| Frostpeak | 460 m | Snowfall, pine forests, a frozen lake, cabins and a radar station; bears |
| Ghost Town | 360 m | Streets of empty houses, a church with a bell tower, a water tower, barns, a river and a bridge |
| Outskirts Farm | 80 m | The mission farm |

**Dropped guns keep their upgrades:** if you drop a gun (or die holding it), whoever picks it up gets its scope, grip, silencer and magazine for as long as they hold it. The pickup prompt lists them.

**Bonuses:** on top of the pot, everyone earns bonus coins during a battle, paid when the match ends (winner or not). The server caps them at 100 a match.

| Bonus | Coins |
| --- | --- |
| Kill finished with a headshot | +3 |
| Kill in a single hit | +4 |
| Kill in three hits or fewer | +2 |
| Animal kill (lion or bear +3) | +2 |
| Dig up buried treasure | +15 |

**Treasure:** when the fight starts, three treasures (one on the Farm) are buried. Each is a red ✕ on the map and a dug-over mound with crossed sticks on the ground. Stand on it and hold **E** for 2.5 s. The first to finish gets it.

**Map:** the map (M, the radar sweep and the trap flash) sits in the bottom-left corner so it never blocks your view.

**Wildlife:** Ember Island has lions, bears, alligators (in the river) and sharks (round the island). The Farm has a couple of lions and a bear. Animals wander until they spot someone, then charge. They are slower than a sprinting player (lion 6.6 m/s against your 9.6), give up after about 7 seconds of chasing and rest before hunting again. They can't reach you up a tower, on a raised floor or under a roof. Lions and bears run off when badly hurt. The host runs them for everyone.

**The crash site:** the middle of Ember Island is a crashed cargo plane: a burning engine, a beacon you can see from anywhere, and an open cargo bay holding the best loot, including the rocket launchers.

**Coming next:**
- Day and night, with drones and robots at night.
- The volcano erupting at 12 minutes.

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse | Look |
| Left click | Fire (semi-autos: one click = one shot; automatics fire while held) |
| Right click | Aim down sights (scope on the marksman rifle) |
| E | Hold to repair a generator; pick up loot in battle |
| U | Upgrade menu (co-op, costs coins), then 1–5 |
| 3 / 4 | Knife / spear (battle) |
| M (hold) | Battle map |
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
| **Thumper** | Bazooka (battle loot) | One heavy rocket, big blast (6 m), slow reload |
| **Viper Fang** | RPG (battle loot) | Faster, flatter rocket, smaller blast (4.8 m) |
| **Viper / Needle / Magnum** | Store pistols | Fast fire / accurate / hard-hitting |

Rockets have a proximity fuse, so a near miss still goes off next to the target. The blast hurts you too.

You pick your primary on the menu, and can swap it in the **Armory** between arenas. Spare ammo is unlimited. Aiming tightens your spread, zooms in and slows your movement. Moving, jumping and sustained fire widen your spread, and the crosshair shows by how much.

**Grenades:** you start with 3 (max 4). The amber crate in each arena refills you to 4. They bounce, blink faster as the fuse runs out, and their blast damages everything in about 6.5 m, you included.

## Enemies

- **Rusher drone (red):** fast and fragile. It weaves in and rams you.
- **Heavy drone (amber):** keeps its distance, then flashes amber and charges in a straight line. Sidestep it, then shoot it while it sputters, when hits do double damage.
- **Patrol robot (white, cyan visor):** walks the arena using pathfinding, hunts for a firing position with line of sight, and paints you with a **red laser** before firing a 3-shot burst of bolts. You can dodge the bolts. Breaking line of sight (crouching behind cover counts) cancels the shot. Headshots do double damage.

Enemies come only through gates. A gate's lamps flash and its alarm sounds before each spawn. Pressure builds as you get closer to finishing the objective, and a final assault hits during extraction.

**Red barrels** explode when shot and damage everything nearby, you included.

## Scoring, streaks and Overdrive

- Kills within 3 seconds of each other build a **streak**. Every 3 kills in a streak raises your score multiplier, up to ×5.
- Quick multi-kills trigger **DOUBLE / TRIPLE / MULTI KILL** callouts.
- Kills fill the **Overdrive** meter. When it's full you get 8 seconds of +50% damage, faster fire and no ammo use.
- In solo, completing an objective and the last kill of the final assault play in slow motion.
- Completing objectives and extracting give big bonuses.

## Arenas and objectives

| # | Arena | Objective | Extraction |
| --- | --- | --- | --- |
| 1 | **Freight Depot**: loading dock, forklift, container loop, the dock-to-container leap | Repair 3 generators (hold E) | North gate |
| 2 | **Outskirts**: open fields at dusk, a farmhouse, barn with loft, tractor, wrecks, treelines | Recover 4 data drives hidden around the farm | The truck on the road |
| 3 | **Rail Yard**: boxcars, flatcars, station platform, gantry crane | Hold the signal box zone | The locomotive |
| 4 | **Dockside Terminal**: container maze under a ship-to-shore crane | Defend the uplink while it calls the boat | The boat at the quay |

On-screen markers point to each objective and to the extraction point. After extracting you reach the **Armory** (guns refilled, a health top-up, swap your primary) before deploying to the next arena. Extracting from the docks wins the game.

## Difficulty

| | Easy | Moderate | Hard | Expert |
| --- | --- | --- | --- | --- |
| Enemy pressure | ×0.7 | ×1 | ×1.25 | ×1.5 |
| Enemy health | ×0.75 | ×1 | ×1.3 | ×1.6 |
| Damage to you | ×0.5 | ×1 | ×1.4 | ×2 |
| Robot accuracy / reaction | low / slow | medium | high | very high / fast |
| Score multiplier | ×0.75 | ×1 | ×1.5 | ×2 |

Best scores are saved separately for each difficulty in `localStorage`.

## Graphics

**Low / Medium / High** on the menu and pause screen set render resolution, shadows, bloom, the film-grain and lens pass, and grass density in the Outskirts.

## Automated tests

`tests/playtest.mjs` drives the real game in Chrome with real keyboard and mouse input. It covers:

- the menu pickers and the first fight within 5 s
- movement: collisions, jumps, the dock-to-container leap, crouch, slide, and Ctrl being blocked without keyboard lock
- guns: full-auto, ADS zoom, switching, pistol single shots, last round, dry fire and reload, the scope, and shotgun pellets
- robots: laser telegraph, bolts, headshots, and crouching behind cover
- grenades and the refill crate
- the heavy drone's charge, the dodge, and the recovery double damage
- the medkit and pause
- explosive barrels, streak multiplier, callouts, and Overdrive
- repairing a generator with E
- death with one-click restart, and difficulty scaling
- the full mission: objective, extraction and the Armory in all four arenas through to victory

`tests/coop.mjs` opens two browsers and covers:

- the lobby: create a room, join by invite link, and the bad-code error
- the host starting the mission and the client seeing the host's drones
- avatars moving on both screens
- a client's hit killing an enemy on the host and being credited
- the shared score
- damage routing, going down, spectating and respawning
- shared objective progress
- extraction waiting for everyone, and the host deploying the squad to the next arena

`tests/battle.mjs` covers stakes, the build phase, traps, loot, kills, spears, the radar, wild animals (syncing, charging, biting, dying), bonuses, treasure and the doubled payout. `tests/store.mjs` covers signing up through the Login Kit, buying and equipping in the store, the server refusing what you can't afford, the U upgrades and a rocket kill. All of them sign up through the real Login Kit screen (`tests/auth.mjs`). `tests/extras.mjs` (run with the server's `DATA_DIR` set, to top up test coins) covers vehicles, cosmetics, call-ins, bounties, crates, mastery and night maps.

```bash
npx playwright install chromium   # one-time browser download for the test runner
npm run build && npm run preview  # terminal 1
npm test                          # terminal 2 — screenshots land in test-shots/
npm run test:coop                 # two-browser co-op check
npm run test:battle               # two-browser battle check (stakes, loot, kills, animals, payout)
npm run test:store                # profiles, store, upgrades and rockets
```

Optional environment variables: `GAME_URL`, `CHROME_PATH` and `SHOTS_DIR`. The test adds `?test=1` to the URL, which skips mouse capture and fullscreen (headless browsers can't do either) and exposes `window.__lastShift`.

## Project layout

```
server/index.mjs     static file server + co-op WebSocket relay (rooms, host migration)
src/
  App.tsx            React UI: menu, co-op lobby, HUD (objective, streak, Overdrive, team), pause, armory, end screens
  styles.css
  game/
    Game.ts          renderer, post FX, loop, enemy pressure, objectives flow, shooting, scoring, co-op host/client sync
    arenas.ts        the four arena layouts, objectives, extraction points and pressure tuning
    outskirts.ts     the open-field farm arena: buildings, trees, grass, dusk lighting
    Objectives.ts    generators, data drives, hold zones and extraction (visuals + logic)
    Net.ts           WebSocket client for co-op rooms
    RemotePlayers.ts teammate avatars with name tags
    settings.ts      graphics quality presets
    battle/          battle mode: Battle.ts (rules, lives, spears, network), Loot.ts, fields.ts,
                     emberIsland.ts (the big island), terrain.ts (height field + ray tests)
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
tests/playtest.mjs   automated solo playtest
tests/coop.mjs       two-browser co-op test
tests/battle.mjs     two-browser battle test
```

## Body armour

Bought in the store (ARMOUR tab), worn in battles and co-op, and visible to everyone.

| Item | Coins | What it does |
| --- | --- | --- |
| Kevlar Vest | 350 | 50 armour every life, soaks 50% of body hits |
| Plate Carrier | 1,200 | 100 armour, soaks 60%, ceramic plates stop one killing shot (railgun included), then shatter |
| Juggernaut Suit | 3,000 | 200 armour, soaks 70%, plates, explosions do half, 10% slower |
| Ballistic Helmet | 500 | headshots do 40% less and your vest helps; off after 2 headshots |
| Titan Face Shield | 1,400 | headshots do 55% less; off after 3 headshots |

Headshots skip your armour unless you wear a helmet. In a match, U then 6 refills armour, plates and helmet for 10 coins (15 s cooldown); blue plates on the map (and in airdrops) give +25, up to 50 without a vest. Shooters get a blue hitmarker while their target's armour is up. The maths lives in `src/game/armor.ts`; `npm run test:armor` (needs `DATA_DIR`) checks it end to end.

## Stats

Counted on the server in room games (battles and co-op missions), so nobody can fake them.

- **STATS** on the main menu: career (wins, kills, deaths, K/D, accuracy, headshots, headshot kills, best streak, longest kill, damage, robots, animals, coins won), **Rivals** (who you've killed most, who's killed you most, head to head, with a side-by-side compare), **Weapons** (kills, accuracy and headshots per gun) and a **Leaderboard** you can sort.
- Hold **Tab** in a match for the live scoreboard; the end-of-battle screen shows it too.
- The game sends shots and hits every 10 s (and on kills and deaths); the victim reports who killed them. The server caps each batch (`STAT_CAPS` in `src/game/stats.ts`). `npm run test:stats` checks it all.

## Bigger maps, camouflage and hiding

- Battle maps are much bigger: Ember Island 800 m, Frostpeak 736 m, Dust Canyon 704 m, Ghost Town 576 m (the farm stays small for quick games), with more trees, rocks and animals. Colliders are looked up through a grid (`World.near`), so the extra trees don't slow movement down.
- In battles every suit wears the map's camouflage (bought skins are toned towards it), visors barely glow, and name tags only show within 20 m and never on someone hiding.
- **H** next to a tree climbs it; **hold H** on open ground for 3 s to dig a foxhole and duck into it (eyes just above the grass); **H** next to any foxhole gets in. **H** or **Space** gets out. Foxholes stay for the map and anyone can use them. Animals can't find hidden players and the free radar sweep doesn't show them (a paid UAV scan does). You can shoot from both. `npm run test:hide` checks it all.

## Battle economy (Season 1)

Stakes and the doubled pot are gone (they let players farm coins). Every battle map has an **entry price**, paid once (the map breaks are free), and prizes go by finishing place, never adding up to more than everyone paid in:

| Map | Entry | 1v1 winner |
| --- | --- | --- |
| Outskirts Farm | 250 | 500 |
| Ghost Town | 1,000 | 2,000 |
| Dust Canyon | 1,500 | 3,000 |
| Frostpeak | 2,000 | 4,000 |
| Ember Island | 3,000 | 6,000 |

Prizes as multiples of the entry: 2 players 2× / 0; 3 players 2× / 1× / 0; 4 players 2.2× / 1.3× / 0.5× / 0. The host can pick **Practice** instead (free, no prizes, no bonuses). Bonuses are capped at 20% of the entry (max 100). Coin sinks: in-match upgrades (25–75), call-ins that cost 50% more each repeat, and prestige titles (2,500–40,000) shown over your name. Everyone started Season 1 fresh on 3,000 coins (old profiles kept in `game_profiles_s0`). Rules live in `src/game/extras.ts`; `npm run test:economy` checks them.

## December update: forfeits, daily reward, chests, kill unlocks, special rounds, trenches

- **Leaving a battle forfeits it**: your entry stays in; if one player is left they win (the server settles it, even if the host leaves).
- **Daily reward**: 300 coins once a day (enough for an Outskirts Farm battle) (midnight South African time), from the menu.
- **Treasure chests**: digging up treasure in a paid battle gives a chest; open it in the store (CRATES) for coins, an attachment, a gun skin or a skin.
- **Kill unlocks**: attachment tiers 2/3/4 need 10/25/50 kills with that gun before you can buy them (also for in-match U upgrades).
- **Special rounds** per gun (AMMO tab), unlocked by kills and bought once, each with a catch: Hollow Point (10 kills, +25% vs no armour / armour soaks more), Armour-Piercing (25, ignores armour and plates / −15% damage), Incendiary (50, burns 3/s for 4 s / −10% damage and orange tracers), Explosive Tip (100, 35% splash within 2 m / 30% smaller mag, 15% slower). Rules in `src/game/ammo.ts`.
- **Build phase**: Trench (8 m earth walls with sandbags; crouch inside for full cover) and Barbed wire (slows to a crawl and cuts; stays put).
- **Hiding**: on a tree W/S climbs up and down and you stop anywhere; in a foxhole W/S peeks up or ducks right down; your own foxhole's leaf clumps are hidden from you.

`npm run test:update` covers it all (27 checks).
- **Build time**: the host picks 30 s, 1, 1.5 or 2 minutes in the lobby.
- **Pay someone's entry**: PAY ENTRY next to another player in the lobby covers their entry (refunded to you if the match is cancelled; the prize goes to the player).
