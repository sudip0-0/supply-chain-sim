import { createRng, type Rng } from './rng'
import { retailerIds } from './stages'
import { DEMAND_PATTERNS, type DemandPattern } from './types'

export { DEMAND_PATTERNS }
export type { DemandPattern }

/** Classic step demand: flat, then a sustained step-up. */
export function createStepDemand(
  horizon: number,
  base = 4,
  stepped = 8,
  stepWeek = 5,
): number[] {
  return Array.from({ length: horizon }, (_, week) =>
    week < stepWeek ? base : stepped,
  )
}

/**
 * Step demand with Gaussian noise and optional AR(1) residual.
 * demand_t = max(0, round(mu_t + rho * prevResidual + eps))
 */
export function createStochasticDemand(
  horizon: number,
  base: number,
  stepped: number,
  stepWeek: number,
  noiseSigma: number,
  demandRho: number,
  rng: Rng,
): number[] {
  const rho = Math.min(1, Math.max(-1, demandRho))
  const sigma = Math.max(0, noiseSigma)
  let residual = 0
  const out: number[] = []

  for (let week = 0; week < horizon; week++) {
    const mu = week < stepWeek ? base : stepped
    const eps = sigma > 0 ? rng.nextGaussian() * sigma : 0
    residual = rho * residual + eps
    out.push(Math.max(0, Math.round(mu + residual)))
  }

  return out
}

/** Sinusoidal seasonal demand around a base level. */
export function createSeasonalDemand(
  horizon: number,
  base: number,
  amplitude: number,
  period: number,
  noiseSigma: number,
  rng: Rng,
): number[] {
  const p = Math.max(2, period)
  const amp = Math.max(0, amplitude)
  const sigma = Math.max(0, noiseSigma)
  return Array.from({ length: horizon }, (_, week) => {
    const mu = base + amp * Math.sin((2 * Math.PI * week) / p)
    const eps = sigma > 0 ? rng.nextGaussian() * sigma : 0
    return Math.max(0, Math.round(mu + eps))
  })
}

/** Step demand with a one-off spike at spikeWeek. */
export function createSpikeDemand(
  horizon: number,
  base: number,
  stepped: number,
  stepWeek: number,
  spikeWeek: number,
  spikeAmplitude: number,
  noiseSigma: number,
  demandRho: number,
  rng: Rng,
): number[] {
  const series = createStochasticDemand(
    horizon,
    base,
    stepped,
    stepWeek,
    noiseSigma,
    demandRho,
    rng,
  )
  const idx = Math.min(horizon - 1, Math.max(0, Math.floor(spikeWeek)))
  if (idx >= 0 && idx < series.length) {
    series[idx] = Math.max(0, Math.round((series[idx] ?? 0) + spikeAmplitude))
  }
  return series
}

/** Random-walk demand starting at base. */
export function createRandomWalkDemand(
  horizon: number,
  base: number,
  noiseSigma: number,
  rng: Rng,
): number[] {
  const sigma = Math.max(0.1, noiseSigma || 1)
  let level = base
  const out: number[] = []
  for (let week = 0; week < horizon; week++) {
    level = Math.max(0, level + rng.nextGaussian() * sigma)
    out.push(Math.max(0, Math.round(level)))
  }
  return out
}

export interface DemandSeriesOptions {
  horizon: number
  baseDemand: number
  steppedDemand: number
  stepWeek: number
  demandNoise: number
  demandRho: number
  seed: number
  demandPattern?: DemandPattern
  spikeWeek?: number
  spikeAmplitude?: number
  seasonalPeriod?: number
  seasonalAmplitude?: number
  demand?: number[]
}

export function createDemandSeries(options: DemandSeriesOptions): number[] {
  if (options.demand) return options.demand
  const pattern = options.demandPattern ?? 'step'
  const rng = createRng(options.seed)

  if (pattern === 'custom') {
    // Without an explicit series, fall back to step so callers always get length=horizon
    return createStepDemand(
      options.horizon,
      options.baseDemand,
      options.steppedDemand,
      options.stepWeek,
    )
  }

  if (pattern === 'seasonal') {
    return createSeasonalDemand(
      options.horizon,
      options.baseDemand,
      options.seasonalAmplitude ?? options.baseDemand * 0.5,
      options.seasonalPeriod ?? 8,
      options.demandNoise,
      rng,
    )
  }

  if (pattern === 'spike') {
    return createSpikeDemand(
      options.horizon,
      options.baseDemand,
      options.steppedDemand,
      options.stepWeek,
      options.spikeWeek ?? options.stepWeek,
      options.spikeAmplitude ?? options.steppedDemand,
      options.demandNoise,
      options.demandRho,
      rng,
    )
  }

  if (pattern === 'randomWalk') {
    return createRandomWalkDemand(
      options.horizon,
      options.baseDemand,
      options.demandNoise,
      rng,
    )
  }

  // step (default): preserve prior behaviour when noise/rho are zero
  if (options.demandNoise <= 0 && options.demandRho === 0) {
    return createStepDemand(
      options.horizon,
      options.baseDemand,
      options.steppedDemand,
      options.stepWeek,
    )
  }
  return createStochasticDemand(
    options.horizon,
    options.baseDemand,
    options.steppedDemand,
    options.stepWeek,
    options.demandNoise,
    options.demandRho,
    rng,
  )
}

/** Independent demand path per retailer (seed + index offset). */
export function createRetailerDemands(options: {
  retailerCount: number
  horizon: number
  baseDemand: number
  steppedDemand: number
  stepWeek: number
  demandNoise: number
  demandRho: number
  seed: number
  demandPattern?: DemandPattern
  spikeWeek?: number
  spikeAmplitude?: number
  seasonalPeriod?: number
  seasonalAmplitude?: number
  demands?: Record<string, number[]>
}): Record<string, number[]> {
  if (options.demands) return options.demands

  const ids = retailerIds(options.retailerCount)
  const result: Record<string, number[]> = {}
  ids.forEach((id, index) => {
    result[id] = createDemandSeries({
      horizon: options.horizon,
      baseDemand: options.baseDemand,
      steppedDemand: options.steppedDemand,
      stepWeek: options.stepWeek,
      demandNoise: options.demandNoise,
      demandRho: options.demandRho,
      seed: options.seed + index * 17_411,
      demandPattern: options.demandPattern,
      spikeWeek: options.spikeWeek,
      spikeAmplitude: options.spikeAmplitude,
      seasonalPeriod: options.seasonalPeriod,
      seasonalAmplitude: options.seasonalAmplitude,
    })
  })
  return result
}

export function sumDemandAtWeek(
  demands: Record<string, number[]>,
  week: number,
): number {
  return Object.values(demands).reduce(
    (sum, series) => sum + (series[week] ?? 0),
    0,
  )
}

/** Fields that force demand regeneration when changed in a lobby. */
export const DEMAND_CONFIG_KEYS = [
  'horizon',
  'baseDemand',
  'steppedDemand',
  'stepWeek',
  'demandNoise',
  'demandRho',
  'seed',
  'demandPattern',
  'spikeWeek',
  'spikeAmplitude',
  'seasonalPeriod',
  'seasonalAmplitude',
  'retailerCount',
  'demands',
] as const

export function demandFieldsChanged(
  prev: Partial<{ [K in (typeof DEMAND_CONFIG_KEYS)[number]]: unknown }>,
  next: Partial<{ [K in (typeof DEMAND_CONFIG_KEYS)[number]]: unknown }>,
): boolean {
  return DEMAND_CONFIG_KEYS.some((key) => {
    if (!(key in next)) return false
    return JSON.stringify(prev[key]) !== JSON.stringify(next[key])
  })
}
