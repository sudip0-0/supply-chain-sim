import { useMemo, useState } from 'react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  MonteCarloCompareResult,
  RunSummary,
  SimMetrics,
  WeekSnapshot,
} from '../engine'
import { MetricsPanel } from './MetricsPanel'
import { formatStat, stageColor, stageLabel } from './labels'

function stageIdsFromHistory(history: WeekSnapshot[]): string[] {
  if (history.length === 0) return []
  return Object.keys(history[history.length - 1]!.stages)
}

interface ChartsProps {
  history: WeekSnapshot[]
  metrics?: SimMetrics
}

export function Charts({ history, metrics }: ChartsProps) {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const stageIds = useMemo(() => stageIdsFromHistory(history), [history])

  const toggleSeries = (dataKey: unknown) => {
    if (dataKey == null) return
    const key = String(dataKey)
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const onLegendClick = (e: { dataKey?: unknown }) =>
    toggleSeries(e.dataKey)

  const visible = (id: string) => !hidden.has(id)

  const lineProps = (id: string) => ({
    type: 'monotone' as const,
    dataKey: id,
    name: stageLabel(id),
    stroke: stageColor(id),
    strokeWidth: 2,
    dot: false,
  })

  const inventoryData = useMemo(
    () =>
      history.map((h) => {
        const row: Record<string, number> = { week: h.week }
        for (const id of stageIds) {
          row[id] = h.stages[id]?.inventory ?? 0
        }
        return row
      }),
    [history, stageIds],
  )

  const orderData = useMemo(
    () =>
      history.map((h) => {
        const row: Record<string, number> = {
          week: h.week,
          customer: h.customerDemand,
        }
        for (const id of stageIds) {
          row[id] = h.stages[id]?.orderPlaced ?? 0
        }
        return row
      }),
    [history, stageIds],
  )

  const backorderData = useMemo(
    () =>
      history.map((h) => {
        const row: Record<string, number> = { week: h.week }
        for (const id of stageIds) {
          row[id] = h.stages[id]?.backorder ?? 0
        }
        return row
      }),
    [history, stageIds],
  )

  const pipelineData = useMemo(
    () =>
      history.map((h) => {
        const row: Record<string, number> = { week: h.week }
        for (const id of stageIds) {
          const s = h.stages[id]
          row[id] =
            (s?.incomingShipments?.reduce((a, b) => a + b.qty, 0) ?? 0) +
            (s?.ordersInTransit?.reduce((a, b) => a + b.qty, 0) ?? 0)
        }
        return row
      }),
    [history, stageIds],
  )

  if (history.length === 0) {
    return (
      <p className="charts-empty">
        Advance a week to see inventory and order charts.
      </p>
    )
  }

  return (
    <div className="charts">
      <section className="chart-block">
        <h2>Inventory</h2>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={inventoryData}>
            <CartesianGrid stroke="rgba(20,24,28,0.08)" />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend onClick={onLegendClick} />
            {stageIds.filter(visible).map((id) => (
              <Line key={id} {...lineProps(id)} />
            ))}
          </LineChart>
        </ResponsiveContainer>
        <p className="metrics-sub">Click a stage in the legend to hide it.</p>
      </section>

      <section className="chart-block">
        <h2>Backorders</h2>
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={backorderData}>
            <CartesianGrid stroke="rgba(20,24,28,0.08)" />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend onClick={onLegendClick} />
            {stageIds.filter(visible).map((id) => (
              <Line key={id} {...lineProps(id)} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </section>

      <section className="chart-block">
        <h2>Pipeline (in transit + on order)</h2>
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={pipelineData}>
            <CartesianGrid stroke="rgba(20,24,28,0.08)" />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend onClick={onLegendClick} />
            {stageIds.filter(visible).map((id) => (
              <Line key={id} {...lineProps(id)} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </section>

      <section className="chart-block">
        <h2>Orders</h2>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={orderData}>
            <CartesianGrid stroke="rgba(20,24,28,0.08)" />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend onClick={onLegendClick} />
            <Line
              type="monotone"
              dataKey="customer"
              name="Customer demand"
              stroke="#14181c"
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
            />
            {stageIds.filter(visible).map((id) => (
              <Line key={id} {...lineProps(id)} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </section>

      {metrics && <MetricsPanel metrics={metrics} stageIds={stageIds} />}
    </div>
  )
}

interface CompareChartsProps {
  runs: [RunSummary, RunSummary]
}

export function CompareCharts({ runs }: CompareChartsProps) {
  const [a, b] = runs
  const weeks = Math.max(a.history.length, b.history.length)
  const orderData = Array.from({ length: weeks }, (_, i) => ({
    week: i + 1,
    customer: a.history[i]?.customerDemand ?? b.history[i]?.customerDemand ?? 0,
    aFactory: a.history[i]?.stages.factory?.orderPlaced ?? null,
    bFactory: b.history[i]?.stages.factory?.orderPlaced ?? null,
  }))

  return (
    <div className="charts">
      <section className="chart-block">
        <h2>Factory orders (overlay)</h2>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={orderData}>
            <CartesianGrid stroke="rgba(20,24,28,0.08)" />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend />
            <Line
              type="monotone"
              dataKey="customer"
              name="Customer demand"
              stroke="#14181c"
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="aFactory"
              name={`${a.label} factory`}
              stroke="#0f6e56"
              strokeWidth={2}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="bFactory"
              name={`${b.label} factory`}
              stroke="#8a3419"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </section>

      <div className="compare-metrics">
        <MetricsPanel metrics={a.metrics} title={`${a.label}`} />
        <MetricsPanel metrics={b.metrics} title={`${b.label}`} />
      </div>
    </div>
  )
}

interface MonteCarloChartsProps {
  result: MonteCarloCompareResult
}

export function MonteCarloCharts({ result }: MonteCarloChartsProps) {
  const [a, b] = result.policies
  const weeks = Math.max(a.meanFactoryOrders.length, b.meanFactoryOrders.length)
  const orderData = Array.from({ length: weeks }, (_, i) => ({
    week: i + 1,
    customer: a.meanCustomerDemand[i] ?? b.meanCustomerDemand[i] ?? 0,
    aFactory: a.meanFactoryOrders[i] ?? null,
    bFactory: b.meanFactoryOrders[i] ?? null,
  }))

  return (
    <div className="charts">
      <section className="chart-block">
        <h2>Mean factory orders ({result.runs} runs)</h2>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={orderData}>
            <CartesianGrid stroke="rgba(20,24,28,0.08)" />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend />
            <Line
              type="monotone"
              dataKey="customer"
              name="Mean customer demand"
              stroke="#14181c"
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="aFactory"
              name={`${a.label} mean factory`}
              stroke="#0f6e56"
              strokeWidth={2}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="bFactory"
              name={`${b.label} mean factory`}
              stroke="#8a3419"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </section>

      <section className="cost-block">
        <h2>Monte Carlo summary</h2>
        <p className="metrics-sub">
          Seeds {result.baseSeed}…{result.baseSeed + result.runs - 1}
        </p>
        <table className="mc-table">
          <thead>
            <tr>
              <th>Policy</th>
              <th>Cost mean</th>
              <th>Cost p50</th>
              <th>Cost p90</th>
              <th>Factory BW mean</th>
              <th>Factory BW p90</th>
            </tr>
          </thead>
          <tbody>
            {result.policies.map((p) => (
              <tr key={p.policy}>
                <td>{p.label}</td>
                <td>{formatStat(p.totalCost.mean)}</td>
                <td>{formatStat(p.totalCost.p50)}</td>
                <td>{formatStat(p.totalCost.p90)}</td>
                <td>{formatStat(p.factoryBullwhip.mean)}</td>
                <td>{formatStat(p.factoryBullwhip.p90)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="compare-metrics">
        <MetricsPanel
          metrics={a.representative.metrics}
          title={`${a.label} · median-cost run`}
        />
        <MetricsPanel
          metrics={b.representative.metrics}
          title={`${b.label} · median-cost run`}
        />
      </div>
    </div>
  )
}
