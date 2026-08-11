import { pipelineSum } from './pipeline'
import type { PolicyKind, StageState } from './types'

function mean(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((a, b) => a + b, 0) / values.length
}

/** Order-up-to / base-stock using a demand forecast. */
export function baseStockOrder(
  stage: StageState,
  expectedDemand: number,
  totalLeadTime: number,
  safetyBuffer: number,
): number {
  const expected = Math.max(0, expectedDemand)
  const target = expected * (totalLeadTime + 1) + safetyBuffer
  return Math.max(
    0,
    Math.round(
      target -
        stage.inventory -
        pipelineSum(stage.incomingShipments) -
        pipelineSum(stage.ordersInTransit) +
        stage.backorder,
    ),
  )
}

/**
 * Mirror the last observed demand. When `observed` is given (information
 * sharing), order from the shared number instead of local lastDemand.
 */
export function passThroughOrder(
  stage: StageState,
  observed?: number,
): number {
  return Math.max(0, Math.round(observed ?? stage.lastDemand))
}

/** Base-stock using a moving average of recent demand. */
export function movingAverageOrder(
  stage: StageState,
  totalLeadTime: number,
  safetyBuffer: number,
  maWindow: number,
  observed?: number,
): number {
  const window = Math.max(1, maWindow)
  const recent =
    observed != null ? [observed] : stage.demandHistory.slice(-window)
  const expected =
    recent.length > 0 ? mean(recent) : Math.max(0, observed ?? stage.lastDemand)
  return baseStockOrder(stage, expected, totalLeadTime, safetyBuffer)
}

/**
 * Exponential smoothing forecast (alpha) with base-stock order-up-to.
 * Keeps its forecast on the stage so it survives across weeks.
 */
export function sesOrder(
  stage: StageState,
  totalLeadTime: number,
  safetyBuffer: number,
  alpha: number,
  observed?: number,
): number {
  const a = Math.min(1, Math.max(0, alpha))
  const demand = observed ?? stage.lastDemand
  const prev = stage.sesForecast ?? demand
  const forecast = a * demand + (1 - a) * prev
  stage.sesForecast = forecast
  return baseStockOrder(stage, forecast, totalLeadTime, safetyBuffer)
}

/**
 * Min-max (s, S): order in fixed batches when inventory position
 * (on hand + pipeline − backorder) falls to or below the reorder point s.
 */
export function minMaxOrder(
  stage: StageState,
  totalLeadTime: number,
  safetyBuffer: number,
  batchSize: number,
  observed?: number,
): number {
  const batch = Math.max(1, Math.round(batchSize))
  const demand = observed ?? stage.lastDemand
  const s = Math.max(0, demand * (totalLeadTime + 1)) + safetyBuffer
  const position =
    stage.inventory +
    pipelineSum(stage.incomingShipments) +
    pipelineSum(stage.ordersInTransit) -
    stage.backorder
  if (position > s) return 0
  const order = s + batch - position
  return Math.max(0, Math.round(order))
}

/**
 * Holt's linear trend: level + trend smoothing, order-up-to with the
 * one-step-ahead forecast. Trend gain is alpha/2 (keeps one knob).
 */
export function holtOrder(
  stage: StageState,
  totalLeadTime: number,
  safetyBuffer: number,
  alpha: number,
  observed?: number,
): number {
  const a = Math.min(1, Math.max(0, alpha))
  const beta = a / 2
  const demand = observed ?? stage.lastDemand
  const prevLevel = stage.holtLevel ?? demand
  const prevTrend = stage.holtTrend ?? 0
  const level = a * demand + (1 - a) * (prevLevel + prevTrend)
  const trend = beta * (level - prevLevel) + (1 - beta) * prevTrend
  stage.holtLevel = level
  stage.holtTrend = trend
  return baseStockOrder(stage, level + trend, totalLeadTime, safetyBuffer)
}

export function computeAutoOrder(
  stage: StageState,
  policy: PolicyKind,
  totalLeadTime: number,
  safetyBuffer: number,
  maWindow: number,
  smoothingAlpha = 0.3,
  batchSize = 12,
  sharedDemand?: number,
): number {
  const observed =
    sharedDemand != null ? Math.max(0, Math.round(sharedDemand)) : undefined
  switch (policy) {
    case 'passThrough':
      return passThroughOrder(stage, observed)
    case 'movingAverage':
      return movingAverageOrder(
        stage,
        totalLeadTime,
        safetyBuffer,
        maWindow,
        observed,
      )
    case 'ses':
      return sesOrder(stage, totalLeadTime, safetyBuffer, smoothingAlpha, observed)
    case 'minMax':
      return minMaxOrder(stage, totalLeadTime, safetyBuffer, batchSize, observed)
    case 'holt':
      return holtOrder(stage, totalLeadTime, safetyBuffer, smoothingAlpha, observed)
    case 'baseStock':
    default:
      return baseStockOrder(stage, observed ?? stage.lastDemand, totalLeadTime, safetyBuffer)
  }
}

/** @deprecated Prefer computeAutoOrder / baseStockOrder */
export function autoOrder(
  stage: StageState,
  totalLeadTime: number,
  safetyBuffer: number,
): number {
  return baseStockOrder(stage, stage.lastDemand, totalLeadTime, safetyBuffer)
}

export const POLICY_LABELS: Record<PolicyKind, string> = {
  baseStock: 'Base-stock',
  passThrough: 'Pass-through',
  movingAverage: 'Moving average',
  ses: 'Exp. smoothing',
  minMax: 'Min-max (s,S)',
  holt: 'Holt trend',
}
