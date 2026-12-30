# Game #01 — Ricochet Tank Arena (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #01: Ricochet Tank Arena** (`id: '01-ricochet-tank-arena'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Fast top-down 2D tactical tank warfare in neon steel mazes where every shell ricochets off walls up to `settings.bounces` times (1–6). Built for **1 to 10 players** on the same Wi-Fi with zero runtime `dependencies` changes so it ships as a Zero-UAC Hot-Delta update.
>
> **Required Features:**
> 1. **Auto-Scaling Procedural Mazes:** Generate clean grid-based steel mazes with guaranteed full connectivity (no trapped spawns), scaling grid dimensions automatically from `9×7` (1–3 players) up to `15×11` (7–10 players) with minimum spawn spacing.
> 2. **Crisp Tank Physics & Ricochets:**
>    - Controls: `WASD` / `Arrow Keys` for tank drive & hull rotation (or direct directional steer option), `Mouse Aim + Left Click` (or `Space`) to fire, `Shift` for short tactical dash.
>    - Continuous swept circle-vs-segment raycast physics for shells so fast projectiles NEVER tunnel through thin walls and bounce accurately with spark bursts & pitch-escalating WebAudio ping sounds on each bounce.
>    - Self-damage enabled after Bounce #1 (classic *Tank Trouble* tension!).
> 3. **8 Weapon Power-Up Crates:** Spawn periodic glowing crates: **Triple Spread**, **Rail Laser** (instant ricochet preview beam), **Homing Missile**, **Proximity Mine**, **Shield Dome**, **Gatling Burst**, **EMP Blast**, and **RC Guided Shell**.
> 4. **Sudden-Death Shrinking Zone:** When `settings.suddenDeath` is true, after 45 seconds an electrified red perimeter closes inward to prevent camping.
> 5. **Modes & Settings Integration (`shared/catalog.ts`):**
>    - Support all 4 lobby modes: `Free-for-All`, `Team Deathmatch` (respects Lobby Teams A/B), `One-Shot Instagib`, and `Solo Bot Gauntlet`.
>    - Wire `settings.scoreLimit`, `settings.bounces`, and `settings.suddenDeath`.
> 6. **1–9 Smart AI Bots:** Bots navigate maze cells via BFS pathfinding, dodge incoming ricochets, pursue power-ups, and calculate 1-bounce bank shots when line-of-sight is blocked.
> 7. **Host-Authoritative LAN Sync:** Run physics at fixed `60Hz` on Host, broadcast compact snapshots at `30Hz` via `lanforge.lan.sendGamePacket`, interpolate remote tanks/shells smoothly on clients, and display a live kill-feed, round score banner, and Match Podium with one-click Host **Rematch** or **Back to Lobby**.
>
> **Deliverables & Verification:**
> - Mount inside `ActiveLobbyView` when `room.gameId === '01-ricochet-tank-arena'` and set `moduleStatus: 'builtin'` in `shared/catalog.ts`.
> - Keep `package.json` runtime `dependencies` unchanged, bump version (`1.x.0`), run `npm run build && npm run build:hot-patch && npm run test:hot-updater`, and verify solo vs AI bots + 2-window LAN sync.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/01-ricochet-tank-arena/{types.ts,maze.ts,simulation.ts,ai.ts,audio.ts,TankArenaStage.tsx}`
- **Visual Direction:** Deep obsidian blueprint grid (`#070E1A`), bevelled cyan-rimmed steel walls, volumetric muzzle flash, additive spark particles, dotted laser preview when holding Rail Laser.
- **Performance Budget:** 60fps canvas with DPR cap `2`, pooled particle ring buffer (`max 250`).
