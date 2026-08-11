import type { SimConfig } from '../engine'

const BEST_KEY = 'supply-chain-sim:best:v1'

export interface BestScore {
  cost: number
  grade: string
  savedAt: string
}

type BestMap = Record<string, BestScore>

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

function readAll(): BestMap {
  const store = storage()
  if (!store) return {}
  try {
    const raw = store.getItem(BEST_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as BestMap
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(map: BestMap): void {
  storage()?.setItem(BEST_KEY, JSON.stringify(map))
}

/** djb2 hash — stable across platforms, no crypto dependency. */
function hashString(input: string): string {
  let h = 5381
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h + input.charCodeAt(i)) >>> 0
  }
  return h.toString(36)
}

/**
 * Deterministic scenario key from the config fields that shape the run.
 * Changing any of these starts a fresh leaderboard bucket.
 */
export function bestScoreKey(config: SimConfig): string {
  const relevant = {
    horizon: config.horizon,
    orderLeadTime: config.orderLeadTime,
    shippingLeadTime: config.shippingLeadTime,
    baseDemand: config.baseDemand,
    steppedDemand: config.steppedDemand,
    stepWeek: config.stepWeek,
    demandNoise: config.demandNoise,
    demandRho: config.demandRho,
    seed: config.seed,
    demandPattern: config.demandPattern,
    spikeWeek: config.spikeWeek,
    spikeAmplitude: config.spikeAmplitude,
    seasonalPeriod: config.seasonalPeriod,
    seasonalAmplitude: config.seasonalAmplitude,
    leadTimeJitter: config.leadTimeJitter,
    retailerCount: config.retailerCount,
    factoryCapacity: config.factoryCapacity,
    allocationRule: config.allocationRule,
    policies: config.policies,
    visibility: config.visibility,
    stockoutModel: config.stockoutModel,
    lostSalesFraction: config.lostSalesFraction,
    holdingCostPerUnit: config.holdingCostPerUnit,
    stockoutCostPerUnit: config.stockoutCostPerUnit,
    orderCostFixed: config.orderCostFixed,
    orderCostPerUnit: config.orderCostPerUnit,
    overtimeCostPerUnit: config.overtimeCostPerUnit,
    expediteCostPerUnit: config.expediteCostPerUnit,
    safetyBuffer: config.safetyBuffer,
    initialInventory: config.initialInventory,
    maWindow: config.maWindow,
    smoothingAlpha: config.smoothingAlpha,
    batchSize: config.batchSize,
  }
  return hashString(JSON.stringify(relevant))
}

export function loadBest(key: string): BestScore | null {
  return readAll()[key] ?? null
}

export function saveBest(key: string, score: BestScore): void {
  const map = readAll()
  const prev = map[key]
  if (prev && prev.cost <= score.cost) return
  map[key] = score
  writeAll(map)
}

/** Test helper. */
export function __clearBestForTest(): void {
  storage()?.removeItem(BEST_KEY)
}
