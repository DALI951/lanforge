# Game #02 — Blast Grid (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #02: Blast Grid** (`id: '02-blast-grid'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Explosive, razor-responsive Bomberman-style grid warfare for **1 to 10 players** over same-Wi-Fi LAN with bomb-kicking, chain reactions, ghost revenge carts, and collapsing sudden-death walls.
>
> **Required Features:**
> 1. **Dynamic Grid Scaling & Corner-Assist Movement:**
>    - Auto-size odd-dimension grid (`13×11` for 1–4P, `17×13` for 5–7P, `21×15` for 8–10P) with indestructible steel pillars on odd coordinates and destructible neon crates filling valid cells (leaving safe L-shaped spawn pockets).
>    - Smooth sub-tile movement with automatic **corner sliding** around pillars so players never snag awkwardly on grid corners!
> 2. **Bomb Mechanics & Chain Reactions:**
>    - Controls: `WASD` / `Arrow Keys` move, `Space` drop bomb, `E` / `Shift` detonate remote bomb or kick/punch.
>    - Cross-shaped plasma flames propagate up to player's `fireRange`, instantly triggering any other bomb caught in the blast for dramatic chain reactions!
>    - Power-ups hidden in crates (`settings.powerupRate`: Low / Standard / Overdrive): **+Bomb**, **+Fire Range**, **Turbo Boots**, **Bomb Kick** (slide bombs down lanes), **Remote Detonator**, **Shield Vest**, and **Skull Curse** (temporary funny debuff passable by touch!).
> 3. **Ghost Bomb Revenge (`settings.revengeCarts`):** Eliminated players patrol the outer arena edge on a glowing rail and can toss a slow cooldown bomb inward to harass survivors!
> 4. **Sudden-Death Falling Iron Blocks:** After 75 seconds, steel blocks spiral inward tile-by-tile, crushing camps and forcing nail-biting center showdowns.
> 5. **Modes & Settings Integration:**
>    - Modes: `Last Bomber Standing`, `Team Blast` (Teams A/B), `Sudden Death Chaos`, `Solo vs AI`.
>    - Wire `settings.roundsToWin`, `settings.powerupRate`, and `settings.revengeCarts`.
> 6. **Smart AI Bombers (1–9 Bots):** Safety-map evaluation (marks danger tiles in blast radius + fuse countdown), escapes blast lanes first, hunts crates for upgrades, and traps opponents near corners.
> 7. **Host-Authoritative LAN Sync:** Fixed `60Hz` host sim, `25Hz` state deltas (player coords + compact bomb/flame/crate-diff events), crisp screen shake on chain explosions, WebAudio fuse hiss & blast boom, round podium, and Host Rematch button.
>
> **Deliverables & Verification:**
> - Wire into `ActiveLobbyView` & `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/02-blast-grid/{types.ts,grid.ts,simulation.ts,ai.ts,audio.ts,BlastGridStage.tsx}`
- **Visual Direction:** Warm ember-obsidian grid (`#120A0E`), crisp chamfered pillars, pulsing fuse sparks, glowing white-hot flame cores fading to orange/crimson.
- **Anti-Frustration Craft:** Corner-slide assist (`±35%` tile width) is mandatory so movement feels AAA-snappy.
