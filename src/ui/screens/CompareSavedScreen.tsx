import { useMemo } from 'react'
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
import {
  analyzeRun,
  buildWeeklySeries,
  stageLabel,
} from '../../engine'
import type { SavedRun } from '../../persistence'
import { ChartTooltip } from '../ChartTooltip'
import { axisStyle, chartPalette, gridProps } from '../chartTheme'
import { formatRatio, formatStat, stageColor } from '../labels'

interface CompareSavedScreenProps {
  runs: [SavedRun, SavedRun]
  onBack: () => void
  onOpenRun: (run: SavedRun) => void
}

/** Side-by-side debrief of two saved runs from the Library. */
export function CompareSavedScreen({
  runs,
  onBack,
  onOpenRun,
}: CompareSavedScreenProps) {
  const [a, b] = runs

  const aAnalytics = useMemo(() => analyzeRun(a.history, a.config), [a])
  const bAnalytics = useMemo(() => analyzeRun(b.history, b.config), [b])

  const cumData = useMemo(() => {
    const aSeries = buildWeeklySeries(a.history)
    const bSeries = buildWeeklySeries(b.history)
    const weeks = Math.max(aSeries.length, bSeries.length)
    return Array.from({ length: weeks }, (_, i) => ({
      week: i + 1,
      [a.label]: aSeries[i]?.cumulativeChainCost ?? 0,
      [b.label]: bSeries[i]?.cumulativeChainCost ?? 0,
    }))
  }, [a, b])

  const stageIds = useMemo(() => {
    const ids = new Set<string>()
    for (const id of Object.keys(aAnalytics.stages)) ids.add(id)
    for (const id of Object.keys(bAnalytics.stages)) ids.add(id)
    return [...ids]
  }, [aAnalytics, bAnalytics])

  const rows: { label: string; a: string; b: string }[] = [
    { label: 'Chain cost', a: formatStat(aAnalytics.chain.totalCost), b: formatStat(bAnalytics.chain.totalCost) },
    { label: 'Grade', a: aAnalytics.benchmark.grade, b: bAnalytics.benchmark.grade },
    { label: 'Fill rate', a: `${(aAnalytics.chain.fillRate * 100).toFixed(0)}%`, b: `${(bAnalytics.chain.fillRate * 100).toFixed(0)}%` },
    { label: 'Service level', a: `${(aAnalytics.chain.serviceLevel * 100).toFixed(0)}%`, b: `${(bAnalytics.chain.serviceLevel * 100).toFixed(0)}%` },
    { label: 'Peak backlog', a: String(aAnalytics.chain.peakBacklog), b: String(bAnalytics.chain.peakBacklog) },
    { label: 'Unmet units', a: String(aAnalytics.chain.totalUnmet), b: String(bAnalytics.chain.totalUnmet) },
    { label: 'Cost / unit', a: formatStat(aAnalytics.chain.costPerUnitDelivered), b: formatStat(bAnalytics.chain.costPerUnitDelivered) },
  ]

  return (
    <div className="game">
      <header className="game-header">
        <div>
          <p className="week">Saved run comparison</p>
          <p className="role-line">
            {a.label} vs {b.label}
          </p>
        </div>
        <button type="button" className="ghost" onClick={onBack}>
          Back
        </button>
      </header>

      <section className="chart-block">
        <h2>Cumulative chain cost</h2>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={cumData}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="week" tick={axisStyle.tick} />
            <YAxis tick={axisStyle.tick} />
            <Tooltip content={<ChartTooltip />} />
            <Legend />
            <Line
              type="monotone"
              dataKey={a.label}
              stroke={chartPalette.accent}
              strokeWidth={2.5}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey={b.label}
              stroke={chartPalette.ordering}
              strokeWidth={2.5}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </section>

      <section className="chart-block">
        <h2>Head-to-head</h2>
        <table className="data-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th>{a.label}</th>
              <th>{b.label}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="mono">{row.a}</td>
                <td className="mono">{row.b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="chart-block">
        <h2>Bullwhip by stage</h2>
        <table className="data-table">
          <thead>
            <tr>
              <th>Stage</th>
              <th>{a.label}</th>
              <th>{b.label}</th>
            </tr>
          </thead>
          <tbody>
            {stageIds.map((id) => {
              const sa = aAnalytics.stages[id]
              const sb = bAnalytics.stages[id]
              return (
                <tr key={id}>
                  <td style={{ color: stageColor(id) }}>{stageLabel(id)}</td>
                  <td className="mono">{sa ? formatRatio(sa.bullwhipRatio) : '—'}</td>
                  <td className="mono">{sb ? formatRatio(sb.bullwhipRatio) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      <div className="setup-actions">
        <button type="button" className="ghost" onClick={() => onOpenRun(a)}>
          Open “{a.label}” debrief
        </button>
        <button type="button" className="ghost" onClick={() => onOpenRun(b)}>
          Open “{b.label}” debrief
        </button>
      </div>
    </div>
  )
}
