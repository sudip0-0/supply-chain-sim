import { POLICIES, SCENARIO_PRESETS, type PolicyKind } from '../../engine'
import { POLICY_LABELS, type ScenarioForm } from '../labels'
import { OnboardingTour } from '../OnboardingTour'
import { resetOnboarding } from '../onboarding'
import { RunLibrary } from '../RunLibrary'
import { type AppMode } from '../scenario'
import { ScenarioFields } from '../setup/ScenarioFields'
import type { SavedRun } from '../../persistence'

interface SetupScreenProps {
  form: ScenarioForm
  setForm: (next: ScenarioForm) => void
  mode: AppMode
  setMode: (mode: AppMode) => void
  policyA: PolicyKind
  policyB: PolicyKind
  setPolicyA: (p: PolicyKind) => void
  setPolicyB: (p: PolicyKind) => void
  tourOpen: boolean
  setTourOpen: (open: boolean) => void
  onStart: (mode: 'play' | 'session') => void
  onCompare: () => void
  onEnterOnline: () => void
  onOpenLibraryRun: (run: SavedRun) => void
  libraryRefreshKey: number
  applyPreset: (presetConfig: (typeof SCENARIO_PRESETS)[number]['config']) => void
}

export function SetupScreen({
  form,
  setForm,
  mode,
  setMode,
  policyA,
  policyB,
  setPolicyA,
  setPolicyB,
  tourOpen,
  setTourOpen,
  onStart,
  onCompare,
  onEnterOnline,
  onOpenLibraryRun,
  libraryRefreshKey,
  applyPreset,
}: SetupScreenProps) {
  return (
    <div className="setup">
      <OnboardingTour open={tourOpen} onClose={() => setTourOpen(false)} />

      <p className="lede">
        Richer costs, hot-seat multiplayer, online rooms, and teaching prompts.
        Pass the device around the table — or play solo with guided tips.
      </p>

      <p className="metrics-sub">
        <button
          type="button"
          className="ghost"
          onClick={() => {
            resetOnboarding()
            setTourOpen(true)
          }}
        >
          Replay tour
        </button>
      </p>

      <div className="preset-row">
        {SCENARIO_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="ghost preset"
            title={preset.description}
            onClick={() => applyPreset(preset.config)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="mode-tabs">
        {(
          [
            ['play', 'Solo'],
            ['session', 'Multiplayer'],
            ['online', 'Online'],
            ['compare', 'Compare'],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            className={mode === m ? 'tab active' : 'tab'}
            onClick={() => setMode(m)}
          >
            {label}
          </button>
        ))}
      </div>

      <ScenarioFields form={form} setForm={setForm} mode={mode} />

      {mode === 'compare' && (
        <div className="compare-pick">
          <label className="field">
            <span>Policy A</span>
            <select
              value={policyA}
              onChange={(e) => setPolicyA(e.target.value as PolicyKind)}
            >
              {POLICIES.map((policy) => (
                <option key={policy} value={policy}>
                  {POLICY_LABELS[policy]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Policy B</span>
            <select
              value={policyB}
              onChange={(e) => setPolicyB(e.target.value as PolicyKind)}
            >
              {POLICIES.map((policy) => (
                <option key={policy} value={policy}>
                  {POLICY_LABELS[policy]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="setup-actions">
        {mode === 'compare' ? (
          <button type="button" className="primary" onClick={onCompare}>
            {form.monteCarloRuns > 1
              ? `Run Monte Carlo (${form.monteCarloRuns})`
              : 'Run comparison'}
          </button>
        ) : mode === 'online' ? (
          <button type="button" className="primary" onClick={onEnterOnline}>
            Enter online
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            onClick={() => onStart(mode)}
            disabled={mode === 'session' && form.humanRoles.length === 0}
          >
            {mode === 'session' ? 'Start session' : 'Start'}
          </button>
        )}
      </div>

      <RunLibrary onOpen={onOpenLibraryRun} refreshKey={libraryRefreshKey} />
    </div>
  )
}
