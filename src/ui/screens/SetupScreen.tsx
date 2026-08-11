import { useRef } from 'react'
import { POLICIES, SCENARIO_PRESETS, createRetailerDemands, type PolicyKind } from '../../engine'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { POLICY_LABELS, type ScenarioForm } from '../labels'
import { OnboardingTour } from '../OnboardingTour'
import { resetOnboarding } from '../onboarding'
import { handleTablistKeydown } from '../a11y'
import { RunLibrary } from '../RunLibrary'
import { type AppMode } from '../scenario'
import { sanitizeScenarioForm, scenarioToHash } from '../scenario'
import { ScenarioFields } from '../setup/ScenarioFields'
import { DemandSparkline } from '../DemandSparkline'
import { useToast } from '../useToast'
import { downloadText } from '../../persistence/exportCsv'
import type { SavedRun } from '../../persistence'

const MODE_CARDS: {
  id: AppMode
  label: string
  blurb: string
}[] = [
  {
    id: 'play',
    label: 'Solo',
    blurb: 'Play one role against NPCs and chase the benchmark grade.',
  },
  {
    id: 'session',
    label: 'Multiplayer',
    blurb: 'Hot-seat: pass one device around the table, one seat per player.',
  },
  {
    id: 'online',
    label: 'Online',
    blurb: 'Networked rooms with timers, chat, and a host console.',
  },
  {
    id: 'compare',
    label: 'Compare',
    blurb: 'A/B policies on the same demand — single runs or Monte Carlo.',
  },
]

function handleModeKeydown(
  e: ReactKeyboardEvent,
  ids: AppMode[],
  current: AppMode,
  onSelect: (id: AppMode) => void,
): void {
  handleTablistKeydown(e, ids, current, (id) => onSelect(id as AppMode))
}

function presetSparkline(
  cfg: (typeof SCENARIO_PRESETS)[number]['config'],
): number[] {
  const demands = createRetailerDemands({
    retailerCount: cfg.retailerCount ?? 1,
    horizon: 20,
    baseDemand: cfg.baseDemand ?? 4,
    steppedDemand: cfg.steppedDemand ?? 8,
    stepWeek: cfg.stepWeek ?? 5,
    demandNoise: cfg.demandNoise ?? 0,
    demandRho: cfg.demandRho ?? 0,
    seed: cfg.seed ?? 42,
    demandPattern: cfg.demandPattern ?? 'step',
  })
  return demands['retailer-1'] ?? []
}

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
  onCompareSaved: (runs: [SavedRun, SavedRun]) => void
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
  onCompareSaved,
  libraryRefreshKey,
  applyPreset,
}: SetupScreenProps) {
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement | null>(null)

  const shareScenario = async () => {
    const url = `${window.location.origin}${window.location.pathname}#scenario=${scenarioToHash(form)}`
    try {
      await navigator.clipboard.writeText(url)
      toast.push('Scenario link copied', 'success')
    } catch {
      toast.push('Could not copy — select the URL manually', 'error')
    }
  }

  const exportScenario = () => {
    downloadText(
      'scenario.json',
      JSON.stringify(form, null, 2),
      'application/json;charset=utf-8',
    )
    toast.push('Scenario exported', 'success')
  }

  const importScenario = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = sanitizeScenarioForm(JSON.parse(String(reader.result)))
        if (!parsed) throw new Error('invalid')
        setForm(parsed)
        toast.push('Scenario imported', 'success')
      } catch {
        toast.push('Import failed — not a valid scenario file', 'error')
      }
    }
    reader.readAsText(file)
  }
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

      <div className="setup-actions scenario-tools">
        <button type="button" className="ghost" onClick={shareScenario}>
          Share scenario
        </button>
        <button type="button" className="ghost" onClick={exportScenario}>
          Export JSON
        </button>
        <button type="button" className="ghost" onClick={() => fileRef.current?.click()}>
          Import JSON
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) importScenario(file)
            e.target.value = ''
          }}
        />
      </div>

      <div className="preset-row">
        {SCENARIO_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="ghost preset-card"
            title={preset.description}
            onClick={() => applyPreset(preset.config)}
          >
            <strong>{preset.label}</strong>
            <DemandSparkline series={presetSparkline(preset.config)} />
            <span className="metrics-sub">{preset.description}</span>
          </button>
        ))}
      </div>

      <div className="mode-cards" role="group" aria-label="Game mode">
        {MODE_CARDS.map((card) => (
          <button
            key={card.id}
            type="button"
            aria-pressed={mode === card.id}
            className={`mode-card ${mode === card.id ? 'active' : ''}`}
            onClick={() => setMode(card.id)}
            onKeyDown={(e) =>
              handleModeKeydown(
                e,
                MODE_CARDS.map((c) => c.id),
                mode,
                (id) => setMode(id),
              )
            }
          >
            <strong>{card.label}</strong>
            <span className="metrics-sub">{card.blurb}</span>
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

      <RunLibrary
        onOpen={onOpenLibraryRun}
        onCompare={onCompareSaved}
        refreshKey={libraryRefreshKey}
      />
    </div>
  )
}
