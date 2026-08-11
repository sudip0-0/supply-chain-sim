/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RoomPublicState } from '../net/protocol'
import { DEFAULT_FORM } from './scenario'
import { HostConsole } from './HostConsole'

function lobbyState(partial?: Partial<RoomPublicState>): RoomPublicState {
  return {
    code: 'ABCDEF',
    phase: 'lobby',
    hostId: 'host-1',
    config: {
      horizon: 10,
      orderLeadTime: 2,
      shippingLeadTime: 2,
      demandPattern: 'step',
      seed: 1,
      baseDemand: 4,
      demands: { 'retailer-1': Array.from({ length: 10 }, () => 4) },
    },
    humanRoles: ['retailer-1'],
    players: [
      {
        socketId: 'host-1',
        name: 'Ada',
        role: 'retailer-1',
        connected: true,
        submitted: false,
      },
    ],
    waitingOn: [],
    view: null,
    yourRole: 'retailer-1',
    timerDeadline: null,
    paused: false,
    historyVersion: 0,
    ...partial,
  }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('HostConsole config sync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('debounces room config updates and flushes the last change', () => {
    const onUpdateConfig = vi.fn()
    render(
      <HostConsole
        state={lobbyState()}
        isHost
        socketId="host-1"
        baseForm={DEFAULT_FORM}
        timerRemainingMs={null}
        onUpdateConfig={onUpdateConfig}
        onKick={() => undefined}
        onReassign={() => undefined}
        onForceAdvance={() => undefined}
        onSetTimer={() => undefined}
        onPause={() => undefined}
        onResume={() => undefined}
        onStart={() => undefined}
      />,
    )

    const horizon = screen.getByLabelText(/Rounds|Horizon|horizon/i)
    fireEvent.change(horizon, { target: { value: '12' } })
    fireEvent.change(horizon, { target: { value: '15' } })
    fireEvent.change(horizon, { target: { value: '20' } })

    expect(onUpdateConfig).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(399)
    })
    expect(onUpdateConfig).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onUpdateConfig).toHaveBeenCalledTimes(1)
    expect(onUpdateConfig.mock.calls[0]?.[0].horizon).toBe(20)
  })

  it('flushes pending config on blur', () => {
    const onUpdateConfig = vi.fn()
    render(
      <HostConsole
        state={lobbyState()}
        isHost
        socketId="host-1"
        baseForm={DEFAULT_FORM}
        timerRemainingMs={null}
        onUpdateConfig={onUpdateConfig}
        onKick={() => undefined}
        onReassign={() => undefined}
        onForceAdvance={() => undefined}
        onSetTimer={() => undefined}
        onPause={() => undefined}
        onResume={() => undefined}
        onStart={() => undefined}
      />,
    )

    const horizon = screen.getByLabelText(/Rounds|Horizon|horizon/i)
    fireEvent.change(horizon, { target: { value: '18' } })
    expect(onUpdateConfig).not.toHaveBeenCalled()

    const consoleEl = screen.getByTestId('host-console')
    fireEvent.blur(consoleEl)
    expect(onUpdateConfig).toHaveBeenCalledTimes(1)
    expect(onUpdateConfig.mock.calls[0]?.[0].horizon).toBe(18)
  })
})
