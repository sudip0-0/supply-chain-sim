import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  buildWeeklySeries,
  POLICY_LABELS,
  stageLabel,
  type SimConfig,
  type SimView,
  type TeachingPrompt,
} from '../../engine'
import type { SavedRun } from '../../persistence'
import { Charts } from '../Charts'
import { FlowDiagram } from '../FlowDiagram'
import { SaveExportBar } from '../RunLibrary'
import { TeachingBanner } from '../TeachingBanner'

const DebriefScreen = lazy(() =>
  import('./DebriefScreen').then((m) => ({ default: m.DebriefScreen })),
)

function OrderStepper({
  value,
  disabled,
  onChange,
  onSubmit,
}: {
  value: string
  disabled: boolean
  onChange: (next: string) => void
  onSubmit?: () => void
}) {
  const n = Number(value)
  const current = Number.isFinite(n) ? n : 0
  return (
    <div className="stepper">
      <button
        type="button"
        className="ghost stepper-btn"
        disabled={disabled}
        onClick={() => onChange(String(Math.max(0, current - 1)))}
        aria-label="Decrease order"
      >
        −
      </button>
      <input
        type="number"
        min={0}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit?.()
          if (e.key === 'ArrowUp') {
            e.preventDefault()
            onChange(String(Math.max(0, current + 1)))
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            onChange(String(Math.max(0, current - 1)))
          }
        }}
      />
      <span className="sr-only" aria-live="polite">
        Order set to {current}
      </span>
      <button
        type="button"
        className="ghost stepper-btn"
        disabled={disabled}
        onClick={() => onChange(String(Math.max(0, current + 1)))}
        aria-label="Increase order"
      >
        +
      </button>
    </div>
  )
}

interface PlayScreenProps {
  view: SimView
  config: SimConfig
  prompts: TeachingPrompt[]
  multi: boolean
  currentRole: string
  displayName: string
  hotSeatIndex: number
  humansLength: number
  showPassInterstitial: boolean
  orderInput: string
  expedite: boolean
  canUndo: boolean
  canRedo: boolean
  setOrderInput: (v: string) => void
  setExpedite: (v: boolean) => void
  setShowPassInterstitial: (v: boolean) => void
  onCommit: () => void
  onAdvanceSolo: () => void
  onUndo: () => void
  onRedo: () => void
  onAutoFinish: () => void
  onReset: () => void
  finishedPayload: Omit<SavedRun, 'id' | 'savedAt'> | null
  onSaveFinished: () => void
  onExportCsv: () => void
  onExportJson: () => void
}

export function PlayScreen({
  view,
  config,
  prompts,
  multi,
  currentRole,
  displayName,
  hotSeatIndex,
  humansLength,
  showPassInterstitial,
  orderInput,
  expedite,
  canUndo,
  canRedo,
  setOrderInput,
  setExpedite,
  setShowPassInterstitial,
  onCommit,
  onAdvanceSolo,
  onUndo,
  onRedo,
  onAutoFinish,
  onReset,
  finishedPayload,
  onSaveFinished,
  onExportCsv,
  onExportJson,
}: PlayScreenProps) {
  const you = view.stages[currentRole]
  const [confirmEnd, setConfirmEnd] = useState(false)

  // Live chain cost (cumulative) from the elapsed weeks.
  const chainCostSoFar = useMemo(() => {
    const weekly = buildWeeklySeries(view.history)
    return weekly.length > 0
      ? weekly[weekly.length - 1]!.cumulativeChainCost
      : 0
  }, [view.history])

  // Keyboard shortcuts: ↑/↓ order, E expedite, U undo, R redo, Enter advance,
  // Esc closes dialogs. Ignored while typing in a field or focused on a button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('input, select, textarea, button')) return
      if (view.done) return
      const advance = () => (multi ? onCommit() : onAdvanceSolo())
      switch (e.key) {
        case 'ArrowUp':
          e.preventDefault()
          setOrderInput(String(Math.max(0, (Number(orderInput) || 0) + 1)))
          break
        case 'ArrowDown':
          e.preventDefault()
          setOrderInput(String(Math.max(0, (Number(orderInput) || 0) - 1)))
          break
        case 'e':
        case 'E':
          setExpedite(!expedite)
          break
        case 'Enter':
          e.preventDefault()
          advance()
          break
        case 'u':
        case 'U':
          if (!multi) onUndo()
          break
        case 'r':
        case 'R':
          if (!multi) onRedo()
          break
        case 'Escape':
          setConfirmEnd(false)
          setShowPassInterstitial(false)
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    multi,
    orderInput,
    expedite,
    setOrderInput,
    setExpedite,
    setShowPassInterstitial,
    onCommit,
    onAdvanceSolo,
    onUndo,
    onRedo,
    view.done,
  ])

  return (
    <div className="game">
      {confirmEnd && (
        <div className="pass-interstitial tour-overlay" role="dialog" aria-modal="true">
          <div className="tour-card">
            <h2>End this run?</h2>
            <p className="metrics-sub">
              The run is not finished — ending now discards the remaining
              weeks and shows the debrief for what was played.
            </p>
            <div className="setup-actions">
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setConfirmEnd(false)
                  onReset()
                }}
              >
                End run
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => setConfirmEnd(false)}
              >
                Keep playing
              </button>
            </div>
          </div>
        </div>
      )}

      {showPassInterstitial && multi && !view.done && (
        <div className="pass-interstitial tour-overlay" role="dialog" aria-modal="true">
          <div className="tour-card">
            <h2>Pass to {displayName}</h2>
            <p className="role-line">{stageLabel(currentRole)}</p>
            <p className="metrics-sub">
              Hand the device to the next player. They should not see the
              previous seat&apos;s numbers until they continue.
            </p>
            <div className="setup-actions">
              <button
                type="button"
                className="primary"
                onClick={() => setShowPassInterstitial(false)}
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="game-header">
        <div>
          <p className="week">
            Week {view.week} / {view.horizon}
            {view.done ? ' · finished' : ''}
            {multi && !view.done && !showPassInterstitial
              ? ` · seat ${hotSeatIndex + 1}/${humansLength}`
              : ''}
          </p>
          <p className="role-line">
            {multi ? (
              <>
                Playing as <strong>{displayName}</strong> (
                {stageLabel(currentRole)})
              </>
            ) : (
              <>
                Playing as <strong>{stageLabel(currentRole)}</strong>
              </>
            )}
            {' · '}
            total demand {view.customerDemand}
            {view.factoryCapacity != null &&
              ` · factory cap ${view.factoryCapacity}`}
            {view.overtimeEnabled && ' · overtime on'}
          </p>
        </div>
        <button type="button" className="ghost" onClick={() => setConfirmEnd(true)}>
          End
        </button>
      </header>

      {!showPassInterstitial && (
        <>
          <TeachingBanner prompts={prompts} />
          <FlowDiagram view={view} />

          <div className="panel">
            {you && (
              <div className="stats">
                <div>
                  <span className="stat-label">Inventory</span>
                  <span className="stat-value">{you.inventory}</span>
                </div>
                <div>
                  <span className="stat-label">Backorder</span>
                  <span className="stat-value">{you.backorder}</span>
                </div>
                <div>
                  <span className="stat-label">Pipeline</span>
                  <span className="stat-value">{you.pipeline}</span>
                </div>
                <div>
                  <span className="stat-label">Your cost</span>
                  <span className="stat-value">{you.totalCost.toFixed(0)}</span>
                </div>
                {view.visibility === 'full' &&
                  you.visibleDemand != null && (
                    <div>
                      <span className="stat-label">Customer demand</span>
                      <span className="stat-value">{you.visibleDemand}</span>
                    </div>
                  )}
                {you.lostUnits > 0 && (
                  <div>
                    <span className="stat-label">Lost sales</span>
                    <span className="stat-value">{you.lostUnits}</span>
                  </div>
                )}
                {view.history.length > 0 && (
                  <div>
                    <span className="stat-label">Chain cost so far</span>
                    <span className="stat-value">
                      {chainCostSoFar.toFixed(0)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="order-row sticky-actions">
              <label className="field grow">
                <span>
                  {displayName}&apos;s order
                  {you ? ` · last demand ${you.lastDemand}` : ''}
                </span>
                <OrderStepper
                  value={orderInput}
                  disabled={view.done}
                  onChange={setOrderInput}
                  onSubmit={() => (multi ? onCommit() : onAdvanceSolo())}
                />
              </label>
              <label className="field checkbox expedite-field">
                <span>Expedite</span>
                <input
                  type="checkbox"
                  checked={expedite}
                  disabled={view.done}
                  onChange={(e) => setExpedite(e.target.checked)}
                />
              </label>
              <button
                type="button"
                className="primary"
                disabled={view.done}
                onClick={() => (multi ? onCommit() : onAdvanceSolo())}
              >
                {multi
                  ? hotSeatIndex < humansLength - 1
                    ? 'Next player'
                    : 'Advance week'
                  : 'Next week'}
              </button>
              {!multi && (
                <>
                  <button
                    type="button"
                    className="ghost"
                    title="Undo last week (U)"
                    aria-label="Undo last week"
                    disabled={!canUndo || view.done}
                    onClick={onUndo}
                  >
                    ↶
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    title="Redo week (R)"
                    aria-label="Redo week"
                    disabled={!canRedo || view.done}
                    onClick={onRedo}
                  >
                    ↷
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    disabled={view.done}
                    onClick={onAutoFinish}
                  >
                    Finish with this order
                  </button>
                </>
              )}
            </div>

            {!multi && (
              <p className="metrics-sub">
                Shortcuts: ↑/↓ order · E expedite · Enter advance · U/R
                undo/redo
              </p>
            )}

            <div className="auto-orders">
              <h3>Orders placed last step</h3>
              <ul>
                {view.stageIds.map((role) => {
                  const stage = view.stages[role]!
                  return (
                    <li key={role} className={stage.isPlayer ? 'is-player' : ''}>
                      <span>
                        {stage.playerName
                          ? `${stage.playerName} · ${stageLabel(role)}`
                          : stageLabel(role)}
                      </span>
                      <span className="mono">{stage.orderPlaced}</span>
                      {stage.expedited && <span className="tag">expedite</span>}
                      {!stage.isPlayer && (
                        <span className="tag">{POLICY_LABELS[stage.policy]}</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>

          {view.done && finishedPayload ? (
            <>
              <SaveExportBar
                canSave
                onSave={onSaveFinished}
                onExportCsv={onExportCsv}
                onExportJson={onExportJson}
              />
              <Suspense fallback={<p className="metrics-sub">Loading debrief…</p>}>
                <DebriefScreen
                  config={config}
                  history={view.history}
                  metrics={view.metrics}
                  title={finishedPayload.label}
                />
              </Suspense>
            </>
          ) : (
            <Charts history={view.history} metrics={view.metrics} />
          )}
        </>
      )}
    </div>
  )
}
