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

/** Mirror last observed demand. */
export function passThroughOrder(stage: StageState): number {
  return Math.max(0, Math.round(stage.lastDemand))
}

/** Base-stock using a moving average of recent demand. */
export function movingAverageOrder(
  stage: StageState,
  totalLeadTime: number,
  safetyBuffer: number,
  maWindow: number,
): number {
  const window = Math.max(1, maWindow)
  const recent = stage.demandHistory.slice(-window)
  const expected =
    recent.length > 0 ? mean(recent) : Math.max(0, stage.lastDemand)
  return baseStockOrder(stage, expected, totalLeadTime, safetyBuffer)
}

export function computeAutoOrder(
  stage: StageState,
  policy: PolicyKind,
  totalLeadTime: number,
  safetyBuffer: number,
  maWindow: number,
): number {
  switch (policy) {
    case 'passThrough':
      return passThroughOrder(stage)
    case 'movingAverage':
      return movingAverageOrder(stage, totalLeadTime, safetyBuffer, maWindow)
    case 'baseStock':
    default:
      return baseStockOrder(
        stage,
        stage.lastDemand,
        totalLeadTime,
        safetyBuffer,
      )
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
}
