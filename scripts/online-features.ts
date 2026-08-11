/**
 * Ad-hoc verification of Sprint 3: chat, spectator join, reconnect rejoin.
 * Run with the real server on :3001 (npm run dev:server).
 */
import { io as ioc } from 'socket.io-client'
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../src/net/protocol.ts'

const BASE = process.env.E2E_BASE ?? 'http://localhost:3001'

function client(): ReturnType<typeof ioc<ServerToClientEvents, ClientToServerEvents>> {
  const s = ioc<ServerToClientEvents, ClientToServerEvents>(BASE, {
    path: '/socket.io',
    transports: ['websocket'],
    forceNew: true,
  })
  return s
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitFor<T>(fn: () => T | null, ms = 5000): Promise<T> {
  const start = Date.now()
  while (Date.now() - start < ms) {
    const v = fn()
    if (v) return v
    await sleep(50)
  }
  throw new Error('timeout')
}

const host = client()
const guest = client()
const chatReceived: string[] = []
let hostState: any = null
let guestState: any = null
let spectatorState: any = null

host.on('room:state', (s) => { hostState = s })
host.on('chat:message', (m) => chatReceived.push(`${m.system ? 'SYS' : m.name}: ${m.message}`))
guest.on('room:state', (s) => { guestState = s })
guest.on('chat:history', (m) => chatReceived.push(...m.map((x) => `HIST ${x.name}: ${x.message}`)))
guest.on('chat:message', (m) => chatReceived.push(`${m.system ? 'SYS' : m.name}: ${m.message}`))

async function main() {
  await Promise.all([
    new Promise((r) => host.on('connect', r)),
    new Promise((r) => guest.on('connect', r)),
  ])

  // Host creates a room.
  host.emit('room:create', {
    name: 'Host',
    config: { horizon: 6, seed: 1, baseDemand: 4, demandNoise: 0, humanRoles: ['retailer-1', 'wholesaler'] },
    humanRoles: ['retailer-1', 'wholesaler'],
  })
  const code = await waitFor(() => hostState?.code)
  console.log('room created:', code)

  // Guest joins, claims wholesaler.
  guest.emit('room:join', { code, name: 'Guest' })
  await waitFor(() => guestState?.phase === 'lobby')
  guest.emit('room:claimRole', { role: 'wholesaler' })

  // Host starts the game.
  host.emit('room:start')
  await waitFor(() => hostState?.phase === 'playing')

  // Chat round-trip.
  host.emit('chat:send', { message: 'ready when you are' })
  await waitFor(() => chatReceived.some((c) => c.includes('ready when you are')))
  console.log('chat ok:', chatReceived.filter((c) => c.includes('ready')).join(' | '))

  // Spectator joins mid-game (no role).
  const spectator = client()
  spectator.on('room:state', (s) => { spectatorState = s })
  spectator.on('room:history', (s) => { spectatorState = s })
  spectator.on('chat:history', () => undefined)
  await new Promise((r) => spectator.on('connect', r))
  spectator.emit('room:join', { code, name: 'Teacher' })
  await waitFor(() => spectatorState?.phase === 'playing')
  console.log('spectator joined, yourRole =', spectatorState.yourRole, '| host id =', hostState.hostId)
  if (spectatorState.yourRole !== null) throw new Error('spectator should have no role')

  // Spectator requests history — must come back with full history after an advance.
  host.emit('order:submit', { order: 4 })
  guest.emit('order:submit', { order: 4 })
  await waitFor(() => hostState?.historyVersion === 1, 8000)
  spectator.emit('room:getHistory')
  await waitFor(() => (spectatorState?.view?.history?.length ?? 0) > 0, 8000)
  console.log('spectator history ok, weeks =', spectatorState.view.history.length)

  // Reconnect: original guest drops, then a new socket rejoins with the same
  // name → server reconnect path must restore the role and clear the NPC timer.
  guest.disconnect()
  await sleep(300)

  const reconnected = client()
  reconnected.on('room:state', (s) => {
    if (s.yourRole === 'wholesaler') {
      console.log('reconnect ok: role restored =', s.yourRole, '| phase =', s.phase)
      process.exit(0)
    }
  })
  reconnected.on('chat:history', () => undefined)
  await new Promise((r) => reconnected.on('connect', r))
  reconnected.emit('room:join', { code, name: 'Guest' })
  await sleep(1500)
  throw new Error('reconnect did not restore role')
}

main().then(
  () => { console.log('DONE'); process.exit(0) },
  (err) => { console.error('FAIL:', err.message); process.exit(1) },
)
