import { useMemo, useState } from 'react'
import {
  deleteRun,
  exportRunCsv,
  exportRunJson,
  listRuns,
  type SavedRun,
} from '../persistence'
import { useToast } from './useToast'

interface RunLibraryProps {
  onOpen: (run: SavedRun) => void
  onCompare: (runs: [SavedRun, SavedRun]) => void
  refreshKey?: number
}

export function RunLibrary({
  onOpen,
  onCompare,
  refreshKey = 0,
}: RunLibraryProps) {
  const [tick, setTick] = useState(0)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const toast = useToast()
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

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const startCompare = () => {
    const pair = runs.filter((r) => selected.has(r.id))
    if (pair.length !== 2) return
    setSelecting(false)
    setSelected(new Set())
    onCompare([pair[0]!, pair[1]!])
  }

  return (
    <section className="run-library">
      <div className="run-library-head">
        <h3>Library</h3>
        {runs.length >= 2 && (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setSelecting((s) => !s)
              setSelected(new Set())
            }}
          >
            {selecting ? 'Cancel' : 'Compare'}
          </button>
        )}
      </div>
      <ul className="run-list">
        {runs.map((run) => (
          <li key={run.id} className={selected.has(run.id) ? 'is-selected' : ''}>
            <div>
              {selecting && (
                <input
                  type="checkbox"
                  aria-label={`Select ${run.label}`}
                  checked={selected.has(run.id)}
                  onChange={() => toggleSelect(run.id)}
                />
              )}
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
                  if (deleteRun(run.id)) {
                    toast.push('Run deleted', 'info')
                  }
                  setTick((t) => t + 1)
                }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {selecting && (
        <div className="setup-actions compare-select-actions">
          <button
            type="button"
            className="primary"
            disabled={selected.size !== 2}
            onClick={startCompare}
          >
            Compare selected ({selected.size}/2)
          </button>
          <span className="metrics-sub">Pick exactly two runs.</span>
        </div>
      )}
    </section>
  )
}

interface SaveExportBarProps {
  canSave: boolean
  onSave: () => void
  onExportCsv: () => void
  onExportJson: () => void
}

export function SaveExportBar({
  canSave,
  onSave,
  onExportCsv,
  onExportJson,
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
    </div>
  )
}
