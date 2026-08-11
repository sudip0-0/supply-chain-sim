export function DemandSparkline({
  series,
  width = 220,
  height = 48,
  stroke = 'var(--accent)',
}: {
  series: number[]
  width?: number
  height?: number
  stroke?: string
}) {
  if (series.length === 0) return null
  const max = Math.max(1, ...series)
  const pts = series
    .map((v, i) => {
      const x = (i / Math.max(1, series.length - 1)) * width
      const y = height - (v / max) * (height - 4) - 2
      return `${x},${y}`
    })
    .join(' ')
  return (
    <svg
      className="demand-sparkline"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-hidden="true"
    >
      <polyline fill="none" stroke={stroke} strokeWidth="2" points={pts} />
    </svg>
  )
}
