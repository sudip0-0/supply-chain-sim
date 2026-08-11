import { runAutoSim } from './compare'
import { variance } from './metrics'
import { pipelineSum } from './pipeline'
import { POLICIES, type PolicyKind, type SimConfig, type WeekSnapshot } from './types'
import { isRetailer, linearDownstreamOf, retailerIds } from './stages'

export interface CostBuckets {
  holding: number
  stockout: number
  ordering: number
  overtime: number
  expedite: number
}

export interface StageWeekPoint {
  inventory: number
  backorder: number
  netInventory: number
  pipeline: number
  orderPlaced: number
  shipped: number
  lastDemand: number
  received: number
  fillRate: number
  costs: CostBuckets
  totalCost: number
  productionQueue: number
  capacityShortfall: number
  overtimeUnits: number
  expedited: boolean
}

export interface WeeklySeriesPoint {
  week: number
  customerDemand: number
  customerDemandByRetailer: Record<string, number>
  chainCost: CostBuckets
  chainTotalCost: number
  cumulativeChainCost: number
  factoryProduced: number
  factoryOvertime: number
  factoryCapacity: number | null
  factoryUtilization: number | null
  stages: Record<string, StageWeekPoint>
}

export interface StageAnalytics {
  role: string
  orderVariance: number
  /** orderVariance(stage) / orderVariance(downstream); null for retailers. */
  echelonAmplification: number | null
  /** bullwhip vs customer demand (same as metrics). */
  bullwhipRatio: number
  fillRate: number
  serviceLevel: number
  longestStockoutStreak: number
  avgInventory: number
  peakInventory: number
  peakBacklog: number
  peakOrderWeek: number | null
  peakOrderQty: number
  /** Weeks between this stage's peak order and customer demand peak. */
  phaseLag: number | null
  orderSmoothness: number
  expediteCount: number
  overtimeUnits: number
  capacityShortfall: number
  /** Units of end-customer demand lost at this stage (lost-sales model). */
  lostUnits: number
  totalCost: number
  costPerUnitDelivered: number
  costs: CostBuckets
}

export interface RetailerFairness {
  retailerId: string
  totalDemand: number
  totalShipped: number
  unmet: number
  shareOfUnmet: number
}

export interface ChainAnalytics {
  totalCost: number
  totalDemand: number
  totalDelivered: number
  totalUnmet: number
  /** Units of end-customer demand lost (lost-sales model). */
  lostUnits: number
  costPerUnitDelivered: number
  serviceLevel: number
  fillRate: number
  peakBacklog: number
  factoryBullwhip: number
  fairness: RetailerFairness[]
  costs: CostBuckets
}

export type BenchmarkGrade = 'A' | 'B' | 'C' | 'D' | 'F'

export interface PolicyBenchmark {
  policy: PolicyKind
  label: string
  totalCost: number
  delta: number
  pctVsHuman: number
  history: WeekSnapshot[]
}

export interface BenchmarkResult {
  humanCost: number
  policies: PolicyBenchmark[]
  best: PolicyBenchmark
  /** Percentage above (+) / below (-) the base-stock benchmark. */
  pctVsBaseStock: number
  grade: BenchmarkGrade
}

export interface RunAnalytics {
  weekly: WeeklySeriesPoint[]
  stages: Record<string, StageAnalytics>
  chain: ChainAnalytics
  benchmark: BenchmarkResult
}

const EMPTY_COSTS: CostBuckets = {
  holding: 0,
  stockout: 0,
  ordering: 0,
  overtime: 0,
  expedite: 0,
}

function costBuckets(stage: {
  holdingCost: number
  stockoutCost: number
  orderingCost: number
  overtimeCost: number
  expediteCost: number
}): CostBuckets {
  return {
    holding: stage.holdingCost,
    stockout: stage.stockoutCost,
    ordering: stage.orderingCost,
    overtime: stage.overtimeCost,
    expedite: stage.expediteCost,
  }
}

function diffCosts(curr: CostBuckets, prev: CostBuckets): CostBuckets {
  return {
    holding: curr.holding - prev.holding,
    stockout: curr.stockout - prev.stockout,
    ordering: curr.ordering - prev.ordering,
    overtime: curr.overtime - prev.overtime,
    expedite: curr.expedite - prev.expedite,
  }
}

function sumCosts(a: CostBuckets, b: CostBuckets): CostBuckets {
  return {
    holding: a.holding + b.holding,
    stockout: a.stockout + b.stockout,
    ordering: a.ordering + b.ordering,
    overtime: a.overtime + b.overtime,
    expedite: a.expedite + b.expedite,
  }
}

function totalOf(c: CostBuckets): number {
  return c.holding + c.stockout + c.ordering + c.overtime + c.expedite
}

function stageIdsFromHistory(history: WeekSnapshot[]): string[] {
  if (history.length === 0) return []
  return Object.keys(history[history.length - 1]!.stages)
}

/** Downstream stage for echelon amplification (first retailer for wholesaler). */
function amplificationDownstream(
  stageId: string,
  retailerCount: number,
): string | null {
  if (isRetailer(stageId)) return null
  if (stageId === 'wholesaler') {
    const ids = retailerIds(retailerCount)
    return ids[0] ?? null
  }
  return linearDownstreamOf(stageId)
}

function argmax(values: number[]): number | null {
  if (values.length === 0) return null
  let best = 0
  for (let i = 1; i < values.length; i++) {
    if (values[i]! > values[best]!) best = i
  }
  return best
}

function meanAbsDiff(values: number[]): number {
  if (values.length < 2) return 0
  let sum = 0
  for (let i = 1; i < values.length; i++) {
    sum += Math.abs(values[i]! - values[i - 1]!)
  }
  return sum / (values.length - 1)
}

function longestStreak(flags: boolean[]): number {
  let best = 0
  let cur = 0
  for (const f of flags) {
    if (f) {
      cur += 1
      if (cur > best) best = cur
    } else {
      cur = 0
    }
  }
  return best
}

function gradeFromPctAboveBest(pctAbove: number): BenchmarkGrade {
  if (pctAbove <= 5) return 'A'
  if (pctAbove <= 15) return 'B'
  if (pctAbove <= 30) return 'C'
  if (pctAbove <= 50) return 'D'
  return 'F'
}

/** Per-week series; costs are weekly deltas (snapshots store cumulative). */
export function buildWeeklySeries(history: WeekSnapshot[]): WeeklySeriesPoint[] {
  const stageIds = stageIdsFromHistory(history)
  const prevByStage = new Map<string, CostBuckets>()
  for (const id of stageIds) prevByStage.set(id, { ...EMPTY_COSTS })

  let cumulativeChainCost = 0
  const points: WeeklySeriesPoint[] = []

  for (const snap of history) {
    const stages: Record<string, StageWeekPoint> = {}
    let chainCost = { ...EMPTY_COSTS }

    for (const id of stageIds) {
      const stage = snap.stages[id]
      if (!stage) continue
      const cum = costBuckets(stage)
      const prev = prevByStage.get(id) ?? EMPTY_COSTS
      const weekly = diffCosts(cum, prev)
      prevByStage.set(id, cum)

      const demand = stage.lastDemand
      const fillRate = demand > 0 ? Math.min(1, stage.shipped / demand) : 1
      const pipeline =
        pipelineSum(stage.incomingShipments) +
        pipelineSum(stage.ordersInTransit)

      stages[id] = {
        inventory: stage.inventory,
        backorder: stage.backorder,
        netInventory: stage.inventory - stage.backorder,
        pipeline,
        orderPlaced: stage.orderPlaced,
        shipped: stage.shipped,
        lastDemand: demand,
        received: stage.received,
        fillRate,
        costs: weekly,
        totalCost: totalOf(weekly),
        productionQueue: stage.productionQueue,
        capacityShortfall: stage.capacityShortfall,
        overtimeUnits: stage.overtimeUnits,
        expedited: stage.expedited,
      }
      chainCost = sumCosts(chainCost, weekly)
    }

    const chainTotalCost = totalOf(chainCost)
    cumulativeChainCost += chainTotalCost

    let factoryUtilization: number | null = null
    if (snap.factoryCapacity != null && snap.factoryCapacity > 0) {
      factoryUtilization = Math.min(
        1.5,
        snap.factoryProduced / snap.factoryCapacity,
      )
    }

    points.push({
      week: snap.week,
      customerDemand: snap.customerDemand,
      customerDemandByRetailer: { ...snap.customerDemandByRetailer },
      chainCost,
      chainTotalCost,
      cumulativeChainCost,
      factoryProduced: snap.factoryProduced,
      factoryOvertime: snap.factoryOvertime,
      factoryCapacity: snap.factoryCapacity,
      factoryUtilization,
      stages,
    })
  }

  return points
}

export function computeStageAnalytics(
  history: WeekSnapshot[],
  config?: Pick<SimConfig, 'retailerCount'>,
): Record<string, StageAnalytics> {
  const weekly = buildWeeklySeries(history)
  const stageIds = stageIdsFromHistory(history)
  const retailerCount = config?.retailerCount ?? 1
  const customerDemand = history.map((h) => h.customerDemand)
  const customerVar = variance(customerDemand)
  const demandPeakIdx = argmax(customerDemand)

  const orderSeries: Record<string, number[]> = {}
  for (const id of stageIds) {
    orderSeries[id] = history.map((h) => h.stages[id]?.orderPlaced ?? 0)
  }

  const result: Record<string, StageAnalytics> = {}

  for (const id of stageIds) {
    const orders = orderSeries[id]!
    const orderVariance = variance(orders)
    const downId = amplificationDownstream(id, retailerCount)
    let echelonAmplification: number | null = null
    if (downId != null) {
      const downVar = variance(orderSeries[downId] ?? [])
      if (downVar > 1e-9) {
        echelonAmplification = orderVariance / downVar
      } else {
        echelonAmplification = orderVariance > 0 ? Number.POSITIVE_INFINITY : 1
      }
    }

    const bullwhipRatio =
      customerVar > 1e-9
        ? orderVariance / customerVar
        : orderVariance > 0
          ? Number.POSITIVE_INFINITY
          : 1

    let shipped = 0
    let demand = 0
    let zeroBackorderWeeks = 0
    let invSum = 0
    let peakInventory = 0
    let peakBacklog = 0
    let expediteCount = 0
    let overtimeUnits = 0
    let capacityShortfall = 0
    const stockoutFlags: boolean[] = []

    for (const w of weekly) {
      const s = w.stages[id]
      if (!s) continue
      shipped += s.shipped
      demand += s.lastDemand
      invSum += s.inventory
      if (s.inventory > peakInventory) peakInventory = s.inventory
      if (s.backorder > peakBacklog) peakBacklog = s.backorder
      if (s.backorder === 0) zeroBackorderWeeks += 1
      stockoutFlags.push(s.backorder > 0)
      if (s.expedited) expediteCount += 1
      overtimeUnits += s.overtimeUnits
      capacityShortfall += s.capacityShortfall
    }

    const n = weekly.length
    const peakOrderIdx = argmax(orders)
    const peakOrderWeek =
      peakOrderIdx != null && history[peakOrderIdx]
        ? history[peakOrderIdx]!.week
        : null
    const peakOrderQty = peakOrderIdx != null ? (orders[peakOrderIdx] ?? 0) : 0

    let phaseLag: number | null = null
    if (peakOrderIdx != null && demandPeakIdx != null) {
      phaseLag = peakOrderIdx - demandPeakIdx
    }

    const last = history[history.length - 1]?.stages[id]
    const costs = last ? costBuckets(last) : { ...EMPTY_COSTS }
    const totalCost = totalOf(costs)
    const lostUnits = history.reduce(
      (sum, snap) => sum + (snap.stages[id]?.lostUnits ?? 0),
      0,
    )

    result[id] = {
      role: id,
      orderVariance,
      echelonAmplification,
      bullwhipRatio,
      fillRate: demand > 0 ? Math.min(1, shipped / demand) : 1,
      serviceLevel: n > 0 ? zeroBackorderWeeks / n : 1,
      longestStockoutStreak: longestStreak(stockoutFlags),
      avgInventory: n > 0 ? invSum / n : 0,
      peakInventory,
      peakBacklog,
      peakOrderWeek,
      peakOrderQty,
      phaseLag,
      orderSmoothness: meanAbsDiff(orders),
      expediteCount,
      overtimeUnits,
      capacityShortfall,
      lostUnits,
      totalCost,
      costPerUnitDelivered: shipped > 0 ? totalCost / shipped : totalCost,
      costs,
    }
  }

  return result
}

export function computeChainAnalytics(
  history: WeekSnapshot[],
  config?: Pick<SimConfig, 'retailerCount'>,
): ChainAnalytics {
  const weekly = buildWeeklySeries(history)
  const stages = computeStageAnalytics(history, config)
  const stageIds = Object.keys(stages)

  let totalCost = 0
  let costs = { ...EMPTY_COSTS }
  for (const id of stageIds) {
    const s = stages[id]!
    totalCost += s.totalCost
    costs = sumCosts(costs, s.costs)
  }

  let totalDemand = 0
  let totalDelivered = 0
  let peakBacklog = 0
  let zeroBackorderWeeks = 0

  for (const w of weekly) {
    totalDemand += w.customerDemand
    let weekBacklog = 0
    let weekShipped = 0
    for (const id of stageIds) {
      if (!isRetailer(id)) continue
      const s = w.stages[id]
      if (!s) continue
      weekShipped += s.shipped
      weekBacklog += s.backorder
    }
    totalDelivered += weekShipped
    if (weekBacklog > peakBacklog) peakBacklog = weekBacklog
    if (weekBacklog === 0) zeroBackorderWeeks += 1
  }

  const totalUnmet = Math.max(0, totalDemand - totalDelivered)
  const n = weekly.length
  const lostUnits = history.reduce(
    (sum, snap) =>
      sum +
      Object.values(snap.stages).reduce(
        (s, stage) => s + (stage.lostUnits ?? 0),
        0,
      ),
    0,
  )

  const retailers = retailerIds(config?.retailerCount ?? 1)
  const unmetByRetailer: Record<string, number> = {}
  const demandByRetailer: Record<string, number> = {}
  const shippedByRetailer: Record<string, number> = {}

  for (const id of retailers) {
    unmetByRetailer[id] = 0
    demandByRetailer[id] = 0
    shippedByRetailer[id] = 0
  }

  for (const snap of history) {
    for (const id of retailers) {
      const d = snap.customerDemandByRetailer[id] ?? 0
      const shipped = snap.stages[id]?.shipped ?? 0
      demandByRetailer[id] = (demandByRetailer[id] ?? 0) + d
      shippedByRetailer[id] = (shippedByRetailer[id] ?? 0) + shipped
      // Approximate unmet from backorderByDownstream at wholesaler + retailer shortfall
      const shortfall = Math.max(0, d - shipped)
      unmetByRetailer[id] = (unmetByRetailer[id] ?? 0) + shortfall
    }
  }

  const unmetSum = retailers.reduce((s, id) => s + (unmetByRetailer[id] ?? 0), 0)
  const fairness: RetailerFairness[] = retailers.map((id) => ({
    retailerId: id,
    totalDemand: demandByRetailer[id] ?? 0,
    totalShipped: shippedByRetailer[id] ?? 0,
    unmet: unmetByRetailer[id] ?? 0,
    shareOfUnmet: unmetSum > 0 ? (unmetByRetailer[id] ?? 0) / unmetSum : 0,
  }))

  return {
    totalCost,
    totalDemand,
    totalDelivered,
    totalUnmet,
    lostUnits,
    costPerUnitDelivered:
      totalDelivered > 0 ? totalCost / totalDelivered : totalCost,
    serviceLevel: n > 0 ? zeroBackorderWeeks / n : 1,
    fillRate: totalDemand > 0 ? Math.min(1, totalDelivered / totalDemand) : 1,
    peakBacklog,
    factoryBullwhip: stages.factory?.bullwhipRatio ?? 1,
    fairness,
    costs,
  }
}

/**
 * Replay the identical demand path under all NPC policies.
 * Pass the run's own `config.demands` so the counterfactual is apples-to-apples.
 */
export function runBenchmark(
  config: SimConfig,
  humanHistory: WeekSnapshot[],
): BenchmarkResult {
  const humanCost = computeChainAnalytics(humanHistory, config).totalCost
  const demandConfig: Partial<SimConfig> = {
    ...config,
    demands: config.demands,
    humanRoles: [],
    playerRole: null,
  }

  const policies: PolicyBenchmark[] = POLICIES.map((policy) => {
    const run = runAutoSim({ ...demandConfig, policy })
    const totalCost = run.metrics.totalCost
    const delta = humanCost - totalCost
    const pctVsHuman =
      totalCost > 1e-9 ? ((humanCost - totalCost) / totalCost) * 100 : 0
    return {
      policy,
      label: run.label,
      totalCost,
      delta,
      pctVsHuman,
      history: run.history,
    }
  })

  const best = policies.reduce((a, b) => (b.totalCost < a.totalCost ? b : a))
  const baseStock = policies.find((p) => p.policy === 'baseStock') ?? best
  const pctVsBaseStock =
    baseStock.totalCost > 1e-9
      ? ((humanCost - baseStock.totalCost) / baseStock.totalCost) * 100
      : 0
  const pctAboveBest =
    best.totalCost > 1e-9
      ? Math.max(0, ((humanCost - best.totalCost) / best.totalCost) * 100)
      : 0

  return {
    humanCost,
    policies,
    best,
    pctVsBaseStock,
    grade: gradeFromPctAboveBest(pctAboveBest),
  }
}

/** Full analytics bundle for a finished run. */
export function analyzeRun(
  history: WeekSnapshot[],
  config: SimConfig,
): RunAnalytics {
  return {
    weekly: buildWeeklySeries(history),
    stages: computeStageAnalytics(history, config),
    chain: computeChainAnalytics(history, config),
    benchmark: runBenchmark(config, history),
  }
}
