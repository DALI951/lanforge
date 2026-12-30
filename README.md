# LANForge — Multi-Game Same-Wi-Fi LAN Party Hub

**LANForge** is a native Windows desktop LAN Party Hub built for **1 to 10 players** on the same Wi-Fi — with unlimited simultaneous hosts, an extensible drop-in game cartridge loader, Zero-UAC Hot-Delta updates from GitHub Releases, and **Peer-to-Peer Wi-Fi Update Sharing** (so if one person has the latest version, everyone else on Wi-Fi updates directly from them with zero internet needed).

## Key Platform Capabilities

- **Multi-Host Wi-Fi Lobby Browser (Zero IP Setup):** UDP LAN discovery (`port 45888`) automatically finds every PC and hosted room on your Wi-Fi. Two, three, or more friends can host separate rooms running different games at the exact same time.
- **1–10 Player Pre-Game Lobby:** Real-time WebSocket rooms with live host game switching, modes, game mutators, AI bot filling (for 1–3 players), ready states, teams, RTT ping, and live room chat.
- **12 Flagship Game Slots + Extensible New Game Support:**
  - All 12 chosen games are pre-registered with modes, settings schemas, animated art banners, and full implementation prompts under `assets/game-prompts/`.
  - Accepts brand-new games anytime via **Import Game Pack (`.zip`)** into `%LOCALAPPDATA%\LANForge\games\` using a simple `lanforge-game.json` manifest + sandboxed `lanforge-game://` multiplayer bridge.
- **Zero-UAC Hot-Delta + Peer-to-Peer LAN Updates:**
  - **Standalone Portable App (`LANForge-<version>.exe`):** No installation wizard required—just download and double-click to run directly on any Windows PC.
  - **GitHub Releases Upstream:** Ships `LANForge-<version>.exe`, `delta-manifest.json`, and `lanforge-hot-patch.zip` on every release. Feature/game releases patch only changed files (~300 KB, `<2s`, no UAC, automatic rollback).
  - **Wi-Fi Peer-to-Peer Sync:** Every running LANForge PC serves its verified delta manifest and hot-patch zip over local HTTP so peers on Wi-Fi can update directly from whoever already has the latest version.

## 12 Selected Game Blueprints & Prompts

See [`assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`](assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md) and each individual game prompt:

| # | Game | Prompt & Plan |
|---|---|---|
| 01 | Ricochet Tank Arena | [`01-ricochet-tank-arena.md`](assets/game-prompts/01-ricochet-tank-arena.md) |
| 02 | Blast Grid | [`02-blast-grid.md`](assets/game-prompts/02-blast-grid.md) |
| 03 | Physics Platform Brawler | [`03-physics-platform-brawler.md`](assets/game-prompts/03-physics-platform-brawler.md) |
| 04 | Top-Down Drift Racer | [`04-top-down-drift-racer.md`](assets/game-prompts/04-top-down-drift-racer.md) |
| 05 | Neon Bumper Soccer | [`05-neon-bumper-soccer.md`](assets/game-prompts/05-neon-bumper-soccer.md) |
| 06 | Light-Cycle Royale | [`06-light-cycle-royale.md`](assets/game-prompts/06-light-cycle-royale.md) |
| 08 | Co-op Dungeon Boss Rush | [`08-coop-dungeon-boss-rush.md`](assets/game-prompts/08-coop-dungeon-boss-rush.md) |
| 10 | Prop Hunt / Office Hide & Seek | [`10-prop-hunt-office-hide-and-seek.md`](assets/game-prompts/10-prop-hunt-office-hide-and-seek.md) |
| 12 | Simultaneous Chaos Mini-Golf | [`12-simultaneous-chaos-mini-golf.md`](assets/game-prompts/12-simultaneous-chaos-mini-golf.md) |
| 13 | Artillery War | [`13-artillery-war.md`](assets/game-prompts/13-artillery-war.md) |
| 14 | Swarm Conquest RTS | [`14-swarm-conquest-rts.md`](assets/game-prompts/14-swarm-conquest-rts.md) |
| 15 | Party Quiz & Sketch Arena | [`15-party-quiz-sketch-arena.md`](assets/game-prompts/15-party-quiz-sketch-arena.md) |

## Development & Build Commands

```bash
npm install
npm run dev              # Launch Vite + Electron dev mode
npm run build            # Type-check & build renderer + Electron backend
npm run build:hot-patch  # Generate release/delta-manifest.json & lanforge-hot-patch.zip
npm run test:hot-updater # Verify SHA-256 delta patching, rollback, and LAN peer update server
npm run dist:win         # Build Windows NSIS Setup + Hot-Delta artifacts
```
