/**
 * Two-client Socket.IO smoke: create room, join, claim, start, both order, week advances.
 * Requires server on :3001 (started by this script).
 */
import { createServer } from 'node:http'
import { Server } from '../server/node_modules/socket.io/dist/index.js'
import { io as ioc, type Socket } from 'socket.io-client'
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../src/net/protocol.ts'
import {
  claimRole,
  createRoom,
  findRoomBySocket,
  joinRoom,
  startRoom,
  submitOrder,
  toPublicState,
} from '../server/src/rooms.ts'
import { __resetRoomsForTest } from '../server/src/rooms.ts'

__resetRoomsForTest()

const httpServer = createServer()
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: '*' },
})

function broadcast(code: string) {
  for (const [, socket] of io.sockets.sockets) {
    if (!socket.rooms.has(code)) continue
    const r = findRoomBySocket(socket.id)
    if (!r) continue
    socket.emit('room:state', toPublicState(r, socket.id))
  }
}

io.on('connection', (socket) => {
  socket.on('room:create', ({ name, config, humanRoles }) => {
    const room = createRoom(socket.id, name, config, humanRoles)
    socket.join(room.code)
    socket.emit('room:created', { code: room.code })
    broadcast(room.code)
  })
  socket.on('room:join', ({ code, name }) => {
    const room = joinRoom(code, socket.id, name)
    socket.join(room.code)
    broadcast(room.code)
  })
  socket.on('room:claimRole', ({ role }) => {
    const room = findRoomBySocket(socket.id)!
    claimRole(room, socket.id, role)
    broadcast(room.code)
  })
  socket.on('room:start', () => {
    const room = findRoomBySocket(socket.id)!
    startRoom(room, socket.id)
    broadcast(room.code)
  })
  socket.on('order:submit', ({ order, expedite }) => {
    const room = findRoomBySocket(socket.id)!
    const result = submitOrder(room, socket.id, order, expedite)
    if (result.advanced) {
      for (const [, s] of io.sockets.sockets) {
        if (!s.rooms.has(room.code)) continue
        const state = toPublicState(room, s.id)
        s.emit('week:advanced', state)
        s.emit('room:state', state)
      }
    } else {
      socket.emit('order:ack', { waitingOn: result.waitingOn })
      broadcast(room.code)
    }
  })
})

await new Promise<void>((resolve) => httpServer.listen(0, resolve))
const port = (httpServer.address() as { port: number }).port
const url = `http://127.0.0.1:${port}`

function client(): Socket<ServerToClientEvents, ClientToServerEvents> {
  return ioc(url, { transports: ['websocket'] })
}

function waitState(
  socket: Socket<ServerToClientEvents, ClientToServerEvents>,
  pred: (s: ServerToClientEvents['room:state'] extends (p: infer P) => void
    ? P
    : never) => boolean,
  ms = 3000,
) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for state')), ms)
    const onState = (payload: Parameters<ServerToClientEvents['room:state']>[0]) => {
      if (pred(payload)) {
        clearTimeout(t)
        socket.off('room:state', onState)
        resolve()
      }
    }
    socket.on('room:state', onState)
  })
}

const host = client()
const guest = client()

await Promise.all([
  new Promise<void>((r) => host.on('connect', () => r())),
  new Promise<void>((r) => guest.on('connect', () => r())),
])

let code = ''
host.emit('room:create', {
  name: 'Ada',
  config: { horizon: 5, seed: 9 },
  humanRoles: ['retailer-1', 'wholesaler'],
})
await new Promise<void>((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('no room:created')), 2000)
  host.once('room:created', ({ code: c }) => {
    clearTimeout(t)
    code = c
    resolve()
  })
})

guest.emit('room:join', { code, name: 'Ben' })
await waitState(guest, (s) => s.players.length >= 2)
guest.emit('room:claimRole', { role: 'wholesaler' })
await waitState(guest, (s) => s.yourRole === 'wholesaler')

host.emit('room:start')
await waitState(
  host,
  (s) =>
    s.phase === 'playing' &&
    s.view?.week === 0 &&
    (s.config.demands?.['retailer-1']?.length ?? 0) >= 5,
)
await waitState(
  guest,
  (s) => (s.config.demands?.['retailer-1']?.length ?? 0) >= 5,
)

host.emit('order:submit', { order: 5, expedite: false })
await waitState(host, (s) => s.waitingOn.includes('wholesaler'))
guest.emit('order:submit', { order: 6, expedite: false })
await waitState(host, (s) => (s.view?.week ?? 0) >= 1)

console.log(JSON.stringify({ ok: true, code, week: 1, demands: true }, null, 2))

host.close()
guest.close()
io.close()
httpServer.close()
__resetRoomsForTest()
process.exit(0)
