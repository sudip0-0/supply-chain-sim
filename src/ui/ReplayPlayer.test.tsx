/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createSim, runToEnd, type SimConfig } from '../engine'
import { ReplayPlayer } from './ReplayPlayer'

afterEach(cleanup)

function finishedRun(): { config: SimConfig; history: ReturnType<typeof runToEnd>['history'] } {
  let sim = createSim({
    horizon: 6,
    baseDemand: 4,
    steppedDemand: 8,
    stepWeek: 3,
    demandNoise: 0,
    seed: 11,
    playerRole: 'retailer-1',
  })
  sim = runToEnd(sim, 4)
  return { config: sim.config, history: sim.history }
}

describe('ReplayPlayer', () => {
  it('renders controls and the first week', () => {
    const { config, history } = finishedRun()
    render(<ReplayPlayer config={config} history={history} />)

    expect(screen.getByTestId('replay-player')).toBeTruthy()
    expect(screen.getByTestId('replay-play')).toBeTruthy()
    expect(screen.getByLabelText('Replay week')).toBeTruthy()
    expect(screen.getByText(/Week 1 \/ 6/)).toBeTruthy()
    // Flow diagram renders stages.
    expect(screen.getByLabelText('Supply chain flow')).toBeTruthy()
  })

  it('handles empty history gracefully', () => {
    const { config } = finishedRun()
    render(<ReplayPlayer config={config} history={[]} />)
    expect(screen.getByText(/No history to replay/)).toBeTruthy()
  })
})
