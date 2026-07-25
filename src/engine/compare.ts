import { computeMetrics } from './metrics'
import { POLICY_LABELS } from './policies'
import { createSim, step } from './sim'
import { activeStages } from './stages'
import { aggregate, meanSeries } from './stats'
import type {
  MonteCarloCompareResult,
  PolicyKind,
  PolicyMonteCarlo,
  RunSummary,
  SimConfig,
} from './types'

/** Run a fully automatic simulation (no player). */
export function runAutoSim(
  partial: Partial<SimConfig> & { policy: PolicyKind },
): RunSummary {
  const { policy, ...rest } = partial
  const retailerCount = rest.retailerCount ?? 1
  const policies = Object.fromEntries(
    activeStages(retailerCount).map((id) => [id, policy]),
  )

  let sim = createSim({
    ...rest,
    playerRole: null,
    humanRoles: [],
    policies,
  })

  while (!sim.done) {
    sim = step(sim, 0)
  }

  return {
    id: `${policy}-${sim.config.seed}`,
    label: POLICY_LABELS[policy],
    policy,
    history: sim.history,
    metrics: computeMetrics(sim.history),
    seed: sim.config.seed,
  }
}

/** Compare two policies on the same scenario settings (single shared seed). */
export function comparePolicies(
  scenario: Partial<SimConfig>,
  policyA: PolicyKind,
  policyB: PolicyKind,
): [RunSummary, RunSummary] {
  const seed = scenario.seed ?? 42
  return [
    runAutoSim({ ...scenario, seed, policy: policyA }),
    runAutoSim({ ...scenario, seed, policy: policyB }),
  ]
}

function summarizePolicyRuns(
  policy: PolicyKind,
  runs: RunSummary[],
): PolicyMonteCarlo {
  const costs = runs.map((r) => r.metrics.totalCost)
  const bullwhips = runs.map(
    (r) => r.metrics.stages.factory?.bullwhipRatio ?? 0,
  )
  const finiteBullwhips = bullwhips.map((v) =>
    Number.isFinite(v) ? v : Number.MAX_SAFE_INTEGER / 4,
  )

  const medianCost = aggregate(costs).p50
  let representative = runs[0]!
  let bestDist = Infinity
  for (const run of runs) {
    const dist = Math.abs(run.metrics.totalCost - medianCost)
    if (dist < bestDist) {
      bestDist = dist
      representative = run
    }
  }

  return {
    policy,
    label: POLICY_LABELS[policy],
    runs: runs.length,
    totalCost: aggregate(costs),
    factoryBullwhip: aggregate(finiteBullwhips),
    meanFactoryOrders: meanSeries(
      runs.map((r) =>
        r.history.map((h) => h.stages.factory?.orderPlaced ?? 0),
      ),
    ),
    meanCustomerDemand: meanSeries(
      runs.map((r) => r.history.map((h) => h.customerDemand)),
    ),
    representative,
  }
}

export function monteCarloCompare(
  scenario: Partial<SimConfig>,
  policyA: PolicyKind,
  policyB: PolicyKind,
  runs: number,
): MonteCarloCompareResult {
  const n = Math.max(1, Math.floor(runs))
  const baseSeed = scenario.seed ?? 42
  const runsA: RunSummary[] = []
  const runsB: RunSummary[] = []

  for (let i = 0; i < n; i++) {
    const seed = baseSeed + i
    runsA.push(runAutoSim({ ...scenario, seed, policy: policyA }))
    runsB.push(runAutoSim({ ...scenario, seed, policy: policyB }))
  }

  return {
    runs: n,
    baseSeed,
    policies: [
      summarizePolicyRuns(policyA, runsA),
      summarizePolicyRuns(policyB, runsB),
    ],
  }
}
