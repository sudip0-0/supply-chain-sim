# Supply Chain Sim

The beer game, rebuilt for the browser: solo play, hot-seat multiplayer on one
device, online rooms over Socket.IO with chat and spectator mode, policy
comparison with Monte Carlo, saved-run comparisons, animated replays, and a
rich debrief with bullwhip analytics, narrative insights, letter-grade
benchmarks, and local best-score leaderboards.

## Quick start

```bash
npm install
npm run dev:all        # web (Vite :5173) + API (Socket.IO :3001) together
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server only (no rooms) |
| `npm run dev:server` | Socket.IO server only (:3001) |
| `npm run dev:all` | Both, concurrently |
| `npm run build` | Type-check + bundle web + build server |
| `npm run lint` | oxlint |
| `npm run test` | Client unit/UI tests (vitest) |
| `npm run test:server` | Server room tests |
| `npm run test:all` | Everything |
| `npm run smoke` | Headless solo-run smoke (tsx) |
| `npm run smoke:online` | Two-client Socket.IO smoke against :3001 |
| `npm run smoke:features` | Chat + spectator + reconnect check against :3001 |
| `npm run e2e` | Playwright e2e against `npm run dev:all` |

## Architecture

```
src/engine/        Pure, deterministic simulation (no React, no I/O)
  sim.ts           Week pipeline: receive → mature orders → fulfill → cost → order
  demand.ts        5 demand patterns (step, seasonal, spike, random walk, custom)
  policies.ts      3 NPC ordering policies (base-stock, pass-through, moving avg)
  allocation.ts    3 rationing rules (proportional, priority, FIFO)
  analytics.ts     Bullwhip, fill rate, service level, fairness, benchmark grades
  compare.ts       Policy A/B + Monte Carlo (sync + async variants)
src/ui/            React app: Setup → Play → Debrief
src/net/           Typed Socket.IO protocol + useRoom hook
server/src/        Socket.IO room server (lobby, timers, kick, NPC takeover, GC)
src/persistence/   localStorage run library + CSV/JSON exporters
```

### Engine semantics (read before adding features)

- **Lead times**: an order placed at stage *s* arrives at the upstream stage
  after `orderLeadTime` weeks (order pipeline); goods then travel
  `shippingLeadTime` weeks (shipment pipeline). Total = both.
- **Cost model**: holding (per unit on hand), stockout (per unit backordered),
  ordering (fixed + per unit), overtime (per unit above factory capacity),
  expedite (per unit, lead time − 1).
- **Determinism**: a Mulberry32 PRNG seeded from `seed` drives demand
  generation and lead-time jitter. Same config → same run. Never use
  `Math.random` in the engine.
- **History**: `WeekSnapshot[]` on `SimState.history` stores cumulative costs
  per stage; analytics diff snapshots to get weekly deltas.

### Adding a policy

1. Add the id to `POLICIES` in `src/engine/types.ts`.
2. Implement the order formula in `src/engine/policies.ts` and add a label to
   `POLICY_LABELS`.
3. `runBenchmark` and Compare pick it up automatically.
4. Add a unit test in `src/engine/sim.test.ts`.

### Adding a demand pattern

1. Add the id to `DEMAND_PATTERNS` in `src/engine/types.ts`.
2. Add a generator in `src/engine/demand.ts` and wire it in
   `createDemandSeries` / `createRetailerDemands`.
3. Add a label in `src/ui/labels.ts` and a field group in
   `src/ui/setup/ScenarioFields.tsx`.

## Multiplayer protocol notes

- `room:state` broadcasts are **compact** (history stripped). Full history is
  delivered via `week:advanced` / `room:history`, cached client-side per
  `historyVersion`. Keep it that way — payloads grow every week.
- Abandoned rooms are swept 10 minutes after the last player disconnects
  (`sweepRooms`, 60s interval). One socket may hold up to 5 rooms.
- Mid-game joins are allowed as **spectators** (no role); role requests are
  rejected once the game starts.
- Chat lives in `room.chat` (capped at 100), delivered via `chat:history` on
  join and `chat:message` incrementally; system messages cover join/leave/kick/
  start/finish.
- Clients send `protocolVersion` on `room:create`; stale clients are rejected
  with a friendly refresh hint. Unknown socket events are logged, not fatal.
- Server errors pass through `server/src/errors.ts` so raw stack traces never
  reach the client.
- Rooms live in memory only; there is no persistence across server restarts.

## Testing tips

- Server room tests use fake timers for the turn timer; always call
  `__resetRoomsForTest()` in `afterEach`.
- The e2e script drives a real browser against `dev:all` — run it after
  changing the socket protocol.
- Saved runs in localStorage carry `schemaVersion`; migration happens in
  `runStore.readAll`, newer-schema runs are skipped rather than crashing.
- Scenario links (`#scenario=` base64url) and saved-run JSON both pass through
  `sanitizeScenarioForm` before touching state.
