/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnlinePanel } from './OnlineLobby'
import { DEFAULT_FORM } from './scenario'

const createRoom = vi.fn()
const joinRoom = vi.fn()
const claimRole = vi.fn()
const startGame = vi.fn()
const submitOrder = vi.fn()
const leave = vi.fn()

vi.mock('../net/socket', () => ({
  getSocket: () => ({ id: 'sock-test' }),
  connectSocket: () => ({ id: 'sock-test' }),
  disconnectSocket: () => undefined,
}))

vi.mock('../net/useRoom', () => ({
  useRoom: () => ({
    state: null,
    error: null,
    connected: true,
    code: null,
    timerRemainingMs: null,
    createRoom,
    joinRoom,
    claimRole,
    startGame,
    updateConfig: vi.fn(),
    kick: vi.fn(),
    reassign: vi.fn(),
    forceAdvance: vi.fn(),
    setTimer: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    submitOrder,
    leave,
  }),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('OnlinePanel', () => {
  it('creates and joins via mocked socket hooks', () => {
    render(
      <OnlinePanel
        form={DEFAULT_FORM}
        getScenario={() =>
          ({
            ...DEFAULT_FORM,
            humanRoles: ['retailer-1', 'wholesaler'],
            playerRole: null,
          }) as never
        }
        onBack={() => undefined}
      />,
    )

    expect(screen.getByText('Connected')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Create room' }))
    expect(createRoom).toHaveBeenCalled()

    const codeInput = screen.getByRole('textbox', { name: /Room code/i })
    fireEvent.change(codeInput, { target: { value: 'ABC123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join room' }))
    expect(joinRoom).toHaveBeenCalledWith('ABC123', 'Player')
  })
})
