# Game #14 — Swarm Conquest RTS (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #14: Swarm Conquest RTS** (`id: '14-swarm-conquest-rts'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Fast, hyper-addictive 5-minute real-time strategy (inspired by *Galcon* & *Mushroom Wars*) for **1 to 10 commanders** on the same Wi-Fi. Zero cluttered menus—just drag shimmering swarms of hundreds of ships between star nodes to conquer the galaxy!
>
> **Required Features:**
> 1. **Effortless One-Hand Drag & Multi-Select Controls:**
>    - Controls: **Left-Click & Drag** from one or multiple owned planets to any target planet to launch `50%` of garrisoned ships (`Mouse Wheel` or `1/2/3/4` adjusts dispatch ratio: `25% / 50% / 75% / 100%`).
>    - **Drag Box-Select** (or `Double-Click` / `Space` to select ALL owned planets!) -> **Right-Click** (or drag) target planet to coordinate a massive multi-planet pincer assault!
>    - Optional **Rally Lines**: `Shift + Right-Click` sets an automatic continuous reinforcement stream from backline hubs to frontline planets!
> 2. **Balanced Symmetric Procedural Star Maps (`settings.planetCount`):**
>    - Generate radially symmetric homeworld spawns for **1 to 10 players** so nobody starts with an unfair distance advantage!
>    - Include 4 special node types: **Standard Planet** (steady fleet growth), **Forge Core** (2× production, high neutral defense), **Shield Bastion** (1.4× defender armor bonus), and **Warp Relay** (1.6× outgoing fleet travel speed!).
>    - Scale map planet density cleanly (`Compact` / `Balanced` / `Massive`) and fleet growth by `settings.productionRate`.
> 3. **Hundreds of Live Boid-Style Swarm Ships:**
>    - Render smooth curving ship streams with crisp directional chevrons, orbital capture progress rings, mid-space fleet clash sparks (optional toggle), and dramatic radial pulse shockwaves whenever a planet flips ownership!
> 4. **Modes & Settings Integration:**
>    - Modes: `Galactic Free-for-All`, `Team Sector War` (teammates reinforce each other's planets!), `King of the Core` (hold the central Mega-Star for 60s), and `Blitz 2x Speed`.
>    - Wire `settings.planetCount`, `settings.fogOfWar` (hides unvisited enemy garrison counts outside owned sensor rings!), and `settings.productionRate`.
> 5. **Adaptive AI Commanders (1–9 Bots):** Evaluate planet value-to-cost ratio, expand rapidly to neutral Forge Cores early, intercept exposed undefended enemy nodes, and pool multi-planet counterattacks when threatened.
> 6. **Host-Authoritative LAN Sync:** `30Hz` host sim; compact fleet launch events + planet garrison snapshots at `15–20Hz` keep bandwidth super light even with 800 ships in flight! Live top-bar **Galactic Dominance Tug-of-War Meter** showing every player's real-time % of galaxy control.
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, update `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/14-swarm-conquest-rts/{types.ts,mapGen.ts,simulation.ts,ai.ts,SwarmRtsStage.tsx}`
- **Visual Direction:** Deep orbital starfield (`#070B18`), crisp vector planet rings with bold tabular garrison counts right inside each hub, luminous flowing fleet ribbons, and zero-clutter dominance meter.
