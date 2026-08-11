import { useContext } from 'react'
import { ToastCtx, type ToastApi } from './toast-context'

export function useToast(): ToastApi {
  return useContext(ToastCtx)
}
