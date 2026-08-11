import { useCallback, useEffect, useRef, useState } from 'react'
import type { SimConfig, StageId, WeekSnapshot } from '../engine'
import type { RoomPublicState } from './protocol'
import { connectSocket, disconnectSocket, getSocket } from './socket'

export function useRoom() {
  const [state, setState] = useState<RoomPublicState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const [timerRemainingMs, setTimerRemainingMs] = useState<number | null>(null)

  // Cache of the most recent full history, keyed by the server's historyVersion.
  const historyRef = useRef<WeekSnapshot[]>([])
  const historyVersionRef = useRef(0)

  useEffect(() => {
    const s = connectSocket()

    const applyFullState = (payload: RoomPublicState) => {
      historyRef.current = payload.view?.history ?? []
      historyVersionRef.current = payload.historyVersion
      setState(payload)
      setCode(payload.code)
      setError(null)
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

    const onConnect = () => setConnected(true)
    const onDisconnect = () => setConnected(false)
    const onState = (payload: RoomPublicState) => applyCompactState(payload)
    const onCreated = (payload: { code: string }) => setCode(payload.code)
    const onError = (payload: { message: string }) => setError(payload.message)
    const onWeek = (payload: RoomPublicState) => applyFullState(payload)
    const onHistory = (payload: RoomPublicState) => applyFullState(payload)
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
    setConnected(s.connected)

    return () => {
      s.off('connect', onConnect)
      s.off('disconnect', onDisconnect)
      s.off('room:state', onState)
      s.off('room:created', onCreated)
      s.off('room:error', onError)
      s.off('week:advanced', onWeek)
      s.off('room:timer', onTimer)
      s.off('room:history', onHistory)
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
      getSocket().emit('room:create', { name, config, humanRoles })
    },
    [],
  )

  const joinRoom = useCallback(
    (roomCode: string, name: string, requestedRole?: StageId) => {
      setError(null)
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

  const leave = useCallback(() => {
    disconnectSocket()
    historyRef.current = []
    historyVersionRef.current = 0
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
    leave,
  }
}
