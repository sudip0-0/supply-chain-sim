import type { SimMetrics } from '../engine'
import { formatRatio, stageColor, stageLabel } from './labels'

interface MetricsPanelProps {
  metrics: SimMetrics
  title?: string
  stageIds?: string[]
}

export function MetricsPanel({
  metrics,
  title = 'Bullwhip & cost',
  stageIds,
}: MetricsPanelProps) {
  const ids = stageIds ?? Object.keys(metrics.stages)

  return (
    <section className="cost-block metrics-block">
      <h2>{title}</h2>
      <p className="metrics-sub">
        Chain cost {metrics.totalCost.toFixed(1)} · demand var{' '}
        {metrics.customerDemandVariance.toFixed(2)}
        {metrics.factoryUtilization != null &&
          ` · factory util ${(metrics.factoryUtilization * 100).toFixed(0)}%`}
        {metrics.capacityShortfallTotal > 0 &&
          ` · shortfall ${metrics.capacityShortfallTotal}`}
        {metrics.overtimeUnitsTotal > 0 &&
          ` · overtime units ${metrics.overtimeUnitsTotal}`}
      </p>
      <p className="metrics-sub">
        Ordering {metrics.orderingCostTotal.toFixed(1)} · overtime{' '}
        {metrics.overtimeCostTotal.toFixed(1)} · expedite{' '}
        {metrics.expediteCostTotal.toFixed(1)}
      </p>
      <ul className="cost-list metrics-list">
        {ids.map((role) => {
          const m = metrics.stages[role]
          if (!m) return null
          return (
            <li key={role}>
              <span className="cost-label" style={{ color: stageColor(role) }}>
                {stageLabel(role)}
              </span>
              <span className="cost-value">{formatRatio(m.bullwhipRatio)}×</span>
              <span className="cost-detail">
                total {m.totalCost.toFixed(1)} · hold {m.holdingCost.toFixed(1)} ·
                stock {m.stockoutCost.toFixed(1)}
                {(m.orderingCost > 0 ||
                  m.overtimeCost > 0 ||
                  m.expediteCost > 0) &&
                  ` · ord ${m.orderingCost.toFixed(1)} / ot ${m.overtimeCost.toFixed(1)} / exp ${m.expediteCost.toFixed(1)}`}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
