export const UPSTREAM = ['wholesaler', 'distributor', 'factory'] as const

export type UpstreamRole = (typeof UPSTREAM)[number]

export function retailerId(index: number): string {
  return `retailer-${index}`
}

export function retailerIds(count: number): string[] {
  const n = Math.min(3, Math.max(1, Math.floor(count)))
  return Array.from({ length: n }, (_, i) => retailerId(i + 1))
}

export function activeStages(retailerCount: number): string[] {
  return [...retailerIds(retailerCount), ...UPSTREAM]
}

export function isRetailer(stageId: string): boolean {
  return stageId.startsWith('retailer-')
}

export function upstreamOf(stageId: string): string | null {
  if (isRetailer(stageId)) return 'wholesaler'
  const index = UPSTREAM.indexOf(stageId as UpstreamRole)
  if (index < 0) return null
  return index < UPSTREAM.length - 1 ? UPSTREAM[index + 1]! : null
}

/** Single downstream for linear upstream stages; null for retailers. */
export function linearDownstreamOf(stageId: string): string | null {
  if (stageId === 'wholesaler') return null // multi-retailer — handled separately
  if (stageId === 'distributor') return 'wholesaler'
  if (stageId === 'factory') return 'distributor'
  return null
}

export function stageLabel(stageId: string): string {
  if (stageId === 'wholesaler') return 'Wholesaler'
  if (stageId === 'distributor') return 'Distributor'
  if (stageId === 'factory') return 'Factory'
  const match = /^retailer-(\d+)$/.exec(stageId)
  if (match) return `Retailer ${match[1]}`
  return stageId
}

/** Normalize legacy 'retailer' → 'retailer-1'. */
export function normalizeStageId(id: string | null | undefined): string | null {
  if (id == null) return null
  if (id === 'retailer') return 'retailer-1'
  return id
}
