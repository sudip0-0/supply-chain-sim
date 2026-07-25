import type { TransitLot } from './types'

export function cloneLots(lots: TransitLot[]): TransitLot[] {
  return lots.map((lot) => ({ ...lot }))
}

/** Seed steady-state pipeline: one lot per week of lead time. */
export function seedPipeline(leadTime: number, qty: number): TransitLot[] {
  const lead = Math.max(0, leadTime)
  if (lead === 0 || qty === 0) return []
  return Array.from({ length: lead }, (_, i) => ({
    qty,
    delay: i + 1,
  }))
}

export function advanceLots(lots: TransitLot[]): {
  arrived: number
  next: TransitLot[]
} {
  let arrived = 0
  const next: TransitLot[] = []
  for (const lot of lots) {
    const delay = lot.delay - 1
    if (delay <= 0) {
      arrived += lot.qty
    } else {
      next.push({ qty: lot.qty, delay })
    }
  }
  return { arrived, next }
}

export function addLot(
  lots: TransitLot[],
  qty: number,
  delay: number,
): TransitLot[] {
  if (qty <= 0) return cloneLots(lots)
  if (delay <= 0) return cloneLots(lots)
  return [...lots, { qty, delay }]
}

export function pipelineSum(lots: TransitLot[]): number {
  return lots.reduce((sum, lot) => sum + lot.qty, 0)
}

/** Bucket quantities by weeks-until-arrival for UI display. */
export function bucketByDelay(lots: TransitLot[]): number[] {
  if (lots.length === 0) return []
  const maxDelay = Math.max(...lots.map((lot) => lot.delay))
  const buckets = Array.from({ length: maxDelay }, () => 0)
  for (const lot of lots) {
    const index = lot.delay - 1
    if (index >= 0 && index < buckets.length) {
      buckets[index] = (buckets[index] ?? 0) + lot.qty
    }
  }
  return buckets
}
