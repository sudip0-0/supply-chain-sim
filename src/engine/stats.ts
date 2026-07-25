import type { AggregateStats } from './types'

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  if (sorted.length === 1) return sorted[0] ?? 0
  const idx = (sorted.length - 1) * p
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  const a = sorted[lo] ?? 0
  const b = sorted[hi] ?? a
  if (lo === hi) return a
  return a + (b - a) * (idx - lo)
}

export function aggregate(values: number[]): AggregateStats {
  if (values.length === 0) {
    return { mean: 0, p50: 0, p90: 0 }
  }
  const sorted = [...values].sort((a, b) => a - b)
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length
  return {
    mean,
    p50: percentile(sorted, 0.5),
    p90: percentile(sorted, 0.9),
  }
}

export function meanSeries(seriesList: number[][]): number[] {
  if (seriesList.length === 0) return []
  const len = Math.max(...seriesList.map((s) => s.length))
  return Array.from({ length: len }, (_, i) => {
    let sum = 0
    let count = 0
    for (const series of seriesList) {
      const value = series[i]
      if (value !== undefined) {
        sum += value
        count += 1
      }
    }
    return count === 0 ? 0 : sum / count
  })
}
