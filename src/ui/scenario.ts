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

/**
 * Serialize a ScenarioForm to a compact URL-safe string for `#scenario=` links.
 */
export function scenarioToHash(form: ScenarioForm): string {
  const json = JSON.stringify(form)
  // base64url without padding
  const b64 = btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  return b64
}

/**
 * Validate an untrusted parsed value (URL hash or imported file) and coerce it
 * into a ScenarioForm. Returns null when the payload is unusable.
 */
export function sanitizeScenarioForm(raw: unknown): ScenarioForm | null {
  if (typeof raw !== 'object' || raw == null) return null
  const src = raw as Record<string, unknown>
  const out = { ...DEFAULT_FORM }

  const set = (key: string, value: unknown) => {
    ;(out as unknown as Record<string, unknown>)[key] = value
  }
  const num = (key: keyof ScenarioForm) => {
    const v = src[key as string]
    if (typeof v === 'number' && Number.isFinite(v)) set(key as string, v)
  }
  const str = (key: keyof ScenarioForm) => {
    const v = src[key as string]
    if (typeof v === 'string') set(key as string, v)
  }
  const bool = (key: keyof ScenarioForm) => {
    const v = src[key as string]
    if (typeof v === 'boolean') set(key as string, v)
  }

  const numericKeys: (keyof ScenarioForm)[] = [
    'horizon', 'orderLeadTime', 'shippingLeadTime', 'initialInventory',
    'safetyBuffer', 'baseDemand', 'steppedDemand', 'stepWeek', 'maWindow',
    'seed', 'demandNoise', 'demandRho', 'spikeWeek', 'spikeAmplitude',
    'seasonalPeriod', 'seasonalAmplitude', 'leadTimeJitter',
    'monteCarloRuns', 'retailerCount', 'lostSalesFraction',
    'smoothingAlpha', 'batchSize', 'holdingCostPerUnit',
    'stockoutCostPerUnit', 'orderCostFixed', 'orderCostPerUnit',
    'overtimeCostPerUnit', 'expediteCostPerUnit', 'turnTimerSeconds',
  ]
  for (const key of numericKeys) num(key)
  for (const key of [
    'playerRole', 'autoPolicy', 'demandPattern', 'allocationRule',
    'visibility', 'stockoutModel', 'factoryCapacity',
  ] as (keyof ScenarioForm)[]) {
    str(key)
  }
  for (const key of ['teachingMode', 'overtimeEnabled'] as (keyof ScenarioForm)[]) {
    bool(key)
  }

  // Structured fields.
  const stagePolicies = src.stagePolicies
  if (stagePolicies && typeof stagePolicies === 'object') {
    const policies = stagePolicies as Record<string, unknown>
    for (const id of ['retailer-1', 'retailer-2', 'retailer-3', 'wholesaler', 'distributor', 'factory']) {
      const v = policies[id]
      if (
        typeof v === 'string' &&
        ['baseStock', 'passThrough', 'movingAverage', 'ses', 'minMax', 'holt'].includes(v)
      ) {
        out.stagePolicies[id] = v as ScenarioForm['stagePolicies'][string]
      }
    }
  }
  const humanRoles = src.humanRoles
  if (Array.isArray(humanRoles)) {
    out.humanRoles = humanRoles.filter(
      (r): r is string =>
        typeof r === 'string' &&
        ['retailer-1', 'retailer-2', 'retailer-3', 'wholesaler', 'distributor', 'factory'].includes(r),
    )
  }
  const playerNames = src.playerNames
  if (playerNames && typeof playerNames === 'object') {
    const names = playerNames as Record<string, unknown>
    for (const [id, v] of Object.entries(names)) {
      if (typeof v === 'string') out.playerNames[id] = v.slice(0, 24)
    }
  }
  const customDemands = src.customDemands
  if (customDemands && typeof customDemands === 'object') {
    const demands = customDemands as Record<string, unknown>
    for (const [id, v] of Object.entries(demands)) {
      if (
        Array.isArray(v) &&
        v.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
        v.length > 0
      ) {
        out.customDemands[id] = (v as number[]).map((n) =>
          Math.max(0, Math.round(n)),
        )
      }
    }
  }

  out.retailerCount = Math.min(3, Math.max(1, Math.round(out.retailerCount)))
  out.horizon = Math.min(100, Math.max(5, Math.round(out.horizon)))
  return out
}

/** Decode a `#scenario=` hash value into a form, or null when invalid. */
export function scenarioFromHash(hash: string): ScenarioForm | null {
  if (!hash.startsWith('#scenario=')) return null
  const b64 = hash.slice('#scenario='.length)
  try {
    const json = decodeURIComponent(
      escape(atob(b64.replace(/-/g, '+').replace(/_/g, '/'))),
    )
    return sanitizeScenarioForm(JSON.parse(json))
  } catch {
    return null
  }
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
