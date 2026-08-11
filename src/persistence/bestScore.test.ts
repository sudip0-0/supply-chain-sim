/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  __clearBestForTest,
  bestScoreKey,
  loadBest,
  saveBest,
} from './bestScore'
import { createSim, type SimConfig } from '../engine'

function config(seed = 1): SimConfig {
  return createSim({ seed, baseDemand: 4, steppedDemand: 8, stepWeek: 5 }).config
}

beforeEach(() => {
  __clearBestForTest()
  localStorage.clear()
})

describe('bestScore', () => {
  it('keys are stable and sensitive to scenario changes', () => {
    const a = bestScoreKey(config(1))
    const b = bestScoreKey(config(1))
    const c = bestScoreKey(config(2))
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  it('keeps the best score and ignores worse ones', () => {
    const key = bestScoreKey(config(1))
    saveBest(key, { cost: 200, grade: 'B', savedAt: '2026-01-01' })
    expect(loadBest(key)?.cost).toBe(200)

    saveBest(key, { cost: 250, grade: 'C', savedAt: '2026-01-02' })
    expect(loadBest(key)?.cost).toBe(200)

    saveBest(key, { cost: 150, grade: 'A', savedAt: '2026-01-03' })
    expect(loadBest(key)).toEqual({
      cost: 150,
      grade: 'A',
      savedAt: '2026-01-03',
    })
  })

  it('returns null when nothing is stored', () => {
    expect(loadBest('nope')).toBeNull()
  })
})
