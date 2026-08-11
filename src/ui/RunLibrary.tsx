import { useMemo, useState } from 'react'
import {
  deleteRun,
  exportRunCsv,
  exportRunJson,
  listRuns,
  type SavedRun,
} from '../persistence'

interface RunLibraryProps {
  onOpen: (run: SavedRun) => void
  refreshKey?: number
}

export function RunLibrary({ onOpen, refreshKey = 0 }: RunLibraryProps) {
  const [tick, setTick] = useState(0)
  // listRuns() parses localStorage — only re-read when something changed.
  // (refreshKey/tick are intentional cache-invalidation keys, not data.)
  const runs = useMemo(() => {
    void refreshKey
    void tick
    return listRuns()
  }, [refreshKey, tick])

  if (runs.length === 0) {
    return (
      <section className="run-library">
        <h3>Library</h3>
        <p className="metrics-sub">No saved runs yet. Finish a game and hit Save.</p>
      </section>
    )
  }

  return (
    <section className="run-library">
      <h3>Library</h3>
      <ul className="run-list">
        {runs.map((run) => (
          <li key={run.id}>
            <div>
              <strong>{run.label}</strong>
              <span className="metrics-sub">
                {' '}
                · {run.kind} · {new Date(run.savedAt).toLocaleString()} · cost{' '}
                {run.metrics.totalCost.toFixed(0)}
              </span>
            </div>
            <div className="run-actions">
              <button type="button" className="ghost" onClick={() => onOpen(run)}>
                Open
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => exportRunCsv(run)}
              >
                CSV
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => exportRunJson(run)}
              >
                JSON
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  deleteRun(run.id)
                  setTick((t) => t + 1)
                }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

interface SaveExportBarProps {
  canSave: boolean
  onSave: () => void
  onExportCsv: () => void
  onExportJson: () => void
  savedMessage?: string | null
}

export function SaveExportBar({
  canSave,
  onSave,
  onExportCsv,
  onExportJson,
  savedMessage,
}: SaveExportBarProps) {
  return (
    <div className="save-export-bar">
      <button type="button" className="primary" disabled={!canSave} onClick={onSave}>
        Save run
      </button>
      <button type="button" className="ghost" onClick={onExportCsv}>
        Export CSV
      </button>
      <button type="button" className="ghost" onClick={onExportJson}>
        Export JSON
      </button>
      {savedMessage && <span className="metrics-sub">{savedMessage}</span>}
    </div>
  )
}
