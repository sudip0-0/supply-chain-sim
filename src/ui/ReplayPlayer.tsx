import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildWeeklySeries,
  getView,
  type SimConfig,
  type SimState,
  type SimView,
  type WeekSnapshot,
} from '../engine'
import { FlowDiagram } from './FlowDiagram'
import { stageLabel } from './labels'

/** Rebuild a SimView for one snapshot so existing components can render it. */
function viewAt(config: SimConfig, snapshot: WeekSnapshot): SimView {
  const sim: SimState = {
    config,
    week: snapshot.week,
    stages: snapshot.stages,
    history: [],
    done: false,
    rngState: 0,
  }
  return getView(sim)
}

const SPEEDS = [1, 2, 4, 8] as const

/**
 * Animated week-by-week playback of a finished run. Pure UI: the engine
 * already stored every WeekSnapshot, so no re-simulation happens.
 */
export function ReplayPlayer({
  config,
  history,
}: {
  config: SimConfig
  history: WeekSnapshot[]
}) {
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<number>(2)
  const idxRef = useRef(0)
  idxRef.current = idx

  const maxIdx = history.length - 1
  const weekly = useMemo(() => buildWeeklySeries(history), [history])
  const clamped = Math.max(0, Math.min(idx, maxIdx))
  const snapshot = history[clamped]
  const view = snapshot ? viewAt(config, snapshot) : null
  const cumulativeCost = weekly[clamped]?.cumulativeChainCost ?? 0

  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => {
      if (idxRef.current >= maxIdx) {
        setPlaying(false)
        return
      }
      setIdx((i) => Math.min(i + 1, maxIdx))
    }, 700 / speed)
    return () => clearInterval(id)
  }, [playing, speed, maxIdx])

  if (history.length === 0) {
    return <p className="metrics-sub">No history to replay.</p>
  }

  return (
    <section className="replay" data-testid="replay-player">
      <div className="replay-head">
        <p className="week">
          Week {snapshot?.week ?? 0} / {config.horizon}
          <span className="metrics-sub">
            {' '}
            · cumulative chain cost{' '}
            <span className="mono">{cumulativeCost.toFixed(0)}</span>
          </span>
        </p>
        <div className="setup-actions">
          <button
            type="button"
            className="ghost"
            aria-label="Previous week"
            disabled={clamped <= 0}
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
          >
            ←
          </button>
          <button
            type="button"
            className="primary"
            data-testid="replay-play"
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            className="ghost"
            aria-label="Next week"
            disabled={clamped >= maxIdx}
            onClick={() => setIdx((i) => Math.min(maxIdx, i + 1))}
          >
            →
          </button>
        </div>
        <div className="replay-speeds" role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={speed === s ? 'primary' : 'ghost'}
              onClick={() => setSpeed(s)}
            >
              {s}×
            </button>
          ))}
        </div>
      </div>

      <input
        className="replay-slider"
        type="range"
        min={0}
        max={maxIdx}
        step={1}
        value={clamped}
        aria-label="Replay week"
        onChange={(e) => {
          setIdx(Number(e.target.value))
          setPlaying(false)
        }}
      />

      {view && (
        <>
          <FlowDiagram view={view} />
          <div className="replay-stats">
            {view.stageIds.map((id) => {
              const stage = view.stages[id]!
              return (
                <div key={id} className="replay-stage">
                  <span className="replay-stage-name">{stageLabel(id)}</span>
                  <span className="mono">inv {stage.inventory}</span>
                  <span className="mono">bo {stage.backorder}</span>
                  <span className="mono">ord {stage.orderPlaced}</span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
