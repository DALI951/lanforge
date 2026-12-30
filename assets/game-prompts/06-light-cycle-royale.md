# Game #06 — Light-Cycle Royale (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #06: Light-Cycle Royale** (`id: '06-light-cycle-royale'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Hypnotic, razor-fast Tron light-cycle arena combat for **1 to 10 players** over same-Wi-Fi LAN with solid energy ribbons, slipstream speed boosts, phase-jump charges, and instant 1-second round resets.
>
> **Required Features:**
> 1. **Crisp 90-Degree Grid / Smooth Ribbon Movement:**
>    - Controls: `WASD` or `Arrow Keys` (or `Left/Right` relative turn toggle) for crisp zero-latency 90° turns with 1-turn input buffering (so rapid U-turns never accidentally self-collide!), `Shift` Turbo Boost (drains energy bar, refills by grazing close to enemy trails — **Slipstream Surfing**!), `Space` **Phase-Jump** (leap cleanly over 1 deadly trail ribbon when `settings.phaseJumps` is enabled!).
>    - Auto-scales arena size from `80×50` (1–4P) up to `130×82` (7–10P) with symmetric perimeter spawns facing inward.
> 2. **Solid Energy Ribbon Trail & Elimination Shatter:**
>    - Each cycle leaves a glowing polyline wall. Hitting any wall, arena border, or another cycle head-on shatters the bike into neon glass shards and clears its dead ribbon after `1.2s` (opening dramatic new escape corridors!).
> 3. **Modes & Settings Integration:**
>    - Modes: `Classic Grid` (last cycle standing scores round point), `Team Ribbons` (teammate trails are safe to cross with translucent glow!), `Endless Tail` (growing snake-style tails with glowing energy orbs), and `Hyper Speed`.
>    - Wire `settings.roundsToWin`, `settings.speedTier` (`Normal` / `Turbo` / `Ludicrous`), and `settings.phaseJumps`.
> 4. **1–9 Tactical AI Cycles:** Flood-fill open-space lookahead (Voronoi/area heuristic) so bots avoid dead-end boxes, aggressively cut across rivals' fronts, and fire Phase-Jumps to escape traps!
> 5. **Instant-Restart Arcade Flow:** Crisp `1.5s` round victory banner -> auto-launch next round until someone reaches `settings.roundsToWin`, with live round-score pip tracker and zero dead downtime.
> 6. **Host-Authoritative LAN Sync:** `60Hz` host sim, delta-encoded ribbon segment broadcasts (only transmit new turn vertices + current head positions = ultra-tiny LAN bandwidth even with 10 bikes!), plus synthwave WebAudio hum & shatter FX.
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, update `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/06-light-cycle-royale/{types.ts,simulation.ts,ai.ts,audio.ts,LightCycleStage.tsx}`
- **Visual Direction:** Deep synth-obsidian grid (`#070714`), subtle radial bloom around neon ribbons, slipstream spark arcs when riding parallel to enemy walls, and glass-shard explosion bursts.
