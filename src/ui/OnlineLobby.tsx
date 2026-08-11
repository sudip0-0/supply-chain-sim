import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  defaultConfig,
  stageLabel,
  type SimConfig,
  type StageId,
} from '../engine'
import type { ChatMessage } from '../net/protocol'
import { getSocket } from '../net/socket'
import { useRoom } from '../net/useRoom'
import {
  exportRunCsv,
  exportRunJson,
  saveRun,
  type SavedRun,
} from '../persistence'
import { Charts } from './Charts'
import { FlowDiagram } from './FlowDiagram'
import { HostConsole } from './HostConsole'
import type { ScenarioForm } from './labels'
import { SaveExportBar } from './RunLibrary'
import { useToast } from './useToast'
import type { scenarioFromForm } from './scenario'

const DebriefScreen = lazy(() =>
  import('./screens/DebriefScreen').then((m) => ({ default: m.DebriefScreen })),
)

type Scenario = ReturnType<typeof scenarioFromForm>

interface JoinRequest {
  code: string
  name: string
  role?: StageId
}

/** Parse `#join=CODE[&name=X][&role=Y]` from the URL hash. */
function parseJoinHash(): JoinRequest | null {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash
  if (!hash.startsWith('#join=')) return null
  const [codePart, ...rest] = hash.slice('#join='.length).split('&')
  const params = new URLSearchParams(rest.join('&'))
  const code = (codePart ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (!code) return null
  const name = params.get('name') ?? ''
  const role = params.get('role') ?? ''
  return { code, name, role: role ? (role as StageId) : undefined }
}

/** One-shot join requested via a shared link; survives hook remounts. */
let pendingJoin: JoinRequest | null = parseJoinHash()

function ChatPanel({
  chat,
  onSend,
}: {
  chat: ChatMessage[]
  onSend: (text: string) => void
}) {
  const [draft, setDraft] = useState('')
  const logRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.length])

  return (
    <section className="room-chat" data-testid="room-chat">
      <h3>Room chat</h3>
      <div className="chat-log" ref={logRef} aria-live="polite">
        {chat.length === 0 && (
          <p className="metrics-sub">No messages yet.</p>
        )}
        {chat.map((m) => (
          <p key={m.id} className={`chat-msg${m.system ? ' system' : ''}`}>
            <span className="chat-who">
              {m.system
                ? 'System'
                : m.role
                  ? `${m.name} (${stageLabel(m.role)})`
                  : m.name}
            </span>
            <span className="chat-text">{m.message}</span>
          </p>
        ))}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.trim()) return
          onSend(draft.trim())
          setDraft('')
        }}
      >
        <input
          type="text"
          maxLength={300}
          placeholder="Message the room…"
          aria-label="Chat message"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="primary">
          Send
        </button>
      </form>
    </section>
  )
}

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
  const [submitting, setSubmitting] = useState(false)
  const toast = useToast()

  const state = room.state
  const view = state?.view
  const yourRole = state?.yourRole
  const you = yourRole && view ? view.stages[yourRole] : null
  const socketId = getSocket().id ?? null
  const isHost = !!state && state.hostId === socketId

  // Auto-join once when a share link with `#join=` is present.
  useEffect(() => {
    if (!room.connected || state) return
    const req = pendingJoin
    if (!req?.code) return
    pendingJoin = null
    if (req.name) setName(req.name)
    setJoinCode(req.code)
    room.joinRoom(req.code, req.name || name, req.role)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.connected, state])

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
    toast.push(saved ? 'Saved to library' : 'Save failed', saved ? 'success' : 'error')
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

  const inviteUrl = (role?: StageId): string => {
    if (!state) return ''
    const base = `${window.location.origin}${window.location.pathname}`
    return role
      ? `${base}#join=${state.code}&role=${role}`
      : `${base}#join=${state.code}`
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.push('Copied to clipboard', 'success')
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
      toast.push('Copied to clipboard', 'success')
    }
  }

  const leaveRoom = () => {
    room.leave()
    onBack()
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
        <div className="setup-actions">
          <button
            type="button"
            className="ghost"
            onClick={() => void copyText(inviteUrl())}
          >
            Copy invite link
          </button>
        </div>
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
              <button
                type="button"
                className="ghost"
                onClick={() => void copyText(inviteUrl(role))}
              >
                Link
              </button>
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

        <ChatPanel chat={room.chat} onSend={room.sendChat} />

        <div className="setup-actions">
          <button type="button" className="ghost" onClick={leaveRoom}>
            Leave
          </button>
        </div>
      </div>
    )
  }

  const waiting = state.waitingOn.length > 0
  const alreadySubmitted =
    yourRole != null && !state.waitingOn.includes(yourRole)
  const spectator = yourRole == null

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
            <strong>
              {yourRole
                ? stageLabel(yourRole)
                : spectator
                  ? 'spectator'
                  : 'unassigned'}
            </strong>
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

      {spectator && view && state.phase === 'playing' && (
        <>
          <p className="metrics-sub">
            Watching as a spectator — full read-only view, no seat needed.
          </p>
          <FlowDiagram view={view} />
          <Charts history={view.history} metrics={view.metrics} />
        </>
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

      <ChatPanel chat={room.chat} onSend={room.sendChat} />

      <button type="button" className="ghost" onClick={leaveRoom}>
        Leave room
      </button>
    </div>
  )
}
