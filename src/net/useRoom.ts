import { useCallback, useEffect, useState } from 'react'
import type { SimConfig, StageId } from '../engine'
import type { RoomPublicState } from './protocol'
import { connectSocket, disconnectSocket, getSocket } from './socket'

export function useRoom() {
  const [state, setState] = useState<RoomPublicState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const [timerRemainingMs, setTimerRemainingMs] = useState<number | null>(null)

  useEffect(() => {
    const s = connectSocket()
    const onConnect = () => setConnected(true)
    const onDisconnect = () => setConnected(false)
    const onState = (payload: RoomPublicState) => {
      setState(payload)
      setCode(payload.code)
      setError(null)
      if (payload.timerDeadline != null) {
        setTimerRemainingMs(Math.max(0, payload.timerDeadline - Date.now()))
      } else {
        setTimerRemainingMs(null)
      }
    }
    const onCreated = (payload: { code: string }) => setCode(payload.code)
    const onError = (payload: { message: string }) => setError(payload.message)
    const onWeek = (payload: RoomPublicState) => {
      setState(payload)
      setError(null)
      if (payload.timerDeadline != null) {
        setTimerRemainingMs(Math.max(0, payload.timerDeadline - Date.now()))
      } else {
        setTimerRemainingMs(null)
      }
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
    setConnected(s.connected)

    return () => {
      s.off('connect', onConnect)
      s.off('disconnect', onDisconnect)
      s.off('room:state', onState)
      s.off('room:created', onCreated)
      s.off('room:error', onError)
      s.off('week:advanced', onWeek)
      s.off('room:timer', onTimer)
    }
  }, [])

  // Local countdown tick
  useEffect(() => {
    if (timerRemainingMs == null || !state?.timerDeadline) return
    const id = setInterval(() => {
      setTimerRemainingMs(Math.max(0, (state.timerDeadline ?? 0) - Date.now()))
    }, 250)
    return () => clearInterval(id)
  }, [state?.timerDeadline, timerRemainingMs == null])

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
