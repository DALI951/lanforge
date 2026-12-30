# Game #12 — Simultaneous Chaos Mini-Golf (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #12: Simultaneous Chaos Mini-Golf** (`id: '12-simultaneous-chaos-mini-golf'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Zero-downtime simultaneous multiplayer mini-golf for **1 to 10 players** over local Wi-Fi (inspired by *Golf With Your Friends* & *Golf It!*). Everyone aims and putts at the EXACT same time—and balls slam into rivals mid-roll across portals, windmills, jump ramps, and sabotage power-ups!
>
> **Required Features:**
> 1. **Tactile Slingshot Aim & Crisp 2D Golf Physics:**
>    - Controls: Click-drag backward from your ball (slingshot pull) to set exact direction & power with dotted bounce-preview trajectory (`1 bounce`), release to shoot! Right-click cancels aim. `Space` / `E` triggers held sabotage power-up.
>    - Continuous sub-stepped 2D physics: surface friction zones (Fast Neon Turf, Sticky Sand Trap, Ice Glide, Booster Conveyor Belts), elastic angled wall bounces, round pinball bumpers, rotating windmill blades, paired **Warp Portals** (preserve exit velocity!), and water hazards (instant +1 penalty & clean reset to last spot).
>    - **Live Ball-on-Ball Collisions (`settings.collisions`):** Elastic momentum transfer with comic spark bursts when players knock friends off ledges or away from the hole!
> 2. **3 Themed 9-Hole Courses (`settings.course`):**
>    - `Neon Dunes` (portals, curved banked walls, moving doors, double-deck ramps).
>    - `Skyline Rooftop` (wind gusts, narrow sky-bridges, bumper plazas, jump pads).
>    - `Volcano Foundry` (lava pits, timed moving pistons, conveyor belts, split risk/reward shortcuts).
>    - Include par rating (`Par 2–5`) for every hole and a clean hole-end countdown (`15s` timer starts once the first player sinks the ball, or ends immediately when everyone finishes!).
> 3. **Sabotage Power-Ups (`settings.powerups`):**
>    - Pickup orbs on fairways grant: **Glue Trap** (slows nearby rivals), **Shockwave Push** (blasts adjacent balls!), **Magnet Cup** (gently curves toward hole), **Cube Ball** (turns rival ball briefly into a tumbling square!), and **Jump Hop** (hop over a barrier!).
> 4. **Modes & Settings Integration:**
>    - Modes: `9-Hole Chaos Cup`, `18-Hole Championship`, `Speed Golf Race` (lowest total time wins instead of lowest strokes!), `Pure No-Collision`.
>    - Wire `settings.course`, `settings.collisions`, and `settings.powerups`.
> 5. **Solo Par Medals & AI Golfers (1–9 Bots):** Solo mode tracks personal bests + Gold/Silver/Bronze par medals + Ghost replay; AI bots compute waypoint/bank-shot putts with realistic slight power variance so 1–3 players can still enjoy collision chaos!
> 6. **Host-Authoritative LAN Sync:** `60Hz` sub-stepped physics on Host, `30Hz` ball state snapshots, crisp tabular multi-hole Scorecard overlay between holes, and joyful WebAudio putt clicks, cup rattle, portal whoosh, and hole-in-one fanfare!
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, update `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/12-simultaneous-chaos-mini-golf/{types.ts,courses.ts,physics.ts,simulation.ts,ai.ts,MiniGolfStage.tsx}`
- **Visual Direction:** Luminous resort-arcade palette (`#071717` surround, emerald-teal fairways, crisp neon bumper rims, vibrant per-player ball trails & floating name pills).
