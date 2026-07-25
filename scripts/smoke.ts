import {
  createSim,
  getTeachingPrompts,
  getView,
  runAutoSim,
  step,
} from '../src/engine/index.ts'
import { historyToCsv } from '../src/persistence/exportCsv.ts'
import {
  clearRuns,
  listRuns,
  saveRun,
} from '../src/persistence/runStore.ts'

// mock localStorage for Node smoke
const memory = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => {
    memory.set(k, String(v))
  },
  removeItem: (k) => {
    memory.delete(k)
  },
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
}

clearRuns()

let sim = createSim({
  humanRoles: ['retailer-1', 'wholesaler'],
  playerNames: { 'retailer-1': 'Ada', wholesaler: 'Ben' },
  teachingMode: true,
  overtimeEnabled: true,
  factoryCapacity: 20,
  orderCostFixed: 1,
  seed: 42,
})

const intro = getTeachingPrompts(getView(sim))
sim = step(sim, {
  orders: { 'retailer-1': 6, wholesaler: 8 },
  expedite: { 'retailer-1': true },
})

for (let w = 1; w < sim.config.horizon; w++) {
  sim = step(sim, {
    orders: { 'retailer-1': 8, wholesaler: 8 },
  })
}

const view = getView(sim)
const saved = saveRun({
  label: 'Smoke run',
  kind: 'session',
  config: sim.config,
  history: view.history,
  metrics: view.metrics,
})

const csv = historyToCsv(view.history)
const classic = runAutoSim({
  horizon: 35,
  policy: 'passThrough',
  baseDemand: 4,
  steppedDemand: 8,
  stepWeek: 5,
})

if (
  !view.done ||
  intro.length === 0 ||
  !saved ||
  listRuns().length !== 1 ||
  csv.split('\n').length < 10 ||
  classic.metrics.totalCost >= 10_000
) {
  console.error('Smoke failed', {
    done: view.done,
    prompts: intro.length,
    saved: Boolean(saved),
    library: listRuns().length,
    csvLines: csv.split('\n').length,
    classicCost: classic.metrics.totalCost,
  })
  process.exit(1)
}

console.log(
  JSON.stringify(
    {
      ok: true,
      library: listRuns().length,
      csvLines: csv.split('\n').length,
      classicCost: classic.metrics.totalCost,
      sessionCost: view.metrics.totalCost,
    },
    null,
    2,
  ),
)

/*
Manual checklist (npm run dev:all):
1. Solo finish → Save → reload from Library → charts match
2. Export CSV opens with expected weeks×stages rows
3. Two browsers: host creates, guest joins, claim roles, both order, week advances once
4. Guest disconnect mid-week → host sees wait / NPC fill after 60s
5. Mobile width: pass-around interstitial hides previous seat
6. Onboarding appears once, dismiss sticks; Replay tour works
7. Capacity stress preset finishes with finite reasonable costs
*/
