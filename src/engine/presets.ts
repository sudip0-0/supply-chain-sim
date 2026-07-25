import type { SimConfig } from './types'

export type ScenarioPresetId = 'classic' | 'capacityStress' | 'multiRetailer'

export interface ScenarioPreset {
  id: ScenarioPresetId
  label: string
  description: string
  config: Partial<SimConfig>
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'classic',
    label: 'Classic',
    description:
      '1 retailer, unlimited factory, deterministic step. Stable teaching baseline (orderCostFixed 0.5).',
    config: {
      retailerCount: 1,
      factoryCapacity: null,
      allocationRule: 'proportional',
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      demandNoise: 0,
      demandRho: 0,
      leadTimeJitter: 0,
      initialInventory: 12,
      safetyBuffer: 2,
      orderCostFixed: 0.5,
      orderCostPerUnit: 0,
      overtimeEnabled: false,
    },
  },
  {
    id: 'capacityStress',
    label: 'Capacity stress',
    description:
      '3 retailers, factory cap 18, light noise. Tight but playable — overtime optional.',
    config: {
      retailerCount: 3,
      factoryCapacity: 18,
      allocationRule: 'proportional',
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      demandNoise: 0.5,
      demandRho: 0.2,
      leadTimeJitter: 0,
      initialInventory: 12,
      safetyBuffer: 1,
      horizon: 35,
      overtimeEnabled: true,
      overtimeCostPerUnit: 2,
      orderCostFixed: 0.5,
    },
  },
  {
    id: 'multiRetailer',
    label: 'Multi-retailer FIFO',
    description:
      '3 retailers, FIFO rationing, capacity 22, moderate noise/jitter.',
    config: {
      retailerCount: 3,
      factoryCapacity: 22,
      allocationRule: 'fifo',
      baseDemand: 4,
      steppedDemand: 8,
      stepWeek: 5,
      demandNoise: 0.8,
      demandRho: 0,
      leadTimeJitter: 1,
      initialInventory: 12,
      safetyBuffer: 1,
      overtimeEnabled: false,
      orderCostFixed: 0.5,
    },
  },
]
