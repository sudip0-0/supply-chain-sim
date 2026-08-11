import { allocate } from './allocation'
import { createRetailerDemands, sumDemandAtWeek } from './demand'
import { computeMetrics } from './metrics'
import {
  addLot,
  advanceLots,
  bucketByDelay,
  cloneLots,
  pipelineSum,
  seedPipeline,
} from './pipeline'
import { computeAutoOrder } from './policies'
import { createRng, rngFromState, sampleLeadTime } from './rng'
import {
  activeStages,
  isRetailer,
  normalizeStageId,
  retailerIds,
  upstreamOf,
} from './stages'
import type {
  PolicyKind,
  SimConfig,
  SimState,
  SimView,
  StageId,
  StageState,
  StageView,
  StepInput,
  WeekSnapshot,
} from './types'

function cloneStage(stage: StageState): StageState {
  return {
    ...stage,
    incomingShipments: cloneLots(stage.incomingShipments),
    ordersInTransit: cloneLots(stage.ordersInTransit),
    demandHistory: [...stage.demandHistory],
    backorderByDownstream: { ...stage.backorderByDownstream },
  }
}

function createStage(
  initialInventory: number,
  orderLeadTime: number,
  shippingLeadTime: number,
  steadyDemand: number,
): StageState {
  return {
    inventory: initialInventory,
    backorder: 0,
    backorderByDownstream: {},
    incomingShipments: seedPipeline(shippingLeadTime, steadyDemand),
    ordersInTransit: seedPipeline(orderLeadTime, steadyDemand),
    lastDemand: steadyDemand,
    demandHistory: [steadyDemand],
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
  }
}

function defaultPolicies(
  stageIds: string[],
  override?: Record<string, PolicyKind>,
): Record<string, PolicyKind> {
  return Object.fromEntries(
    stageIds.map((id) => [id, override?.[id] ?? 'baseStock']),
  )
}

function resolveHumanRoles(
  stageIds: string[],
  partial?: Partial<SimConfig>,
): StageId[] {
  if (partial?.humanRoles && partial.humanRoles.length > 0) {
    return partial.humanRoles
      .map((id) => normalizeStageId(id)!)
      .filter((id) => stageIds.includes(id))
  }
  if (partial?.playerRole === null) return []
  const role =
    partial?.playerRole === undefined
      ? 'retailer-1'
      : normalizeStageId(partial.playerRole)
  return role && stageIds.includes(role) ? [role] : []
}

export function defaultConfig(
  partial?: Partial<SimConfig> & { demand?: number[] },
): SimConfig {
  const horizon = partial?.horizon ?? 35
  const baseDemand = partial?.baseDemand ?? 4
  const steppedDemand = partial?.steppedDemand ?? 8
  const stepWeek = partial?.stepWeek ?? 5
  const seed = partial?.seed ?? 42
  const demandNoise = partial?.demandNoise ?? 0
  const demandRho = partial?.demandRho ?? 0
  const retailerCount = Math.min(3, Math.max(1, partial?.retailerCount ?? 1))
  const stageIds = activeStages(retailerCount)

  const demandPattern = partial?.demandPattern ?? 'step'
  const spikeWeek = partial?.spikeWeek ?? stepWeek
  const spikeAmplitude = partial?.spikeAmplitude ?? steppedDemand
  const seasonalPeriod = partial?.seasonalPeriod ?? 8
  const seasonalAmplitude =
    partial?.seasonalAmplitude ?? Math.max(1, Math.round(baseDemand * 0.5))

  const demands =
    partial?.demands ??
    (partial?.demand
      ? { 'retailer-1': partial.demand }
      : createRetailerDemands({
          retailerCount,
          horizon,
          baseDemand,
          steppedDemand,
          stepWeek,
          demandNoise,
          demandRho,
          seed,
          demandPattern,
          spikeWeek,
          spikeAmplitude,
          seasonalPeriod,
          seasonalAmplitude,
        }))

  const humanRoles = resolveHumanRoles(stageIds, partial)
  const playerRole = humanRoles[0] ?? null

  return {
    horizon,
    orderLeadTime: partial?.orderLeadTime ?? 2,
    shippingLeadTime: partial?.shippingLeadTime ?? 2,
    holdingCostPerUnit: partial?.holdingCostPerUnit ?? 0.5,
    stockoutCostPerUnit: partial?.stockoutCostPerUnit ?? 1,
    orderCostFixed: partial?.orderCostFixed ?? 0.5,
    orderCostPerUnit: partial?.orderCostPerUnit ?? 0,
    overtimeCostPerUnit: partial?.overtimeCostPerUnit ?? 2,
    overtimeEnabled: partial?.overtimeEnabled ?? false,
    expediteCostPerUnit: partial?.expediteCostPerUnit ?? 1,
    safetyBuffer: partial?.safetyBuffer ?? 2,
    initialInventory: partial?.initialInventory ?? 12,
    playerRole,
    humanRoles,
    playerNames: partial?.playerNames ?? {},
    policies: defaultPolicies(stageIds, partial?.policies),
    maWindow: partial?.maWindow ?? 4,
    baseDemand,
    steppedDemand,
    stepWeek,
    demands,
    seed,
    demandNoise,
    demandRho,
    demandPattern,
    spikeWeek,
    spikeAmplitude,
    seasonalPeriod,
    seasonalAmplitude,
    leadTimeJitter: partial?.leadTimeJitter ?? 0,
    retailerCount,
    factoryCapacity:
      partial?.factoryCapacity === undefined ? null : partial.factoryCapacity,
    allocationRule: partial?.allocationRule ?? 'proportional',
    teachingMode: partial?.teachingMode ?? false,
    turnTimerSeconds: partial?.turnTimerSeconds ?? 0,
    visibility: partial?.visibility ?? 'local',
    stockoutModel: partial?.stockoutModel ?? 'backorder',
    lostSalesFraction:
      partial?.lostSalesFraction === undefined
        ? 0.5
        : Math.min(1, Math.max(0, partial.lostSalesFraction)),
    smoothingAlpha:
      partial?.smoothingAlpha === undefined
        ? 0.3
        : Math.min(1, Math.max(0.01, partial.smoothingAlpha)),
    batchSize: partial?.batchSize ?? 12,
  }
}

export function createSim(
  partial?: Partial<SimConfig> & { demand?: number[] },
): SimState {
  const config = defaultConfig(partial)
  const stageIds = activeStages(config.retailerCount)
  const rIds = retailerIds(config.retailerCount)
  const steady =
    rIds.reduce(
      (sum, id) => sum + (config.demands[id]?.[0] ?? config.baseDemand),
      0,
    ) / rIds.length

  const stages = Object.fromEntries(
    stageIds.map((id) => {
      const pipelineSeed = isRetailer(id)
        ? (config.demands[id]?.[0] ?? config.baseDemand)
        : steady * rIds.length

      return [
        id,
        createStage(
          config.initialInventory,
          config.orderLeadTime,
          config.shippingLeadTime,
          pipelineSeed,
        ),
      ]
    }),
  ) as Record<string, StageState>

  const rng = createRng(config.seed + 1_000_003)

  return {
    config,
    week: 0,
    stages,
    history: [],
    done: false,
    rngState: rng.state(),
  }
}

function deliverShipment(
  stage: StageState,
  qty: number,
  delay: number,
): void {
  if (qty <= 0) return
  if (delay <= 0) {
    stage.inventory += qty
    stage.received += qty
    return
  }
  stage.incomingShipments = addLot(stage.incomingShipments, qty, delay)
}

function fulfillSingle(stage: StageState, demand: number): number {
  stage.lastDemand = demand
  stage.demandHistory = [...stage.demandHistory, demand].slice(-20)
  const toFill = stage.backorder + demand
  const shipped = Math.min(stage.inventory, toFill)
  stage.inventory -= shipped
  stage.backorder = toFill - shipped
  stage.shipped = shipped
  return shipped
}

/**
 * Retailer fulfillment. With the lost-sales model, a fraction of the
 * current week's unmet demand vanishes instead of becoming backorder.
 * Prior backlog commitments are always honored (backordered).
 */
function fulfillRetailer(
  stage: StageState,
  demand: number,
  lostSalesFraction: number | null,
): number {
  stage.lastDemand = demand
  stage.demandHistory = [...stage.demandHistory, demand].slice(-20)
  const toFill = stage.backorder + demand
  const shipped = Math.min(stage.inventory, toFill)
  stage.inventory -= shipped
  stage.shipped = shipped

  let unmet = toFill - shipped
  if (lostSalesFraction != null && lostSalesFraction > 0 && unmet > 0) {
    const backlogPortion = Math.min(stage.backorder, unmet)
    const demandUnmet = unmet - backlogPortion
    const lost = Math.min(
      demandUnmet,
      Math.round(demandUnmet * lostSalesFraction),
    )
    stage.lostUnits += lost
    unmet -= lost
  }
  stage.backorder = unmet
  return shipped
}

function normalizeStepInput(input: StepInput): {
  orders: Record<string, number>
  expedite: Record<string, boolean>
} {
  if (typeof input === 'number') {
    return { orders: { __single: input }, expedite: {} }
  }
  return {
    orders: { ...(input.orders ?? {}), ...(input.order != null ? { __single: input.order } : {}) },
    expedite: { ...(input.expedite ?? {}) },
  }
}

function applyFactoryProduction(
  stage: StageState,
  arrived: number,
  config: SimConfig,
  rng: ReturnType<typeof rngFromState>,
): { produced: number; overtime: number } {
  const prevQueue = stage.productionQueue
  const queued = prevQueue + arrived
  const cap = config.factoryCapacity

  let regular: number
  let overtime: number
  if (cap == null) {
    regular = queued
    overtime = 0
  } else if (config.overtimeEnabled) {
    regular = Math.min(queued, Math.max(0, cap))
    overtime = Math.max(0, queued - regular)
  } else {
    regular = Math.min(queued, Math.max(0, cap))
    overtime = 0
  }

  const canMake = regular + overtime
  stage.productionQueue = queued - canMake
  const producedFromNew = Math.max(0, canMake - prevQueue)
  stage.capacityShortfall = Math.max(0, arrived - producedFromNew)
  stage.overtimeUnits = overtime
  stage.overtimeCost += overtime * config.overtimeCostPerUnit

  const shipDelay = sampleLeadTime(
    config.shippingLeadTime,
    config.leadTimeJitter,
    rng,
  )
  deliverShipment(stage, canMake, shipDelay)
  return { produced: canMake, overtime }
}

/**
 * Advance one week.
 * Pass a number for single-human order, or `{ orders, expedite }` for multiplayer.
 */
export function step(sim: SimState, input: StepInput = 0): SimState {
  if (sim.done || sim.week >= sim.config.horizon) {
    return { ...sim, done: true }
  }

  const { config } = sim
  const rng = rngFromState(sim.rngState)
  const stageIds = activeStages(config.retailerCount)
  const rIds = retailerIds(config.retailerCount)
  const humanRoles = config.humanRoles
  const { orders: orderMap, expedite: expediteMap } = normalizeStepInput(input)

  const stages: Record<string, StageState> = {}
  for (const id of stageIds) {
    stages[id] = cloneStage(sim.stages[id]!)
    stages[id]!.capacityShortfall = 0
    stages[id]!.overtimeUnits = 0
    stages[id]!.expedited = false
  }

  // 1. Receive shipments
  for (const id of stageIds) {
    const stage = stages[id]!
    const { arrived, next } = advanceLots(stage.incomingShipments)
    stage.received = arrived
    stage.inventory += arrived
    stage.incomingShipments = next
  }

  // 2. Mature order pipelines
  const wholesalerClaims: Record<string, number> = {}
  for (const id of rIds) wholesalerClaims[id] = 0

  let distributorDemand = 0
  let factoryDemand = 0
  let factoryProduced = 0
  let factoryOvertime = 0

  for (const id of stageIds) {
    const stage = stages[id]!
    const { arrived, next } = advanceLots(stage.ordersInTransit)
    stage.ordersInTransit = next
    if (arrived <= 0) continue

    if (isRetailer(id)) {
      wholesalerClaims[id] = (wholesalerClaims[id] ?? 0) + arrived
    } else if (id === 'wholesaler') {
      distributorDemand += arrived
    } else if (id === 'distributor') {
      factoryDemand += arrived
    } else if (id === 'factory') {
      const result = applyFactoryProduction(stage, arrived, config, rng)
      factoryProduced = result.produced
      factoryOvertime = result.overtime
    }
  }

  // 3. Fulfill
  const customerDemandByRetailer: Record<string, number> = {}
  for (const id of rIds) {
    customerDemandByRetailer[id] = config.demands[id]?.[sim.week] ?? 0
  }
  const customerDemand = sumDemandAtWeek(config.demands, sim.week)

  const lostSalesFraction =
    config.stockoutModel === 'lostSales' ? config.lostSalesFraction : null
  for (const id of rIds) {
    fulfillRetailer(
      stages[id]!,
      customerDemandByRetailer[id] ?? 0,
      lostSalesFraction,
    )
  }

  const wholesaler = stages.wholesaler!
  const claims = rIds.map((id) => ({
    id,
    qty: (wholesaler.backorderByDownstream[id] ?? 0) + (wholesalerClaims[id] ?? 0),
  }))
  const totalClaim = claims.reduce((s, c) => s + c.qty, 0)
  wholesaler.lastDemand = totalClaim
  wholesaler.demandHistory = [...wholesaler.demandHistory, totalClaim].slice(-20)

  const shippedByRetailer = allocate(
    wholesaler.inventory,
    claims,
    config.allocationRule,
  )
  let wholesalerShipped = 0
  const nextBackorders: Record<string, number> = {}
  for (const claim of claims) {
    const shipped = shippedByRetailer[claim.id] ?? 0
    wholesalerShipped += shipped
    nextBackorders[claim.id] = claim.qty - shipped
  }
  wholesaler.inventory -= wholesalerShipped
  wholesaler.shipped = wholesalerShipped
  wholesaler.backorderByDownstream = nextBackorders
  wholesaler.backorder = Object.values(nextBackorders).reduce((a, b) => a + b, 0)

  const distShipped = fulfillSingle(stages.distributor!, distributorDemand)
  const factShipped = fulfillSingle(stages.factory!, factoryDemand)

  for (const id of rIds) {
    const qty = shippedByRetailer[id] ?? 0
    if (qty <= 0) continue
    const shipDelay = sampleLeadTime(
      config.shippingLeadTime,
      config.leadTimeJitter,
      rng,
    )
    deliverShipment(stages[id]!, qty, shipDelay)
  }
  deliverShipment(
    stages.wholesaler!,
    distShipped,
    sampleLeadTime(config.shippingLeadTime, config.leadTimeJitter, rng),
  )
  deliverShipment(
    stages.distributor!,
    factShipped,
    sampleLeadTime(config.shippingLeadTime, config.leadTimeJitter, rng),
  )

  // 4. Holding / stockout costs
  for (const id of stageIds) {
    const stage = stages[id]!
    stage.holdingCost += stage.inventory * config.holdingCostPerUnit
    stage.stockoutCost += stage.backorder * config.stockoutCostPerUnit
  }

  // 5. Place orders
  const totalLead = config.orderLeadTime + config.shippingLeadTime
  const singleOrder = orderMap.__single
  // Information sharing: upstream NPCs order from actual customer demand.
  const sharedDemand =
    config.visibility !== 'local' ? customerDemand : null

  for (const id of stageIds) {
    const stage = stages[id]!
    const isHuman = humanRoles.includes(id)
    const policy = config.policies[id] ?? 'baseStock'

    let order: number
    if (isHuman) {
      const raw =
        orderMap[id] ??
        (humanRoles.length === 1 ? singleOrder : undefined) ??
        0
      order = Math.max(0, Math.round(raw))
    } else {
      order = computeAutoOrder(
        stage,
        policy,
        totalLead,
        config.safetyBuffer,
        config.maWindow,
        config.smoothingAlpha,
        config.batchSize,
        sharedDemand != null && !isRetailer(id) ? sharedDemand : undefined,
      )
    }

    stage.orderPlaced = order
    if (order > 0) {
      stage.orderingCost +=
        config.orderCostFixed + order * config.orderCostPerUnit
    }

    const wantExpedite = Boolean(expediteMap[id]) && isHuman && order > 0
    stage.expedited = wantExpedite
    let orderDelay = sampleLeadTime(
      config.orderLeadTime,
      config.leadTimeJitter,
      rng,
    )
    if (wantExpedite) {
      orderDelay = Math.max(0, orderDelay - 1)
      stage.expediteCost += order * config.expediteCostPerUnit
    }

    if (orderDelay <= 0) {
      const up = upstreamOf(id)
      if (up) {
        stage.ordersInTransit = addLot(stage.ordersInTransit, order, 1)
      } else {
        const result = applyFactoryProduction(stage, order, config, rng)
        factoryProduced += result.produced
        factoryOvertime += result.overtime
      }
    } else {
      stage.ordersInTransit = addLot(stage.ordersInTransit, order, orderDelay)
    }
  }

  const week = sim.week + 1
  const snapshot: WeekSnapshot = {
    week,
    customerDemand,
    customerDemandByRetailer: { ...customerDemandByRetailer },
    stages: Object.fromEntries(
      stageIds.map((id) => [id, cloneStage(stages[id]!)]),
    ),
    factoryProduced,
    factoryOvertime,
    factoryCapacity: config.factoryCapacity,
  }

  return {
    config,
    week,
    stages,
    history: [...sim.history, snapshot],
    done: week >= config.horizon,
    rngState: rng.state(),
  }
}

export function runToEnd(sim: SimState, input: StepInput = 0): SimState {
  let state = sim
  while (!state.done) {
    state = step(state, input)
  }
  return state
}

function stageTotalCost(stage: StageState): number {
  return (
    stage.holdingCost +
    stage.stockoutCost +
    stage.orderingCost +
    stage.overtimeCost +
    stage.expediteCost
  )
}

function stageView(
  role: StageId,
  stage: StageState,
  humanRoles: StageId[],
  policy: PolicyKind,
  playerNames: Record<string, string>,
  visibleDemand: number | null,
): StageView {
  return {
    role,
    inventory: stage.inventory,
    backorder: stage.backorder,
    incomingShipments: bucketByDelay(stage.incomingShipments),
    ordersInTransit: bucketByDelay(stage.ordersInTransit),
    pipeline:
      pipelineSum(stage.incomingShipments) +
      pipelineSum(stage.ordersInTransit),
    lastDemand: stage.lastDemand,
    orderPlaced: stage.orderPlaced,
    shipped: stage.shipped,
    received: stage.received,
    holdingCost: stage.holdingCost,
    stockoutCost: stage.stockoutCost,
    orderingCost: stage.orderingCost,
    overtimeCost: stage.overtimeCost,
    expediteCost: stage.expediteCost,
    totalCost: stageTotalCost(stage),
    isPlayer: humanRoles.includes(role),
    policy,
    productionQueue: stage.productionQueue,
    capacityShortfall: stage.capacityShortfall,
    overtimeUnits: stage.overtimeUnits,
    expedited: stage.expedited,
    playerName: playerNames[role] ?? null,
    visibleDemand,
    lostUnits: stage.lostUnits,
  }
}

export function getView(sim: SimState): SimView {
  const stageIds = activeStages(sim.config.retailerCount)
  const rIds = retailerIds(sim.config.retailerCount)
  const upcoming = sumDemandAtWeek(sim.config.demands, sim.week)
  const byRetailer = Object.fromEntries(
    rIds.map((id) => [id, sim.config.demands[id]?.[sim.week] ?? 0]),
  )
  // 'full' visibility: everyone sees the demand picture for the week ahead.
  const fullVisibility = sim.config.visibility === 'full'

  return {
    week: sim.week,
    horizon: sim.config.horizon,
    done: sim.done,
    customerDemand: upcoming,
    customerDemandByRetailer: byRetailer,
    playerRole: sim.config.playerRole,
    humanRoles: sim.config.humanRoles,
    stages: Object.fromEntries(
      stageIds.map((id) => [
        id,
        stageView(
          id,
          sim.stages[id]!,
          sim.config.humanRoles,
          sim.config.policies[id] ?? 'baseStock',
          sim.config.playerNames,
          fullVisibility
            ? isRetailer(id)
              ? (byRetailer[id] ?? 0)
              : upcoming
            : null,
        ),
      ]),
    ),
    stageIds,
    retailerIds: rIds,
    history: sim.history,
    metrics: computeMetrics(sim.history),
    policies: sim.config.policies,
    seed: sim.config.seed,
    factoryCapacity: sim.config.factoryCapacity,
    allocationRule: sim.config.allocationRule,
    retailerCount: sim.config.retailerCount,
    teachingMode: sim.config.teachingMode,
    overtimeEnabled: sim.config.overtimeEnabled,
    visibility: sim.config.visibility,
  }
}
