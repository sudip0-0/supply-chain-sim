import type { SimConfig, SimMetrics, WeekSnapshot } from '../engine'

export type SavedRunKind = 'play' | 'session' | 'compare' | 'online'

/** Bump when the SavedRun shape changes; migrate in runStore.readAll. */
export const RUN_SCHEMA_VERSION = 1

export interface SavedRun {
  id: string
  savedAt: string
  label: string
  kind: SavedRunKind
  config: SimConfig
  history: WeekSnapshot[]
  metrics: SimMetrics
  notes?: string
  /** Set by saveRun; older stored runs are migrated to 1 on read. */
  schemaVersion?: number
}

export const RUN_STORE_KEY = 'supply-chain-sim:runs:v1'
export const MAX_SAVED_RUNS = 30
