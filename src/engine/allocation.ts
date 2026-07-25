import type { AllocationRule } from './types'

export interface AllocationClaim {
  id: string
  qty: number
}

/**
 * Allocate `available` units across claims.
 * Returns shipped qty per claim id.
 */
export function allocate(
  available: number,
  claims: AllocationClaim[],
  rule: AllocationRule,
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const claim of claims) {
    result[claim.id] = 0
  }

  const stock = Math.max(0, Math.floor(available))
  if (stock <= 0 || claims.length === 0) return result

  const positive = claims.filter((c) => c.qty > 0)
  if (positive.length === 0) return result

  if (rule === 'proportional') {
    const total = positive.reduce((sum, c) => sum + c.qty, 0)
    if (total <= 0) return result

    let remaining = stock
    const raw = positive.map((c) => {
      const exact = (stock * c.qty) / total
      const base = Math.floor(exact)
      return { id: c.id, base, frac: exact - base }
    })
    for (const row of raw) {
      const give = Math.min(row.base, remaining)
      result[row.id] = give
      remaining -= give
    }
    raw
      .slice()
      .sort((a, b) => b.frac - a.frac)
      .forEach((row) => {
        if (remaining <= 0) return
        result[row.id] = (result[row.id] ?? 0) + 1
        remaining -= 1
      })
    return result
  }

  // priority and fifo: fill in claim order (retailer-1 → retailer-n)
  let remaining = stock
  for (const claim of positive) {
    const give = Math.min(claim.qty, remaining)
    result[claim.id] = give
    remaining -= give
    if (remaining <= 0) break
  }
  return result
}

export const ALLOCATION_LABELS: Record<AllocationRule, string> = {
  proportional: 'Proportional',
  priority: 'Priority (R1→R3)',
  fifo: 'FIFO (R1→R3)',
}
