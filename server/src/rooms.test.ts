import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetRoomsForTest,
  claimRole,
  createRoom,
  forceAdvance,
  EMPTY_ROOM_TTL_MS,
  getRoom,
  joinRoom,
  kickPlayer,
  markDisconnected,
  MAX_CHAT_MESSAGES,
  MAX_ROOMS_PER_SOCKET,
  npcTakeover,
  pushChat,
  startRoom,
  submitOrder,
  sweepRooms,
  toPublicState,
  updateRoomConfig,
} from './rooms.ts'

afterEach(() => {
  __resetRoomsForTest()
})

describe('rooms', () => {
  it('creates and joins a room', () => {
    const room = createRoom('host1', 'Ada', { horizon: 10, seed: 1 }, [
      'retailer-1',
      'wholesaler',
    ])
    expect(room.code).toHaveLength(6)
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    expect(room.players.get('guest1')?.role).toBe('wholesaler')
  })

  it('advances week when all humans submit', () => {
    const room = createRoom('host1', 'Ada', { horizon: 5, seed: 2 }, [
      'retailer-1',
      'wholesaler',
    ])
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    startRoom(room, 'host1')
    expect(room.phase).toBe('playing')
    expect(room.sim?.week).toBe(0)

    const a = submitOrder(room, 'host1', 5, false)
    expect(a.advanced).toBe(false)
    const b = submitOrder(room, 'guest1', 6, false)
    expect(b.advanced).toBe(true)
    expect(room.sim?.week).toBe(1)
    expect(toPublicState(room, 'host1').view?.week).toBe(1)
  })

  it('npc takeover removes seat and can advance', () => {
    const room = createRoom('host1', 'Ada', { horizon: 5, seed: 3 }, [
      'retailer-1',
      'wholesaler',
    ])
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    startRoom(room, 'host1')
    submitOrder(room, 'host1', 4, false)
    const advanced = npcTakeover(room, 'wholesaler')
    expect(advanced).toBe(true)
    expect(room.humanRoles).toEqual(['retailer-1'])
    expect(room.sim?.week).toBe(1)
  })

  it('rejects config updates from non-host', () => {
    const room = createRoom('host1', 'Ada', { horizon: 10, seed: 1 }, [
      'retailer-1',
    ])
    joinRoom(room.code, 'guest1', 'Ben')
    expect(() =>
      updateRoomConfig(room, 'guest1', { horizon: 20 }),
    ).toThrow(/host/i)
  })

  it('regenerates demands when horizon changes', () => {
    const room = createRoom(
      'host1',
      'Ada',
      { horizon: 10, seed: 1, baseDemand: 4, demandNoise: 0 },
      ['retailer-1'],
    )
    updateRoomConfig(room, 'host1', { horizon: 25 })
    const series = room.config.demands?.['retailer-1']
    expect(series).toHaveLength(25)
  })

  it('force advance fills missing seats with auto orders', () => {
    const room = createRoom('host1', 'Ada', { horizon: 5, seed: 4 }, [
      'retailer-1',
      'wholesaler',
    ])
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    startRoom(room, 'host1')
    submitOrder(room, 'host1', 5, false)
    expect(room.sim?.week).toBe(0)
    const advanced = forceAdvance(room, 'host1')
    expect(advanced).toBe(true)
    expect(room.sim?.week).toBe(1)
  })

  it('kick mid-game converts seat to NPC', () => {
    const room = createRoom('host1', 'Ada', { horizon: 5, seed: 5 }, [
      'retailer-1',
      'wholesaler',
    ])
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    startRoom(room, 'host1')
    submitOrder(room, 'host1', 4, false)
    kickPlayer(room, 'host1', 'guest1')
    expect(room.players.has('guest1')).toBe(false)
    expect(room.humanRoles).toEqual(['retailer-1'])
    expect(room.sim?.week).toBe(1)
  })

  it('timer expiry auto-submits via forceAdvance', () => {
    vi.useFakeTimers()
    const room = createRoom(
      'host1',
      'Ada',
      { horizon: 5, seed: 6, turnTimerSeconds: 1 },
      ['retailer-1', 'wholesaler'],
    )
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    startRoom(room, 'host1')
    expect(room.timerDeadline).not.toBeNull()
    vi.advanceTimersByTime(1100)
    expect(room.sim?.week).toBe(1)
    vi.useRealTimers()
  })

  it('materializes demands on create and exposes them after start/finish', () => {
    const room = createRoom(
      'host1',
      'Ada',
      { horizon: 8, seed: 42, baseDemand: 4, demandNoise: 0 },
      ['retailer-1'],
    )
    const lobbySeries = room.config.demands?.['retailer-1']
    expect(lobbySeries).toHaveLength(8)
    expect(toPublicState(room, 'host1').config.demands?.['retailer-1']).toEqual(
      lobbySeries,
    )

    startRoom(room, 'host1')
    const playing = toPublicState(room, 'host1')
    expect(playing.config.demands?.['retailer-1']).toHaveLength(8)
    expect(playing.config.demands).toEqual(room.sim?.config.demands)

    // Finish the short game
    for (let w = 0; w < 8; w++) {
      submitOrder(room, 'host1', 4, false)
    }
    expect(room.phase).toBe('finished')
    const finished = toPublicState(room, 'host1')
    expect(finished.config.demands).toEqual(room.sim?.config.demands)
    expect(finished.config.demands?.['retailer-1']).toHaveLength(8)
  })

  it('compact state strips history; full state includes it', () => {
    const room = createRoom(
      'host1',
      'Ada',
      { horizon: 5, seed: 2, baseDemand: 4, demandNoise: 0 },
      ['retailer-1'],
    )
    startRoom(room, 'host1')
    for (let w = 0; w < 3; w++) submitOrder(room, 'host1', 4, false)
    expect(room.sim?.week).toBe(3)

    const compact = toPublicState(room, 'host1', false)
    expect(compact.view?.history).toEqual([])
    expect(compact.historyVersion).toBe(3)

    const full = toPublicState(room, 'host1', true)
    expect(full.view?.history.length).toBe(3)
    expect(full.historyVersion).toBe(3)
  })

  it('increments historyVersion on every advance', () => {
    const room = createRoom(
      'host1',
      'Ada',
      { horizon: 5, seed: 3, baseDemand: 4, demandNoise: 0 },
      ['retailer-1', 'wholesaler'],
    )
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    startRoom(room, 'host1')
    expect(room.historyVersion).toBe(0)
    submitOrder(room, 'host1', 4, false)
    expect(room.historyVersion).toBe(0)
    submitOrder(room, 'guest1', 4, false)
    expect(room.historyVersion).toBe(1)
    expect(toPublicState(room, 'host1').historyVersion).toBe(1)
  })

  it('caps rooms per socket', () => {
    for (let i = 0; i < MAX_ROOMS_PER_SOCKET; i++) {
      createRoom('spammer', `Host ${i}`, { horizon: 5, seed: i }, [
        'retailer-1',
      ])
    }
    expect(() =>
      createRoom('spammer', 'Too many', { horizon: 5, seed: 1 }, [
        'retailer-1',
      ]),
    ).toThrow(/Too many rooms/i)
  })

  it('sweeps rooms empty past TTL and keeps recent ones', () => {
    const stale = createRoom('host1', 'Ada', { horizon: 5, seed: 1 }, [
      'retailer-1',
    ])
    const fresh = createRoom('host2', 'Bob', { horizon: 5, seed: 2 }, [
      'retailer-1',
    ])
    const now = Date.now()
    // Generous margins: markDisconnected stamps emptySince a few ms after `now`.
    const afterTtl = now + EMPTY_ROOM_TTL_MS + 60_000

    // Not empty yet: nothing swept.
    expect(sweepRooms(afterTtl)).toBe(0)

    // Both fully disconnected.
    markDisconnected('host1')
    markDisconnected('host2')
    expect(sweepRooms(now + 1_000)).toBe(0)

    expect(sweepRooms(afterTtl)).toBe(2)
    expect(getRoom(stale.code)).toBeUndefined()
    expect(getRoom(fresh.code)).toBeUndefined()
  })

  it('keeps rooms while any player is connected, sweeps when all leave', () => {
    const room = createRoom('host1', 'Ada', { horizon: 5, seed: 1 }, [
      'retailer-1',
      'wholesaler',
    ])
    joinRoom(room.code, 'guest1', 'Ben')
    claimRole(room, 'guest1', 'wholesaler')
    const now = Date.now()
    const afterTtl = now + EMPTY_ROOM_TTL_MS + 60_000

    markDisconnected('guest1')
    expect(sweepRooms(afterTtl)).toBe(0)
    expect(getRoom(room.code)).toBeDefined()

    // All disconnected -> eligible; reconnect revives it.
    markDisconnected('host1')
    expect(sweepRooms(afterTtl)).toBe(1)
    expect(getRoom(room.code)).toBeUndefined()
  })

  it('allows mid-game spectator joins without a role', () => {
    const room = createRoom(
      'host1',
      'Ada',
      { horizon: 5, seed: 2, baseDemand: 4, demandNoise: 0 },
      ['retailer-1'],
    )
    startRoom(room, 'host1')
    expect(room.phase).toBe('playing')

    const spectator = joinRoom(room.code, 'guest1', 'Teacher')
    expect(spectator.players.get('guest1')?.role).toBeNull()
    expect(toPublicState(room, 'guest1').yourRole).toBeNull()
    // Spectators cannot claim roles mid-game.
    expect(() => claimRole(room, 'guest1', 'retailer-1')).toThrow(
      /Cannot claim role now/,
    )
    // Requesting a role mid-game is rejected.
    expect(() =>
      joinRoom(room.code, 'guest2', 'Late', 'retailer-1'),
    ).toThrow(/already started/i)
  })

  it('join is idempotent for the same socket', () => {
    const room = createRoom('host1', 'Ada', { horizon: 5, seed: 1 }, [
      'retailer-1',
    ])
    joinRoom(room.code, 'host1', 'Ada')
    expect(room.players.size).toBe(1)
    expect(room.players.get('host1')?.role).toBe('retailer-1')
  })

  it('caps the chat log and tags system messages', () => {
    const room = createRoom('host1', 'Ada', { horizon: 5, seed: 1 }, [
      'retailer-1',
    ])
    for (let i = 0; i < MAX_CHAT_MESSAGES + 20; i++) {
      pushChat(room, 'Ada', 'retailer-1', `msg ${i}`)
    }
    expect(room.chat).toHaveLength(MAX_CHAT_MESSAGES)
    expect(room.chat[0]?.message).toBe('msg 20')
    const system = pushChat(room, 'System', null, 'run over', true)
    expect(system.system).toBe(true)
    expect(system.name).toBe('System')
  })
})
