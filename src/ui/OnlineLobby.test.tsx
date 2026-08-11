/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnlinePanel } from './OnlineLobby'
import { DEFAULT_FORM } from './scenario'
import type { ChatMessage, RoomPublicState } from '../net/protocol'

const createRoom = vi.fn()
const joinRoom = vi.fn()
const claimRole = vi.fn()
const startGame = vi.fn()
const submitOrder = vi.fn()
const sendChat = vi.fn()
const leave = vi.fn()

let mockState: RoomPublicState | null = null
let mockChat: ChatMessage[] = []

vi.mock('../net/socket', () => ({
  getSocket: () => ({ id: 'sock-test' }),
  connectSocket: () => ({ id: 'sock-test' }),
  disconnectSocket: () => undefined,
}))

vi.mock('../net/useRoom', () => ({
  useRoom: () => ({
    state: mockState,
    error: null,
    connected: true,
    code: mockState?.code ?? null,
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
    sendChat,
    chat: mockChat,
    leave,
  }),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  mockState = null
  mockChat = []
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

  it('renders chat and sends messages', () => {
    mockChat = [
      {
        id: '1',
        name: 'Ada',
        role: 'retailer-1',
        message: 'order 6 please',
        system: false,
        ts: 1,
      },
      {
        id: '2',
        name: 'System',
        role: null,
        message: 'Game started',
        system: true,
        ts: 2,
      },
    ]
    mockState = {
      code: 'ABCDEF',
      phase: 'lobby',
      hostId: 'host-1',
      config: { horizon: 10, seed: 1 },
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
    }
    render(
      <OnlinePanel
        form={DEFAULT_FORM}
        getScenario={() => ({ ...DEFAULT_FORM }) as never}
        onBack={() => undefined}
      />,
    )

    expect(screen.getByText(/order 6 please/)).toBeTruthy()
    expect(screen.getByText(/Game started/)).toBeTruthy()

    const input = screen.getByLabelText('Chat message')
    fireEvent.change(input, { target: { value: '  thanks!  ' } })
    fireEvent.submit(input.closest('form')!)
    expect(sendChat).toHaveBeenCalledWith('thanks!')
  })
})
