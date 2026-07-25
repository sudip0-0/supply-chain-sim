import type { SavedRun } from './types'
import { MAX_SAVED_RUNS, RUN_STORE_KEY } from './types'

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

function readAll(): SavedRun[] {
  const store = storage()
  if (!store) return []
  try {
    const raw = store.getItem(RUN_STORE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedRun[]
    return Array.isArray(parsed) ? parsed : []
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
