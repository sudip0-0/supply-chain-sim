import { createServer } from 'node:http'
import { Server } from 'socket.io'
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../../src/net/protocol.ts'
import type { StageId } from '../../src/engine/index.ts'
import { PROTOCOL_VERSION } from '../../src/net/protocol.ts'
import { toUserMessage } from './errors.ts'
import {
  claimRole,
  createRoom,
  findRoomBySocket,
  forceAdvance,
  joinRoom,
  kickPlayer,
  markDisconnected,
  npcTakeover,
  pauseRoom,
  pushChat,
  reassignPlayer,
  resumeRoom,
  setRoomTimer,
  setTimerExpiredHandler,
  startRoom,
  submitOrder,
  sweepRooms,
  toPublicState,
  updateRoomConfig,
  type Room,
} from './rooms.ts'

const PORT = Number(process.env.PORT ?? 3001)
const ORIGIN = process.env.CORS_ORIGIN ?? 'http://localhost:5173'

const httpServer = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
    return
  }
  res.writeHead(404)
  res.end()
})

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: ORIGIN },
})

function broadcastRoomDirect(code: string): void {
  for (const [, socket] of io.sockets.sockets) {
    if (!socket.rooms.has(code)) continue
    const r = findRoomBySocket(socket.id)
    if (!r) continue
    // Compact state: no history (delivered via week:advanced / room:history).
    socket.emit('room:state', toPublicState(r, socket.id, false))
  }
}

function broadcastAdvance(room: Room): void {
  for (const [, s] of io.sockets.sockets) {
    if (!s.rooms.has(room.code)) continue
    const state = toPublicState(room, s.id, true)
    s.emit('week:advanced', state)
    s.emit('room:state', state)
  }
  if (room.phase === 'finished' && !room.finishAnnounced) {
    room.finishAnnounced = true
    io.to(room.code).emit(
      'chat:message',
      pushChat(room, 'System', null, 'Run finished — check the debrief.', true),
    )
  }
}

function broadcastChat(
  room: Room,
  name: string,
  role: StageId | null,
  message: string,
  system = false,
): void {
  io.to(room.code).emit(
    'chat:message',
    pushChat(room, name, role, message, system),
  )
}

function emitTimer(room: Room): void {
  const deadline = room.timerDeadline
  const remainingMs = deadline != null ? Math.max(0, deadline - Date.now()) : 0
  io.to(room.code).emit('room:timer', { deadline, remainingMs })
}

setTimerExpiredHandler((room) => {
  broadcastAdvance(room)
  emitTimer(room)
})

// Log-and-ignore: warn on unknown events so protocol drift is visible.
const KNOWN_EVENTS = new Set<string>([
  'room:create', 'room:join', 'room:claimRole', 'room:start',
  'room:updateConfig', 'room:kick', 'room:reassign', 'room:forceAdvance',
  'room:setTimer', 'room:pause', 'room:resume', 'order:submit',
  'room:getHistory', 'chat:send', 'disconnect',
])

io.on('connection', (socket) => {
  socket.onAny((event, ..._args) => {
    if (!KNOWN_EVENTS.has(event)) {
      console.warn(`[socket:${socket.id}] unknown event: ${event}`)
    }
  })

  socket.on('room:create', ({ name, config, humanRoles, protocolVersion }) => {
    try {
      if (protocolVersion != null && protocolVersion < PROTOCOL_VERSION) {
        throw new Error(
          `Client is out of date (protocol ${protocolVersion} < ${PROTOCOL_VERSION}) — refresh the page`,
        )
      }
      const room = createRoom(socket.id, name, config, humanRoles)
      socket.join(room.code)
      socket.emit('room:created', { code: room.code })
      socket.emit('chat:history', room.chat)
      broadcastRoomDirect(room.code)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not create the room.'),
      })
    }
  })

  socket.on('room:join', ({ code, name, requestedRole }) => {
    try {
      const wasPresent = findRoomBySocket(socket.id) != null
      const room = joinRoom(code, socket.id, name, requestedRole)
      socket.join(room.code)
      socket.emit('chat:history', room.chat)
      if (!wasPresent) {
        broadcastChat(room, name, requestedRole ?? null, 'joined the room', true)
      }
      broadcastRoomDirect(room.code)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not join the room.'),
      })
    }
  })

  socket.on('room:claimRole', ({ role }) => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      claimRole(room, socket.id, role)
      broadcastRoomDirect(room.code)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not claim that seat.'),
      })
    }
  })

  socket.on('room:start', () => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      startRoom(room, socket.id)
      broadcastChat(
        room,
        'System',
        null,
        `Game started — ${room.humanRoles.length} human seat(s), week 1.`,
        true,
      )
      broadcastRoomDirect(room.code)
      emitTimer(room)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not start the game.'),
      })
    }
  })

  socket.on('room:updateConfig', ({ config }) => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      updateRoomConfig(room, socket.id, config)
      broadcastRoomDirect(room.code)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not update the settings.'),
      })
    }
  })

  socket.on('room:kick', ({ socketId }) => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      const target = room.players.get(socketId)
      kickPlayer(room, socket.id, socketId)
      if (target) {
        broadcastChat(room, target.name, target.role ?? null, 'was kicked', true)
      }
      const socketToKick = io.sockets.sockets.get(socketId)
      if (socketToKick) {
        socketToKick.leave(room.code)
        socketToKick.emit('room:error', { message: 'You were kicked' })
      }
      broadcastRoomDirect(room.code)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not kick that player.'),
      })
    }
  })

  socket.on('room:reassign', ({ socketId, role }) => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      reassignPlayer(room, socket.id, socketId, role)
      broadcastRoomDirect(room.code)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not reassign the seat.'),
      })
    }
  })

  socket.on('room:forceAdvance', () => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      const advanced = forceAdvance(room, socket.id)
      if (advanced) broadcastAdvance(room)
      else broadcastRoomDirect(room.code)
      emitTimer(room)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not advance the week.'),
      })
    }
  })

  socket.on('room:setTimer', ({ seconds }) => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      setRoomTimer(room, socket.id, seconds)
      broadcastRoomDirect(room.code)
      emitTimer(room)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not set the timer.'),
      })
    }
  })

  socket.on('room:pause', () => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      pauseRoom(room, socket.id)
      broadcastRoomDirect(room.code)
      emitTimer(room)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not pause the game.'),
      })
    }
  })

  socket.on('room:resume', () => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      resumeRoom(room, socket.id)
      broadcastRoomDirect(room.code)
      emitTimer(room)
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not resume the game.'),
      })
    }
  })

  socket.on('order:submit', ({ order, expedite }) => {
    try {
      const room = findRoomBySocket(socket.id)
      if (!room) throw new Error('Not in a room')
      const result = submitOrder(room, socket.id, order, expedite)
      if (result.advanced) {
        broadcastAdvance(room)
        emitTimer(room)
      } else {
        socket.emit('order:ack', { waitingOn: result.waitingOn })
        broadcastRoomDirect(room.code)
      }
    } catch (err) {
      socket.emit('room:error', {
        message: toUserMessage(err, 'Could not submit the order.'),
      })
    }
  })

  socket.on('room:getHistory', () => {
    const room = findRoomBySocket(socket.id)
    if (!room) return
    socket.emit('room:history', toPublicState(room, socket.id, true))
    socket.emit('chat:history', room.chat)
  })

  socket.on('chat:send', ({ message }) => {
    const room = findRoomBySocket(socket.id)
    if (!room) return
    const player = room.players.get(socket.id)
    if (!player) return
    const text = message.trim().slice(0, 300)
    if (!text) return
    broadcastChat(room, player.name, player.role ?? null, text)
  })

  socket.on('disconnect', () => {
    const left = markDisconnected(socket.id)
    if (!left) return
    const { room, player } = left
    io.to(room.code).emit('player:left', {
      name: player.name,
      role: player.role,
    })
    broadcastChat(room, player.name, player.role ?? null, 'left the room', true)
    broadcastRoomDirect(room.code)

    if (room.phase === 'playing' && player.role) {
      const role = player.role
      const existing = room.disconnectTimers.get(role)
      if (existing) clearTimeout(existing)
      const timer = setTimeout(() => {
        const advanced = npcTakeover(room, role)
        broadcastRoomDirect(room.code)
        if (advanced) broadcastAdvance(room)
        room.disconnectTimers.delete(role)
      }, 60_000)
      room.disconnectTimers.set(role, timer)
    }
  })
})

httpServer.listen(PORT, () => {
  console.log(`supply-chain-sim server on http://localhost:${PORT}`)
})

// Periodic GC for abandoned rooms (10 min after the last player disconnects).
const sweeper = setInterval(() => {
  const removed = sweepRooms()
  if (removed > 0) console.log(`swept ${removed} abandoned room(s)`)
}, 60_000)
sweeper.unref?.()
