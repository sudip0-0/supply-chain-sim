import type { RunAnalytics, StageAnalytics } from './analytics'
import { stageLabel } from './stages'
import type { SimConfig } from './types'

export interface Insight {
  severity: 'good' | 'warn' | 'info'
  title: string
  body: string
}

const COST_BUCKET_LABELS: Record<string, string> = {
  holding: 'holding',
  stockout: 'stockouts',
  ordering: 'ordering',
  overtime: 'overtime',
  expedite: 'expediting',
}

function pct(part: number, total: number): number {
  return total > 1e-9 ? (part / total) * 100 : 0
}

function shareOf(costs: StageAnalytics['costs'], total: number): {
  key: keyof StageAnalytics['costs']
  share: number
} {
  let bestKey: keyof StageAnalytics['costs'] = 'holding'
  let bestShare = -1
  for (const [key, value] of Object.entries(costs)) {
    const share = pct(value, total)
    if (share > bestShare) {
      bestKey = key as keyof StageAnalytics['costs']
      bestShare = share
    }
  }
  return { key: bestKey, share: bestShare }
}

/**
 * Turn a finished run's analytics into ranked, plain-language takeaways.
 * Deterministic and unit-testable: same run → same insights.
 */
export function generateInsights(
  analytics: RunAnalytics,
  config: SimConfig,
): Insight[] {
  const { chain, stages, benchmark } = analytics
  const stageIds = Object.keys(stages)
  const insights: Insight[] = []

  // 1. Benchmark result.
  if (benchmark.humanCost <= benchmark.best.totalCost) {
    insights.push({
      severity: 'good',
      title: `You matched or beat the best AI (${benchmark.best.label})`,
      body: `Chain cost ${chain.totalCost.toFixed(0)} vs the best policy's ${benchmark.best.totalCost.toFixed(0)}. Grade ${benchmark.grade} — keep the discipline that got you here.`,
    })
  } else {
    insights.push({
      severity: 'warn',
      title: `Best AI (${benchmark.best.label}) came in ${benchmark.pctVsBaseStock >= 0 ? 'cheaper' : 'more expensive'}`,
      body: `Your chain cost ${chain.totalCost.toFixed(0)} vs ${benchmark.best.totalCost.toFixed(0)} for the best policy (+${pct(chain.totalCost, benchmark.best.totalCost).toFixed(0)}%). Grade ${benchmark.grade}.`,
    })
  }

  // 2. Dominant cost bucket.
  const { key, share } = shareOf(chain.costs, chain.totalCost)
  if (share >= 20) {
    const body =
      key === 'stockout'
        ? `Stockouts were ${share.toFixed(0)}% of chain cost (${chain.costs.stockout.toFixed(0)}). A small safety buffer at the retailer usually beats panic catch-up orders.`
        : key === 'holding'
          ? `Holding cost was ${share.toFixed(0)}% of the total (${chain.costs.holding.toFixed(0)}). You likely ordered ahead of need — trust the pipeline and order the gap.`
          : key === 'expedite'
            ? `Expediting was ${share.toFixed(0)}% of chain cost (${chain.costs.expedite.toFixed(0)}). Check whether it actually reduced stockouts enough to pay for itself.`
            : `${COST_BUCKET_LABELS[key] ?? key} was ${share.toFixed(0)}% of chain cost (${chain.costs[key]?.toFixed(0) ?? '?'}). Worth re-tuning the scenario knobs.`
    insights.push({
      severity: key === 'stockout' ? 'warn' : 'info',
      title: `${COST_BUCKET_LABELS[key] ?? key} drove the cost`,
      body,
    })
  }

  // 3. Bullwhip hotspot.
  let whipStage: { id: string; ratio: number } | null = null
  for (const id of stageIds) {
    const ratio = stages[id]!.bullwhipRatio
    if (!Number.isFinite(ratio)) continue
    if (!whipStage || ratio > whipStage.ratio) whipStage = { id, ratio }
  }
  const retailRatio = stages[config.humanRoles[0] ?? 'retailer-1']
  if (whipStage && whipStage.ratio > 2.5) {
    const retailNote =
      retailRatio && Number.isFinite(retailRatio.bullwhipRatio)
        ? ` (retailer order variance was ${retailRatio.bullwhipRatio.toFixed(1)}× demand)`
        : ''
    insights.push({
      severity: 'warn',
      title: `The whip peaks at the ${stageLabel(whipStage.id)}`,
      body: `Order variance there was ${whipStage.ratio.toFixed(1)}× customer demand${retailNote}. Smooth orders and account for pipeline inventory.`,
    })
  }

  // 4. Service level.
  if (chain.fillRate < 0.95) {
    insights.push({
      severity: 'warn',
      title: `End customers missed ${chain.totalUnmet.toFixed(0)} units`,
      body: `Fill rate was ${(chain.fillRate * 100).toFixed(0)}%${chain.lostUnits > 0 ? ` and ${chain.lostUnits} units were lost to lost-sales` : ''}. Every unfilled unit either backorders or walks away.`,
    })
  } else if (chain.serviceLevel >= 0.99 && chain.totalUnmet <= 0) {
    insights.push({
      severity: 'good',
      title: 'Perfect service',
      body: 'Every unit of demand was filled on time. Make sure the holding cost of that reliability was worth it.',
    })
  }

  // 5. Expedite economics.
  if (chain.costs.expedite > 0) {
    const stockoutSaved =
      chain.totalCost > 0
        ? Math.max(0, pct(chain.costs.expedite, chain.totalCost) - pct(chain.costs.stockout, chain.totalCost))
        : 0
    insights.push({
      severity: 'info',
      title: `Expediting cost ${chain.costs.expedite.toFixed(0)}`,
      body:
        stockoutSaved > 0
          ? `That was ${pct(chain.costs.expedite, chain.totalCost).toFixed(0)}% of chain cost and outweighed stockout cost — use it as a targeted tool, not a habit.`
          : `That was ${pct(chain.costs.expedite, chain.totalCost).toFixed(0)}% of chain cost, while stockouts still cost ${chain.costs.stockout.toFixed(0)}. Faster orders did not fix the root cause.`,
    })
  }

  // 6. Capacity / overtime.
  if (config.factoryCapacity != null) {
    const factory = stages.factory
    if (factory && factory.capacityShortfall > 0) {
      insights.push({
        severity: 'warn',
        title: `Factory was capped (${factory.capacityShortfall} units short)`,
        body: config.overtimeEnabled
          ? 'Overtime cleared some of the queue, but at a premium. Ordering earlier and smoother would reduce both queue and overtime.'
          : 'Overtime is off, so extra orders just sat in the queue. Orders beyond capacity cannot arrive sooner.',
      })
    }
  }

  // 7. Phase lag.
  const factory = stages.factory
  if (factory && factory.phaseLag != null && factory.phaseLag > 0) {
    insights.push({
      severity: 'info',
      title: `Factory orders peaked ${factory.phaseLag} weeks after demand`,
      body: `That lag is the echo of the whip travelling up the chain. Shorten it by ordering from actual demand, not from your own inflated orders.`,
    })
  }

  return insights.slice(0, 6)
}
