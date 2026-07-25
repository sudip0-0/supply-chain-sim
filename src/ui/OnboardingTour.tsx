import { useState } from 'react'

const STORAGE_KEY = 'supply-chain-sim:onboarding:v1'

const STEPS = [
  {
    title: 'Pick a mode',
    body: 'Solo for one role, Multiplayer to pass one device, Online for networked rooms, Compare for policy experiments.',
  },
  {
    title: 'Use a preset',
    body: 'Classic, Capacity stress, or Multi-retailer FIFO set sensible starting knobs so you can learn without tuning everything.',
  },
  {
    title: 'Place your order',
    body: 'Each week: check inventory, pipeline, and demand, then order upstream. Expedite and overtime cost extra.',
  },
  {
    title: 'Read the charts',
    body: 'Inventory and orders show the bullwhip. Metrics break out holding, stockout, ordering, overtime, and expedite.',
  },
  {
    title: 'Save and export',
    body: 'When a run finishes, save it to your Library or export CSV/JSON for spreadsheets and sharing.',
  },
]

export function shouldShowOnboarding(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '1'
  } catch {
    return true
  }
}

export function markOnboardingDone(): void {
  try {
    localStorage.setItem(STORAGE_KEY, '1')
  } catch {
    /* ignore */
  }
}

export function resetOnboarding(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

interface OnboardingTourProps {
  open: boolean
  onClose: () => void
}

export function OnboardingTour({ open, onClose }: OnboardingTourProps) {
  const [step, setStep] = useState(0)
  if (!open) return null
  const current = STEPS[step]!

  return (
    <div className="tour-overlay" role="dialog" aria-modal="true">
      <div className="tour-card">
        <p className="metrics-sub">
          Step {step + 1} / {STEPS.length}
        </p>
        <h2>{current.title}</h2>
        <p>{current.body}</p>
        <div className="setup-actions">
          {step < STEPS.length - 1 ? (
            <button
              type="button"
              className="primary"
              onClick={() => setStep((s) => s + 1)}
            >
              Next
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              onClick={() => {
                markOnboardingDone()
                onClose()
              }}
            >
              Got it
            </button>
          )}
          <button
            type="button"
            className="ghost"
            onClick={() => {
              markOnboardingDone()
              onClose()
            }}
          >
            Skip
          </button>
        </div>
      </div>
    </div>
  )
}
