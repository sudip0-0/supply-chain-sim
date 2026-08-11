import {
  ALLOCATION_LABELS,
  POLICY_LABELS,
  stageLabel,
  type AllocationRule,
  type DemandPattern,
  type PolicyKind,
  type StageId,
} from '../engine'

export { ALLOCATION_LABELS, POLICY_LABELS, stageLabel }

export function formatRatio(value: number): string {
  if (!Number.isFinite(value)) return '∞'
  if (value > 1e6) return '∞'
  return value.toFixed(2)
}

export function formatStat(value: number): string {
  if (!Number.isFinite(value) || value > 1e6) return '∞'
  return value.toFixed(1)
}

export type ScenarioForm = {
  playerRole: StageId
  autoPolicy: PolicyKind
  /** Per-stage NPC policies; falls back to autoPolicy when missing. */
  stagePolicies: Record<string, PolicyKind>
  horizon: number
  orderLeadTime: number
  shippingLeadTime: number
  initialInventory: number
  safetyBuffer: number
  baseDemand: number
  steppedDemand: number
  stepWeek: number
  maWindow: number
  seed: number
  demandNoise: number
  demandRho: number
  demandPattern: DemandPattern
  spikeWeek: number
  spikeAmplitude: number
  seasonalPeriod: number
  seasonalAmplitude: number
  /** Per-retailer custom series when demandPattern === 'custom'. */
  customDemands: Record<string, number[]>
  leadTimeJitter: number
  monteCarloRuns: number
  retailerCount: number
  factoryCapacity: string
  allocationRule: AllocationRule
  teachingMode: boolean
  overtimeEnabled: boolean
  /** Information sharing: 'local' | 'retailer' | 'full'. */
  visibility: 'local' | 'retailer' | 'full'
  /** Backorder vs lost-sales end-customer demand model. */
  stockoutModel: 'backorder' | 'lostSales'
  /** Fraction of unmet demand lost when stockoutModel = 'lostSales'. */
  lostSalesFraction: number
  /** Smoothing alpha for ses/holt policies. */
  smoothingAlpha: number
  /** Order batch for minMax (s,S) policy. */
  batchSize: number
  holdingCostPerUnit: number
  stockoutCostPerUnit: number
  orderCostFixed: number
  orderCostPerUnit: number
  overtimeCostPerUnit: number
  expediteCostPerUnit: number
  /** Turn timer seconds for online (0 = off). */
  turnTimerSeconds: number
  humanRoles: StageId[]
  playerNames: Record<string, string>
}

export const DEMAND_PATTERN_LABELS: Record<DemandPattern, string> = {
  step: 'Step',
  seasonal: 'Seasonal',
  spike: 'Spike',
  randomWalk: 'Random walk',
  custom: 'Custom',
}

export const VISIBILITY_LABELS = {
  local: 'Local only',
  retailer: 'NPCs see demand',
  full: 'Everyone sees demand',
} as const

export function stageColor(stageId: string): string {
  if (stageId === 'wholesaler') return '#1d4e89'
  if (stageId === 'distributor') return '#8a3419'
  if (stageId === 'factory') return '#5b3d8a'
  if (stageId === 'retailer-1') return '#0f6e56'
  if (stageId === 'retailer-2') return '#2a9d7a'
  if (stageId === 'retailer-3') return '#6bc4a6'
  return '#5a6570'
}
