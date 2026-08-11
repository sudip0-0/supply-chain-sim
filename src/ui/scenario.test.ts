import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FORM,
  sanitizeScenarioForm,
  scenarioFromForm,
  scenarioFromHash,
  scenarioToHash,
  type AppMode,
} from './scenario'

describe('scenario sharing', () => {
  it('round-trips a form through the hash format', () => {
    const form = {
      ...DEFAULT_FORM,
      horizon: 40,
      retailerCount: 3,
      demandPattern: 'seasonal' as const,
      visibility: 'full' as const,
      stockoutModel: 'lostSales' as const,
      humanRoles: ['retailer-1', 'wholesaler'],
    }
    const hash = `#scenario=${scenarioToHash(form)}`
    const restored = scenarioFromHash(hash)
    expect(restored).not.toBeNull()
    expect(restored).toEqual(form)
  })

  it('rejects garbage and hostile payloads', () => {
    expect(scenarioFromHash('#scenario=!!!not-base64!!!')).toBeNull()
    expect(scenarioFromHash('#join=ABC123')).toBeNull()

    const hostile = sanitizeScenarioForm({
      horizon: 999999,
      retailerCount: 50,
      demandNoise: 'xss',
      stagePolicies: { factory: 'evil' },
      humanRoles: ['retailer-1', 'not-a-role'],
      customDemands: { 'retailer-1': [1, 2, 'three'] },
      teachingMode: 'yes',
      __proto__: { polluted: true },
    })
    expect(hostile).not.toBeNull()
    expect(hostile!.horizon).toBe(100) // clamped
    expect(hostile!.retailerCount).toBe(3) // clamped
    expect(hostile!.demandNoise).toBe(DEFAULT_FORM.demandNoise) // untouched
    expect(hostile!.stagePolicies.factory).toBe(DEFAULT_FORM.autoPolicy) // not 'evil'
    expect(hostile!.humanRoles).toEqual(['retailer-1'])
    expect(hostile!.customDemands['retailer-1']).toBeUndefined() // non-numeric dropped
  })

  it('sanitizes to a full form from a partial payload', () => {
    const parsed = sanitizeScenarioForm({ horizon: 25, baseDemand: 6 })
    expect(parsed).not.toBeNull()
    expect(parsed!.horizon).toBe(25)
    expect(parsed!.baseDemand).toBe(6)
    expect(parsed!.stepWeek).toBe(DEFAULT_FORM.stepWeek)
  })

  it('scenarioFromForm still builds valid configs', () => {
    const cfg = scenarioFromForm(DEFAULT_FORM, 'play' as AppMode)
    expect(cfg.horizon).toBe(DEFAULT_FORM.horizon)
    expect(cfg.humanRoles).toEqual(['retailer-1'])
  })
})
