# Game #03 — Physics Platform Brawler (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #03: Physics Platform Brawler** (`id: '03-physics-platform-brawler'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Hilarious, chaotic side-view 2D arena platform fighter (inspired by *Stick Fight* & *Duck Game*) for **1 to 10 players**, packed with knockback physics, grappling hooks, jetpacks, destructible floors, and rapid map rotation.
>
> **Required Features:**
> 1. **Snappy Kinetic Physics & Ragdoll Knockback:**
>    - Controls: `A/D` move, `W`/`Space` jump + double-jump/wall-kick, `S` crouch/drop through thin platforms, `Mouse Aim + Left Click` attack/fire, `Right Click` / `E` throw weapon or grapple, `Shift` dodge roll.
>    - Velocity-based knockback + brief hit-stop (`35ms`) + comic impact rings & sparks when landing big hits! Ring-out below bottom/side blast zones eliminates players instantly.
> 2. **12+ Wild Sky-Arenas & Collapsing Platforms:**
>    - Build at least 8 distinct arenas (Sky Foundry, Twin Towers, Swinging Bridge, Conveyor Pit, Laser Elevator, Crumble Temple, Zero-G Ring, Crumbling Ice) with auto-rotation between rounds.
>    - When `settings.destructible` is enabled, explosives and heavy hammers crack & shatter platform planks into falling debris!
> 3. **15+ Absurd Weapon Crates:**
>    - Drops include: **Grappling Hook**, **Jetpack**, **Mega Hammer**, **Bounce Shotgun**, **Black-Hole Grenade** (pulls nearby fighters inward then detonates!), **Laser Katana**, **Minigun (high recoil flight!)**, **Freeze Ray**, **Bouncy Mines**, **Rocket Launcher**, **Boxing Glove Cannon**, and **Swap-Teleporter**.
> 4. **Modes & Settings Integration:**
>    - Modes: `Last Standing`, `King of the Sky` (hold glowing crown zone), `Weapon Roulette` (all fighters swap weapon every 12s), `Solo Tower`.
>    - Wire `settings.rounds`, `settings.gravity` (`Moon` / `Standard` / `Heavy`), and `settings.destructible`.
> 5. **Expressive Animated Stick-Silhouette Fighters:** Procedural IK-lite limbs, expressive visor eyes, weapon recoil animations, distinct player colors + floating name tags readable even in 10-player chaos!
> 6. **1–9 Agile AI Bots:** Jump across platforms, seek nearest dropped weapon, fire at rivals with slight human-like aim jitter, and recover toward center when knocked off-edge.
> 7. **Host-Authoritative LAN Sync:** `60Hz` physics on Host, `30Hz` snapshots with smooth client interpolation + instant hit-fx event broadcast, WebAudio punch/laser/explosion SFX, and multi-round trophy scoreboard.
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, update `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/03-physics-platform-brawler/{types.ts,maps.ts,weapons.ts,simulation.ts,ai.ts,BrawlerStage.tsx}`
- **Visual Direction:** Vibrant twilight synth-purple/obsidian skyline (`#140D26`), gold-capped platforms, crisp glowing stickman silhouettes with trail smears during high-speed knockback.
