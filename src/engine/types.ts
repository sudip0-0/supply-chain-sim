export type StageId = string

export const POLICIES = [
  'baseStock',
  'passThrough',
  'movingAverage',
  'ses',
  'minMax',
  'holt',
] as const

export type PolicyKind = (typeof POLICIES)[number]

export const ALLOCATION_RULES = [
  'proportional',
  'priority',
  'fifo',
] as const

export type AllocationRule = (typeof ALLOCATION_RULES)[number]

export const DEMAND_PATTERNS = [
  'step',
  'seasonal',
  'spike',
  'randomWalk',
  'custom',
] as const

export type DemandPattern = (typeof DEMAND_PATTERNS)[number]

export const VISIBILITY_MODES = ['local', 'retailer', 'full'] as const

export type VisibilityMode = (typeof VISIBILITY_MODES)[number]

export const STOCKOUT_MODELS = ['backorder', 'lostSales'] as const

export type StockoutModel = (typeof STOCKOUT_MODELS)[number]

export interface TransitLot {
  qty: number
  /** Weeks until this lot arrives (>= 1). */
  delay: number
}

export interface StageState {
  inventory: number
  backorder: number
  backorderByDownstream: Record<string, number>
  incomingShipments: TransitLot[]
  ordersInTransit: TransitLot[]
  lastDemand: number
  demandHistory: number[]
  orderPlaced: number
  shipped: number
  received: number
  holdingCost: number
  stockoutCost: number
  orderingCost: number
  overtimeCost: number
  expediteCost: number
  productionQueue: number
  capacityShortfall: number
  overtimeUnits: number
  expedited: boolean
  /** Units of end-customer demand lost (lost-sales model). */
  lostUnits: number
  /** Exponential-smoothing forecast state (ses policy). */
  sesForecast?: number
  /** Holt level/trend state (holt policy). */
  holtLevel?: number
  holtTrend?: number
}

export interface WeekSnapshot {
  week: number
  customerDemand: number
  customerDemandByRetailer: Record<string, number>
  stages: Record<string, StageState>
  factoryProduced: number
  factoryOvertime: number
  factoryCapacity: number | null
}

export interface SimConfig {
  horizon: number
  orderLeadTime: number
  shippingLeadTime: number
  holdingCostPerUnit: number
  stockoutCostPerUnit: number
  /** Fixed cost charged whenever orderPlaced > 0. */
  orderCostFixed: number
  /** Per-unit cost on orderPlaced. */
  orderCostPerUnit: number
  /** Extra cost per unit produced above factory capacity. */
  overtimeCostPerUnit: number
  /** When true, factory may produce above capacity (paid as overtime). */
  overtimeEnabled: boolean
  /** Cost per unit when an order is expedited (lead time - 1). */
  expediteCostPerUnit: number
  safetyBuffer: number
  initialInventory: number
  /**
   * Primary player role (legacy single-player).
   * Prefer humanRoles for multiplayer.
   */
  playerRole: StageId | null
  /** Stages controlled by humans this session (hot-seat multiplayer). */
  humanRoles: StageId[]
  /** Display names for human roles. */
  playerNames: Record<string, string>
  policies: Record<string, PolicyKind>
  maWindow: number
  baseDemand: number
  steppedDemand: number
  stepWeek: number
  demands: Record<string, number[]>
  seed: number
  demandNoise: number
  demandRho: number
  demandPattern: DemandPattern
  /** Week index of one-off spike (spike pattern). */
  spikeWeek: number
  /** Extra demand units at spikeWeek. */
  spikeAmplitude: number
  seasonalPeriod: number
  seasonalAmplitude: number
  leadTimeJitter: number
  retailerCount: number
  factoryCapacity: number | null
  allocationRule: AllocationRule
  teachingMode: boolean
  /** Optional turn timer in seconds (online host). 0 = off. */
  turnTimerSeconds: number
  /**
   * Information sharing: 'local' (each stage sees only its own orders),
   * 'retailer' (NPCs order from actual customer demand), 'full' (players
   * also see downstream demand).
   */
  visibility: VisibilityMode
  /** 'backorder' (classic) or 'lostSales' (fraction of unmet demand vanishes). */
  stockoutModel: StockoutModel
  /** Fraction of unmet end-customer demand lost when stockoutModel = 'lostSales'. */
  lostSalesFraction: number
  /** Smoothing alpha for ses/holt policies. */
  smoothingAlpha: number
  /** Order batch for minMax (s,S) policy. */
  batchSize: number
}

export interface SimState {
  config: SimConfig
  week: number
  stages: Record<string, StageState>
  history: WeekSnapshot[]
  done: boolean
  rngState: number
}

/** Input for one week advance. number = single human order (legacy). */
export type StepInput =
  | number
  | {
      order?: number
      orders?: Record<string, number>
      expedite?: Record<string, boolean>
    }

export interface StageView {
  role: StageId
  inventory: number
  backorder: number
  incomingShipments: number[]
  ordersInTransit: number[]
  pipeline: number
  lastDemand: number
  orderPlaced: number
  shipped: number
  received: number
  holdingCost: number
  stockoutCost: number
  orderingCost: number
  overtimeCost: number
  expediteCost: number
  totalCost: number
  isPlayer: boolean
  policy: PolicyKind
  productionQueue: number
  capacityShortfall: number
  overtimeUnits: number
  expedited: boolean
  playerName: string | null
  /** Demand this stage can see (visibility 'full'); null when hidden. */
  visibleDemand: number | null
  lostUnits: number
}

export interface StageMetrics {
  role: StageId
  orderVariance: number
  bullwhipRatio: number
  totalCost: number
  holdingCost: number
  stockoutCost: number
  orderingCost: number
  overtimeCost: number
  expediteCost: number
}

export interface SimMetrics {
  customerDemandVariance: number
  stages: Record<string, StageMetrics>
  totalCost: number
  factoryUtilization: number | null
  capacityShortfallTotal: number
  overtimeUnitsTotal: number
  orderingCostTotal: number
  overtimeCostTotal: number
  expediteCostTotal: number
}

export interface SimView {
  week: number
  horizon: number
  done: boolean
  customerDemand: number
  customerDemandByRetailer: Record<string, number>
  playerRole: StageId | null
  humanRoles: StageId[]
  stages: Record<string, StageView>
  stageIds: StageId[]
  retailerIds: StageId[]
  history: WeekSnapshot[]
  metrics: SimMetrics
  policies: Record<string, PolicyKind>
  seed: number
  factoryCapacity: number | null
  allocationRule: AllocationRule
  retailerCount: number
  teachingMode: boolean
  overtimeEnabled: boolean
  visibility: VisibilityMode
}

export interface RunSummary {
  id: string
  label: string
  policy: PolicyKind
  history: WeekSnapshot[]
  metrics: SimMetrics
  seed: number
}

export interface AggregateStats {
  mean: number
  p50: number
  p90: number
}

export interface PolicyMonteCarlo {
  policy: PolicyKind
  label: string
  runs: number
  totalCost: AggregateStats
  factoryBullwhip: AggregateStats
  meanFactoryOrders: number[]
  meanCustomerDemand: number[]
  representative: RunSummary
}

export interface MonteCarloCompareResult {
  runs: number
  baseSeed: number
  policies: [PolicyMonteCarlo, PolicyMonteCarlo]
}

export const ROLES = [
  'retailer-1',
  'wholesaler',
  'distributor',
  'factory',
] as const

export type Role = StageId

export interface TeachingPrompt {
  id: string
  severity: 'info' | 'tip' | 'warn'
  title: string
  body: string
}
