import { createContext } from 'react'

export interface Toast {
  id: number
  message: string
  tone: 'success' | 'error' | 'info'
}

export interface ToastApi {
  push: (message: string, tone?: Toast['tone']) => void
}

export const ToastCtx = createContext<ToastApi>({ push: () => undefined })
