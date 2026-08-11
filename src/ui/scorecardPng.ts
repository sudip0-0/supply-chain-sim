import type { BenchmarkGrade, ChainAnalytics } from '../engine'

function esc(s: string | number): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

interface ScorecardData {
  title: string
  grade: BenchmarkGrade
  chain: ChainAnalytics
  factoryBullwhip: number
}

/**
 * Draw the debrief scorecard as a self-contained SVG (no CSS dependency),
 * then rasterize it to PNG via canvas. No external libraries.
 */
export function exportScorecardPng(data: ScorecardData): void {
  if (typeof document === 'undefined') return
  const { title, grade, chain, factoryBullwhip } = data

  const w = 640
  const h = 300
  const rows: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="${w}" height="${h}" rx="14" fill="#f7faf7"/>`,
    `<rect x="0" y="0" width="10" height="${h}" fill="#0f6e56"/>`,
    `<text x="36" y="52" font-family="Georgia, serif" font-size="30" font-weight="600" fill="#14181c">${esc(title)}</text>`,
    `<text x="36" y="76" font-family="monospace" font-size="13" fill="#5a6570">Supply Chain Sim · debrief scorecard</text>`,
    `<text x="36" y="180" font-family="Georgia, serif" font-size="96" fill="#0f6e56">${esc(grade)}</text>`,
    `<text x="150" y="140" font-family="monospace" font-size="12" fill="#5a6570">CHAIN COST</text>`,
    `<text x="150" y="166" font-family="monospace" font-size="24" font-weight="600" fill="#14181c">${chain.totalCost.toFixed(1)}</text>`,
    `<text x="150" y="196" font-family="monospace" font-size="12" fill="#5a6570">SERVICE LEVEL</text>`,
    `<text x="150" y="220" font-family="monospace" font-size="20" font-weight="600" fill="#14181c">${(chain.serviceLevel * 100).toFixed(0)}%</text>`,
    `<text x="340" y="140" font-family="monospace" font-size="12" fill="#5a6570">PEAK BACKLOG</text>`,
    `<text x="340" y="166" font-family="monospace" font-size="24" font-weight="600" fill="#14181c">${chain.peakBacklog}</text>`,
    `<text x="340" y="196" font-family="monospace" font-size="12" fill="#5a6570">FACTORY BULLWHIP</text>`,
    `<text x="340" y="220" font-family="monospace" font-size="20" font-weight="600" fill="#14181c">${Number.isFinite(factoryBullwhip) ? factoryBullwhip.toFixed(2) : '∞'}×</text>`,
    `<text x="36" y="272" font-family="monospace" font-size="12" fill="#5a6570">fill rate ${(chain.fillRate * 100).toFixed(0)}% · unmet ${chain.totalUnmet} units${chain.lostUnits > 0 ? ` · lost ${chain.lostUnits}` : ''} · cost/unit ${chain.costPerUnitDelivered.toFixed(1)}</text>`,
    `</svg>`,
  ]

  const svg = rows.join('\n')
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = w * 2
    canvas.height = h * 2
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.scale(2, 2)
      ctx.drawImage(img, 0, 0, w, h)
      canvas.toBlob((blob) => {
        if (!blob) return
        const pngUrl = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = pngUrl
        a.download = `${title.replace(/\s+/g, '-').toLowerCase()}-scorecard.png`
        a.click()
        URL.revokeObjectURL(pngUrl)
      }, 'image/png')
    }
    URL.revokeObjectURL(url)
  }
  img.onerror = () => URL.revokeObjectURL(url)
  img.src = url
}
