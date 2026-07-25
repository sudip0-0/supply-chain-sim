import { lazy, Suspense, useState } from 'react'
import {
  defaultConfig,
  stageLabel,
  type SimConfig,
  type StageId,
} from '../engine'
import { getSocket } from '../net/socket'
import { useRoom } from '../net/useRoom'
import {
  exportRunCsv,
  exportRunJson,
  saveRun,
  type SavedRun,
} from '../persistence'
import { HostConsole } from './HostConsole'
import type { ScenarioForm } from './labels'
import { SaveExportBar } from './RunLibrary'
import type { scenarioFromForm } from './scenario'

const DebriefScreen = lazy(() =>
  import('./screens/DebriefScreen').then((m) => ({ default: m.DebriefScreen })),
)

type Scenario = ReturnType<typeof scenarioFromForm>

export function OnlinePanel({
  form,
  getScenario,
  onBack,
}: {
  form: ScenarioForm
  getScenario: () => Scenario
  onBack: () => void
}) {
  const room = useRoom()
  const [name, setName] = useState('Player')
  const [joinCode, setJoinCode] = useState('')
  const [orderInput, setOrderInput] = useState('4')
  const [expedite, setExpedite] = useState(false)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const state = room.state
  const view = state?.view
  const yourRole = state?.yourRole
  const you = yourRole && view ? view.stages[yourRole] : null
  const socketId = getSocket().id ?? null
  const isHost = !!state && state.hostId === socketId

  const resolvedConfig = (): SimConfig => {
    const server = state?.config ?? {}
    // After room:start, server broadcasts sim.config with realized demands.
    // Prefer those so runBenchmark stays apples-to-apples with the played path.
    if (server.demands && Object.keys(server.demands).length > 0) {
      return defaultConfig(server)
    }
    const fromForm = getScenario()
    return defaultConfig({
      ...fromForm,
      ...server,
      demands: fromForm.demands,
    })
  }

  const handleSave = () => {
    if (!view || !state) return
    const saved = saveRun({
      label: `Online ${state.code}`,
      kind: 'online',
      config: resolvedConfig(),
      history: view.history,
      metrics: view.metrics,
    })
    setSavedMsg(saved ? 'Saved' : 'Save failed')
  }

  const toSaved = (): SavedRun | null => {
    if (!view || !state) return null
    return {
      id: 'tmp',
      savedAt: new Date().toISOString(),
      label: `Online ${state.code}`,
      kind: 'online',
      config: resolvedConfig(),
      history: view.history,
      metrics: view.metrics,
    }
  }

  if (!state) {
    return (
      <div className="online-panel">
        <div className="conn-chip" data-ok={room.connected}>
          {room.connected ? 'Connected' : 'Connecting…'}
        </div>
        {room.error && <p className="room-error">{room.error}</p>}
        <label className="field">
          <span>Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="setup-actions">
          <button
            type="button"
            className="primary"
            onClick={() => {
              const scenario = getScenario()
              room.createRoom(name, scenario, scenario.humanRoles as StageId[])
            }}
          >
            Create room
          </button>
        </div>
        <div className="compare-pick">
          <label className="field">
            <span>Room code</span>
            <input
              aria-label="Room code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              maxLength={6}
            />
          </label>
          <button
            type="button"
            className="ghost"
            onClick={() => room.joinRoom(joinCode, name)}
          >
            Join room
          </button>
        </div>
        <button type="button" className="ghost" onClick={onBack}>
          Back
        </button>
        <p className="metrics-sub">
          Retailers set to {form.retailerCount}. Claim seats after joining.
        </p>
      </div>
    )
  }

  if (state.phase === 'lobby') {
    const taken = new Set(state.players.map((p) => p.role).filter(Boolean))
    return (
      <div className="online-panel">
        <div className="conn-chip" data-ok={room.connected}>
          Room <strong>{state.code}</strong>
        </div>
        {room.error && <p className="room-error">{room.error}</p>}
        <p className="lede">
          Share code <strong>{state.code}</strong> with others.
        </p>
        <ul className="seat-list">
          {state.humanRoles.map((role) => (
            <li key={role}>
              <span>{stageLabel(role)}</span>
              {taken.has(role) ? (
                <span className="tag">
                  {state.players.find((p) => p.role === role)?.name ?? 'taken'}
                </span>
              ) : (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => room.claimRole(role)}
                >
                  Claim
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="metrics-sub">
          Players: {state.players.map((p) => p.name).join(', ')}
        </p>

        <HostConsole
          state={state}
          isHost={isHost}
          socketId={socketId}
          baseForm={form}
          timerRemainingMs={room.timerRemainingMs}
          onUpdateConfig={(config) => room.updateConfig(config)}
          onKick={room.kick}
          onReassign={room.reassign}
          onForceAdvance={room.forceAdvance}
          onSetTimer={room.setTimer}
          onPause={room.pause}
          onResume={room.resume}
          onStart={room.startGame}
        />

        <div className="setup-actions">
          <button type="button" className="ghost" onClick={onBack}>
            Leave
          </button>
        </div>
      </div>
    )
  }

  const waiting = state.waitingOn.length > 0
  const alreadySubmitted =
    yourRole != null && !state.waitingOn.includes(yourRole)

  return (
    <div className="game online-game">
      <header className="game-header">
        <div>
          <p className="week">
            Room {state.code} · Week {view?.week ?? 0} / {view?.horizon ?? '—'}
            {state.phase === 'finished' ? ' · finished' : ''}
            {state.paused ? ' · paused' : ''}
          </p>
          <p className="role-line">
            You are{' '}
            <strong>{yourRole ? stageLabel(yourRole) : 'unassigned'}</strong>
            {waiting && (
              <> · waiting on {state.waitingOn.map(stageLabel).join(', ')}</>
            )}
          </p>
        </div>
        <div className="conn-chip" data-ok={room.connected}>
          {room.connected ? 'Connected' : 'Reconnecting…'}
        </div>
      </header>

      {room.error && <p className="room-error">{room.error}</p>}

      {state.phase === 'playing' && (
        <HostConsole
          state={state}
          isHost={isHost}
          socketId={socketId}
          baseForm={form}
          timerRemainingMs={room.timerRemainingMs}
          onUpdateConfig={(config) => room.updateConfig(config)}
          onKick={room.kick}
          onReassign={room.reassign}
          onForceAdvance={room.forceAdvance}
          onSetTimer={room.setTimer}
          onPause={room.pause}
          onResume={room.resume}
          onStart={room.startGame}
        />
      )}

      {you && (
        <div className="panel">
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
              <span className="stat-label">Cost</span>
              <span className="stat-value">{you.totalCost.toFixed(0)}</span>
            </div>
          </div>

          {state.phase === 'playing' && yourRole && (
            <div className="order-row sticky-actions">
              <label className="field grow">
                <span>Your order · last demand {you.lastDemand}</span>
                <div className="stepper">
                  <button
                    type="button"
                    className="ghost stepper-btn"
                    onClick={() =>
                      setOrderInput(String(Math.max(0, Number(orderInput) - 1)))
                    }
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={0}
                    value={orderInput}
                    disabled={alreadySubmitted || submitting || state.paused}
                    onChange={(e) => setOrderInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="ghost stepper-btn"
                    onClick={() =>
                      setOrderInput(String(Math.max(0, Number(orderInput) + 1)))
                    }
                  >
                    +
                  </button>
                </div>
              </label>
              <label className="field checkbox">
                <span>Expedite</span>
                <input
                  type="checkbox"
                  checked={expedite}
                  disabled={alreadySubmitted || submitting || state.paused}
                  onChange={(e) => setExpedite(e.target.checked)}
                />
              </label>
              <button
                type="button"
                className="primary"
                disabled={alreadySubmitted || submitting || state.paused}
                onClick={() => {
                  setSubmitting(true)
                  room.submitOrder(Number(orderInput) || 0, expedite)
                  setTimeout(() => setSubmitting(false), 400)
                }}
              >
                {alreadySubmitted ? 'Submitted' : 'Submit order'}
              </button>
            </div>
          )}
        </div>
      )}

      {view && state.phase === 'finished' && (
        <>
          <SaveExportBar
            canSave
            onSave={handleSave}
            onExportCsv={() => {
              const r = toSaved()
              if (r) exportRunCsv(r)
            }}
            onExportJson={() => {
              const r = toSaved()
              if (r) exportRunJson(r)
            }}
            savedMessage={savedMsg}
          />
          <Suspense fallback={<p className="metrics-sub">Loading debrief…</p>}>
            <DebriefScreen
              config={resolvedConfig()}
              history={view.history}
              metrics={view.metrics}
              title={`Online ${state.code}`}
            />
          </Suspense>
        </>
      )}

      <button type="button" className="ghost" onClick={onBack}>
        Leave room
      </button>
    </div>
  )
}
