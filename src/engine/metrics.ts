import type { SimMetrics, StageMetrics, WeekSnapshot } from './types'

export function variance(values: number[]): number {
  if (values.length === 0) return 0
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  return values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length
}

function stageTotal(stage: {
  holdingCost: number
  stockoutCost: number
  orderingCost: number
  overtimeCost: number
  expediteCost: number
}): number {
  return (
    stage.holdingCost +
    stage.stockoutCost +
    stage.orderingCost +
    stage.overtimeCost +
    stage.expediteCost
  )
}

export function computeMetrics(history: WeekSnapshot[]): SimMetrics {
  const customerDemand = history.map((h) => h.customerDemand)
  const customerDemandVariance = variance(customerDemand)

  const stageIds =
    history.length > 0 ? Object.keys(history[history.length - 1]!.stages) : []

  const stages = Object.fromEntries(
    stageIds.map((role) => {
      const orders = history.map((h) => h.stages[role]?.orderPlaced ?? 0)
      const orderVariance = variance(orders)
      const last = history[history.length - 1]?.stages[role]
      const holdingCost = last?.holdingCost ?? 0
      const stockoutCost = last?.stockoutCost ?? 0
      const orderingCost = last?.orderingCost ?? 0
      const overtimeCost = last?.overtimeCost ?? 0
      const expediteCost = last?.expediteCost ?? 0
      const totalCost = last
        ? stageTotal(last)
        : 0
      const bullwhipRatio =
        customerDemandVariance > 1e-9
          ? orderVariance / customerDemandVariance
          : orderVariance > 0
            ? Number.POSITIVE_INFINITY
            : 1

      const metrics: StageMetrics = {
        role,
        orderVariance,
        bullwhipRatio,
        totalCost,
        holdingCost,
        stockoutCost,
        orderingCost,
        overtimeCost,
        expediteCost,
      }
      return [role, metrics]
    }),
  ) as Record<string, StageMetrics>

  const totalCost = stageIds.reduce(
    (sum, role) => sum + (stages[role]?.totalCost ?? 0),
    0,
  )

  const capacityShortfallTotal = history.reduce(
    (sum, h) => sum + (h.stages.factory?.capacityShortfall ?? 0),
    0,
  )

  const overtimeUnitsTotal = history.reduce(
    (sum, h) => sum + (h.factoryOvertime ?? 0),
    0,
  )

  const orderingCostTotal = stageIds.reduce(
    (sum, role) => sum + (stages[role]?.orderingCost ?? 0),
    0,
  )
  const overtimeCostTotal = stageIds.reduce(
    (sum, role) => sum + (stages[role]?.overtimeCost ?? 0),
    0,
  )
  const expediteCostTotal = stageIds.reduce(
    (sum, role) => sum + (stages[role]?.expediteCost ?? 0),
    0,
  )

  let factoryUtilization: number | null = null
  const capped = history.filter((h) => h.factoryCapacity != null)
  if (capped.length > 0) {
    const util = capped.map((h) => {
      const cap = h.factoryCapacity!
      if (cap <= 0) return 0
      // Regular capacity util (overtime can push produced above 100%)
      return Math.min(1.5, h.factoryProduced / cap)
    })
    factoryUtilization = util.reduce((a, b) => a + b, 0) / util.length
  }

  return {
    customerDemandVariance,
    stages,
    totalCost,
    factoryUtilization,
    capacityShortfallTotal,
    overtimeUnitsTotal,
    orderingCostTotal,
    overtimeCostTotal,
    expediteCostTotal,
  }
}
