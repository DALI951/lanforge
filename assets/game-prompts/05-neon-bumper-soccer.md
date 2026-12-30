# Game #05 — Neon Bumper Soccer (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #05: Neon Bumper Soccer** (`id: '05-neon-bumper-soccer'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** High-velocity 2D Rocket-League-meets-Air-Hockey stadium action for **1 to 10 players** (1v1 up to 5v5) over local Wi-Fi, with power-dashes, curved spin shots, supersonic wall rebounds, and shockwave goal explosions.
>
> **Required Features:**
> 1. **Tight Stadium & Ball Physics:**
>    - Rounded-corner luminous pitch so the ball NEVER gets dead-stuck in corners—it rolls cleanly across goal mouths for thrilling centers!
>    - Controls: `WASD` / `Arrow Keys` drive/strafe-steer, `Shift` / `Right Click` Turbo Boost (refills via 6 glowing corner/midfield boost pads or unlimited if `settings.infiniteBoost`), `Space` / `Left Click` Power-Dash Strike (burst impulse + spin curve!).
>    - Elastic circle-vs-capsule collisions with momentum transfer, ball spin (Magnus curve effect!), and glowing speed trails when ball exceeds supersonic velocity.
> 2. **Goal Explosions & Instant Replay Kickoff:**
>    - Scoring triggers a 2.2-second slow-motion shockwave explosion blasting nearby cars backward, flashes scorer + assister banner, increments tabular scoreboard (`CYAN 3 — 2 VIOLET`), and launches a crisp `3-2-1-GO!` kickoff!
> 3. **Modes & Settings Integration:**
>    - Modes: `Standard Match`, `Multi-Ball Mayhem` (2 or 3 simultaneous balls!), `Giant Ball`, and `Golden Goal Overtime`.
>    - Auto-balances players into Team A (Cyan) & Team B (Violet) respecting lobby team picks, and scales stadium dimensions slightly for 4v4 / 5v5 so 10 cars have room to make plays.
>    - Wire `settings.matchMinutes`, `settings.ballSize` (`Small` / `Standard` / `Giant`), and `settings.infiniteBoost`.
> 4. **1–9 Smart AI Soccer Bots:** Role-aware (1 designated Goalie defending the goal line + Strikers positioning behind the ball toward opponent goal, clearing danger, and picking up boost pads).
> 5. **Host-Authoritative LAN Sync:** `60Hz` sub-stepped physics on Host (2 substeps per tick for ultra-crisp high-speed ball bounces), `30Hz` snapshots to all clients, WebAudio kick thumps, metallic goalpost clangs, and crowd-synth goal horn!
>
> **Deliverables & Verification:**
> - Wire into `ActiveLobbyView` & `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/05-neon-bumper-soccer/{types.ts,physics.ts,simulation.ts,ai.ts,audio.ts,BumperSoccerStage.tsx}`
- **Visual Direction:** Deep hyper-stadium pitch (`#07121E`), luminous Cyan vs Violet goal nets, crisp boost-pad rings, supersonic ball comet trail, and dynamic goal-cam shake.
