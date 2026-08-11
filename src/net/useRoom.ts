import { useCallback, useEffect, useRef, useState } from 'react'
import type { SimConfig, StageId, WeekSnapshot } from '../engine'
import type { ChatMessage, RoomPublicState } from './protocol'
import { connectSocket, disconnectSocket, getSocket } from './socket'
import { PROTOCOL_VERSION } from './protocol'

/**
 * Last room this client created/joined, kept across hook remounts so a
 * re-entered Online panel or a dropped connection can rejoin automatically.
 */
let lastJoin: { code: string; name: string } | null = null

export function useRoom() {
  const [state, setState] = useState<RoomPublicState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const [timerRemainingMs, setTimerRemainingMs] = useState<number | null>(null)
  const [chat, setChat] = useState<ChatMessage[]>([])

  // Cache of the most recent full history, keyed by the server's historyVersion.
  const historyRef = useRef<WeekSnapshot[]>([])
  const historyVersionRef = useRef(0)
  const stateRef = useRef<RoomPublicState | null>(null)
  const chatCodeRef = useRef<string | null>(null)

  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    const s = connectSocket()

    const applyFullState = (payload: RoomPublicState) => {
      historyRef.current = payload.view?.history ?? []
      historyVersionRef.current = payload.historyVersion
      setState(payload)
      setCode(payload.code)
      setError(null)
      syncLastJoin(payload.code)
      resetChatIfRoomChanged(payload.code)
      if (payload.timerDeadline != null) {
        setTimerRemainingMs(Math.max(0, payload.timerDeadline - Date.now()))
      } else {
        setTimerRemainingMs(null)
      }
    }

    /** Merge cached history into a compact broadcast when versions match. */
    const applyCompactState = (payload: RoomPublicState) => {
      setCode(payload.code)
      setError(null)
      syncLastJoin(payload.code)
      resetChatIfRoomChanged(payload.code)
      const versionGap = payload.historyVersion !== historyVersionRef.current
      if (versionGap && payload.view) {
        // We are behind: request the full history once.
        s.emit('room:getHistory')
      }
      if (
        payload.view &&
        !versionGap &&
        historyRef.current.length > 0
      ) {
        setState({ ...payload, view: { ...payload.view, history: historyRef.current } })
      } else {
        setState(payload)
      }
      if (payload.timerDeadline != null) {
        setTimerRemainingMs(Math.max(0, payload.timerDeadline - Date.now()))
      } else {
        setTimerRemainingMs(null)
      }
    }

    const syncLastJoin = (roomCode: string) => {
      if (!lastJoin) return
      if (lastJoin.code !== roomCode) {
        lastJoin = { ...lastJoin, code: roomCode }
      }
    }

    const resetChatIfRoomChanged = (roomCode: string) => {
      if (chatCodeRef.current !== roomCode) {
        chatCodeRef.current = roomCode
        setChat([])
      }
    }

    const onConnect = () => {
      setConnected(true)
      // Network drop: rejoin the room we were in (server reconnect path).
      if (lastJoin?.code) {
        s.emit('room:join', { code: lastJoin.code, name: lastJoin.name })
      }
    }
    const onDisconnect = () => setConnected(false)
    const onState = (payload: RoomPublicState) => applyCompactState(payload)
    const onCreated = (payload: { code: string }) => {
      setCode(payload.code)
      if (lastJoin) lastJoin = { ...lastJoin, code: payload.code }
      chatCodeRef.current = payload.code
    }
    const onError = (payload: { message: string }) => setError(payload.message)
    const onWeek = (payload: RoomPublicState) => applyFullState(payload)
    const onHistory = (payload: RoomPublicState) => applyFullState(payload)
    const onChatHistory = (payload: ChatMessage[]) => {
      setChat(payload)
    }
    const onChatMessage = (payload: ChatMessage) => {
      setChat((prev) => [...prev, payload].slice(-100))
    }
    const onTimer = (payload: {
      deadline: number | null
      remainingMs: number
    }) => {
      setTimerRemainingMs(
        payload.deadline == null ? null : payload.remainingMs,
      )
      setState((prev) =>
        prev ? { ...prev, timerDeadline: payload.deadline } : prev,
      )
    }

    s.on('connect', onConnect)
    s.on('disconnect', onDisconnect)
    s.on('room:state', onState)
    s.on('room:created', onCreated)
    s.on('room:error', onError)
    s.on('week:advanced', onWeek)
    s.on('room:timer', onTimer)
    s.on('room:history', onHistory)
    s.on('chat:history', onChatHistory)
    s.on('chat:message', onChatMessage)
    setConnected(s.connected)

    // Remount while still connected (e.g. re-entered Online panel): resume the
    // room we were in if we have no state yet.
    if (s.connected && lastJoin?.code && !stateRef.current) {
      s.emit('room:join', { code: lastJoin.code, name: lastJoin.name })
    }

    return () => {
      s.off('connect', onConnect)
      s.off('disconnect', onDisconnect)
      s.off('room:state', onState)
      s.off('room:created', onCreated)
      s.off('room:error', onError)
      s.off('week:advanced', onWeek)
      s.off('room:timer', onTimer)
      s.off('room:history', onHistory)
      s.off('chat:history', onChatHistory)
      s.off('chat:message', onChatMessage)
    }
  }, [])

  // Local countdown tick
  const deadline = state?.timerDeadline ?? null
  const hasTimer = timerRemainingMs != null
  useEffect(() => {
    if (!hasTimer || deadline == null) return
    const id = setInterval(() => {
      setTimerRemainingMs(Math.max(0, deadline - Date.now()))
    }, 250)
    return () => clearInterval(id)
  }, [deadline, hasTimer])

  const createRoom = useCallback(
    (name: string, config: Partial<SimConfig>, humanRoles: StageId[]) => {
      setError(null)
      lastJoin = { code: '', name }
      getSocket().emit('room:create', {
        name,
        config,
        humanRoles,
        protocolVersion: PROTOCOL_VERSION,
      })
    },
    [],
  )

  const joinRoom = useCallback(
    (roomCode: string, name: string, requestedRole?: StageId) => {
      setError(null)
      lastJoin = { code: roomCode, name }
      getSocket().emit('room:join', {
        code: roomCode,
        name,
        requestedRole,
      })
    },
    [],
  )

  const claimRole = useCallback((role: StageId) => {
    getSocket().emit('room:claimRole', { role })
  }, [])

  const startGame = useCallback(() => {
    getSocket().emit('room:start')
  }, [])

  const updateConfig = useCallback((config: Partial<SimConfig>) => {
    getSocket().emit('room:updateConfig', { config })
  }, [])

  const kick = useCallback((socketId: string) => {
    getSocket().emit('room:kick', { socketId })
  }, [])

  const reassign = useCallback((socketId: string, role: StageId | null) => {
    getSocket().emit('room:reassign', { socketId, role })
  }, [])

  const forceAdvance = useCallback(() => {
    getSocket().emit('room:forceAdvance')
  }, [])

  const setTimer = useCallback((seconds: number) => {
    getSocket().emit('room:setTimer', { seconds })
  }, [])

  const pause = useCallback(() => {
    getSocket().emit('room:pause')
  }, [])

  const resume = useCallback(() => {
    getSocket().emit('room:resume')
  }, [])

  const submitOrder = useCallback((order: number, expedite = false) => {
    getSocket().emit('order:submit', { order, expedite })
  }, [])

  const sendChat = useCallback((message: string) => {
    const text = message.trim().slice(0, 300)
    if (!text) return
    getSocket().emit('chat:send', { message: text })
  }, [])

  const leave = useCallback(() => {
    lastJoin = null
    disconnectSocket()
    historyRef.current = []
    historyVersionRef.current = 0
    chatCodeRef.current = null
    setChat([])
    setState(null)
    setCode(null)
    setError(null)
    setTimerRemainingMs(null)
  }, [])

  return {
    state,
    error,
    connected,
    code,
    timerRemainingMs,
    createRoom,
    joinRoom,
    claimRole,
    startGame,
    updateConfig,
    kick,
    reassign,
    forceAdvance,
    setTimer,
    pause,
    resume,
    submitOrder,
    sendChat,
    chat,
    leave,
  }
}
