import type { SimConfig, SimMetrics, WeekSnapshot } from '../engine'

export type SavedRunKind = 'play' | 'session' | 'compare' | 'online'

export interface SavedRun {
  id: string
  savedAt: string
  label: string
  kind: SavedRunKind
  config: SimConfig
  history: WeekSnapshot[]
  metrics: SimMetrics
  notes?: string
}

export const RUN_STORE_KEY = 'supply-chain-sim:runs:v1'
export const MAX_SAVED_RUNS = 30
