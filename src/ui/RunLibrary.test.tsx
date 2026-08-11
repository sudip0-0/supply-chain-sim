/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearRuns, saveRun } from '../persistence'
import { RunLibrary, SaveExportBar } from './RunLibrary'

afterEach(() => {
  cleanup()
  clearRuns()
})

beforeEach(() => {
  clearRuns()
  localStorage.clear()
})

describe('RunLibrary', () => {
  it('renders empty state', () => {
    render(<RunLibrary onOpen={() => undefined} onCompare={() => undefined} />)
    expect(screen.getByText(/No saved runs yet/i)).toBeTruthy()
  })

  it('lists a saved run', () => {
    saveRun({
      label: 'Solo demo',
      kind: 'play',
      config: { horizon: 10 } as never,
      history: [],
      metrics: { totalCost: 42 } as never,
    })
    render(<RunLibrary onOpen={() => undefined} onCompare={() => undefined} />)
    expect(screen.getByText('Solo demo')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open' })).toBeTruthy()
  })
})

describe('SaveExportBar', () => {
  it('disables save when canSave is false', () => {
    render(
      <SaveExportBar
        canSave={false}
        onSave={() => undefined}
        onExportCsv={() => undefined}
        onExportJson={() => undefined}
      />,
    )
    expect(
      (screen.getByRole('button', { name: 'Save run' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
  })
})
