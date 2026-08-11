# Supply Chain Sim — Improvement Plan

> Detailed plan generated from a full codebase review (engine, UI, server, persistence, tests, build).
> Current health: 37 tests passing · oxlint clean (8 warnings) · production build succeeds · no README · unused template assets present.

## Sprint progress

- ✅ **Sprint 1 (foundation)**: room GC + per-socket cap, compact/full broadcast split with `historyVersion`, async cancellable Monte Carlo, memoized hot paths, vendor chunking (main bundle 274→56 KB), README + CI, lint fully clean
- ✅ **Sprint 2 (teaching value)**: 3 new policies (SES, min-max s,S, Holt), information-sharing visibility modes, lost-sales model, narrative insight engine, animated run replay tab
- ✅ **Sprint 3 (multiplayer)**: mid-game spectator mode, in-room chat + system messages, auto-rejoin on reconnect/remount with role restore, shareable `#join=` links with seat links, room-leave wiring, `npm run smoke:features` regression script
- ✅ **Sprint 4 (UX)**: 4-card mode picker, preset cards with demand sparklines, per-retailer demand preview, drag-to-shape custom demand editor, confirm-End dialog, solo undo/redo, keyboard shortcuts (↑↓/E/Enter/U/R/Esc), live chain-cost meter, backorder + pipeline charts, legend toggling, FlowDiagram node popovers + expedite/overtime badges + player pulse, focus traps + Esc + tablist arrows + aria-live stepper, toast system, PWA (manifest + service worker)
- ✅ **Sprint 5 (analytics depth)**: compare saved runs (Library selection → head-to-head screen), scorecard PNG export, local best-score leaderboard per scenario, scenario sharing (`#scenario=` links + JSON import/export), wider CSV exports (fill rate, service level, factory utilization)
- ✅ **Phase 6 hygiene (done)**: README + CI, lint clean, schema versioning for saved runs with migration, socket protocol versioning with stale-client rejection, centralized server error surface, unknown-event logging, e2e extended to 10 checks

## Current architecture at a glance

| Layer | Location | Notes |
|---|---|---|
| Simulation engine | `src/engine/` | Pure, deterministic (seeded Mulberry32 RNG). `sim.ts` week pipeline, `demand.ts` (5 patterns), `policies.ts` (3 NPC policies), `allocation.ts` (3 rationing rules), `analytics.ts` (bullwhip, fill rate, fairness, letter-grade benchmarks), `compare.ts` (A/B + Monte Carlo) |
| UI | `src/ui/` | Setup → Play → Debrief flow, FlowDiagram, Recharts charts, hot-seat pass-around, teaching prompts, onboarding tour, run library |
| Multiplayer | `src/net/` + `server/src/` | Socket.IO rooms: lobby, seat claiming, turn timer, pause, kick, reconnect, 60s NPC takeover; fully typed shared protocol |
| Persistence | `src/persistence/` | localStorage run library + 4 CSV exporters + JSON export |
| Tests | `src/**/*.test.ts(x)`, `server/src/*.test.ts`, `scripts/e2e.ts` | 37 unit/UI tests + Playwright e2e + smoke scripts |

---

## Phase 1 · Correctness, robustness & performance (foundation)

### 1.1 Fix server room lifecycle leak — **high priority**
`server/src/rooms.ts` stores rooms in a module-level `Map` with **no expiry**. Rooms live forever after players leave; `disconnectTimers` and `timerHandle` leak too.

- Add room TTL (delete empty rooms after ~24h; sweep on an interval), clearing all timers on delete
- Add a per-socket room cap (e.g., 5 active rooms per socket) to prevent lobby spam
- Tests in `server/src/rooms.test.ts`: expiry + cleanup, cap enforcement

### 1.2 Stop re-sending full history on every broadcast — **high priority**
`server/src/rooms.ts` `toPublicState()` calls `getView()`, which embeds the **entire 35-week history** in every `room:state` broadcast (fires on every order submit, config change, timer event). That's ~100–200 KB serialized per socket per event, growing each week.

- Split payloads: `room:state` carries the compact view (week, stages, players, waitingOn, yourRole) **without** history; `week:advanced` carries the full view + history (clients already listen to both)
- Add a `historyVersion` counter; clients request the history once per version
- Biggest single win for slow classroom Wi-Fi

### 1.3 Make Monte Carlo non-blocking — **high priority**
`monteCarloCompare()` (up to 200 runs) executes synchronously on the main thread in `Game.runCompare()` → multi-second UI freeze.

- Time-slice with an async generator (`await` between runs + progress bar) or move to a Web Worker (engine is already pure and portable)
- Show progress in CompareScreen: "Run 34 / 200…"

### 1.4 Memoize hot-path computations
- `src/ui/RunLibrary.tsx` calls `listRuns()` (localStorage parse) on **every render** of SetupScreen — wrap in `useMemo` keyed on `refreshKey`
- `src/ui/Charts.tsx` / `src/ui/screens/DebriefScreen.tsx` build series arrays inline on every render — memoize with `useMemo`
- `src/engine/metrics.ts` `computeMetrics` runs per `getView()` call — fine at 35 weeks; add a benchmark guard if horizon caps are raised

### 1.5 Reduce bundle & clean template leftovers
- Recharts chunk is **406 KB (118 KB gzip)** — try subpath imports (`recharts/es6/...`) or migrate to a lighter chart lib; at minimum use `manualChunks` to split it
- Delete unused assets: `src/assets/react.svg`, `src/assets/vite.svg`, `src/assets/hero.png`, `public/icons.svg`
- `index.html`: add meta description, theme-color, preconnect

---

## Phase 2 · Engine & gameplay features

### 2.1 New NPC policies (strengthens Compare + benchmark value)
Add to `src/engine/policies.ts` + `POLICIES` in `src/engine/types.ts`:

- **Exponential smoothing (SES)** — classic bullwhip-damping policy, α configurable
- **Min-max (s, S)** — batch ordering when inventory drops below reorder point (teaches the batch-order bullwhip)
- **Holt trend** — order-up-to with trend extrapolation (bonus)

`runBenchmark` iterates `POLICIES`, so Compare and Debrief pick these up automatically.

### 2.2 Information-sharing mode (classic teaching variant)
Add `visibility: 'local' | 'retailer' | 'full'` to `SimConfig`:

- `local` (default): current behavior
- `retailer`: NPCs compute base-stock from actual end-customer demand instead of their own observed orders
- `full`: players see downstream demand at each stage
- UI toggle in `ScenarioFields`; Debrief gains a visibility-axis comparison (bullwhip vs visibility)

### 2.3 Lost-sales option
Add `stockoutModel: 'backorder' | 'lostSales'` + `lostSalesFraction`:

- When a retailer can't fill, a fraction of unmet demand disappears instead of accumulating as backorder
- Teaches service-level tradeoffs; `computeChainAnalytics` already computes `totalUnmet` — wire it in

### 2.4 More demand patterns
- **Trend + seasonal** (additive/multiplicative), **double spike** (promotion), **regime switch** (level changes mid-run)
- Each gets a label + field group in `ScenarioFields` (pattern list is already data-driven)

### 2.5 Sim UX features
- **Step back / undo one week** in solo play (small undo stack of `SimState` in `Game.tsx`) — "what if I had ordered 6?"
- **Spoilage / perishable** toggle (inventory older than N weeks expires) — food-chain lessons
- **Per-stage capacity** (not just factory) — extend `factoryCapacity` to `capacity: Record<StageId, number | null>`

### 2.6 Scenario sharing
- Serialize `ScenarioForm` to a URL hash (`#scenario=...` base64) on Setup; parse on load
- Import/export scenario JSON buttons next to presets
- Lets teachers hand out exact scenarios; pairs with the Debrief "Share" button

---

## Phase 3 · Online multiplayer

### 3.1 Spectator mode — **high value, low cost**
Unassigned players in a playing room currently see almost nothing. Add `spectator` support: guests without a role get the full read-only view (charts + flow + debrief at end). Important for classrooms with 1 device per role + 1 teacher view.

### 3.2 In-room chat + host announcements
- Minimal `chat:send` / `chat:message` socket events (last 100 messages, no persistence)
- Host gets an "Announcement" button; auto-messages on join/leave/kick/timer-expiry (server already emits `player:left`)

### 3.3 Reconnect UX
- `useRoom` reconnects silently, but submitted state can desync — add an explicit `room:rejoin` emit so the server re-syncs `pending` if the player was mid-turn
- Show a "Reconnecting…" banner (partially exists via `conn-chip`) with the last-known week preserved

### 3.4 Host quality-of-life
- Pre-game lobby peek: host sees demand preview + estimated NPC costs before starting
- Per-player submit indicators with colors/avatars; player-by-player timer (extends existing turn timer)
- Surface clear errors instead of silent failures on invalid config changes during play

### 3.5 Room code UX
- "Copy link" that encodes `{code, name}` in the URL (`#join=CODE`) so the lobby auto-joins
- Auto-claim: join links with a requested role pass it through `joinRoom(requestedRole)`

---

## Phase 4 · Debrief & analytics depth

### 4.1 Narrative insight engine
New `src/engine/insights.ts` converting `RunAnalytics` into ranked, human sentences:

- "Your factory order variance was 3.4× demand — the whip is mostly generated at the wholesaler."
- "You spent 38% of chain cost on stockouts in weeks 12–18; a safety buffer of 4 would have covered the peak."
- "Expediting cost $X but saved Y backorder weeks — net benefit $Z."

Rendered as a "What happened" card at the top of the Debrief summary tab; also copyable as a plain-text share summary.

### 4.2 Run replay (animated playback) — **signature feature**
- `ReplayPlayer` component over a `SavedRun`: plays `history` week-by-week with FlowDiagram animating lots, inventory bars, and a running cost counter
- Play/pause/scrub/1×–8× speed; available from Library and Debrief
- Engine already stores everything needed in `WeekSnapshot` — pure UI addition

### 4.3 Compare saved runs
- In RunLibrary, select 2 runs → side-by-side Debrief overlay (reuse `CompareCharts` + cumulative-cost chart from `DebriefScreen`)

### 4.4 Exports
- Debrief "Copy summary" (plain text) + "Export PNG" of the scorecard (SVG serialization, no new deps)
- Add `factory_utilization`, `fill_rate`, `service_level` columns to `historyToWideCsv`

### 4.5 Player leaderboard (local)
- Persist best-cost-per-scenario-hash in localStorage; show "Best for this scenario: 214 (you: 238)" on Debrief

---

## Phase 5 · UI/UX overhaul

### 5.1 Setup screen
- Replace mode tabs + flat accordions with a **4-card mode picker** (Solo / Multiplayer / Online / Compare), each card with a 1-line description + key settings inline; keep advanced knobs in accordions
- Presets → styled cards with mini demand sparkline preview (reuse `DemandSparkline`)
- Demand preview shows sparklines for **all** retailers with per-retailer colors (currently retailer 1 only)
- Custom demand editor: drag points on the sparkline instead of 35 number inputs

### 5.2 Play screen
- **Confirm before End** ("End run? Unsaved progress is lost" — offer Save)
- **Week timeline scrubber** (back/forward through local history in solo)
- Live cost meter: cumulative cost + projected finish vs benchmark line during play
- Backorder + pipeline mini-charts alongside Inventory/Orders
- Keyboard shortcuts: `↑/↓` order, `Enter` advance, `E` expedite, `U` undo — with a shortcut hint chip
- Legend toggling (click stage name to show/hide its series in Recharts)

### 5.3 FlowDiagram upgrade
- Animate lot movement between nodes (extend existing CSS transitions) with quantity labels on arrows
- Click a node → detail popover (demand history mini-chart, costs)
- Highlight the player's node with a pulsing ring; show expedite ⚡ and overtime 🕒 badges

### 5.4 Accessibility (audit-driven pass)
- `OnboardingTour` / `Modal`: focus trap, Esc to close, focus restore, `aria-labelledby`
- Tabs: arrow-key navigation, `aria-controls`, `role="tabpanel"`
- Stepper: `aria-live` on value; color-independent status (icons + text, not just color)
- Add `:focus-visible` styles everywhere (currently only inputs have focus styles)

### 5.5 Polish
- Toast system (replaces `savedMessage` text) with success/error variants
- Progress bar for online turns (in addition to the timer ring)
- Mobile: full-bleed flow diagram on small screens, larger touch targets
- PWA: manifest + tiny service worker so classroom tablets can install offline (charts still work; online mode degrades gracefully)

---

## Phase 6 · Engineering hygiene

| Item | Detail |
|---|---|
| **README.md** | Setup (`npm run dev:all`), architecture map, engine semantics (lead-time model, cost model), how to add a policy/pattern, test commands |
| **CI** | GitHub Action: `npm run lint && npm run test:all && npm run build` on PR |
| **Schema versioning** | `RUN_STORE_KEY` + `SavedRun.schemaVersion` with a migration function (protects existing localStorage runs when config grows) |
| **Protocol evolution** | Explicit protocol version on `room:create`; log-and-ignore unknown events server-side |
| **Error surface** | Central `errors.ts` with user-facing messages (server currently sends raw `err.message`, e.g. "Cannot read properties of undefined") |
| **Tests** | Add: policy math (SES, s,S), information-sharing determinism, room TTL, spectator payload, undo-stack, insight-engine unit tests; extend `scripts/e2e.ts` with a two-browser online test |
| **Lint cleanup** | Fix `only-export-components` warnings in `chartTheme.tsx`, `OnboardingTour.tsx`, `components/index.tsx`; fix `exhaustive-deps` warning in `useRoom.ts` (timer interval effect) |
| **Vite config** | `manualChunks` (react / recharts / socket.io), `reportCompressedSize` |

---

## Suggested execution order

1. **Sprint 1 (foundation)**: 1.1 room GC, 1.2 broadcast payload split, 1.3 async Monte Carlo, 1.4 memoization, 1.5 bundle/assets, 6.x CI + README + lint fixes
2. **Sprint 2 (teaching value)**: 2.1 policies, 2.2 information sharing, 2.3 lost sales, 4.1 insights, 4.2 replay
3. **Sprint 3 (multiplayer)**: 3.1 spectator, 3.2 chat, 3.3 reconnect, 3.5 join links
4. **Sprint 4 (UX)**: 5.1 setup redesign, 5.2 play-screen upgrades, 5.3 flow diagram, 5.4 a11y, 5.5 polish + PWA
5. **Sprint 5 (analytics depth)**: 4.3–4.5, 2.5 undo/scrub, 2.6 scenario sharing

## Highest impact per effort

| Change | Effort | Impact |
|---|---|---|
| 1.2 Broadcast payload split | S | Large (network, classroom Wi-Fi) |
| 1.1 Room GC | S | Medium (server memory, long-running host) |
| 1.3 Async Monte Carlo | S | Medium (UI freeze) |
| 3.1 Spectator mode | S | Large (classroom utility) |
| 4.2 Run replay | M | Large (signature feature) |
| 5.2 Undo + confirm-End | S | Large (trust in the game) |
