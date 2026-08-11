import {
  activeStages,
  createRetailerDemands,
  retailerIds,
  type AllocationRule,
  type PolicyKind,
  type StageId,
} from '../engine'
import type { ScenarioForm } from './labels'

export type AppMode = 'play' | 'session' | 'compare' | 'online'

export const DEFAULT_FORM: ScenarioForm = {
  playerRole: 'retailer-1',
  autoPolicy: 'baseStock',
  stagePolicies: {
    'retailer-1': 'baseStock',
    wholesaler: 'baseStock',
    distributor: 'baseStock',
    factory: 'baseStock',
  },
  horizon: 35,
  orderLeadTime: 2,
  shippingLeadTime: 2,
  initialInventory: 12,
  safetyBuffer: 2,
  baseDemand: 4,
  steppedDemand: 8,
  stepWeek: 5,
  maWindow: 4,
  seed: 42,
  demandNoise: 0,
  demandRho: 0,
  demandPattern: 'step',
  spikeWeek: 5,
  spikeAmplitude: 8,
  seasonalPeriod: 8,
  seasonalAmplitude: 2,
  customDemands: {},
  leadTimeJitter: 0,
  monteCarloRuns: 20,
  retailerCount: 1,
  factoryCapacity: '',
  allocationRule: 'proportional',
  teachingMode: true,
  overtimeEnabled: false,
  visibility: 'local',
  stockoutModel: 'backorder',
  lostSalesFraction: 0.5,
  smoothingAlpha: 0.3,
  batchSize: 12,
  holdingCostPerUnit: 0.5,
  stockoutCostPerUnit: 1,
  orderCostFixed: 0.5,
  orderCostPerUnit: 0,
  overtimeCostPerUnit: 2,
  expediteCostPerUnit: 1,
  turnTimerSeconds: 0,
  humanRoles: ['retailer-1'],
  playerNames: { 'retailer-1': 'Player 1' },
}

function parseCapacity(value: string): number | null {
  if (value.trim() === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.floor(n)
}

/** Build demand map for the form (respects custom pattern). */
export function demandsFromForm(form: ScenarioForm): Record<string, number[]> {
  if (form.demandPattern === 'custom') {
    const ids = retailerIds(form.retailerCount)
    const result: Record<string, number[]> = {}
    for (const id of ids) {
      const custom = form.customDemands[id]
      if (custom && custom.length >= form.horizon) {
        result[id] = custom.slice(0, form.horizon)
      } else {
        const base = custom ?? Array(form.horizon).fill(form.baseDemand)
        while (base.length < form.horizon) base.push(form.baseDemand)
        result[id] = base.slice(0, form.horizon)
      }
    }
    return result
  }
  return createRetailerDemands({
    retailerCount: form.retailerCount,
    horizon: form.horizon,
    baseDemand: form.baseDemand,
    steppedDemand: form.steppedDemand,
    stepWeek: form.stepWeek,
    demandNoise: form.demandNoise,
    demandRho: form.demandRho,
    seed: form.seed,
    demandPattern: form.demandPattern,
    spikeWeek: form.spikeWeek,
    spikeAmplitude: form.spikeAmplitude,
    seasonalPeriod: form.seasonalPeriod,
    seasonalAmplitude: form.seasonalAmplitude,
  })
}

export function scenarioFromForm(form: ScenarioForm, mode: AppMode) {
  const stageIds = activeStages(form.retailerCount)
  const policies = Object.fromEntries(
    stageIds.map(
      (id) => [id, form.stagePolicies[id] ?? form.autoPolicy] as const,
    ),
  ) as Record<string, PolicyKind>

  const humanRoles =
    mode === 'session' || mode === 'online'
      ? form.humanRoles.filter((id) => stageIds.includes(id))
      : stageIds.includes(form.playerRole)
        ? [form.playerRole]
        : (['retailer-1'] as StageId[])

  return {
    horizon: form.horizon,
    orderLeadTime: form.orderLeadTime,
    shippingLeadTime: form.shippingLeadTime,
    initialInventory: form.initialInventory,
    safetyBuffer: form.safetyBuffer,
    baseDemand: form.baseDemand,
    steppedDemand: form.steppedDemand,
    stepWeek: form.stepWeek,
    maWindow: form.maWindow,
    seed: form.seed,
    demandNoise: form.demandNoise,
    demandRho: form.demandRho,
    demandPattern: form.demandPattern,
    spikeWeek: form.spikeWeek,
    spikeAmplitude: form.spikeAmplitude,
    seasonalPeriod: form.seasonalPeriod,
    seasonalAmplitude: form.seasonalAmplitude,
    demands: demandsFromForm(form),
    leadTimeJitter: form.leadTimeJitter,
    retailerCount: form.retailerCount,
    factoryCapacity: parseCapacity(form.factoryCapacity),
    allocationRule: form.allocationRule as AllocationRule,
    policies,
    humanRoles,
    playerRole: humanRoles[0] ?? null,
    playerNames: form.playerNames,
    teachingMode: form.teachingMode,
    overtimeEnabled: form.overtimeEnabled,
    visibility: form.visibility,
    stockoutModel: form.stockoutModel,
    lostSalesFraction: form.lostSalesFraction,
    smoothingAlpha: form.smoothingAlpha,
    batchSize: form.batchSize,
    holdingCostPerUnit: form.holdingCostPerUnit,
    stockoutCostPerUnit: form.stockoutCostPerUnit,
    orderCostFixed: form.orderCostFixed,
    orderCostPerUnit: form.orderCostPerUnit,
    overtimeCostPerUnit: form.overtimeCostPerUnit,
    expediteCostPerUnit: form.expediteCostPerUnit,
    turnTimerSeconds: form.turnTimerSeconds,
  }
}
