# LANForge Game SDK & Multiplayer Sync Architecture

Every game in **LANForge** plugs cleanly into the same multi-host Wi-Fi LAN infrastructure, Zero-UAC Hot-Delta updater, and Peer-to-Peer Wi-Fi distribution pipeline.

## 1. Two Supported Integration Formats

### Option A: Built-In Core Module (Recommended for the 12 Flagship Games)
1. Create `src/games/<game-id>/` containing:
   - `simulation.ts` — Deterministic **Host-Authoritative** fixed-timestep engine (runs only on the Host PC at `30–60 Hz`, includes AI bot controllers for 1–9 bots).
   - `renderer.tsx` — High-FPS HTML5 Canvas / WebGL client component with smooth entity interpolation, procedural WebAudio SFX, and crisp HUD overlays.
   - `types.ts` — Compact packet schemas (`ClientInputPacket`, `HostSnapshotPacket`, `GameEventPacket`).
2. Register the module in `src/games/registry.ts` and flip `moduleStatus` in `shared/catalog.ts` from `'slot'` to `'builtin'`.
3. **CRITICAL (Hot-Delta Rule):** Do NOT add new runtime packages to `package.json` `"dependencies"`. Keep `"dependencies"` (`ws`, `adm-zip`) untouched (put any UI/math helper libraries in `devDependencies` so Vite bundles them into `dist/`). That preserves `depsHash`, guaranteeing `<2s` Zero-UAC Hot-Delta updates from both GitHub and Wi-Fi Peers!

### Option B: External Drop-In Cartridge (`.zip` Pack for New / Community Games)
Drop a folder (or import a `.zip`) into `%LOCALAPPDATA%\LANForge\games\<game-id>\` containing:
```json
{
  "id": "my-new-game",
  "title": "My New LAN Game",
  "version": "1.0.0",
  "author": "YourName",
  "category": "action",
  "slogan": "SHORT AD TAGLINE.",
  "pitch": "Two-sentence description.",
  "minPlayers": 1,
  "maxPlayers": 10,
  "modes": ["Free-for-All", "Teams"],
  "entryHtml": "index.html"
}
```
External cartridges mount inside `ActiveLobbyView` via the sandboxed `lanforge-game://` protocol and communicate over `window.parent.postMessage`:
- **Receive from Hub:**
  - `{ type: 'lanforge:init', roomId, gameId, mode, isHost, selfId, selfName, players, settings }`
  - `{ type: 'lanforge:game-packet', fromId, fromName, payload }`
- **Send to Hub:**
  - `{ type: 'lanforge:ready' }`
  - `{ type: 'lanforge:send-game-packet', payload }`

## 2. Host-Authoritative LAN Protocol Standard
- **Inputs (Client -> Host):** Send compact input bitmasks / aim angles at `30–60 Hz` only when changed or every `50ms` heartbeat.
- **Snapshots (Host -> All):** Broadcast compact numeric arrays/objects at `20–30 Hz` (LAN Wi-Fi RTT is `1–5 ms`, giving buttery-smooth gameplay even with 10 players).
- **Client Interpolation:** Buffer the last 2 host snapshots (~45 ms) and lerp positions/angles at `requestAnimationFrame` (`60–144 Hz`).
- **1–10 Player Guarantee:** Every game MUST be immediately fun for **1 player** (solo + AI bots or solo time trial) and gracefully scale arena size, spawns, teams, and HUD readability up to **10 players**.
- **Audio & Polish:** Synthesize punchy arcade SFX via native WebAudio API (`AudioContext`) with a mute toggle—zero heavy audio assets, tiny hot-delta patches!
