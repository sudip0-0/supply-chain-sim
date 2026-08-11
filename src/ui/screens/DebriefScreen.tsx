import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { bestScoreKey, loadBest, saveBest } from '../../persistence/bestScore'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  analyzeRun,
  buildWeeklySeries,
  generateInsights,
  stageLabel,
  type SimConfig,
  type SimMetrics,
  type WeekSnapshot,
} from '../../engine'
import {
  downloadText,
  analyticsToCsv,
  decisionLogToCsv,
  historyToCsv,
  historyToWideCsv,
} from '../../persistence'
import { ChartTooltip } from '../ChartTooltip'
import {
  axisStyle,
  chartPalette,
  costBucketColors,
  gridProps,
} from '../chartTheme'
import { handleTablistKeydown } from '../a11y'
import { formatRatio, formatStat, stageColor } from '../labels'
import { ReplayPlayer } from '../ReplayPlayer'
import { exportScorecardPng } from '../scorecardPng'

export type DebriefTab = 'summary' | 'flow' | 'costs' | 'operations' | 'data' | 'replay'

const TABS: { id: DebriefTab; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'flow', label: 'Flow' },
  { id: 'costs', label: 'Costs' },
  { id: 'operations', label: 'Operations' },
  { id: 'data', label: 'Data' },
  { id: 'replay', label: 'Replay' },
]

const BUCKETS = [
  'holding',
  'stockout',
  'ordering',
  'overtime',
  'expedite',
] as const

interface DebriefScreenProps {
  config: SimConfig
  history: WeekSnapshot[]
  metrics: SimMetrics
  title?: string
  onBack?: () => void
  exportActions?: ReactNode
}

export function DebriefScreen({
  config,
  history,
  metrics,
  title = 'Debrief',
  onBack,
  exportActions,
}: DebriefScreenProps) {
  const [tab, setTab] = useState<DebriefTab>('summary')
  const [sortKey, setSortKey] = useState<string>('week')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const analytics = useMemo(
    () => analyzeRun(history, config),
    [history, config],
  )
  const { weekly, stages, chain, benchmark } = analytics
  const stageIds = useMemo(() => Object.keys(stages), [stages])
  const insights = useMemo(
    () => generateInsights(analytics, config),
    [analytics, config],
  )

  // Local leaderboard: record the best chain cost per scenario, and show it.
  const isHumanRun = (config.humanRoles?.length ?? 0) > 0
  const scenarioKey = useMemo(
    () => (isHumanRun ? bestScoreKey(config) : null),
    [config, isHumanRun],
  )
  const [best, setBest] = useState(() =>
    scenarioKey ? loadBest(scenarioKey) : null,
  )
  useEffect(() => {
    if (!isHumanRun || !scenarioKey) return
    const current = loadBest(scenarioKey)
    if (current == null || chain.totalCost < current.cost) {
      const score = {
        cost: chain.totalCost,
        grade: benchmark.grade,
        savedAt: new Date().toISOString(),
      }
      saveBest(scenarioKey, score)
      setBest(score)
    }
  }, [isHumanRun, scenarioKey, chain.totalCost, benchmark.grade])

  const gradeBlurb =
    benchmark.pctVsBaseStock <= 0
      ? `${Math.abs(benchmark.pctVsBaseStock).toFixed(0)}% below the base-stock benchmark`
      : `${benchmark.pctVsBaseStock.toFixed(0)}% above the base-stock benchmark`

  const series = useMemo(() => {
    const cumCostData = (() => {
      const humanByWeek = new Map(
        weekly.map((w) => [w.week, w.cumulativeChainCost]),
      )
      const policySeries = benchmark.policies.map((p) => {
        const byWeek = new Map<number, number>()
        for (const w of buildWeeklySeries(p.history)) {
          byWeek.set(w.week, w.cumulativeChainCost)
        }
        return { label: p.label, byWeek }
      })
      return weekly.map((w) => {
        const row: Record<string, number | string> = {
          week: w.week,
          You: humanByWeek.get(w.week) ?? 0,
        }
        for (const p of policySeries) {
          row[p.label] = p.byWeek.get(w.week) ?? 0
        }
        return row
      })
    })()

    const ampData = stageIds.map((id) => ({
      stage: stageLabel(id),
      amplification: Number.isFinite(stages[id]!.echelonAmplification ?? NaN)
        ? (stages[id]!.echelonAmplification ?? stages[id]!.bullwhipRatio)
        : stages[id]!.bullwhipRatio,
      bullwhip: Number.isFinite(stages[id]!.bullwhipRatio)
        ? stages[id]!.bullwhipRatio
        : 0,
    }))

    const orderFlowData = weekly.map((w) => {
      const row: Record<string, number> = {
        week: w.week,
        customer: w.customerDemand,
      }
      for (const id of stageIds) {
        row[id] = w.stages[id]?.orderPlaced ?? 0
      }
      return row
    })

    const netInvData = weekly.map((w) => {
      const row: Record<string, number> = { week: w.week }
      for (const id of stageIds) {
        row[id] = w.stages[id]?.netInventory ?? 0
      }
      return row
    })

    const pipelineData = weekly.map((w) => {
      const row: Record<string, number> = { week: w.week }
      for (const id of stageIds) {
        row[id] = w.stages[id]?.pipeline ?? 0
      }
      return row
    })

    const weeklyCostData = weekly.map((w) => ({
      week: w.week,
      holding: w.chainCost.holding,
      stockout: w.chainCost.stockout,
      ordering: w.chainCost.ordering,
      overtime: w.chainCost.overtime,
      expedite: w.chainCost.expedite,
    }))

    const costByStage = stageIds.map((id) => ({
      stage: stageLabel(id),
      holding: stages[id]!.costs.holding,
      stockout: stages[id]!.costs.stockout,
      ordering: stages[id]!.costs.ordering,
      overtime: stages[id]!.costs.overtime,
      expedite: stages[id]!.costs.expedite,
    }))

    const donutData = BUCKETS.map((b) => ({
      name: b,
      value: chain.costs[b],
      fill: costBucketColors[b],
    })).filter((d) => d.value > 0)

    const efficiencyData = stageIds.map((id) => ({
      stage: stageLabel(id),
      costPerUnit: stages[id]!.costPerUnitDelivered,
    }))

    const factoryOps = weekly.map((w) => ({
      week: w.week,
      produced: w.factoryProduced,
      overtime: w.factoryOvertime,
      capacity: w.factoryCapacity ?? 0,
      shortfall: w.stages.factory?.capacityShortfall ?? 0,
      queue: w.stages.factory?.productionQueue ?? 0,
    }))

    const fillSeries = weekly.map((w) => {
      const row: Record<string, number> = { week: w.week }
      for (const id of stageIds) {
        row[id] = (w.stages[id]?.fillRate ?? 1) * 100
      }
      return row
    })

    return {
      cumCostData,
      ampData,
      orderFlowData,
      netInvData,
      pipelineData,
      weeklyCostData,
      costByStage,
      donutData,
      efficiencyData,
      factoryOps,
      fillSeries,
    }
  }, [weekly, stageIds, stages, chain, benchmark.policies])

  const {
    cumCostData,
    ampData,
    orderFlowData,
    netInvData,
    pipelineData,
    weeklyCostData,
    costByStage,
    donutData,
    efficiencyData,
    factoryOps,
    fillSeries,
  } = series

  const decisionRows = useMemo(() => {
    const rows = history.map((h) => {
      const row: Record<string, string | number | boolean> = {
        week: h.week,
        demand: h.customerDemand,
      }
      for (const id of stageIds) {
        const s = h.stages[id]
        row[`${id}_order`] = s?.orderPlaced ?? 0
        row[`${id}_inv`] = s?.inventory ?? 0
        row[`${id}_bo`] = s?.backorder ?? 0
        row[`${id}_exp`] = s?.expedited ? 'Y' : ''
      }
      return row
    })
    const sorted = [...rows].sort((a, b) => {
      const av = a[sortKey]
      const bv = b[sortKey]
      const an = typeof av === 'number' ? av : Number(av) || 0
      const bn = typeof bv === 'number' ? bv : Number(bv) || 0
      return sortDir === 'asc' ? an - bn : bn - an
    })
    return sorted
  }, [history, stageIds, sortKey, sortDir])

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const exportBase = title.replace(/\s+/g, '-').toLowerCase()

  const copySummary = async () => {
    const text = [
      `${title} — grade ${benchmark.grade} · chain cost ${chain.totalCost.toFixed(0)} · fill rate ${(chain.fillRate * 100).toFixed(0)}%`,
      '',
      ...insights.map((i) => `• ${i.title}: ${i.body}`),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
  }

  const humanRoles = config.humanRoles?.length
    ? config.humanRoles
    : config.playerRole
      ? [config.playerRole]
      : []

  return (
    <div className="debrief" data-testid="debrief-screen">
      <header className="debrief-header">
        <div>
          <p className="week">{title}</p>
          <p className="role-line">
            Grade {benchmark.grade} · {gradeBlurb}
          </p>
        </div>
        {onBack && (
          <button type="button" className="ghost" onClick={onBack}>
            Back
          </button>
        )}
      </header>

      <div className="debrief-scorecard" data-testid="debrief-scorecard">
        <div className="debrief-grade" data-testid="debrief-grade">
          {benchmark.grade}
        </div>
        <div className="stat-row">
          <div className="stat">
            <span className="stat-label">Chain cost</span>
            <strong className="mono" data-testid="debrief-chain-cost">
              {formatStat(chain.totalCost)}
            </strong>
          </div>
          <div className="stat">
            <span className="stat-label">Service level</span>
            <strong className="mono">
              {(chain.serviceLevel * 100).toFixed(0)}%
            </strong>
          </div>
          <div className="stat">
            <span className="stat-label">Peak backlog</span>
            <strong className="mono">{chain.peakBacklog}</strong>
          </div>
          <div className="stat">
            <span className="stat-label">Factory bullwhip</span>
            <strong className="mono">
              {formatRatio(metrics.stages.factory?.bullwhipRatio ?? chain.factoryBullwhip)}×
            </strong>
          </div>
          {best && (
            <div className="stat">
              <span className="stat-label">Best for this scenario</span>
              <strong className="mono">
                {formatStat(best.cost)}
                {chain.totalCost <= best.cost && (
                  <span className="tag"> · your best</span>
                )}
              </strong>
            </div>
          )}
        </div>
      </div>

      <div className="debrief-tabs" role="tablist" aria-label="Debrief sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`debrief-panel-${t.id}`}
            className={tab === t.id ? 'primary' : 'ghost'}
            data-testid={`debrief-tab-${t.id}`}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) =>
              handleTablistKeydown(
                e,
                TABS.map((x) => x.id),
                tab,
                (id) => setTab(id as DebriefTab),
              )
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        className="debrief-panel"
        role="tabpanel"
        id={`debrief-panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        data-testid={`debrief-panel-${tab}`}
      >
        {tab === 'summary' && (
          <>
            {insights.length > 0 && (
              <section className="chart-block insights-block">
                <div className="insights-header">
                  <h2>What happened</h2>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => void copySummary()}
                  >
                    Copy summary
                  </button>
                </div>
                <ul className="insights-list">
                  {insights.map((insight, i) => (
                    <li key={i} className={`insight-${insight.severity}`}>
                      <strong>{insight.title}</strong>
                      <p>{insight.body}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="chart-block">
              <h2>Cumulative cost vs AI</h2>
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={cumCostData}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="You"
                    stroke={chartPalette.ink}
                    strokeWidth={2.5}
                    dot={false}
                  />
                  {benchmark.policies.map((p, i) => (
                    <Line
                      key={p.policy}
                      type="monotone"
                      dataKey={p.label}
                      stroke={chartPalette.benchmark[i % chartPalette.benchmark.length]}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      dot={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </section>

            <section className="chart-block">
              <h2>Echelon amplification</h2>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={ampData}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="stage" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <ReferenceLine y={1} stroke={chartPalette.muted} strokeDasharray="4 4" />
                  <Bar dataKey="amplification" name="Amplification">
                    {ampData.map((_, i) => (
                      <Cell key={stageIds[i]} fill={stageColor(stageIds[i]!)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </section>

            {humanRoles.length > 0 && (
              <section className="chart-block">
                <h2>Player leaderboard</h2>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th>Cost</th>
                      <th>vs best AI</th>
                      <th>Expedites</th>
                      <th>Smoothness</th>
                    </tr>
                  </thead>
                  <tbody>
                    {humanRoles.map((role) => {
                      const s = stages[role]
                      if (!s) return null
                      const name = config.playerNames?.[role] ?? stageLabel(role)
                      const vsBest = s.totalCost - benchmark.best.totalCost / stageIds.length
                      return (
                        <tr key={role}>
                          <td>{name}</td>
                          <td>{stageLabel(role)}</td>
                          <td className="mono">{formatStat(s.totalCost)}</td>
                          <td className="mono">{formatStat(vsBest)}</td>
                          <td className="mono">{s.expediteCount}</td>
                          <td className="mono">{formatStat(s.orderSmoothness)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </section>
            )}

            <p className="metrics-sub" data-testid="debrief-benchmark-figure">
              Best AI ({benchmark.best.label}): {formatStat(benchmark.best.totalCost)} ·
              you {benchmark.humanCost <= benchmark.best.totalCost ? 'matched or beat' : 'trailed'} by{' '}
              {formatStat(Math.abs(benchmark.humanCost - benchmark.best.totalCost))}
            </p>
          </>
        )}

        {tab === 'flow' && (
          <>
            <section className="chart-block">
              <h2>Orders vs customer demand</h2>
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={orderFlowData}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  {config.stepWeek > 0 && (
                    <ReferenceLine
                      x={config.stepWeek}
                      stroke={chartPalette.muted}
                      strokeDasharray="3 3"
                      label="Step"
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="customer"
                    name="Customer"
                    stroke={chartPalette.demand}
                    strokeDasharray="4 4"
                    strokeWidth={2}
                    dot={false}
                  />
                  {stageIds.map((id) => (
                    <Line
                      key={id}
                      type="monotone"
                      dataKey={id}
                      name={stageLabel(id)}
                      stroke={stageColor(id)}
                      strokeWidth={2}
                      dot={false}
                    />
                  ))}
                  <Brush dataKey="week" height={22} stroke={chartPalette.accent} />
                </LineChart>
              </ResponsiveContainer>
            </section>

            <section className="chart-block">
              <h2>Net inventory</h2>
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={netInvData}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  <ReferenceLine y={0} stroke={chartPalette.muted} />
                  {stageIds.map((id) => (
                    <Area
                      key={id}
                      type="monotone"
                      dataKey={id}
                      name={stageLabel(id)}
                      stroke={stageColor(id)}
                      fill={stageColor(id)}
                      fillOpacity={0.15}
                      strokeWidth={1.5}
                    />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            </section>

            <section className="chart-block">
              <h2>Pipeline / WIP</h2>
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={pipelineData}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  {stageIds.map((id) => (
                    <Area
                      key={id}
                      type="monotone"
                      dataKey={id}
                      name={stageLabel(id)}
                      stackId="pipe"
                      stroke={stageColor(id)}
                      fill={stageColor(id)}
                      fillOpacity={0.55}
                    />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            </section>

            <section className="chart-block">
              <h2>Phase lag</h2>
              <div className="phase-lag-strip">
                {stageIds.map((id) => {
                  const s = stages[id]!
                  return (
                    <div key={id} className="phase-lag-item">
                      <span style={{ color: stageColor(id) }}>{stageLabel(id)}</span>
                      <strong className="mono">
                        peak w{s.peakOrderWeek ?? '—'}
                        {s.phaseLag != null ? ` (lag ${s.phaseLag})` : ''}
                      </strong>
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        )}

        {tab === 'costs' && (
          <>
            <section className="chart-block">
              <h2>Weekly chain cost by bucket</h2>
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={weeklyCostData}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  {BUCKETS.map((b) => (
                    <Area
                      key={b}
                      type="monotone"
                      dataKey={b}
                      stackId="cost"
                      stroke={costBucketColors[b]}
                      fill={costBucketColors[b]}
                      fillOpacity={0.7}
                    />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            </section>

            <section className="chart-block">
              <h2>Cost by stage</h2>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={costByStage}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="stage" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  {BUCKETS.map((b) => (
                    <Bar key={b} dataKey={b} stackId="s" fill={costBucketColors[b]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </section>

            <div className="debrief-split">
              <section className="chart-block">
                <h2>Cost composition</h2>
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={2}
                    >
                      {donutData.map((d) => (
                        <Cell key={d.name} fill={d.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </section>
              <section className="chart-block">
                <h2>Cost per unit delivered</h2>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={efficiencyData}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="stage" tick={axisStyle.tick} />
                    <YAxis tick={axisStyle.tick} />
                    <Tooltip content={<ChartTooltip />} />
                    <Bar dataKey="costPerUnit" name="Cost / unit" fill={chartPalette.accent} />
                  </BarChart>
                </ResponsiveContainer>
              </section>
            </div>
          </>
        )}

        {tab === 'operations' && (
          <>
            <section className="chart-block">
              <h2>Factory produced vs capacity</h2>
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart data={factoryOps}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  <Bar dataKey="produced" name="Produced" fill={chartPalette.accent} />
                  <Bar dataKey="overtime" name="Overtime" fill={costBucketColors.overtime} />
                  <Line
                    type="monotone"
                    dataKey="capacity"
                    name="Capacity"
                    stroke={chartPalette.ink}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </section>

            <section className="chart-block">
              <h2>Fill rate over time (%)</h2>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={fillSeries}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis domain={[0, 100]} tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  {stageIds.map((id) => (
                    <Line
                      key={id}
                      type="monotone"
                      dataKey={id}
                      name={stageLabel(id)}
                      stroke={stageColor(id)}
                      strokeWidth={2}
                      dot={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </section>

            {chain.fairness.length > 1 && (
              <section className="chart-block">
                <h2>Allocation fairness</h2>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Retailer</th>
                      <th>Demand</th>
                      <th>Shipped</th>
                      <th>Unmet</th>
                      <th>Share of unmet</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chain.fairness.map((f) => (
                      <tr key={f.retailerId}>
                        <td>{stageLabel(f.retailerId)}</td>
                        <td className="mono">{f.totalDemand}</td>
                        <td className="mono">{f.totalShipped}</td>
                        <td className="mono">{f.unmet}</td>
                        <td className="mono">
                          {(f.shareOfUnmet * 100).toFixed(0)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            <section className="chart-block">
              <h2>Production queue &amp; shortfall</h2>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={factoryOps}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" tick={axisStyle.tick} />
                  <YAxis tick={axisStyle.tick} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="queue"
                    name="Queue"
                    stroke={chartPalette.ordering}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="shortfall"
                    name="Shortfall"
                    stroke={costBucketColors.stockout}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </section>
          </>
        )}

        {tab === 'data' && (
          <>
            <section className="chart-block">
              <h2>Decision log</h2>
              <div className="table-scroll">
                <table className="data-table sticky-head">
                  <thead>
                    <tr>
                      <th>
                        <button type="button" className="ghost" onClick={() => toggleSort('week')}>
                          Week
                        </button>
                      </th>
                      <th>
                        <button type="button" className="ghost" onClick={() => toggleSort('demand')}>
                          Demand
                        </button>
                      </th>
                      {stageIds.map((id) => (
                        <th key={id} colSpan={4}>
                          {stageLabel(id)}
                        </th>
                      ))}
                    </tr>
                    <tr>
                      <th />
                      <th />
                      {stageIds.map((id) => (
                        <FragmentHeaders key={id} id={id} onSort={toggleSort} />
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {decisionRows.map((row) => (
                      <tr key={String(row.week)}>
                        <td className="mono">{row.week}</td>
                        <td className="mono">{row.demand}</td>
                        {stageIds.map((id) => (
                          <FragmentCells key={id} row={row} id={id} />
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="chart-block">
              <h2>Stage summary</h2>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Stage</th>
                      <th>Fill rate</th>
                      <th>Service</th>
                      <th>Bullwhip</th>
                      <th>Amplification</th>
                      <th>Phase lag</th>
                      <th>Smoothness</th>
                      <th>Peak BO</th>
                      <th>Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stageIds.map((id) => {
                      const s = stages[id]!
                      return (
                        <tr key={id}>
                          <td>{stageLabel(id)}</td>
                          <td className="mono">{(s.fillRate * 100).toFixed(0)}%</td>
                          <td className="mono">{(s.serviceLevel * 100).toFixed(0)}%</td>
                          <td className="mono">{formatRatio(s.bullwhipRatio)}</td>
                          <td className="mono">
                            {s.echelonAmplification == null
                              ? '—'
                              : formatRatio(s.echelonAmplification)}
                          </td>
                          <td className="mono">{s.phaseLag ?? '—'}</td>
                          <td className="mono">{formatStat(s.orderSmoothness)}</td>
                          <td className="mono">{s.peakBacklog}</td>
                          <td className="mono">{formatStat(s.totalCost)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="chart-block">
              <h2>Benchmark comparison</h2>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Policy</th>
                    <th>Total cost</th>
                    <th>Δ vs you</th>
                    <th>% vs you</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>You</td>
                    <td className="mono">{formatStat(benchmark.humanCost)}</td>
                    <td className="mono">0</td>
                    <td className="mono">—</td>
                  </tr>
                  {benchmark.policies.map((p) => (
                    <tr key={p.policy}>
                      <td>{p.label}</td>
                      <td className="mono">{formatStat(p.totalCost)}</td>
                      <td className="mono">{formatStat(p.delta)}</td>
                      <td className="mono">{p.pctVsHuman.toFixed(0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <div className="debrief-exports setup-actions">
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  exportScorecardPng({
                    title,
                    grade: benchmark.grade,
                    chain,
                    factoryBullwhip:
                      metrics.stages.factory?.bullwhipRatio ??
                      chain.factoryBullwhip,
                  })
                }
              >
                Export PNG
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  downloadText(
                    `${exportBase}.csv`,
                    historyToCsv(history),
                    'text/csv;charset=utf-8',
                  )
                }
              >
                Export CSV
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  downloadText(
                    `${exportBase}-wide.csv`,
                    historyToWideCsv(history),
                    'text/csv;charset=utf-8',
                  )
                }
              >
                Wide CSV
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  downloadText(
                    `${exportBase}-decisions.csv`,
                    decisionLogToCsv(history),
                    'text/csv;charset=utf-8',
                  )
                }
              >
                Decision log
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  downloadText(
                    `${exportBase}-analytics.csv`,
                    analyticsToCsv(history, config),
                    'text/csv;charset=utf-8',
                  )
                }
              >
                Analytics CSV
              </button>
              {exportActions}
            </div>
          </>
        )}

        {tab === 'replay' && (
          <section className="chart-block">
            <h2>Run replay</h2>
            <ReplayPlayer config={config} history={history} />
          </section>
        )}
      </div>
    </div>
  )
}

function FragmentHeaders({
  id,
  onSort,
}: {
  id: string
  onSort: (key: string) => void
}) {
  return (
    <>
      <th>
        <button type="button" className="ghost" onClick={() => onSort(`${id}_order`)}>
          Ord
        </button>
      </th>
      <th>
        <button type="button" className="ghost" onClick={() => onSort(`${id}_inv`)}>
          Inv
        </button>
      </th>
      <th>
        <button type="button" className="ghost" onClick={() => onSort(`${id}_bo`)}>
          BO
        </button>
      </th>
      <th>Exp</th>
    </>
  )
}

function FragmentCells({
  row,
  id,
}: {
  row: Record<string, string | number | boolean>
  id: string
}) {
  return (
    <>
      <td className="mono">{row[`${id}_order`]}</td>
      <td className="mono">{row[`${id}_inv`]}</td>
      <td className="mono">{row[`${id}_bo`]}</td>
      <td className="mono">{row[`${id}_exp`]}</td>
    </>
  )
}
