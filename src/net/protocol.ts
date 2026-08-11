import type { SimConfig, SimView, StageId } from '../engine'

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Bump on breaking protocol changes; older clients are rejected with a hint. */
export const PROTOCOL_VERSION = 1

export type RoomPhase = 'lobby' | 'playing' | 'finished'

export interface RoomPlayer {
  socketId: string
  name: string
  role: StageId | null
  connected: boolean
  submitted: boolean
}

export interface ChatMessage {
  id: string
  name: string
  role: StageId | null
  message: string
  system: boolean
  ts: number
}

export interface RoomPublicState {
  code: string
  phase: RoomPhase
  hostId: string
  config: Partial<SimConfig>
  humanRoles: StageId[]
  players: RoomPlayer[]
  waitingOn: StageId[]
  /**
   * Compact broadcast view (history stripped). Full history is delivered via
   * `week:advanced` / `room:history` and cached client-side per historyVersion.
   */
  view: SimView | null
  yourRole: StageId | null
  /** Epoch ms deadline for current turn; null when no timer. */
  timerDeadline: number | null
  paused: boolean
  /** Increments whenever the sim advances. Clients use it to cache history. */
  historyVersion: number
  error?: string
}

export type ClientToServerEvents = {
  'room:create': (payload: {
    name: string
    config: Partial<SimConfig>
    humanRoles: StageId[]
    protocolVersion?: number
  }) => void
  'room:join': (payload: {
    code: string
    name: string
    requestedRole?: StageId
  }) => void
  'room:claimRole': (payload: { role: StageId }) => void
  'room:start': () => void
  'room:updateConfig': (payload: { config: Partial<SimConfig> }) => void
  'room:kick': (payload: { socketId: string }) => void
  'room:reassign': (payload: { socketId: string; role: StageId | null }) => void
  'room:forceAdvance': () => void
  'room:setTimer': (payload: { seconds: number }) => void
  'room:pause': () => void
  'room:resume': () => void
  'order:submit': (payload: { order: number; expedite?: boolean }) => void
  /** Request full state incl. history after a version gap or on (re)join. */
  'room:getHistory': () => void
  'chat:send': (payload: { message: string }) => void
}

export type ServerToClientEvents = {
  'room:created': (payload: { code: string }) => void
  'room:state': (payload: RoomPublicState) => void
  'order:ack': (payload: { waitingOn: StageId[] }) => void
  'week:advanced': (payload: RoomPublicState) => void
  'room:timer': (payload: { deadline: number | null; remainingMs: number }) => void
  'room:error': (payload: { message: string }) => void
  'player:left': (payload: { name: string; role: StageId | null }) => void
  /** Full state (with history) in response to room:getHistory. */
  'room:history': (payload: RoomPublicState) => void
  /** Full chat log; sent on (re)join. */
  'chat:history': (payload: ChatMessage[]) => void
  /** One new chat message (player or system). */
  'chat:message': (payload: ChatMessage) => void
}

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}
