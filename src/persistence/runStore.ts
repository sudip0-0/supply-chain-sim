import type { SavedRun } from './types'
import {
  MAX_SAVED_RUNS,
  RUN_SCHEMA_VERSION,
  RUN_STORE_KEY,
} from './types'

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

/**
 * Migrate a stored run to the current schema. Version 1 is the baseline;
 * future migrations chain here (e.g. v1 → v2 adds a field).
 */
function migrateRun(run: SavedRun): SavedRun | null {
  if (run.schemaVersion == null) run.schemaVersion = 1
  if (run.schemaVersion > RUN_SCHEMA_VERSION) return null // too new — skip
  return run
}

function readAll(): SavedRun[] {
  const store = storage()
  if (!store) return []
  try {
    const raw = store.getItem(RUN_STORE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedRun[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(migrateRun)
      .filter((r): r is SavedRun => r != null)
  } catch {
    return []
  }
}

function writeAll(runs: SavedRun[]): boolean {
  const store = storage()
  if (!store) return false
  try {
    store.setItem(RUN_STORE_KEY, JSON.stringify(runs))
    return true
  } catch {
    return false
  }
}

export function listRuns(): SavedRun[] {
  return readAll().sort(
    (a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt),
  )
}

export function getRun(id: string): SavedRun | null {
  return readAll().find((r) => r.id === id) ?? null
}

export function saveRun(
  input: Omit<SavedRun, 'id' | 'savedAt'> & { id?: string; savedAt?: string },
): SavedRun | null {
  const run: SavedRun = {
    id: input.id ?? `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: input.savedAt ?? new Date().toISOString(),
    label: input.label,
    kind: input.kind,
    config: input.config,
    history: input.history,
    metrics: input.metrics,
    notes: input.notes,
    schemaVersion: RUN_SCHEMA_VERSION,
  }

  const existing = readAll().filter((r) => r.id !== run.id)
  const next = [run, ...existing]
    .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
    .slice(0, MAX_SAVED_RUNS)

  const ok = writeAll(next)
  return ok ? run : null
}

export function deleteRun(id: string): boolean {
  const next = readAll().filter((r) => r.id !== id)
  return writeAll(next)
}

export function clearRuns(): boolean {
  return writeAll([])
}

/** Test helper: inject storage-backed data. */
export function __setRunsForTest(runs: SavedRun[]): void {
  writeAll(runs)
}
