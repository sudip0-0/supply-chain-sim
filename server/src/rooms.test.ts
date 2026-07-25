import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetRoomsForTest,
  claimRole,
  createRoom,
  forceAdvance,
  joinRoom,
  kickPlayer,
  npcTakeover,
  startRoom,
  submitOrder,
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
})
