# Game #08 — Co-op Dungeon Boss Rush (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #08: Co-op Dungeon Boss Rush** (`id: '08-coop-dungeon-boss-rush'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** High-craft top-down co-op action roguelike raid for **1 to 10 players** over local Wi-Fi. Pick one of 4 hero classes, draft wild relic synergies between boss chambers, coordinate teammate revives, and topple 5 distinct multi-phase bosses!
>
> **Required Features:**
> 1. **4 Distinct Playable Hero Classes (Selectable Before Chamber 1):**
>    - **Knight (Gold):** Melee cleave arc, directional Damage-Blocking Shield (`Right Click`), Taunt Slam ultimate (`Q`).
>    - **Mage (Cyan):** Rapid arcane bolts, Blink Teleport (`Space`), Meteor Nova (`Q`).
>    - **Ranger (Emerald):** Piercing arrows, Dodge Roll (`Space`), Multi-Arrow Rain (`Q`).
>    - **Healer (Rose):** Homing light orbs, Healing Sanctuary Zone (`Right Click`), Team Revival Pulse (`Q`).
>    - Controls: `WASD` move, `Mouse Aim + Left Click` primary attack, `Right Click` secondary skill, `Space` dash/dodge with crisp i-frames, `Q` charged ultimate, `E` hold near downed ally to revive!
> 2. **5 Handcrafted Multi-Phase Raid Bosses (Auto-Scaled to 1–10 Players):**
>    - Boss 1: **Obsidian Golem** (telegraphed shockwave rings + falling boulder zones).
>    - Boss 2: **Prism Hydra** (3 sweeping laser beams + splitting plasma orbs).
>    - Boss 3: **Vortex Lich** (summons skeletal wisps + rotating bullet-hell spirals + safe runes).
>    - Boss 4: **Twin Ember Drakes** (coordinated dash charges + crisscrossing fire trails).
>    - Boss 5: **Astral Sovereign** (3-phase finale combining gravity wells, safe-zone collapse, and frenzy barrage!).
>    - Scale Boss HP & add counts smoothly using `1 + (playerCount - 1) * 0.65` so solo feels fair and 10-player raids feel epic!
> 3. **Intermission Relic Draft (Between Every Boss):**
>    - Present each player with 3 random stackable relics (e.g., *Chain Lightning on Crit*, *Vampiric Blades*, *Double Dash*, *Orbiting Frost Blades*, *Giant Projectiles*, *Revive Shield*) with a 15-second synchronized draft countdown.
> 4. **Modes & Settings Integration:**
>    - Modes: `5-Boss Campaign`, `Endless Ascension`, `Hardcore One-Life`, `Solo Trial`.
>    - Wire `settings.difficulty` (`Normal` / `Heroic` / `Mythic`), `settings.revives` (shared team revive pool), and `settings.friendlyFire`.
> 5. **Helpful AI Party Bots (1–9 Bots):** Automatically fill balanced roles (Tank/Healer/DPS), dodge red boss telegraph zones, kite enemies, and actively run to revive downed human teammates!
> 6. **Host-Authoritative LAN Sync:** `60Hz` host combat & projectile sim, `25Hz` state snapshots + floating damage numbers & boss telegraph broadcasts, crisp boss health bar at top of screen, and end-of-raid MVP Damage / Healing / Revives summary!
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, update `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/08-coop-dungeon-boss-rush/{types.ts,classes.ts,bosses.ts,relics.ts,simulation.ts,ai.ts,DungeonBossStage.tsx}`
- **Visual Direction:** Arcane ember sanctuary (`#190B16`), crisp glowing red/amber ground danger telegraphs BEFORE every boss hit, floating tabular damage numbers, and class-colored skill auras.
