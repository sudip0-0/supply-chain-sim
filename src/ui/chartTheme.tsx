import type { ReactNode } from 'react'
import { stageColor } from './labels'

/** Shared Recharts palette that follows CSS theme tokens when available. */
export const chartPalette = {
  ink: 'var(--chart-ink, #14181c)',
  muted: 'var(--chart-muted, #5a6570)',
  grid: 'var(--chart-grid, rgba(20, 24, 28, 0.08))',
  surface: 'var(--chart-surface, #f7faf7)',
  border: 'var(--chart-border, #d5dcd3)',
  accent: 'var(--chart-accent, #0f6e56)',
  holding: 'var(--chart-holding, #0f6e56)',
  stockout: 'var(--chart-stockout, #b42318)',
  ordering: 'var(--chart-ordering, #1d4e89)',
  overtime: 'var(--chart-overtime, #8a3419)',
  expedite: 'var(--chart-expedite, #5b3d8a)',
  demand: 'var(--chart-demand, #14181c)',
  benchmark: ['#0f6e56', '#1d4e89', '#8a3419', '#5b3d8a'] as const,
  stages: stageColor,
}

export const costBucketColors = {
  holding: chartPalette.holding,
  stockout: chartPalette.stockout,
  ordering: chartPalette.ordering,
  overtime: chartPalette.overtime,
  expedite: chartPalette.expedite,
} as const

export const axisStyle = {
  tick: { fontSize: 12, fill: 'var(--chart-muted, #5a6570)' },
  stroke: chartPalette.grid,
}

export const gridProps = {
  stroke: chartPalette.grid,
  strokeDasharray: '3 3' as const,
}

export interface ChartTooltipPayloadItem {
  name?: string
  value?: number | string
  color?: string
  dataKey?: string | number
  payload?: Record<string, unknown>
}

export interface ChartTooltipProps {
  active?: boolean
  label?: string | number
  payload?: ChartTooltipPayloadItem[]
  formatter?: (value: number, name: string) => string
}

/** Themed tooltip content for Recharts. */
export function ChartTooltip({
  active,
  label,
  payload,
  formatter,
}: ChartTooltipProps): ReactNode {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-label">Week {label}</div>
      <ul>
        {payload.map((item) => {
          const name = String(item.name ?? item.dataKey ?? '')
          const raw = typeof item.value === 'number' ? item.value : Number(item.value)
          const display = formatter
            ? formatter(raw, name)
            : Number.isFinite(raw)
              ? raw.toFixed(1)
              : String(item.value ?? '')
          return (
            <li key={name}>
              <span
                className="chart-tooltip-swatch"
                style={{ background: item.color ?? chartPalette.accent }}
              />
              <span>{name}</span>
              <strong className="mono">{display}</strong>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
