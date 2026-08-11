import type { ReactNode } from 'react'
import { chartPalette, type ChartTooltipProps } from './chartTheme'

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
