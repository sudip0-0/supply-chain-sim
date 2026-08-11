import { createContext } from 'react'

export const THEME_KEY = 'scs-theme'

export interface ThemeValue {
  theme: 'light' | 'dark'
  toggle: () => void
}

export const ThemeCtx = createContext<ThemeValue>({
  theme: 'light',
  toggle: () => undefined,
})
