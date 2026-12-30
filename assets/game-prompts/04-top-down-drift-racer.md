# Game #04 — Top-Down Drift Racer (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #04: Top-Down Drift Racer** (`id: '04-top-down-drift-racer'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Razor-sharp arcade top-down drift racing (inspired by *Micro Machines* & *Art of Rally*) for **1 to 10 racers** on the same Wi-Fi, featuring slip-angle drift physics, drift-charged nitro boosts, track gadgets, and live lap telemetry.
>
> **Required Features:**
> 1. **Addictive Arcade Drift Physics:**
>    - Controls: `W/Up` accelerate, `S/Down` brake/reverse, `A/D` or `Left/Right` steer, `Space` drift/handbrake, `Shift` unleash Drift Nitro, `E` deploy gadget.
>    - Separate forward velocity vs lateral grip so holding Drift kicks the tail out smoothly, paints persistent fading twin tire skid marks on asphalt, and fills a 3-tier **Drift Boost Gauge** (Cyan -> Amber -> Crimson) that erupts with speed flames on release!
>    - Crisp car-to-car bumper collisions + wall scrape sparks + jump ramp elevation scaling (car visibly scales up with drop-shadow while airborne over shortcuts!).
> 2. **4 Distinct Track Series (`settings.trackPack`):**
>    - Build 6 handcrafted spline circuits across `Cyber City`, `Tabletop Desk`, and `Desert Canyon` themes with ordered checkpoint gates (anti-cheat lap validation), turbo chevron pads, hairpins, and risky shortcut ramps.
> 3. **Track Gadgets (`settings.weapons`):** Oil Slick (spins pursuers), EMP Shockwave, Shield Bumper, and Turbo Magnet.
> 4. **Modes & Settings Integration:**
>    - Modes: `Grand Prix Cup` (points across 4 tracks), `Knockout Elimination` (last racer eliminated every 20s!), `Pure Drift Time Trial` (with personal-best ghost car replay for solo!), `Hazard Chaos`.
>    - Wire `settings.laps`, `settings.trackPack`, and `settings.weapons`.
> 5. **1–9 Racing AI Drivers:** Follow racing-line spline waypoints with dynamic corner braking, overtakes, boost usage on straights, and gentle rubber-banding option so races stay thrilling.
> 6. **Camera & Telemetry HUD:** Smooth velocity-ahead camera tracking your car (with optional minimap overlay showing all 10 racers), live Position (`1st / 10`), Lap (`2/4`), Tabular Lap Timer (`00:42.18`), Drift Gauge, and checkered-flag podium with best-lap badges.
> 7. **Host-Authoritative LAN Sync:** `60Hz` host car simulation, `30Hz` state snapshots (`x, y, angle, slipAngle, speed, boost, lap, checkpoint`), client-side input prediction/smoothing, and procedural WebAudio engine hum + tire screech + nitro whoosh.
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, set `moduleStatus: 'builtin'` in `shared/catalog.ts`.
> - Preserve runtime `dependencies`, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/04-top-down-drift-racer/{types.ts,tracks.ts,physics.ts,simulation.ts,ai.ts,DriftRacerStage.tsx}`
- **Visual Direction:** Midnight cyber-asphalt with glowing neon apex curbs, crisp multi-color micro-cars with headlights, brake taillights, persistent skid marks, and nitro exhaust plumes.
