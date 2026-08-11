import { describe, expect, it } from 'vitest'
import { allocate } from './allocation'
import {
  comparePolicies,
  monteCarloCompare,
  monteCarloCompareAsync,
  runAutoSim,
} from './compare'
import { createStepDemand, createStochasticDemand } from './demand'
import { computeChainAnalytics, computeStageAnalytics } from './analytics'
import { computeMetrics, variance } from './metrics'
import {
  autoOrder,
  baseStockOrder,
  computeAutoOrder,
  holtOrder,
  minMaxOrder,
  passThroughOrder,
  sesOrder,
} from './policies'
import { createRng } from './rng'
import { createSim, getView, step } from './sim'
import type { SimState, StageState } from './types'
import { activeStages } from './stages'

function runWeeks(sim: SimState, weeks: number, order: number): SimState {
  let state = sim
  for (let i = 0; i < weeks; i++) {
    state = step(state, order)
  }
  return state
}

function baseStage(partial?: Partial<StageState>): StageState {
  return {
    inventory: 10,
    backorder: 2,
    backorderByDownstream: {},
    incomingShipments: [
      { qty: 3, delay: 1 },
      { qty: 3, delay: 2 },
    ],
    ordersInTransit: [
      { qty: 4, delay: 1 },
      { qty: 4, delay: 2 },
    ],
    lastDemand: 5,
    demandHistory: [5, 5, 5],
    orderPlaced: 0,
    shipped: 0,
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

describe('monteCarloCompareAsync', () => {
  it('matches the sync result and reports progress', async () => {
    const scenario = {
      horizon: 10,
      seed: 7,
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      demandNoise: 0,
      retailerCount: 1,
    }
    const progress: number[] = []
    const result = await monteCarloCompareAsync(
      scenario,
      'baseStock',
      'passThrough',
      3,
      { onProgress: (done) => progress.push(done) },
    )
    expect(result).toEqual(
      monteCarloCompare(scenario, 'baseStock', 'passThrough', 3),
    )
    expect(progress).toEqual([1, 2, 3])
  })

  it('returns null when cancelled', async () => {
    const signal = { aborted: false }
    const promise = monteCarloCompareAsync(
      { horizon: 20, seed: 1, baseDemand: 4, retailerCount: 1 },
      'baseStock',
      'movingAverage',
      50,
      { signal },
    )
    signal.aborted = true
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(await promise).toBeNull()
  })
})

describe('createStepDemand', () => {
  it('steps up after the configured week', () => {
    const demand = createStepDemand(10, 4, 8, 5)
    expect(demand.slice(0, 5)).toEqual([4, 4, 4, 4, 4])
    expect(demand.slice(5)).toEqual([8, 8, 8, 8, 8])
  })
})

describe('stochastic demand', () => {
  it('is reproducible for the same seed', () => {
    const a = createStochasticDemand(20, 4, 8, 5, 1.5, 0.3, createRng(99))
    const b = createStochasticDemand(20, 4, 8, 5, 1.5, 0.3, createRng(99))
    const c = createStochasticDemand(20, 4, 8, 5, 1.5, 0.3, createRng(100))
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
  })
})

describe('shipment lead time', () => {
  it('delivers factory production into inventory after shipping lead time', () => {
    let sim = createSim({
      horizon: 10,
      orderLeadTime: 1,
      shippingLeadTime: 2,
      safetyBuffer: 0,
      initialInventory: 0,
      playerRole: 'factory',
      demand: Array(10).fill(0),
      leadTimeJitter: 0,
      factoryCapacity: null,
    })

    for (const id of activeStages(1)) {
      sim.stages[id]!.incomingShipments = []
      sim.stages[id]!.ordersInTransit = []
      sim.stages[id]!.inventory = 0
    }

    sim = step(sim, 7)
    expect(sim.stages.factory!.ordersInTransit).toEqual([
      { qty: 7, delay: 1 },
    ])

    sim = step(sim, 0)
    expect(
      sim.stages.factory!.incomingShipments.some(
        (lot) => lot.qty === 7 && lot.delay === 2,
      ),
    ).toBe(true)

    sim = step(sim, 0)
    expect(sim.stages.factory!.inventory).toBe(0)

    sim = step(sim, 0)
    expect(sim.stages.factory!.received).toBe(7)
    expect(sim.stages.factory!.inventory).toBe(7)
  })
})

describe('factory capacity', () => {
  it('queues production beyond capacity', () => {
    let sim = createSim({
      horizon: 8,
      orderLeadTime: 1,
      shippingLeadTime: 1,
      playerRole: 'factory',
      demand: Array(8).fill(0),
      factoryCapacity: 5,
      overtimeEnabled: false,
      initialInventory: 0,
      leadTimeJitter: 0,
      safetyBuffer: 0,
    })

    for (const id of activeStages(1)) {
      sim.stages[id]!.incomingShipments = []
      sim.stages[id]!.ordersInTransit = []
      sim.stages[id]!.inventory = 0
      sim.stages[id]!.productionQueue = 0
    }

    sim = step(sim, 12) // place 12
    sim = step(sim, 0) // matures → produce 5, queue 7
    expect(sim.stages.factory!.productionQueue).toBe(7)
    expect(sim.stages.factory!.capacityShortfall).toBe(7)
    expect(
      sim.stages.factory!.incomingShipments.some((l) => l.qty === 5),
    ).toBe(true)
  })

  it('uses overtime when enabled instead of queueing', () => {
    let sim = createSim({
      horizon: 8,
      orderLeadTime: 1,
      shippingLeadTime: 1,
      playerRole: 'factory',
      demand: Array(8).fill(0),
      factoryCapacity: 5,
      overtimeEnabled: true,
      overtimeCostPerUnit: 2,
      initialInventory: 0,
      leadTimeJitter: 0,
      safetyBuffer: 0,
    })

    for (const id of activeStages(1)) {
      sim.stages[id]!.incomingShipments = []
      sim.stages[id]!.ordersInTransit = []
      sim.stages[id]!.inventory = 0
      sim.stages[id]!.productionQueue = 0
    }

    sim = step(sim, 12)
    sim = step(sim, 0)
    expect(sim.stages.factory!.productionQueue).toBe(0)
    expect(sim.stages.factory!.overtimeUnits).toBe(7)
    expect(sim.stages.factory!.overtimeCost).toBe(14)
  })
})

describe('ordering cost', () => {
  it('charges fixed + per-unit ordering cost', () => {
    let sim = createSim({
      horizon: 3,
      playerRole: 'retailer-1',
      demand: [4, 4, 4],
      orderCostFixed: 1,
      orderCostPerUnit: 0.5,
    })
    sim = step(sim, 10)
    expect(sim.stages['retailer-1']!.orderingCost).toBe(6)
  })
})

describe('multiplayer hot-seat', () => {
  it('accepts per-role orders for multiple humans', () => {
    let sim = createSim({
      horizon: 3,
      humanRoles: ['retailer-1', 'wholesaler'],
      playerNames: { 'retailer-1': 'Ada', wholesaler: 'Ben' },
      demand: [4, 4, 4],
    })
    sim = step(sim, {
      orders: { 'retailer-1': 11, wholesaler: 22 },
    })
    expect(sim.stages['retailer-1']!.orderPlaced).toBe(11)
    expect(sim.stages.wholesaler!.orderPlaced).toBe(22)
    expect(getView(sim).humanRoles).toEqual(['retailer-1', 'wholesaler'])
  })
})

describe('allocation', () => {
  it('splits proportionally', () => {
    const result = allocate(
      10,
      [
        { id: 'retailer-1', qty: 6 },
        { id: 'retailer-2', qty: 4 },
      ],
      'proportional',
    )
    expect(result['retailer-1'] + result['retailer-2']).toBe(10)
    expect(result['retailer-1']).toBe(6)
    expect(result['retailer-2']).toBe(4)
  })

  it('fills priority order', () => {
    const result = allocate(
      5,
      [
        { id: 'retailer-1', qty: 4 },
        { id: 'retailer-2', qty: 4 },
      ],
      'priority',
    )
    expect(result['retailer-1']).toBe(4)
    expect(result['retailer-2']).toBe(1)
  })
})

describe('multi-retailer', () => {
  it('creates independent retailer stages', () => {
    const sim = createSim({
      retailerCount: 3,
      horizon: 10,
      factoryCapacity: 14,
    })
    expect(Object.keys(sim.stages)).toContain('retailer-1')
    expect(Object.keys(sim.stages)).toContain('retailer-3')
    expect(sim.config.demands['retailer-2']?.length).toBe(10)
  })
})

describe('backorders', () => {
  it('accumulates backorder when demand exceeds inventory', () => {
    let sim = createSim({
      horizon: 5,
      orderLeadTime: 2,
      shippingLeadTime: 2,
      initialInventory: 2,
      playerRole: 'retailer-1',
      demand: [5, 0, 0, 0, 0],
      safetyBuffer: 0,
      leadTimeJitter: 0,
    })

    for (const id of activeStages(1)) {
      sim.stages[id]!.incomingShipments = []
      sim.stages[id]!.ordersInTransit = []
      sim.stages[id]!.inventory = id === 'retailer-1' ? 2 : 0
    }

    sim = step(sim, 0)
    expect(sim.stages['retailer-1']!.shipped).toBe(2)
    expect(sim.stages['retailer-1']!.backorder).toBe(3)
    expect(sim.stages['retailer-1']!.stockoutCost).toBe(3)
  })
})

describe('player vs auto mix', () => {
  it('uses the player order only for the chosen role', () => {
    let sim = createSim({
      horizon: 3,
      playerRole: 'wholesaler',
      demand: [4, 4, 4],
      safetyBuffer: 2,
    })

    sim = step(sim, 99)
    expect(sim.stages.wholesaler!.orderPlaced).toBe(99)
    expect(sim.stages['retailer-1']!.orderPlaced).not.toBe(99)
    expect(sim.stages.distributor!.orderPlaced).not.toBe(99)
    expect(sim.stages.factory!.orderPlaced).not.toBe(99)
  })
})

describe('policies', () => {
  it('orders up to the base-stock target', () => {
    expect(autoOrder(baseStage(), 4, 2)).toBe(5)
  })

  it('pass-through mirrors last demand', () => {
    expect(passThroughOrder(baseStage({ lastDemand: 11 }))).toBe(11)
  })

  it('moving average uses recent demand history', () => {
    const stage = baseStage({
      lastDemand: 20,
      demandHistory: [4, 4, 4, 4],
      inventory: 0,
      backorder: 0,
      incomingShipments: [],
      ordersInTransit: [],
    })
    expect(computeAutoOrder(stage, 'movingAverage', 4, 0, 4)).toBe(20)
  })

  it('ses smooths its forecast across weeks', () => {
    const stage = baseStage({ lastDemand: 10, sesForecast: undefined })
    // First week: no prior forecast, so forecast = lastDemand = 10.
    expect(sesOrder(stage, 4, 2, 0.5)).toBe(
      baseStockOrder(stage, 10, 4, 2),
    )
    // Next week demand drops to 6: forecast = 0.5*6 + 0.5*10 = 8.
    const s2: StageState = { ...stage, lastDemand: 6 }
    expect(sesOrder(s2, 4, 2, 0.5)).toBe(baseStockOrder(s2, 8, 4, 2))
    expect(s2.sesForecast).toBe(8)
  })

  it('minMax orders batches only below the reorder point', () => {
    const stocked = baseStage({ lastDemand: 4, inventory: 10, backorder: 0 })
    // position = 10 + 0 = 10 > s = 4*3+2 = 14 → no order.
    expect(minMaxOrder(stocked, 2, 2, 12)).toBe(0)
    const empty = baseStage({
      lastDemand: 4,
      inventory: 0,
      backorder: 0,
      incomingShipments: [],
      ordersInTransit: [],
    })
    // position 0 ≤ 14 → order up to s + batch = 26.
    expect(minMaxOrder(empty, 2, 2, 12)).toBe(26)
  })

  it('holt tracks level and trend', () => {
    const stage = baseStage({ lastDemand: 4 })
    // alpha = 1: level = demand, trend = 0 → forecast 4.
    expect(holtOrder(stage, 2, 2, 1)).toBe(
      baseStockOrder({ ...stage, holtLevel: 4, holtTrend: 0 }, 4, 2, 2),
    )
    // Rising demand 4 → 8: trend = 0.5 * (8 - 4) = 2 at alpha 1.
    const s2: StageState = { ...stage, lastDemand: 8 }
    expect(holtOrder(s2, 2, 2, 1)).toBe(
      baseStockOrder({ ...s2, holtLevel: 8, holtTrend: 2 }, 10, 2, 2),
    )
  })

  it('shared demand feeds NPC orders (visibility)', () => {
    const mk = (visibility: 'local' | 'retailer') =>
      runAutoSim({
        horizon: 20,
        seed: 5,
        baseDemand: 4,
        steppedDemand: 8,
        stepWeek: 5,
        demandNoise: 0,
        retailerCount: 1,
        policy: 'passThrough',
        visibility,
      })
    const local = mk('local')
    const shared = mk('retailer')
    const localFactory = local.history.map(
      (h) => h.stages.factory?.orderPlaced ?? 0,
    )
    const sharedFactory = shared.history.map(
      (h) => h.stages.factory?.orderPlaced ?? 0,
    )
    expect(sharedFactory).not.toEqual(localFactory)
    // With sharing, pass-through at the factory mirrors customer demand exactly.
    shared.history.forEach((h) => {
      expect(h.stages.factory?.orderPlaced).toBe(h.customerDemand)
    })
  })

  it('lost sales drops a fraction of unmet demand', () => {
    const mk = (stockoutModel: 'backorder' | 'lostSales') => {
      let sim = createSim({
        horizon: 3,
        baseDemand: 4,
        steppedDemand: 4,
        stepWeek: 99,
        demandNoise: 0,
        demandRho: 0,
        initialInventory: 0,
        retailerCount: 1,
        playerRole: 'retailer-1',
        stockoutModel,
        lostSalesFraction: 0.5,
      })
      // Drop the seeded steady-state pipeline so nothing arrives in week 1.
      sim.stages['retailer-1']!.incomingShipments = []
      sim.stages['retailer-1']!.ordersInTransit = []
      sim = step(sim, 0)
      return sim.stages['retailer-1']!
    }
    const backordered = mk('backorder')
    expect(backordered.backorder).toBe(4)
    expect(backordered.lostUnits).toBe(0)

    const lost = mk('lostSales')
    expect(lost.lostUnits).toBe(2)
    expect(lost.backorder).toBe(2)
  })

  it('lost units flow into chain analytics', () => {
    let sim = createSim({
      horizon: 5,
      baseDemand: 4,
      steppedDemand: 4,
      stepWeek: 99,
      demandNoise: 0,
      initialInventory: 0,
      retailerCount: 1,
      playerRole: 'retailer-1',
      stockoutModel: 'lostSales',
      lostSalesFraction: 0.5,
    })
    sim.stages['retailer-1']!.incomingShipments = []
    sim.stages['retailer-1']!.ordersInTransit = []
    while (!sim.done) sim = step(sim, 0)
    const chain = computeChainAnalytics(sim.history, sim.config)
    expect(chain.lostUnits).toBeGreaterThan(0)
    expect(computeStageAnalytics(sim.history, sim.config)['retailer-1']?.lostUnits).toBeGreaterThan(0)
  })
})

describe('metrics', () => {
  it('computes bullwhip ratios from history', () => {
    const run = runAutoSim({
      horizon: 20,
      policy: 'passThrough',
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
    })
    const metrics = computeMetrics(run.history)
    expect(metrics.customerDemandVariance).toBeGreaterThan(0)
    expect(metrics.stages.factory!.bullwhipRatio).toBeGreaterThan(0)
  })
})

describe('compare policies', () => {
  it('runs two policies on the same demand path', () => {
    const [a, b] = comparePolicies(
      {
        horizon: 25,
        baseDemand: 4,
        steppedDemand: 8,
        stepWeek: 5,
        seed: 7,
      },
      'baseStock',
      'passThrough',
    )
    expect(a.history.map((h) => h.customerDemand)).toEqual(
      b.history.map((h) => h.customerDemand),
    )
  })
})

describe('monte carlo', () => {
  it('aggregates cost stats across seeds', () => {
    const result = monteCarloCompare(
      {
        horizon: 20,
        baseDemand: 4,
        steppedDemand: 8,
        stepWeek: 5,
        demandNoise: 1,
        leadTimeJitter: 1,
        seed: 10,
        retailerCount: 2,
        factoryCapacity: 12,
      },
      'passThrough',
      'movingAverage',
      5,
    )
    expect(result.runs).toBe(5)
    expect(result.policies[0]!.totalCost.mean).toBeGreaterThan(0)
  })
})

describe('bullwhip shape', () => {
  it('amplifies order variance upstream after a demand step', () => {
    let sim = createSim({
      horizon: 35,
      playerRole: 'retailer-1',
      demand: createStepDemand(35, 4, 8, 5),
      safetyBuffer: 2,
      leadTimeJitter: 0,
    })

    for (let week = 0; week < 35; week++) {
      const demand = sim.config.demands['retailer-1']?.[week] ?? 4
      sim = step(sim, demand)
    }

    const view = getView(sim)
    const orders = (role: string) =>
      view.history.map((h) => h.stages[role]?.orderPlaced ?? 0)

    expect(variance(orders('factory'))).toBeGreaterThan(
      variance(orders('retailer-1')),
    )
  })
})

describe('horizon', () => {
  it('marks the sim done after the horizon', () => {
    const sim = runWeeks(
      createSim({ horizon: 3, demand: [4, 4, 4], playerRole: 'retailer-1' }),
      3,
      4,
    )
    expect(sim.done).toBe(true)
    expect(getView(sim).done).toBe(true)
  })
})

describe('teaching mode', () => {
  it('returns intro prompts at week 0', async () => {
    const { getTeachingPrompts } = await import('./teaching')
    const sim = createSim({ teachingMode: true, playerRole: 'retailer-1' })
    const prompts = getTeachingPrompts(getView(sim))
    expect(prompts.some((p) => p.id === 'intro')).toBe(true)
  })
})

describe('balance', () => {
  it('keeps classic pass-through total cost under bound', () => {
    const run = runAutoSim({
      horizon: 35,
      policy: 'passThrough',
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      retailerCount: 1,
      factoryCapacity: null,
      safetyBuffer: 2,
      leadTimeJitter: 0,
      demandNoise: 0,
    })
    expect(run.metrics.totalCost).toBeLessThan(10_000)
  })
})
