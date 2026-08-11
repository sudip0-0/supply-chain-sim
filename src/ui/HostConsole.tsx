import { useEffect, useRef, useState } from 'react'
import { stageLabel, type StageId } from '../engine'
import type { RoomPublicState } from '../net/protocol'
import type { ScenarioForm } from './labels'
import { DEFAULT_FORM, scenarioFromForm } from './scenario'
import { ScenarioFields } from './setup/ScenarioFields'

const CONFIG_SYNC_DEBOUNCE_MS = 400

function formFromConfig(
  base: ScenarioForm,
  config: RoomPublicState['config'],
  humanRoles: StageId[],
): ScenarioForm {
  return {
    ...base,
    horizon: config.horizon ?? base.horizon,
    orderLeadTime: config.orderLeadTime ?? base.orderLeadTime,
    shippingLeadTime: config.shippingLeadTime ?? base.shippingLeadTime,
    leadTimeJitter: config.leadTimeJitter ?? base.leadTimeJitter,
    baseDemand: config.baseDemand ?? base.baseDemand,
    steppedDemand: config.steppedDemand ?? base.steppedDemand,
    stepWeek: config.stepWeek ?? base.stepWeek,
    demandNoise: config.demandNoise ?? base.demandNoise,
    demandRho: config.demandRho ?? base.demandRho,
    demandPattern: config.demandPattern ?? base.demandPattern,
    spikeWeek: config.spikeWeek ?? base.spikeWeek,
    spikeAmplitude: config.spikeAmplitude ?? base.spikeAmplitude,
    seasonalPeriod: config.seasonalPeriod ?? base.seasonalPeriod,
    seasonalAmplitude: config.seasonalAmplitude ?? base.seasonalAmplitude,
    customDemands: config.demands ?? base.customDemands,
    seed: config.seed ?? base.seed,
    retailerCount: config.retailerCount ?? base.retailerCount,
    initialInventory: config.initialInventory ?? base.initialInventory,
    safetyBuffer: config.safetyBuffer ?? base.safetyBuffer,
    holdingCostPerUnit: config.holdingCostPerUnit ?? base.holdingCostPerUnit,
    stockoutCostPerUnit: config.stockoutCostPerUnit ?? base.stockoutCostPerUnit,
    orderCostFixed: config.orderCostFixed ?? base.orderCostFixed,
    orderCostPerUnit: config.orderCostPerUnit ?? base.orderCostPerUnit,
    overtimeCostPerUnit: config.overtimeCostPerUnit ?? base.overtimeCostPerUnit,
    expediteCostPerUnit: config.expediteCostPerUnit ?? base.expediteCostPerUnit,
    overtimeEnabled: config.overtimeEnabled ?? base.overtimeEnabled,
    factoryCapacity:
      config.factoryCapacity == null
        ? base.factoryCapacity
        : String(config.factoryCapacity),
    allocationRule: config.allocationRule ?? base.allocationRule,
    teachingMode: config.teachingMode ?? base.teachingMode,
    visibility: config.visibility ?? base.visibility,
    stockoutModel: config.stockoutModel ?? base.stockoutModel,
    lostSalesFraction:
      config.lostSalesFraction ?? base.lostSalesFraction,
    smoothingAlpha: config.smoothingAlpha ?? base.smoothingAlpha,
    batchSize: config.batchSize ?? base.batchSize,
    turnTimerSeconds: config.turnTimerSeconds ?? base.turnTimerSeconds,
    maWindow: config.maWindow ?? base.maWindow,
    stagePolicies: config.policies ?? base.stagePolicies,
    humanRoles,
  }
}

function TimerRing({
  remainingMs,
  totalSeconds,
}: {
  remainingMs: number | null
  totalSeconds: number
}) {
  if (remainingMs == null || totalSeconds <= 0) return null
  const total = totalSeconds * 1000
  const pct = Math.max(0, Math.min(1, remainingMs / total))
  const r = 18
  const c = 2 * Math.PI * r
  const dash = c * pct
  const secs = Math.ceil(remainingMs / 1000)
  return (
    <div className="timer-ring" data-testid="turn-timer" aria-label={`Timer ${secs}s`}>
      <svg width="48" height="48" viewBox="0 0 48 48">
        <circle cx="24" cy="24" r={r} fill="none" stroke="var(--line)" strokeWidth="4" />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="4"
          strokeDasharray={`${dash} ${c}`}
          strokeLinecap="round"
          transform="rotate(-90 24 24)"
        />
      </svg>
      <span className="mono">{secs}</span>
    </div>
  )
}

export function HostConsole({
  state,
  isHost,
  socketId,
  baseForm,
  timerRemainingMs,
  onUpdateConfig,
  onKick,
  onReassign,
  onForceAdvance,
  onSetTimer,
  onPause,
  onResume,
  onStart,
}: {
  state: RoomPublicState
  isHost: boolean
  socketId: string | null
  baseForm: ScenarioForm
  timerRemainingMs: number | null
  onUpdateConfig: (config: ReturnType<typeof scenarioFromForm>) => void
  onKick: (socketId: string) => void
  onReassign: (socketId: string, role: StageId | null) => void
  onForceAdvance: () => void
  onSetTimer: (seconds: number) => void
  onPause: () => void
  onResume: () => void
  onStart: () => void
}) {
  const [draft, setDraft] = useState(() =>
    formFromConfig(baseForm, state.config, state.humanRoles),
  )
  const draftRef = useRef(draft)
  const dirtyRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onUpdateConfigRef = useRef(onUpdateConfig)

  useEffect(() => {
    onUpdateConfigRef.current = onUpdateConfig
  }, [onUpdateConfig])

  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  const flushConfig = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (!dirtyRef.current) return
    dirtyRef.current = false
    onUpdateConfigRef.current(scenarioFromForm(draftRef.current, 'online'))
  }

  const scheduleConfigSync = (next: ScenarioForm) => {
    dirtyRef.current = true
    draftRef.current = next
    setDraft(next)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      if (!dirtyRef.current) return
      dirtyRef.current = false
      onUpdateConfigRef.current(scenarioFromForm(draftRef.current, 'online'))
    }, CONFIG_SYNC_DEBOUNCE_MS)
  }

  // Sync remote lobby config into the draft only when we have no pending local edits.
  useEffect(() => {
    if (dirtyRef.current) return
    setDraft(formFromConfig(baseForm, state.config, state.humanRoles))
  }, [state.config, state.humanRoles, baseForm])

  // Flush the last edit on unmount so guests see the final value.
  useEffect(() => () => flushConfig(), [])

  const totalSeconds =
    state.config.turnTimerSeconds ?? draft.turnTimerSeconds ?? 0

  if (!isHost) {
    return (
      <section className="host-console read-only" data-testid="host-console-readonly">
        <h3>Lobby settings</h3>
        <p className="metrics-sub">
          Rounds {state.config.horizon ?? '—'} · order delay{' '}
          {state.config.orderLeadTime ?? '—'} · shipping{' '}
          {state.config.shippingLeadTime ?? '—'} · pattern{' '}
          {state.config.demandPattern ?? 'step'}
        </p>
        <TimerRing remainingMs={timerRemainingMs} totalSeconds={totalSeconds} />
        {state.paused && <p className="tag">Paused</p>}
      </section>
    )
  }

  return (
    <section
      className="host-console"
      data-testid="host-console"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          flushConfig()
        }
      }}
    >
      <header className="host-console-header">
        <h3>Host console</h3>
        <TimerRing remainingMs={timerRemainingMs} totalSeconds={totalSeconds} />
      </header>

      {state.phase === 'lobby' && (
        <>
          <ScenarioFields
            form={draft}
            setForm={scheduleConfigSync}
            mode="online"
          />
          <div className="setup-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                flushConfig()
                onStart()
              }}
            >
              Start game
            </button>
          </div>
        </>
      )}

      {state.phase === 'playing' && (
        <div className="host-play-controls setup-actions">
          <label className="field">
            <span>Turn timer (sec)</span>
            <input
              type="number"
              min={0}
              max={600}
              value={totalSeconds}
              onChange={(e) => onSetTimer(Number(e.target.value) || 0)}
            />
          </label>
          {state.paused ? (
            <button type="button" className="primary" onClick={onResume}>
              Resume
            </button>
          ) : (
            <button type="button" className="ghost" onClick={onPause}>
              Pause
            </button>
          )}
          <button type="button" className="ghost" onClick={onForceAdvance}>
            Force advance
          </button>
        </div>
      )}

      <div className="host-seats">
        <h4>Seats</h4>
        <ul className="seat-list">
          {state.players.map((p) => (
            <li key={p.socketId}>
              <span>
                {p.name}
                {p.socketId === state.hostId ? ' (host)' : ''}
                {p.role ? ` · ${stageLabel(p.role)}` : ' · unassigned'}
                {!p.connected ? ' · offline' : ''}
              </span>
              {state.phase === 'lobby' && p.socketId !== socketId && (
                <select
                  value={p.role ?? ''}
                  onChange={(e) =>
                    onReassign(
                      p.socketId,
                      e.target.value ? (e.target.value as StageId) : null,
                    )
                  }
                >
                  <option value="">—</option>
                  {state.humanRoles.map((role) => (
                    <option key={role} value={role}>
                      {stageLabel(role)}
                    </option>
                  ))}
                </select>
              )}
              {p.socketId !== state.hostId && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => onKick(p.socketId)}
                >
                  Kick
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export { DEFAULT_FORM }
