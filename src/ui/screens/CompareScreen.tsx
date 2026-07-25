import type { MonteCarloCompareResult, RunSummary } from '../../engine'
import { CompareCharts, MonteCarloCharts } from '../Charts'
import { SaveExportBar } from '../RunLibrary'

interface CompareScreenProps {
  compareRuns: [RunSummary, RunSummary] | null
  monteCarlo: MonteCarloCompareResult | null
  onBack: () => void
  onSave: () => void
  onExportCsv: () => void
  onExportJson: () => void
  savedMessage: string | null
  subtitle: string
  title: string
}

export function CompareScreen({
  compareRuns,
  monteCarlo,
  onBack,
  onSave,
  onExportCsv,
  onExportJson,
  savedMessage,
  subtitle,
  title,
}: CompareScreenProps) {
  return (
    <div className="game">
      <header className="game-header">
        <div>
          <p className="week">{title}</p>
          <p className="role-line">{subtitle}</p>
        </div>
        <button type="button" className="ghost" onClick={onBack}>
          Back
        </button>
      </header>
      {monteCarlo && <MonteCarloCharts result={monteCarlo} />}
      {compareRuns && <CompareCharts runs={compareRuns} />}
      <SaveExportBar
        canSave
        onSave={onSave}
        onExportCsv={onExportCsv}
        onExportJson={onExportJson}
        savedMessage={savedMessage}
      />
    </div>
  )
}
