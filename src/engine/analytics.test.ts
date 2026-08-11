import { describe, expect, it } from 'vitest'
import {
  analyzeRun,
  buildWeeklySeries,
  computeChainAnalytics,
  computeStageAnalytics,
  runBenchmark,
} from './analytics'
import { runAutoSim } from './compare'
import { generateInsights } from './insights'
import { createSim, step } from './sim'
import type { SimConfig, StageState, WeekSnapshot } from './types'
import { activeStages } from './stages'

function baseStage(partial?: Partial<StageState>): StageState {
  return {
    inventory: 10,
    backorder: 0,
    backorderByDownstream: {},
    incomingShipments: [],
    ordersInTransit: [],
    lastDemand: 4,
    demandHistory: [4],
    orderPlaced: 4,
    shipped: 4,
    received: 0,
    holdingCost: 0,
    stockoutCost: 0,
    orderingCost: 0,
    overtimeCost: 0,
    expediteCost: 0,
    productionQueue: 0,
    capacityShortfall: 0,
    overtimeUnits: 0,
    expedited: false,
    lostUnits: 0,
    ...partial,
  }
}

function snap(
  week: number,
  stages: Record<string, StageState>,
  customerDemand = 4,
): WeekSnapshot {
  return {
    week,
    customerDemand,
    customerDemandByRetailer: { 'retailer-1': customerDemand },
    stages,
    factoryProduced: 0,
    factoryOvertime: 0,
    factoryCapacity: null,
  }
}

describe('buildWeeklySeries', () => {
  it('diffs cumulative costs into weekly totals that reconstruct the cumulative', () => {
    const history: WeekSnapshot[] = [
      snap(1, {
        'retailer-1': baseStage({
          holdingCost: 5,
          stockoutCost: 2,
          orderingCost: 1,
        }),
        factory: baseStage({ holdingCost: 3 }),
      }),
      snap(2, {
        'retailer-1': baseStage({
          holdingCost: 12,
          stockoutCost: 5,
          orderingCost: 3,
        }),
        factory: baseStage({ holdingCost: 8, overtimeCost: 4 }),
      }),
    ]

    const weekly = buildWeeklySeries(history)
    expect(weekly).toHaveLength(2)

    expect(weekly[0]!.stages['retailer-1']!.costs).toEqual({
      holding: 5,
      stockout: 2,
      ordering: 1,
      overtime: 0,
      expedite: 0,
    })
    expect(weekly[1]!.stages['retailer-1']!.costs).toEqual({
      holding: 7,
      stockout: 3,
      ordering: 2,
      overtime: 0,
      expedite: 0,
    })
    expect(weekly[1]!.stages.factory!.costs).toEqual({
      holding: 5,
      stockout: 0,
      ordering: 0,
      overtime: 4,
      expedite: 0,
    })

    // Weekly chain totals reconstruct final cumulative
    expect(weekly[1]!.cumulativeChainCost).toBeCloseTo(
      12 + 5 + 3 + 8 + 4,
      5,
    )
  })
})

describe('computeStageAnalytics', () => {
  it('computes fill rate on a known stockout fixture', () => {
    const history: WeekSnapshot[] = [
      snap(1, {
        'retailer-1': baseStage({
          lastDemand: 10,
          shipped: 6,
          backorder: 4,
          inventory: 0,
        }),
      }),
      snap(2, {
        'retailer-1': baseStage({
          lastDemand: 10,
          shipped: 10,
          backorder: 0,
          inventory: 2,
        }),
      }),
    ]

    const stages = computeStageAnalytics(history)
    expect(stages['retailer-1']!.fillRate).toBeCloseTo(16 / 20, 5)
    expect(stages['retailer-1']!.serviceLevel).toBeCloseTo(0.5, 5)
    expect(stages['retailer-1']!.longestStockoutStreak).toBe(1)
    expect(stages['retailer-1']!.peakBacklog).toBe(4)
  })

  it('reports echelon amplification on a synthetic whip', () => {
    // Downstream (retailer) orders steady; factory whips
    const history: WeekSnapshot[] = []
    for (let w = 1; w <= 8; w++) {
      history.push(
        snap(
          w,
          {
            'retailer-1': baseStage({ orderPlaced: 4 }),
            wholesaler: baseStage({ orderPlaced: 4 + (w % 2) }),
            distributor: baseStage({ orderPlaced: 4 + (w % 3) }),
            factory: baseStage({ orderPlaced: w * 3 }),
          },
          4,
        ),
      )
    }

    const stages = computeStageAnalytics(history, { retailerCount: 1 })
    expect(stages['retailer-1']!.echelonAmplification).toBeNull()
    expect(stages.factory!.echelonAmplification).toBeGreaterThan(1)
    expect(stages.factory!.bullwhipRatio).toBeGreaterThan(1)
  })
})

describe('runBenchmark', () => {
  it('is deterministic under a fixed seed and reuses the run demands', () => {
    const human = runAutoSim({
      horizon: 12,
      seed: 7,
      policy: 'passThrough',
      demandNoise: 0,
      demandRho: 0,
      leadTimeJitter: 0,
      safetyBuffer: 4,
    })

    const config = {
      ...human.history[0]
        ? // reconstruct a full config via a fresh createSim with same seed/params
          createSim({
            horizon: 12,
            seed: 7,
            demandNoise: 0,
            demandRho: 0,
            leadTimeJitter: 0,
            safetyBuffer: 4,
            humanRoles: [],
            playerRole: null,
            policies: Object.fromEntries(
              activeStages(1).map((id) => [id, 'passThrough' as const]),
            ),
          }).config
        : ({} as SimConfig),
      demands: createSim({
        horizon: 12,
        seed: 7,
        demandNoise: 0,
        demandRho: 0,
        leadTimeJitter: 0,
        safetyBuffer: 4,
      }).config.demands,
    } as SimConfig

    // Ensure demands match the human run path
    const simWithDemands = createSim({
      horizon: 12,
      seed: 7,
      demandNoise: 0,
      demandRho: 0,
      leadTimeJitter: 0,
      safetyBuffer: 4,
      demands: config.demands,
      humanRoles: [],
      playerRole: null,
      policies: Object.fromEntries(
        activeStages(1).map((id) => [id, 'passThrough' as const]),
      ),
    })
    let state = simWithDemands
    while (!state.done) state = step(state, 0)

    const a = runBenchmark(state.config, state.history)
    const b = runBenchmark(state.config, state.history)
    expect(a).toEqual(b)
    expect(a.policies).toHaveLength(6)
    expect(a.grade).toMatch(/^[ABCDF]$/)

    // Base-stock counterfactual should match a direct runAutoSim with same demands
    const direct = runAutoSim({
      ...state.config,
      policy: 'baseStock',
      demands: state.config.demands,
      humanRoles: [],
      playerRole: null,
    })
    const base = a.policies.find((p) => p.policy === 'baseStock')!
    expect(base.totalCost).toBeCloseTo(direct.metrics.totalCost, 5)
  })
})

describe('analyzeRun', () => {
  it('returns weekly, stages, chain and benchmark', () => {
    const run = runAutoSim({
      horizon: 10,
      seed: 3,
      policy: 'baseStock',
      demandNoise: 0,
      leadTimeJitter: 0,
    })
    const sim = createSim({
      horizon: 10,
      seed: 3,
      demandNoise: 0,
      leadTimeJitter: 0,
    })
    const analytics = analyzeRun(run.history, {
      ...sim.config,
      demands: sim.config.demands,
    })
    expect(analytics.weekly.length).toBe(run.history.length)
    expect(analytics.chain.totalCost).toBeGreaterThan(0)
    expect(computeChainAnalytics(run.history).totalCost).toBe(
      analytics.chain.totalCost,
    )
    expect(analytics.benchmark.policies).toHaveLength(6)
  })
})

describe('generateInsights', () => {
  it('produces structured, capped insights for a finished run', () => {
    const partial = {
      horizon: 30,
      seed: 3,
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      demandNoise: 0,
      retailerCount: 1,
      policy: 'passThrough' as const,
    }
    const run = runAutoSim(partial)
    const config = createSim({
      horizon: partial.horizon,
      seed: partial.seed,
      baseDemand: partial.baseDemand,
      steppedDemand: partial.steppedDemand,
      stepWeek: partial.stepWeek,
      demandNoise: partial.demandNoise,
      retailerCount: partial.retailerCount,
      humanRoles: [],
      playerRole: null,
    }).config
    const analytics = analyzeRun(run.history, config)
    const insights = generateInsights(analytics, config)

    expect(insights.length).toBeGreaterThan(0)
    expect(insights.length).toBeLessThanOrEqual(6)
    for (const insight of insights) {
      expect(['good', 'warn', 'info']).toContain(insight.severity)
      expect(insight.title.length).toBeGreaterThan(0)
      expect(insight.body.length).toBeGreaterThan(0)
    }
  })

  it('is deterministic for the same run', () => {
    const run = runAutoSim({
      horizon: 15,
      seed: 9,
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      retailerCount: 1,
      policy: 'baseStock',
    })
    const config = createSim({
      horizon: 15,
      seed: 9,
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      retailerCount: 1,
      humanRoles: [],
      playerRole: null,
    }).config
    const a = generateInsights(analyzeRun(run.history, config), config)
    const b = generateInsights(analyzeRun(run.history, config), config)
    expect(a).toEqual(b)
  })
})
