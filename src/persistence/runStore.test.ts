import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { historyToCsv } from './exportCsv'
import {
  __setRunsForTest,
  clearRuns,
  deleteRun,
  getRun,
  listRuns,
  saveRun,
} from './runStore'
import type { SavedRun } from './types'
import { MAX_SAVED_RUNS, RUN_SCHEMA_VERSION, RUN_STORE_KEY } from './types'
import type { SimConfig, SimMetrics, WeekSnapshot } from '../engine'

const memory = new Map<string, string>()

beforeEach(() => {
  memory.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memory.set(k, v)
      },
      removeItem: (k: string) => {
        memory.delete(k)
      },
    },
  })
})

afterEach(() => {
  clearRuns()
})

function fakeRun(label: string, savedAt: string): Omit<SavedRun, 'id'> {
  const config = { seed: 1 } as SimConfig
  const metrics = { totalCost: 10 } as SimMetrics
  const history: WeekSnapshot[] = [
    {
      week: 1,
      customerDemand: 4,
      customerDemandByRetailer: { 'retailer-1': 4 },
      stages: {
        'retailer-1': {
          inventory: 8,
          backorder: 0,
          backorderByDownstream: {},
          incomingShipments: [],
          ordersInTransit: [],
          lastDemand: 4,
          demandHistory: [4],
          orderPlaced: 4,
          shipped: 4,
          received: 4,
          holdingCost: 4,
          stockoutCost: 0,
          orderingCost: 0.5,
          overtimeCost: 0,
          expediteCost: 0,
          productionQueue: 0,
          capacityShortfall: 0,
          overtimeUnits: 0,
          expedited: false,
          lostUnits: 0,
        },
      },
      factoryProduced: 0,
      factoryOvertime: 0,
      factoryCapacity: null,
    },
  ]
  return {
    savedAt,
    label,
    kind: 'play',
    config,
    history,
    metrics,
  }
}

describe('runStore', () => {
  it('saves and lists runs newest first', () => {
    saveRun(fakeRun('A', '2026-01-01T00:00:00.000Z'))
    saveRun(fakeRun('B', '2026-02-01T00:00:00.000Z'))
    const list = listRuns()
    expect(list.map((r) => r.label)).toEqual(['B', 'A'])
    expect(getRun(list[0]!.id)?.label).toBe('B')
  })

  it('evicts oldest beyond max', () => {
    for (let i = 0; i < MAX_SAVED_RUNS + 1; i++) {
      saveRun(
        fakeRun(
          `R${i}`,
          new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
        ),
      )
    }
    const list = listRuns()
    expect(list.length).toBe(MAX_SAVED_RUNS)
    expect(list.some((r) => r.label === 'R0')).toBe(false)
  })

  it('deletes a run', () => {
    const saved = saveRun(fakeRun('X', '2026-01-01T00:00:00.000Z'))!
    expect(deleteRun(saved.id)).toBe(true)
    expect(getRun(saved.id)).toBeNull()
  })

  it('stamps new runs with the current schema version', () => {
    const saved = saveRun(fakeRun('v', '2026-01-01T00:00:00.000Z'))!
    expect(saved.schemaVersion).toBe(RUN_SCHEMA_VERSION)
  })

  it('migrates legacy runs without a schema version', () => {
    const legacy = saveRun(fakeRun('legacy', '2026-01-01T00:00:00.000Z'))!
    delete legacy.schemaVersion
    memory.set(RUN_STORE_KEY, JSON.stringify([legacy]))

    const list = listRuns()
    expect(list).toHaveLength(1)
    expect(list[0]!.schemaVersion).toBe(1)
  })

  it('skips runs from a newer schema instead of crashing the library', () => {
    const future = saveRun(fakeRun('future', '2026-01-01T00:00:00.000Z'))!
    future.schemaVersion = RUN_SCHEMA_VERSION + 1
    memory.set(RUN_STORE_KEY, JSON.stringify([future]))

    expect(listRuns()).toEqual([])
  })
})

describe('historyToCsv', () => {
  it('emits header and one row per stage-week', () => {
    __setRunsForTest([])
    const run = fakeRun('csv', '2026-01-01T00:00:00.000Z')
    const csv = historyToCsv(run.history)
    const lines = csv.split('\n')
    expect(lines[0]).toContain('week,customerDemand,stage')
    expect(lines.length).toBe(2)
    expect(lines[1]).toContain('retailer-1')
    expect(lines[1]).toContain(',4,')
  })
})
