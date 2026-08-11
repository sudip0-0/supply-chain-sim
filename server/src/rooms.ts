import {
  activeStages,
  computeAutoOrder,
  createRetailerDemands,
  createSim,
  demandFieldsChanged,
  getView,
  step,
  sumDemandAtWeek,
  type SimConfig,
  type SimState,
  type SimView,
  type StageId,
} from '../../src/engine/index.ts'
import {
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  type ChatMessage,
  type RoomPhase,
  type RoomPlayer,
  type RoomPublicState,
} from '../../src/net/protocol.ts'

interface PendingOrder {
  order: number
  expedite: boolean
}

export interface Room {
  code: string
  hostId: string
  phase: RoomPhase
  config: Partial<SimConfig>
  humanRoles: StageId[]
  players: Map<string, RoomPlayer>
  sim: SimState | null
  pending: Map<StageId, PendingOrder>
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>
  /** Epoch ms when current turn expires; null = no timer. */
  timerDeadline: number | null
  turnTimerSeconds: number
  paused: boolean
  /** Remaining ms when paused. */
  pauseRemainingMs: number | null
  timerHandle: ReturnType<typeof setTimeout> | null
  /** Epoch ms when the room became fully disconnected; null while active. */
  emptySince: number | null
  /** Increments each time the sim advances; lets clients cache history. */
  historyVersion: number
  /** Rolling in-room chat log (capped). */
  chat: ChatMessage[]
  /** Set once when the finished state has been announced in chat. */
  finishAnnounced: boolean
}

/** Rooms with no connected players are swept after this long. */
export const EMPTY_ROOM_TTL_MS = 10 * 60_000
/** Upper bound on rooms created by one socket (anti-spam). */
export const MAX_ROOMS_PER_SOCKET = 5
/** Chat log is capped to this many messages. */
export const MAX_CHAT_MESSAGES = 100

const rooms = new Map<string, Room>()
const socketToRoom = new Map<string, string>()

/** Optional hook so the socket layer can broadcast on timer expiry. */
let onTimerExpired: ((room: Room) => void) | null = null

export function setTimerExpiredHandler(handler: ((room: Room) => void) | null): void {
  onTimerExpired = handler
}

export function generateRoomCode(): string {
  let code = ''
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]!
  }
  return code
}

export function getRoom(code: string): Room | undefined {
  return rooms.get(normalizeRoomCode(code))
}

export function findRoomBySocket(socketId: string): Room | undefined {
  const code = socketToRoom.get(socketId)
  return code ? rooms.get(code) : undefined
}

function roomsForSocket(socketId: string): number {
  let count = 0
  for (const room of rooms.values()) {
    if (room.players.has(socketId)) count += 1
  }
  return count
}

function refreshEmptySince(room: Room): void {
  const anyConnected = [...room.players.values()].some((p) => p.connected)
  room.emptySince = anyConnected ? null : Date.now()
}

function disposeRoom(room: Room): void {
  clearTurnTimer(room)
  for (const t of room.disconnectTimers.values()) clearTimeout(t)
  room.disconnectTimers.clear()
  for (const socketId of room.players.keys()) {
    socketToRoom.delete(socketId)
  }
  rooms.delete(room.code)
}

/**
 * Delete rooms whose players have all been disconnected for > EMPTY_ROOM_TTL_MS.
 * Returns the number of rooms removed. Call from a periodic timer.
 */
export function sweepRooms(now = Date.now()): number {
  let removed = 0
  for (const room of [...rooms.values()]) {
    if (room.emptySince != null && now - room.emptySince > EMPTY_ROOM_TTL_MS) {
      disposeRoom(room)
      removed += 1
    }
  }
  return removed
}

function assertHost(room: Room, requesterId: string): void {
  if (room.hostId !== requesterId) throw new Error('Only host can do that')
}

function clearTurnTimer(room: Room): void {
  if (room.timerHandle) {
    clearTimeout(room.timerHandle)
    room.timerHandle = null
  }
}

function armTurnTimer(room: Room): void {
  clearTurnTimer(room)
  if (room.phase !== 'playing' || room.paused) return
  const seconds = room.turnTimerSeconds
  if (seconds <= 0) {
    room.timerDeadline = null
    return
  }
  room.timerDeadline = Date.now() + seconds * 1000
  room.timerHandle = setTimeout(() => {
    room.timerHandle = null
    if (room.phase !== 'playing' || room.paused) return
    forceAdvance(room, room.hostId, true)
    onTimerExpired?.(room)
  }, seconds * 1000)
}

function ensureDemands(config: Partial<SimConfig>): Partial<SimConfig> {
  const horizon = config.horizon ?? 35
  const series = Object.values(config.demands ?? {})[0]
  if (series && series.length >= horizon) return config
  return { ...config, demands: regenerateDemands(config) }
}

export function createRoom(
  hostSocketId: string,
  name: string,
  config: Partial<SimConfig>,
  humanRoles: StageId[],
): Room {
  if (roomsForSocket(hostSocketId) >= MAX_ROOMS_PER_SOCKET) {
    throw new Error(`Too many rooms from one client (max ${MAX_ROOMS_PER_SOCKET})`)
  }
  let code = generateRoomCode()
  while (rooms.has(code)) code = generateRoomCode()

  const roles = humanRoles.length > 0 ? humanRoles : (['retailer-1'] as StageId[])
  const resolved = ensureDemands(config)

  const room: Room = {
    code,
    hostId: hostSocketId,
    phase: 'lobby',
    config: resolved,
    humanRoles: [...roles],
    players: new Map(),
    sim: null,
    pending: new Map(),
    disconnectTimers: new Map(),
    timerDeadline: null,
    turnTimerSeconds: resolved.turnTimerSeconds ?? 0,
    paused: false,
    pauseRemainingMs: null,
    timerHandle: null,
    emptySince: null,
    historyVersion: 0,
    chat: [],
    finishAnnounced: false,
  }

  room.players.set(hostSocketId, {
    socketId: hostSocketId,
    name: name.trim() || 'Host',
    role: roles[0] ?? null,
    connected: true,
    submitted: false,
  })
  rooms.set(code, room)
  socketToRoom.set(hostSocketId, code)
  refreshEmptySince(room)
  return room
}

/** Append a message to the room chat log (capped), returning it. */
export function pushChat(
  room: Room,
  name: string,
  role: StageId | null,
  message: string,
  system = false,
): ChatMessage {
  const msg: ChatMessage = {
    id: `${room.historyVersion}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: system ? 'System' : name.trim() || 'Player',
    role,
    message,
    system,
    ts: Date.now(),
  }
  room.chat.push(msg)
  if (room.chat.length > MAX_CHAT_MESSAGES) {
    room.chat = room.chat.slice(-MAX_CHAT_MESSAGES)
  }
  return msg
}

export function joinRoom(
  code: string,
  socketId: string,
  name: string,
  requestedRole?: StageId,
): Room {
  const room = getRoom(code)
  if (!room) throw new Error('Room not found')

  // Idempotent join: this socket is already a member (e.g. StrictMode double
  // effect or an auto-rejoin while still connected).
  if (room.players.has(socketId)) {
    refreshEmptySince(room)
    return room
  }

  const reconnect = [...room.players.values()].find(
    (p) => p.name === name.trim() && !p.connected,
  )
  if (reconnect) {
    room.players.delete(reconnect.socketId)
    socketToRoom.delete(reconnect.socketId)
    reconnect.socketId = socketId
    reconnect.connected = true
    room.players.set(socketId, reconnect)
    socketToRoom.set(socketId, room.code)
    if (reconnect.role) {
      const timer = room.disconnectTimers.get(reconnect.role)
      if (timer) {
        clearTimeout(timer)
        room.disconnectTimers.delete(reconnect.role)
      }
    }
    refreshEmptySince(room)
    return room
  }

  if (room.phase !== 'lobby') {
    // Mid-game joins are allowed as spectators (no role).
    if (requestedRole) {
      throw new Error('Game already started')
    }
    room.players.set(socketId, {
      socketId,
      name: name.trim() || 'Spectator',
      role: null,
      connected: true,
      submitted: false,
    })
    socketToRoom.set(socketId, room.code)
    refreshEmptySince(room)
    return room
  }

  const taken = new Set(
    [...room.players.values()].map((p) => p.role).filter(Boolean),
  )
  let role: StageId | null = null
  if (
    requestedRole &&
    room.humanRoles.includes(requestedRole) &&
    !taken.has(requestedRole)
  ) {
    role = requestedRole
  }

  room.players.set(socketId, {
    socketId,
    name: name.trim() || 'Player',
    role,
    connected: true,
    submitted: false,
  })
  socketToRoom.set(socketId, room.code)
  refreshEmptySince(room)
  return room
}

export function claimRole(room: Room, socketId: string, role: StageId): void {
  if (room.phase !== 'lobby') throw new Error('Cannot claim role now')
  if (!room.humanRoles.includes(role)) throw new Error('Role not open')
  const taken = [...room.players.values()].some(
    (p) => p.role === role && p.socketId !== socketId,
  )
  if (taken) throw new Error('Role already taken')
  const player = room.players.get(socketId)
  if (!player) throw new Error('Not in room')
  player.role = role
}

function syncSimHumans(room: Room): void {
  if (!room.sim) return
  room.sim = {
    ...room.sim,
    config: {
      ...room.sim.config,
      humanRoles: [...room.humanRoles],
    },
  }
}

function regenerateDemands(config: Partial<SimConfig>): Record<string, number[]> {
  const horizon = config.horizon ?? 35
  const retailerCount = config.retailerCount ?? 1
  return createRetailerDemands({
    retailerCount,
    horizon,
    baseDemand: config.baseDemand ?? 4,
    steppedDemand: config.steppedDemand ?? 8,
    stepWeek: config.stepWeek ?? 5,
    demandNoise: config.demandNoise ?? 0,
    demandRho: config.demandRho ?? 0,
    seed: config.seed ?? 42,
    demandPattern: config.demandPattern ?? 'step',
    spikeWeek: config.spikeWeek,
    spikeAmplitude: config.spikeAmplitude,
    seasonalPeriod: config.seasonalPeriod,
    seasonalAmplitude: config.seasonalAmplitude,
    // Only keep explicit custom demands when pattern is custom
    demands:
      config.demandPattern === 'custom' && config.demands
        ? config.demands
        : undefined,
  })
}

export function updateRoomConfig(
  room: Room,
  requesterId: string,
  patch: Partial<SimConfig>,
): void {
  assertHost(room, requesterId)
  if (room.phase !== 'lobby') throw new Error('Can only edit settings in lobby')

  const prev = room.config
  const next = { ...prev, ...patch }
  if (demandFieldsChanged(prev, patch)) {
    // Avoid using stale demands length when horizon grows
    const { demands: _drop, ...withoutDemands } = next
    void _drop
    next.demands =
      patch.demands ??
      regenerateDemands({ ...withoutDemands, demands: undefined })
  }
  room.config = next
  if (typeof patch.turnTimerSeconds === 'number') {
    room.turnTimerSeconds = Math.max(0, patch.turnTimerSeconds)
  }
  if (patch.humanRoles) {
    room.humanRoles = [...patch.humanRoles]
  }
}

export function kickPlayer(
  room: Room,
  requesterId: string,
  targetSocketId: string,
): void {
  assertHost(room, requesterId)
  if (targetSocketId === room.hostId) throw new Error('Cannot kick the host')
  const player = room.players.get(targetSocketId)
  if (!player) throw new Error('Player not found')
  if (player.role && room.phase === 'playing') {
    npcTakeover(room, player.role)
  } else if (player.role) {
    room.humanRoles = room.humanRoles.filter((r) => r !== player.role)
  }
  room.players.delete(targetSocketId)
  socketToRoom.delete(targetSocketId)
}

export function reassignPlayer(
  room: Room,
  requesterId: string,
  targetSocketId: string,
  role: StageId | null,
): void {
  assertHost(room, requesterId)
  if (room.phase !== 'lobby') throw new Error('Can only reassign in lobby')
  const player = room.players.get(targetSocketId)
  if (!player) throw new Error('Player not found')
  if (role != null) {
    if (!room.humanRoles.includes(role)) throw new Error('Role not open')
    const taken = [...room.players.values()].some(
      (p) => p.role === role && p.socketId !== targetSocketId,
    )
    if (taken) throw new Error('Role already taken')
  }
  player.role = role
}

function fillMissingWithAuto(room: Room): void {
  if (!room.sim) return
  const totalLead =
    room.sim.config.orderLeadTime + room.sim.config.shippingLeadTime
  // Information sharing: upstream NPC seats order from actual customer demand.
  const sharedDemand =
    room.sim.config.visibility !== 'local'
      ? sumDemandAtWeek(room.sim.config.demands, room.sim.week)
      : null
  for (const role of room.humanRoles) {
    if (room.pending.has(role)) continue
    const stage = room.sim.stages[role]
    if (!stage) continue
    const isRetailer = role.startsWith('retailer-')
    const order = computeAutoOrder(
      stage,
      room.sim.config.policies[role] ?? 'baseStock',
      totalLead,
      room.sim.config.safetyBuffer,
      room.sim.config.maWindow,
      room.sim.config.smoothingAlpha,
      room.sim.config.batchSize,
      sharedDemand != null && !isRetailer ? sharedDemand : undefined,
    )
    room.pending.set(role, { order, expedite: false })
    for (const p of room.players.values()) {
      if (p.role === role) p.submitted = true
    }
  }
}

/**
 * Host advances the week, filling absent seats via computeAutoOrder.
 * When `fromTimer` is true, host-id check is skipped (internal timer).
 */
export function forceAdvance(
  room: Room,
  requesterId: string,
  fromTimer = false,
): boolean {
  if (!fromTimer) assertHost(room, requesterId)
  if (room.phase !== 'playing' || !room.sim) {
    throw new Error('Game not in progress')
  }
  if (room.paused && !fromTimer) throw new Error('Game is paused')
  fillMissingWithAuto(room)
  const advanced = advanceIfReady(room)
  if (advanced && room.phase === 'playing') {
    armTurnTimer(room)
  } else {
    clearTurnTimer(room)
    room.timerDeadline = null
  }
  return advanced
}

export function setRoomTimer(
  room: Room,
  requesterId: string,
  seconds: number,
): void {
  assertHost(room, requesterId)
  room.turnTimerSeconds = Math.max(0, Math.floor(seconds))
  room.config = { ...room.config, turnTimerSeconds: room.turnTimerSeconds }
  if (room.phase === 'playing' && !room.paused) {
    armTurnTimer(room)
  }
}

export function pauseRoom(room: Room, requesterId: string): void {
  assertHost(room, requesterId)
  if (room.phase !== 'playing') throw new Error('Not playing')
  if (room.paused) return
  room.paused = true
  if (room.timerDeadline != null) {
    room.pauseRemainingMs = Math.max(0, room.timerDeadline - Date.now())
  }
  clearTurnTimer(room)
  room.timerDeadline = null
}

export function resumeRoom(room: Room, requesterId: string): void {
  assertHost(room, requesterId)
  if (room.phase !== 'playing') throw new Error('Not playing')
  if (!room.paused) return
  room.paused = false
  if (room.pauseRemainingMs != null && room.turnTimerSeconds > 0) {
    clearTurnTimer(room)
    room.timerDeadline = Date.now() + room.pauseRemainingMs
    const remaining = room.pauseRemainingMs
    room.pauseRemainingMs = null
    room.timerHandle = setTimeout(() => {
      room.timerHandle = null
      if (room.phase !== 'playing' || room.paused) return
      forceAdvance(room, room.hostId, true)
      onTimerExpired?.(room)
    }, remaining)
  } else {
    armTurnTimer(room)
  }
}

export function startRoom(room: Room, requesterId: string): void {
  assertHost(room, requesterId)
  if (room.phase !== 'lobby') throw new Error('Already started')

  const claimed = new Set(
    [...room.players.values()]
      .map((p) => p.role)
      .filter(Boolean) as StageId[],
  )
  room.humanRoles = room.humanRoles.filter((r) => claimed.has(r))
  if (room.humanRoles.length === 0) {
    throw new Error('Need at least one claimed human role')
  }

  const playerNames: Record<string, string> = {}
  for (const p of room.players.values()) {
    if (p.role) playerNames[p.role] = p.name
  }

  room.config = ensureDemands(room.config)

  room.sim = createSim({
    ...room.config,
    humanRoles: room.humanRoles,
    playerNames,
    playerRole: null,
    teachingMode: room.config.teachingMode ?? false,
  })
  // Broadcast the realized sim.config (incl. demands) for debrief/benchmark.
  room.config = room.sim.config
  room.phase = 'playing'
  room.pending.clear()
  room.paused = false
  for (const p of room.players.values()) p.submitted = false
  armTurnTimer(room)
}

function advanceIfReady(room: Room): boolean {
  if (!room.sim || room.phase !== 'playing') return false
  if (room.humanRoles.length === 0) {
    syncSimHumans(room)
    room.sim = step(room.sim, {})
    room.pending.clear()
    room.historyVersion += 1
    if (room.sim.done) {
      room.phase = 'finished'
      clearTurnTimer(room)
      room.timerDeadline = null
    }
    return true
  }
  if (!room.humanRoles.every((r) => room.pending.has(r))) return false

  const orders: Record<string, number> = {}
  const expediteMap: Record<string, boolean> = {}
  for (const role of room.humanRoles) {
    const pending = room.pending.get(role)!
    orders[role] = pending.order
    expediteMap[role] = pending.expedite
  }

  syncSimHumans(room)
  room.sim = step(room.sim, { orders, expedite: expediteMap })
  room.pending.clear()
  for (const p of room.players.values()) p.submitted = false
  room.historyVersion += 1
  if (room.sim.done) {
    room.phase = 'finished'
    clearTurnTimer(room)
    room.timerDeadline = null
  } else {
    armTurnTimer(room)
  }
  return true
}

export function submitOrder(
  room: Room,
  socketId: string,
  order: number,
  expedite = false,
): { advanced: boolean; waitingOn: StageId[] } {
  if (room.phase !== 'playing' || !room.sim) {
    throw new Error('Game not in progress')
  }
  if (room.paused) throw new Error('Game is paused')
  const player = room.players.get(socketId)
  if (!player?.role) throw new Error('No role assigned')
  if (!room.humanRoles.includes(player.role)) {
    throw new Error('Not a human role')
  }
  if (room.pending.has(player.role)) {
    throw new Error('Order already submitted')
  }
  if (!Number.isFinite(order) || order < 0) {
    throw new Error('Invalid order')
  }

  room.pending.set(player.role, {
    order: Math.round(order),
    expedite: Boolean(expedite),
  })
  player.submitted = true

  const waitingOn = room.humanRoles.filter((r) => !room.pending.has(r))
  if (waitingOn.length > 0) {
    return { advanced: false, waitingOn }
  }

  return { advanced: advanceIfReady(room), waitingOn: [] }
}

/** Convert a disconnected seat to NPC for remaining weeks; auto-advance if others already submitted. */
export function npcTakeover(room: Room, role: StageId): boolean {
  room.humanRoles = room.humanRoles.filter((r) => r !== role)
  room.pending.delete(role)
  for (const p of room.players.values()) {
    if (p.role === role) {
      p.role = null
      p.connected = false
    }
  }
  syncSimHumans(room)
  return advanceIfReady(room)
}

export function markDisconnected(socketId: string): {
  room: Room
  player: RoomPlayer
} | null {
  const room = findRoomBySocket(socketId)
  if (!room) return null
  const player = room.players.get(socketId)
  if (!player) return null
  player.connected = false
  refreshEmptySince(room)
  return { room, player }
}

export function toPublicState(
  room: Room,
  forSocketId: string,
  includeHistory = false,
): RoomPublicState {
  const you = room.players.get(forSocketId)
  const waitingOn =
    room.phase === 'playing'
      ? room.humanRoles.filter((r) => !room.pending.has(r))
      : []

  let view: SimView | null = null
  if (room.sim) {
    view = getView(room.sim)
    if (!includeHistory) {
      // Compact broadcast: strip history; delivered separately on version change.
      view = { ...view, history: [] }
    }
  }

  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    config: room.sim ? room.sim.config : room.config,
    humanRoles: room.humanRoles,
    players: [...room.players.values()],
    waitingOn,
    view,
    yourRole: you?.role ?? null,
    timerDeadline: room.timerDeadline,
    paused: room.paused,
    historyVersion: room.historyVersion,
  }
}

export function defaultHumanRoles(retailerCount = 1): StageId[] {
  return activeStages(retailerCount)
}

export function __resetRoomsForTest(): void {
  for (const room of rooms.values()) {
    clearTurnTimer(room)
    for (const t of room.disconnectTimers.values()) clearTimeout(t)
  }
  rooms.clear()
  socketToRoom.clear()
}
