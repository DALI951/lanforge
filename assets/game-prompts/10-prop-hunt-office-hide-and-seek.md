# Game #10 — Prop Hunt / Office Hide & Seek (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #10: Prop Hunt / Office Hide & Seek** (`id: '10-prop-hunt-office-hide-and-seek'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** Hilarious top-down stylized 2D stealth & disguise party game for **1 to 10 players** over local Wi-Fi. Hiders morph into everyday office/arcade/warehouse objects and lock in place—while Seekers sweep rooms with scanner cones before time runs out!
>
> **Required Features:**
> 1. **3 Detailed Multi-Room Architectural Maps (`settings.mapName`):**
>    - `Midnight Office` (desks, swivel chairs, water coolers, potted plants, monitors, printers, filing cabinets).
>    - `Retro Arcade` (arcade cabinets, neon stools, prize cranes, soda machines, trash bins).
>    - `Cargo Warehouse` (wooden crates, oil barrels, cones, toolboxes, pallets, lamps).
>    - Each map contains dozens of real static props PLUS interactive doors and tight sightlines!
> 2. **Disguise, Lock & Cheeky Taunts (Hider Gameplay):**
>    - Controls: `WASD` move, `E` / `Left Click` copy any nearby prop's exact sprite & hitbox (25+ distinct SVG/canvas-drawn props!), `Space` lock rotation/position flush with walls, `Q` **Whistle Taunt** (emits a comedic WebAudio whistle + expanding acoustic ring for +50 bonus survival points!).
>    - 20-second **Hide Phase** at round start while Seekers wait blindfolded in spawn lobby!
>    - Smaller props have less HP & faster speed; giant props (sofas/vending machines) have higher HP & hilarious visibility!
> 3. **Scanner Sweeps & Risk-Reward Tagging (Seeker Gameplay):**
>    - Controls: `WASD` move, `Mouse Aim` directional flashlight/scanner cone (real 2D raycast visibility occlusion around walls!), `Left Click` Tag Blaster (hitting a real fake prop damages/eliminates the Hider; shooting an innocent real prop deducts a small chunk of Seeker health so you can't blindly spam every chair!).
>    - `Right Click` **Radar Pulse** (15s cooldown: briefly pings distance/direction of nearest Hider without pinpointing exact tile).
> 4. **Modes & Settings Integration:**
>    - Auto-scales Seeker count (`1` Seeker for 2–4P, `2` Seekers for 5–7P, `3` Seekers for 8–10P) and rotates Seekers fairly each round!
>    - Modes: `Classic Prop Hunt`, `Infection Seekers` (caught Hiders respawn as Seekers!), `Tiny Props Only`, `Solo AI Practice`.
>    - Wire `settings.roundSeconds`, `settings.mapName`, and `settings.autoTaunt` (periodic automatic whistle if Hiders stay silent too long).
> 5. **AI Seekers & AI Hiders (1–9 Bots):** AI Hiders pick clever corner disguises matching room themes and bolt if spotted; AI Seekers patrol rooms methodically and investigate taunt ripple origins!
> 6. **Host-Authoritative LAN Sync:** Host manages secret prop identities & line-of-sight state at `30Hz`, clients render smooth visibility cones, dramatic "CAUGHT!" popups, and funny round awards (*Sneakiest Lamp*, *Trigger-Happy Seeker*, *Taunt King*).
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, set `moduleStatus: 'builtin'` in `shared/catalog.ts`.
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/10-prop-hunt-office-hide-and-seek/{types.ts,maps.ts,props.ts,visibility.ts,simulation.ts,ai.ts,PropHuntStage.tsx}`
- **Visual Direction:** Crisp stylized architectural blueprint aesthetic (`#0A1416`) with warm wood/amber/emerald prop art, real raycasted shadow cones, and playful acoustic taunt rings.
