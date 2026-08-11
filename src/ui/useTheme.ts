import { useContext } from 'react'
import { ThemeCtx } from './theme-context'

export function useTheme() {
  return useContext(ThemeCtx)
}
