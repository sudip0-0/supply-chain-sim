import { Game } from './ui/Game'
import { ThemeProvider } from './ui/theme'
import { useTheme } from './ui/useTheme'
import { ToastProvider } from './ui/toast'
import './ui/theme.css'
import './App.css'

function AppShell() {
  const { theme, toggle } = useTheme()
  return (
    <div className="app">
      <header className="brand app-shell-header">
        <div>
          <h1>Supply Chain Sim</h1>
          <p>Save/export · online rooms · teaching · mobile pass-around</p>
        </div>
        <button
          type="button"
          className="ghost theme-toggle"
          data-testid="theme-toggle"
          onClick={toggle}
          aria-label="Toggle colour theme"
        >
          {theme === 'dark' ? 'Light' : 'Dark'}
        </button>
      </header>
      <main>
        <Game />
      </main>
    </div>
  )
}

function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </ThemeProvider>
  )
}

export default App
