# Game #13 — Artillery War (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #13: Artillery War** (`id: '13-artillery-war'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Destructible-terrain 2D turn-based (and optional simultaneous-aim!) artillery warfare inspired by *Worms* and *Pocket Tanks* for **1 to 10 players** over local Wi-Fi, with real pixel-carved craters, dynamic crosswinds, and 18+ outrageous munitions.
>
> **Required Features:**
> 1. **True Pixel-Destructible 2D Terrain Engine:**
>    - Procedurally generate 3 landscape archetypes (`settings.terrain`: `Canyon Ridge`, `Twin Islands`, `Cavern Arches`) stored in a compact offscreen collision mask (`Uint8Array` + styled layered Canvas bitmap with surface grass/crust rim and deep rocky strata!).
>    - Every explosion carves circular craters cleanly out of BOTH the visual bitmap and collision mask, drops unsupported units down with gravity & fall damage, and splashes units into rising bottom water!
> 2. **Tactile Aiming, Wind Physics & Movement:**
>    - Controls: `A/D` walk/climb small slopes (limited per-turn fuel bar), `W/S` or `Mouse Aim` adjust turret angle (`0–180°`), hold `Space` or drag power slider (`0–100%`), `1–9` or Weapon Drawer to choose ammo.
>    - Display live **Wind Gauge** (shifts cleanly between turns when `settings.windShifts` is enabled, with drifting embers/clouds visually reflecting wind speed & direction!).
>    - Remember each player's **Previous Shot Ghost Marker** (angle + power tick) so dialing in follow-up shots feels intuitive and rewarding!
> 3. **16+ Wild Munitions & Utility Gadgets:**
>    - **Bazooka** (wind-affected, unlimited), **Cluster Bomb** (splits into 5 bomblets at apex!), **Tunnel Digger** (burrows through hills before detonating!), **Bouncy Grenade** (3s fuse), **Air Strike** (5 whistling shells from sky), **Napalm Rain**, **Homing Drone**, **Laser Beam**, **Earthquake**, **Teleport Beacon**, **Jetpack Hop**, and **Steel Girder Shield**!
>    - Periodic parachute **Supply Crates** drop rare super-weapons onto the terrain!
> 4. **Modes & Settings Integration:**
>    - Modes: `Classic Artillery` (snappy turn order with `settings.turnSeconds`), `Team War` (Team A vs B), `Simultaneous Aim` (everyone locks angle/power during 12s timer, then ALL 10 shells fire simultaneously in pure chaos!!), and `High-Wind Chaos`.
>    - Wire `settings.turnSeconds`, `settings.terrain`, and `settings.windShifts`.
> 5. **Smart Ballistic AI Gunners (1–9 Bots):** Solve parabolic wind-compensated trajectories toward enemies (with difficulty-tuned scatter), switch to Tunnel Diggers when blocked by hills, and pick up nearby crates.
> 6. **Host-Authoritative LAN Sync:** Host owns authoritative terrain seed + crater event log (tiny bandwidth: send `{ x, y, radius }` crater events instead of full bitmaps!) + live projectile camera tracking across all connected Wi-Fi PCs!
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, update `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/13-artillery-war/{types.ts,terrain.ts,weapons.ts,simulation.ts,ai.ts,ArtilleryStage.tsx}`
- **Visual Direction:** Dramatic twilight sunset sky gradient, crisp dark layered canyon terrain with glowing rim highlights, fiery layered explosion shockwaves, drifting wind trails, and cinematic projectile follow-camera.
