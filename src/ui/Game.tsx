import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  activeStages,
  comparePolicies,
  createSim,
  getTeachingPrompts,
  getView,
  monteCarloCompareAsync,
  runToEnd,
  stageLabel,
  step,
  type MonteCarloCompareResult,
  type PolicyKind,
  type RunSummary,
  type SimConfig,
  type SimState,
  type StageId,
} from '../engine'
import {
  exportRunCsv,
  exportRunJson,
  saveRun,
  type SavedRun,
} from '../persistence'
import { CompareSavedScreen } from './screens/CompareSavedScreen'
import { OnlineScreen } from './screens/OnlineScreen'
import { PlayScreen } from './screens/PlayScreen'
import { SetupScreen } from './screens/SetupScreen'
import type { ScenarioForm } from './labels'
import { shouldShowOnboarding } from './onboarding'
import { SaveExportBar } from './RunLibrary'
import { useToast } from './useToast'
import {
  DEFAULT_FORM,
  scenarioFromForm,
  scenarioFromHash,
  type AppMode,
} from './scenario'
import { SCENARIO_PRESETS } from '../engine'

const CompareScreen = lazy(() =>
  import('./screens/CompareScreen').then((m) => ({ default: m.CompareScreen })),
)
const LazyDebrief = lazy(() =>
  import('./screens/DebriefScreen').then((m) => ({ default: m.DebriefScreen })),
)

function applyPresetToForm(
  form: ScenarioForm,
  presetConfig: (typeof SCENARIO_PRESETS)[number]['config'],
): ScenarioForm {
  return {
    ...form,
    retailerCount: presetConfig.retailerCount ?? form.retailerCount,
    factoryCapacity:
      presetConfig.factoryCapacity === undefined
        ? form.factoryCapacity
        : presetConfig.factoryCapacity == null
          ? ''
          : String(presetConfig.factoryCapacity),
    allocationRule: presetConfig.allocationRule ?? form.allocationRule,
    baseDemand: presetConfig.baseDemand ?? form.baseDemand,
    steppedDemand: presetConfig.steppedDemand ?? form.steppedDemand,
    stepWeek: presetConfig.stepWeek ?? form.stepWeek,
    demandNoise: presetConfig.demandNoise ?? form.demandNoise,
    demandRho: presetConfig.demandRho ?? form.demandRho,
    leadTimeJitter: presetConfig.leadTimeJitter ?? form.leadTimeJitter,
    initialInventory: presetConfig.initialInventory ?? form.initialInventory,
    safetyBuffer: presetConfig.safetyBuffer ?? form.safetyBuffer,
    horizon: presetConfig.horizon ?? form.horizon,
    playerRole: 'retailer-1',
    humanRoles: ['retailer-1'],
  }
}

function asExportableRun(
  partial: Omit<SavedRun, 'id' | 'savedAt'>,
): SavedRun {
  return {
    ...partial,
    id: 'export',
    savedAt: new Date().toISOString(),
  }
}

function configForPolicy(
  form: ScenarioForm,
  policy: PolicyKind,
): SimConfig {
  const scenario = scenarioFromForm(form, 'compare')
  const policies = Object.fromEntries(
    activeStages(form.retailerCount).map((id) => [id, policy]),
  )
  return createSim({
    ...scenario,
    humanRoles: [],
    playerRole: null,
    policies,
  }).config
}

export function Game() {
  const [mode, setMode] = useState<AppMode>('play')
  const [form, setForm] = useState<ScenarioForm>(DEFAULT_FORM)
  const [sim, setSim] = useState<SimState | null>(null)
  const [gameKind, setGameKind] = useState<'play' | 'session'>('play')
  const [orderInput, setOrderInput] = useState('4')
  const [expedite, setExpedite] = useState(false)
  const [policyA, setPolicyA] = useState<PolicyKind>('baseStock')
  const [policyB, setPolicyB] = useState<PolicyKind>('passThrough')
  const [compareRuns, setCompareRuns] = useState<[RunSummary, RunSummary] | null>(
    null,
  )
  const [monteCarlo, setMonteCarlo] = useState<MonteCarloCompareResult | null>(
    null,
  )
  const [hotSeatIndex, setHotSeatIndex] = useState(0)
  const [showPassInterstitial, setShowPassInterstitial] = useState(false)
  const [pendingOrders, setPendingOrders] = useState<Record<string, number>>(
    {},
  )
  const [pendingExpedite, setPendingExpedite] = useState<
    Record<string, boolean>
  >({})
  const [showOnline, setShowOnline] = useState(false)
  const [reviewedRun, setReviewedRun] = useState<SavedRun | null>(null)
  const [compareSaved, setCompareSaved] = useState<
    [SavedRun, SavedRun] | null
  >(null)
  const [tourOpen, setTourOpen] = useState(false)
  const [libraryRefreshKey, setLibraryRefreshKey] = useState(0)
  const [mcProgress, setMcProgress] = useState<{
    done: number
    total: number
  } | null>(null)
  const mcRunIdRef = useRef(0)
  const mcSignalRef = useRef({ aborted: false })
  // Undo/redo stacks for solo play (states before/after the current one).
  const pastRef = useRef<SimState[]>([])
  const futureRef = useRef<SimState[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const toast = useToast()

  useEffect(() => {
    if (shouldShowOnboarding()) setTourOpen(true)
    // Share-link support: `#scenario=<base64url>` pre-fills the setup form.
    const shared = scenarioFromHash(window.location.hash)
    if (shared) setForm(shared)
  }, [])

  const view = useMemo(() => (sim ? getView(sim) : null), [sim])
  const prompts = useMemo(
    () => (view ? getTeachingPrompts(view) : []),
    [view],
  )

  const syncUndoState = () => {
    setCanUndo(pastRef.current.length > 0)
    setCanRedo(futureRef.current.length > 0)
  }

  const recordPast = (current: SimState) => {
    pastRef.current.push(current)
    futureRef.current = []
    syncUndoState()
  }

  const undo = () => {
    if (pastRef.current.length === 0 || !sim) return
    futureRef.current.push(sim)
    const prev = pastRef.current.pop()!
    setSim(prev)
    syncUndoState()
    setExpedite(false)
    const role = getView(prev).humanRoles[0]
    if (role) {
      setOrderInput(String(prev.stages[role]?.lastDemand ?? form.baseDemand))
    }
  }

  const redo = () => {
    if (futureRef.current.length === 0 || !sim) return
    pastRef.current.push(sim)
    const next = futureRef.current.pop()!
    setSim(next)
    syncUndoState()
    setExpedite(false)
    const role = getView(next).humanRoles[0]
    if (role) {
      setOrderInput(String(next.stages[role]?.lastDemand ?? form.baseDemand))
    }
  }

  const clearActiveRun = () => {
    mcRunIdRef.current += 1
    mcSignalRef.current.aborted = true
    setMcProgress(null)
    pastRef.current = []
    futureRef.current = []
    syncUndoState()
    setSim(null)
    setCompareRuns(null)
    setMonteCarlo(null)
    setHotSeatIndex(0)
    setShowPassInterstitial(false)
    setPendingOrders({})
    setPendingExpedite({})
    setShowOnline(false)
    setReviewedRun(null)
    setCompareSaved(null)
    setOrderInput(String(form.baseDemand))
    setExpedite(false)
  }

  const reset = () => clearActiveRun()

  const startGame = (startMode: 'play' | 'session') => {
    const scenario = scenarioFromForm(form, startMode)
    if (startMode === 'session' && scenario.humanRoles.length === 0) return
    const next = createSim(scenario)
    pastRef.current = []
    futureRef.current = []
    syncUndoState()
    setGameKind(startMode)
    setSim(next)
    setCompareRuns(null)
    setMonteCarlo(null)
    setReviewedRun(null)
    setShowOnline(false)
    setHotSeatIndex(0)
    setPendingOrders({})
    setPendingExpedite({})
    const multi = scenario.humanRoles.length > 1
    setShowPassInterstitial(multi)
    const first = scenario.humanRoles[0] ?? 'retailer-1'
    setOrderInput(String(next.stages[first]?.lastDemand ?? form.baseDemand))
    setExpedite(false)
  }

  const runCompare = () => {
    const scenario = scenarioFromForm(form, 'compare')
    if (form.monteCarloRuns > 1) {
      const runs = form.monteCarloRuns
      const runId = mcRunIdRef.current + 1
      mcRunIdRef.current = runId
      const signal = { aborted: false }
      mcSignalRef.current = signal
      setSim(null)
      setCompareRuns(null)
      setMonteCarlo(null)
      setReviewedRun(null)
      setShowOnline(false)
      setMcProgress({ done: 0, total: runs })
      void monteCarloCompareAsync(scenario, policyA, policyB, runs, {
        signal,
        onProgress: (done, total) => {
          if (mcRunIdRef.current === runId) {
            setMcProgress({ done, total })
          }
        },
      }).then((result) => {
        if (mcRunIdRef.current !== runId) return
        setMcProgress(null)
        setMonteCarlo(result)
      })
    } else {
      setCompareRuns(comparePolicies(scenario, policyA, policyB))
      setMonteCarlo(null)
      setMcProgress(null)
    }
    setSim(null)
    setReviewedRun(null)
    setShowOnline(false)
  }

  const openLibraryRun = (run: SavedRun) => {
    clearActiveRun()
    setReviewedRun(run)
  }

  const handleCompareSaved = (runs: [SavedRun, SavedRun]) => {
    clearActiveRun()
    setCompareSaved(runs)
  }

  const buildFinishedSavedRun = (): Omit<SavedRun, 'id' | 'savedAt'> | null => {
    if (!sim || !view) return null
    const role = view.humanRoles[0]
    const label =
      gameKind === 'session'
        ? `Session · week ${view.horizon}`
        : `Solo · ${role ? stageLabel(role) : 'player'}`
    return {
      label,
      kind: gameKind,
      config: sim.config,
      history: view.history,
      metrics: view.metrics,
    }
  }

  const buildCompareSavedRun = (
    run: RunSummary,
    label: string,
  ): Omit<SavedRun, 'id' | 'savedAt'> => ({
    label,
    kind: 'compare',
    config: configForPolicy(form, run.policy),
    history: run.history,
    metrics: run.metrics,
  })

  const handleSaveFinished = () => {
    const payload = buildFinishedSavedRun()
    if (!payload) return
    const saved = saveRun(payload)
    toast.push(saved ? 'Saved to library' : 'Save failed', saved ? 'success' : 'error')
    if (saved) setLibraryRefreshKey((k) => k + 1)
  }

  const handleSaveCompare = (run: RunSummary, label: string) => {
    const saved = saveRun(buildCompareSavedRun(run, label))
    toast.push(saved ? 'Saved to library' : 'Save failed', saved ? 'success' : 'error')
    if (saved) setLibraryRefreshKey((k) => k + 1)
  }

  const inSetup =
    !sim && !compareRuns && !monteCarlo && !showOnline && !reviewedRun && !compareSaved

  if (inSetup) {
    return (
      <SetupScreen
        form={form}
        setForm={setForm}
        mode={mode}
        setMode={setMode}
        policyA={policyA}
        policyB={policyB}
        setPolicyA={setPolicyA}
        setPolicyB={setPolicyB}
        tourOpen={tourOpen}
        setTourOpen={setTourOpen}
        onStart={startGame}
        onCompare={runCompare}
        onEnterOnline={() => setShowOnline(true)}
        onOpenLibraryRun={openLibraryRun}
        libraryRefreshKey={libraryRefreshKey}
        applyPreset={(cfg) => setForm(applyPresetToForm(form, cfg))}
        onCompareSaved={handleCompareSaved}
      />
    )
  }

  if (showOnline) {
    return (
      <OnlineScreen
        form={form}
        getScenario={() => scenarioFromForm(form, 'online')}
        onBack={() => setShowOnline(false)}
      />
    )
  }

  if (compareSaved) {
    return (
      <CompareSavedScreen
        runs={compareSaved}
        onBack={reset}
        onOpenRun={(run) => {
          setCompareSaved(null)
          setReviewedRun(run)
        }}
      />
    )
  }

  if (mcProgress) {
    const pct = mcProgress.total > 0 ? mcProgress.done / mcProgress.total : 0
    return (
      <div className="game">
        <header className="game-header">
          <div>
            <p className="week">Monte Carlo in progress…</p>
            <p className="role-line">
              {mcProgress.total} seeds · {policyA} vs {policyB}
            </p>
          </div>
          <button type="button" className="ghost" onClick={reset}>
            Cancel
          </button>
        </header>
        <div className="panel">
          <div className="ui-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
            <div style={{ width: `${pct * 100}%` }} />
          </div>
          <p className="metrics-sub">
            {mcProgress.done} / {mcProgress.total} runs…
          </p>
        </div>
      </div>
    )
  }

  if (reviewedRun) {
    return (
      <div className="game">
        <header className="game-header">
          <div>
            <p className="week">{reviewedRun.label}</p>
            <p className="role-line">
              {reviewedRun.kind} · saved{' '}
              {new Date(reviewedRun.savedAt).toLocaleString()} · cost{' '}
              {reviewedRun.metrics.totalCost.toFixed(0)}
            </p>
          </div>
          <button type="button" className="ghost" onClick={reset}>
            Back
          </button>
        </header>
        <SaveExportBar
          canSave={false}
          onSave={() => {}}
          onExportCsv={() => exportRunCsv(reviewedRun)}
          onExportJson={() => exportRunJson(reviewedRun)}
        />
        <Suspense fallback={<p className="metrics-sub">Loading debrief…</p>}>
          <LazyDebrief
            config={reviewedRun.config}
            history={reviewedRun.history}
            metrics={reviewedRun.metrics}
            title={reviewedRun.label}
          />
        </Suspense>
      </div>
    )
  }

  if (monteCarlo) {
    const [a, b] = monteCarlo.policies
    const rep = a.representative
    const label = `${a.label} vs ${b.label} (MC ${monteCarlo.runs})`
    const exportRun = buildCompareSavedRun(rep, label)
    return (
      <Suspense fallback={<p className="metrics-sub">Loading compare…</p>}>
        <CompareScreen
          compareRuns={null}
          monteCarlo={monteCarlo}
          title={`${a.label} vs ${b.label}`}
          subtitle={`${monteCarlo.runs} seeds · richer cost model included`}
          onBack={reset}
          onSave={() => handleSaveCompare(rep, label)}
          onExportCsv={() => exportRunCsv(asExportableRun(exportRun))}
          onExportJson={() => exportRunJson(asExportableRun(exportRun))}
        />
      </Suspense>
    )
  }

  if (compareRuns) {
    const [a, b] = compareRuns
    const label = `${a.label} vs ${b.label}`
    const exportRun = buildCompareSavedRun(a, label)
    return (
      <Suspense fallback={<p className="metrics-sub">Loading compare…</p>}>
        <CompareScreen
          compareRuns={compareRuns}
          monteCarlo={null}
          title={`${a.label} vs ${b.label}`}
          subtitle={`seed ${a.seed}`}
          onBack={reset}
          onSave={() => handleSaveCompare(a, label)}
          onExportCsv={() => exportRunCsv(asExportableRun(exportRun))}
          onExportJson={() => exportRunJson(asExportableRun(exportRun))}
        />
      </Suspense>
    )
  }

  if (!sim || !view) return null

  const humans = view.humanRoles
  const multi = humans.length > 1
  const currentRole = humans[Math.min(hotSeatIndex, humans.length - 1)]!
  const you = view.stages[currentRole]
  const displayName = you?.playerName?.trim() || stageLabel(currentRole)

  const commitCurrentSeat = () => {
    const order = Number(orderInput)
    const nextOrders = {
      ...pendingOrders,
      [currentRole]: Number.isFinite(order) ? order : 0,
    }
    const nextExp = { ...pendingExpedite, [currentRole]: expedite }

    if (hotSeatIndex < humans.length - 1) {
      setPendingOrders(nextOrders)
      setPendingExpedite(nextExp)
      const nextIdx = hotSeatIndex + 1
      setHotSeatIndex(nextIdx)
      setShowPassInterstitial(true)
      const nextRole = humans[nextIdx]!
      setOrderInput(String(view.stages[nextRole]?.lastDemand ?? 0))
      setExpedite(false)
      return
    }

    const next = step(sim, { orders: nextOrders, expedite: nextExp })
    recordPast(sim)
    setSim(next)
    setPendingOrders({})
    setPendingExpedite({})
    setHotSeatIndex(0)
    setShowPassInterstitial(multi)
    const nextView = getView(next)
    const first = nextView.humanRoles[0]
    if (first) {
      setOrderInput(String(nextView.stages[first]?.lastDemand ?? 0))
    }
    setExpedite(false)
  }

  const advanceSolo = () => {
    if (view.done) return
    const order = Number(orderInput)
    const next = step(sim, {
      order: Number.isFinite(order) ? order : 0,
      expedite: { [currentRole]: expedite },
    })
    recordPast(sim)
    setSim(next)
    const nextView = getView(next)
    const role = nextView.humanRoles[0]
    if (role) {
      setOrderInput(String(nextView.stages[role]?.lastDemand ?? 0))
    }
    setExpedite(false)
  }

  const autoFinish = () => {
    if (view.done || humans.length !== 1) return
    const order = Number(orderInput)
    recordPast(sim)
    setSim(
      runToEnd(sim, {
        order: Number.isFinite(order) ? order : 0,
        expedite: { [currentRole]: expedite },
      }),
    )
  }

  const finishedPayload = view.done ? buildFinishedSavedRun() : null

  return (
    <PlayScreen
      view={view}
      config={sim.config}
      prompts={prompts}
      multi={multi}
      currentRole={currentRole}
      displayName={displayName}
      hotSeatIndex={hotSeatIndex}
      humansLength={humans.length}
      showPassInterstitial={showPassInterstitial}
      orderInput={orderInput}
      expedite={expedite}
      canUndo={canUndo && !multi}
      canRedo={canRedo && !multi}
      setOrderInput={setOrderInput}
      setExpedite={setExpedite}
      setShowPassInterstitial={setShowPassInterstitial}
      onCommit={commitCurrentSeat}
      onAdvanceSolo={advanceSolo}
      onUndo={undo}
      onRedo={redo}
      onAutoFinish={autoFinish}
      onReset={reset}
      finishedPayload={finishedPayload}
      onSaveFinished={handleSaveFinished}
      onExportCsv={() =>
        finishedPayload && exportRunCsv(asExportableRun(finishedPayload))
      }
      onExportJson={() =>
        finishedPayload && exportRunJson(asExportableRun(finishedPayload))
      }
    />
  )
}

// re-export for potential StageId consumers
export type { StageId }
