import {
  analyzeRun,
  buildWeeklySeries,
  type SimConfig,
  type WeekSnapshot,
} from '../engine'
import type { SavedRun } from './types'

const CSV_HEADER = [
  'week',
  'customerDemand',
  'stage',
  'inventory',
  'backorder',
  'orderPlaced',
  'holdingCost',
  'stockoutCost',
  'orderingCost',
  'overtimeCost',
  'expediteCost',
  'lostUnits',
].join(',')

function escapeCsv(value: string | number): string {
  const s = String(value)
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

export function historyToCsv(history: WeekSnapshot[]): string {
  const lines = [CSV_HEADER]
  for (const week of history) {
    for (const [stageId, stage] of Object.entries(week.stages)) {
      lines.push(
        [
          week.week,
          week.customerDemand,
          escapeCsv(stageId),
          stage.inventory,
          stage.backorder,
          stage.orderPlaced,
          stage.holdingCost,
          stage.stockoutCost,
          stage.orderingCost,
          stage.overtimeCost,
          stage.expediteCost,
          stage.lostUnits,
        ].join(','),
      )
    }
  }
  return lines.join('\n')
}

/** One row per week with columns for every stage (wide format). */
export function historyToWideCsv(history: WeekSnapshot[]): string {
  const stageIds =
    history.length > 0
      ? Object.keys(history[history.length - 1]!.stages)
      : []
  const fields = [
    'inventory',
    'backorder',
    'orderPlaced',
    'shipped',
    'expedited',
    'lostUnits',
    'fillRate',
    'serviceLevel',
  ] as const
  const header = [
    'week',
    'customerDemand',
    'factoryUtilization',
    ...stageIds.flatMap((id) => fields.map((f) => `${id}_${f}`)),
  ]
  const lines = [header.join(',')]
  for (const week of history) {
    const row: (string | number)[] = [
      week.week,
      week.customerDemand,
      week.factoryCapacity != null && week.factoryCapacity > 0
        ? Math.min(1.5, week.factoryProduced / week.factoryCapacity).toFixed(3)
        : '',
    ]
    for (const id of stageIds) {
      const s = week.stages[id]
      const demand = s?.lastDemand ?? 0
      row.push(
        s?.inventory ?? 0,
        s?.backorder ?? 0,
        s?.orderPlaced ?? 0,
        s?.shipped ?? 0,
        s?.expedited ? 1 : 0,
        s?.lostUnits ?? 0,
        demand > 0 ? Math.min(1, (s?.shipped ?? 0) / demand).toFixed(3) : 1,
        (s?.backorder ?? 0) === 0 ? 1 : 0,
      )
    }
    lines.push(row.map(escapeCsv).join(','))
  }
  return lines.join('\n')
}

/** Decision-log table: week, demand, per-stage order/inv/bo/expedite. */
export function decisionLogToCsv(history: WeekSnapshot[]): string {
  const stageIds =
    history.length > 0
      ? Object.keys(history[history.length - 1]!.stages)
      : []
  const header = [
    'week',
    'customerDemand',
    ...stageIds.flatMap((id) => [
      `${id}_order`,
      `${id}_inventory`,
      `${id}_backorder`,
      `${id}_expedite`,
    ]),
  ]
  const lines = [header.join(',')]
  for (const week of history) {
    const row: (string | number)[] = [week.week, week.customerDemand]
    for (const id of stageIds) {
      const s = week.stages[id]
      row.push(
        s?.orderPlaced ?? 0,
        s?.inventory ?? 0,
        s?.backorder ?? 0,
        s?.expedited ? 1 : 0,
      )
    }
    lines.push(row.map(escapeCsv).join(','))
  }
  return lines.join('\n')
}

/** Analytics summary + weekly cost series CSV. */
export function analyticsToCsv(
  history: WeekSnapshot[],
  config: SimConfig,
): string {
  const analytics = analyzeRun(history, config)
  const lines: string[] = []
  lines.push('section,key,value')
  lines.push(`chain,totalCost,${analytics.chain.totalCost}`)
  lines.push(`chain,totalDemand,${analytics.chain.totalDemand}`)
  lines.push(`chain,totalDelivered,${analytics.chain.totalDelivered}`)
  lines.push(`chain,fillRate,${analytics.chain.fillRate}`)
  lines.push(`chain,serviceLevel,${analytics.chain.serviceLevel}`)
  lines.push(`chain,peakBacklog,${analytics.chain.peakBacklog}`)
  lines.push(`chain,costPerUnitDelivered,${analytics.chain.costPerUnitDelivered}`)
  lines.push(`benchmark,grade,${analytics.benchmark.grade}`)
  lines.push(`benchmark,pctVsBaseStock,${analytics.benchmark.pctVsBaseStock}`)
  for (const p of analytics.benchmark.policies) {
    lines.push(`benchmark,${p.policy}_cost,${p.totalCost}`)
  }
  for (const [id, s] of Object.entries(analytics.stages)) {
    lines.push(`stage,${id}_fillRate,${s.fillRate}`)
    lines.push(`stage,${id}_serviceLevel,${s.serviceLevel}`)
    lines.push(`stage,${id}_bullwhip,${s.bullwhipRatio}`)
    lines.push(
      `stage,${id}_echelonAmplification,${s.echelonAmplification ?? ''}`,
    )
    lines.push(`stage,${id}_orderSmoothness,${s.orderSmoothness}`)
    lines.push(`stage,${id}_phaseLag,${s.phaseLag ?? ''}`)
    lines.push(`stage,${id}_totalCost,${s.totalCost}`)
  }

  lines.push('')
  lines.push(
    [
      'week',
      'customerDemand',
      'chainHolding',
      'chainStockout',
      'chainOrdering',
      'chainOvertime',
      'chainExpedite',
      'chainTotal',
      'cumulativeChainCost',
    ].join(','),
  )
  const weekly = buildWeeklySeries(history)
  for (const w of weekly) {
    lines.push(
      [
        w.week,
        w.customerDemand,
        w.chainCost.holding,
        w.chainCost.stockout,
        w.chainCost.ordering,
        w.chainCost.overtime,
        w.chainCost.expedite,
        w.chainTotalCost,
        w.cumulativeChainCost,
      ].join(','),
    )
  }
  return lines.join('\n')
}

export function savedRunToJson(run: SavedRun): string {
  return JSON.stringify(run, null, 2)
}

export function downloadText(filename: string, content: string, mime: string): void {
  if (typeof document === 'undefined') return
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function stampName(label: string, savedAt: string, suffix: string): string {
  const stamp = savedAt.slice(0, 10)
  return `${label.replace(/\s+/g, '-').toLowerCase()}-${stamp}${suffix}`
}

export function exportRunCsv(run: SavedRun): void {
  downloadText(
    stampName(run.label, run.savedAt, '.csv'),
    historyToCsv(run.history),
    'text/csv;charset=utf-8',
  )
}

export function exportRunWideCsv(run: SavedRun): void {
  downloadText(
    stampName(run.label, run.savedAt, '-wide.csv'),
    historyToWideCsv(run.history),
    'text/csv;charset=utf-8',
  )
}

export function exportRunDecisionLog(run: SavedRun): void {
  downloadText(
    stampName(run.label, run.savedAt, '-decisions.csv'),
    decisionLogToCsv(run.history),
    'text/csv;charset=utf-8',
  )
}

export function exportRunAnalytics(run: SavedRun): void {
  downloadText(
    stampName(run.label, run.savedAt, '-analytics.csv'),
    analyticsToCsv(run.history, run.config),
    'text/csv;charset=utf-8',
  )
}

export function exportRunJson(run: SavedRun): void {
  downloadText(
    stampName(run.label, run.savedAt, '.json'),
    savedRunToJson(run),
    'application/json;charset=utf-8',
  )
}
