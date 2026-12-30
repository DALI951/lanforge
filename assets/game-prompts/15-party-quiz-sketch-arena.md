# Game #15 — Party Quiz & Sketch Arena (Build Plan & Prompt)

## Copy-Paste Build Prompt
> Implement **Game #15: Party Quiz & Sketch Arena** (`id: '15-party-quiz-sketch-arena'`) inside LANForge following `assets/game-prompts/00-GAME-SDK-ARCHITECTURE.md`.
>
> **Core Vision:** High-energy TV-game-show party suite for **1 to 10 players** over local Wi-Fi combining **Live Sketch & Guess** (Pictionary), **Speed Trivia Showdown**, and **Split-Second Reflex Mini-Rounds** under one animated broadcast scoreboard!
>
> **Required Features:**
> 1. **3 Rotating Broadcast Round Types (Mixed or Individual Modes):**
>    - **Sketch & Guess (`settings.sketchSeconds`):** One player becomes the live Artist, picks 1 of 3 secret words (from a rich offline 250+ word bank across Movies, Objects, Animals, Games, Tech, Food — plus optional Host custom words when `settings.customWords` is ON!), and draws on a buttery-smooth HTML5 Canvas (color palette, 4 brush sizes, fill bucket, eraser, undo, clear) streamed in real time to all other PCs! Everyone else races to type the guess (with smart fuzzy-typo tolerance + progressive letter-hint reveals + faster guesses earn higher points + Artist earns points per correct guesser!).
>    - **Speed Trivia Blitz:** 4 vibrant answer tiles (`A / B / C / D` or `1 / 2 / 3 / 4` keyboard hotkeys!) from an offline 200+ question bank (Gaming, Science, Geography, Pop Culture, Logic) with a live draining 10-second multiplier bar + Streak Combo bonus!
>    - **Split-Second Reflex Showdown:** Fast surprise party micro-games between big rounds (*Don't Click on Red — Wait for Green!*, *Exact 5.00s Blind Stop-Watch!*, *Rapid Math Flash!*, *Simon Neon Sequence!*) where milliseconds decide the podium!
> 2. **1-Player Solo & AI Party Bots (1–9 Bots):**
>    - In Solo / small groups: Trivia & Reflex run as an exhilarating solo high-score / bot-rivalry TV show; during Sketch rounds, AI bots can either auto-sketch curated procedural vector strokes for the player to guess OR play as smart timed guessers reacting to stroke count!
> 3. **Modes & Settings Integration:**
>    - Modes: `Full Party Mix`, `Sketch & Guess Only`, `Speed Trivia Cup`, `Reflex Showdown`.
>    - Wire `settings.rounds`, `settings.sketchSeconds`, and `settings.customWords`.
> 4. **Animated TV-Show Scoreboard & Reactions:**
>    - Smooth animated rank-climb leaderboard between every round showing points gained (`+420`), streak flames, and clickable live emoji/sound reactions (`👏`, `🔥`, `😂`, `😮`) that float across everyone's screen!
>    - Grand Championship Confetti Podium at show end with funny awards (*Picasso*, *Human Wikipedia*, *Lightning Reflexes*).
> 5. **Host-Authoritative LAN Sync:** Host controls phase state machine (`pick-word` -> `active` -> `reveal` -> `scoreboard` -> `podium`), validates answers & exact reaction timestamps, and relays compact stroke delta arrays (`[x0,y0,x1,y1,colorIdx,size]`) so drawing feels instant across all 10 PCs on Wi-Fi!
>
> **Deliverables & Verification:**
> - Mount in `ActiveLobbyView`, update `shared/catalog.ts` (`moduleStatus: 'builtin'`).
> - Keep runtime `dependencies` unchanged, run `npm run build && npm run build:hot-patch && npm run test:hot-updater`.

---

## Engineering Plan Summary
- **Files to Create:** `src/games/15-party-quiz-sketch-arena/{types.ts,wordBank.ts,triviaBank.ts,simulation.ts,SketchCanvas.tsx,PartyShowStage.tsx}`
- **Visual Direction:** Vibrant neon broadcast studio (`#160B26` -> `#0B1224`), bold quiz answer tiles, crisp white-trimmed sketch easel, animated rank bars, and snappy game-show WebAudio buzzers & fanfare chimes.
