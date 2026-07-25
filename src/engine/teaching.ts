import { stageLabel } from './stages'
import type { SimView, TeachingPrompt } from './types'

/** Guided prompts for teaching mode, derived from current view state. */
export function getTeachingPrompts(view: SimView): TeachingPrompt[] {
  if (!view.teachingMode) return []

  const prompts: TeachingPrompt[] = []

  if (view.week === 0) {
    prompts.push({
      id: 'intro',
      severity: 'info',
      title: 'How this game works',
      body: 'Each week: receive shipments, fill demand, then order upstream. You only see your own inventory and orders — that local view is what creates the bullwhip.',
    })
    prompts.push({
      id: 'costs-intro',
      severity: 'tip',
      title: 'Watch the cost mix',
      body: 'Holding, stockout, ordering, overtime, and expedite all add up. Cheap panic orders often cost more than a steady plan.',
    })
  }

  if (view.history.length >= 2) {
    const prev = view.history[view.history.length - 2]!
    const last = view.history[view.history.length - 1]!
    if (last.customerDemand >= prev.customerDemand + 3) {
      prompts.push({
        id: 'demand-step',
        severity: 'warn',
        title: 'Demand stepped up',
        body: 'Resist doubling your order immediately. Pipeline inventory is still arriving — overreacting is how the bullwhip starts.',
      })
    }
  }

  for (const id of view.humanRoles) {
    const stage = view.stages[id]
    if (!stage) continue
    if (stage.backorder > 0) {
      prompts.push({
        id: `stockout-${id}`,
        severity: 'warn',
        title: `${stageLabel(id)} is in backorder`,
        body: 'Stockouts are costly, but a huge catch-up order can flood upstream stages. Cover the gap plus a little safety — not a panic spike.',
      })
    }
    if (stage.inventory > stage.lastDemand * 6 && stage.lastDemand > 0) {
      prompts.push({
        id: `excess-${id}`,
        severity: 'tip',
        title: `${stageLabel(id)} is holding a lot`,
        body: 'High inventory means holding cost. Consider ordering closer to recent demand until the pipeline drains.',
      })
    }
  }

  const factory = view.stages.factory
  if (factory && view.factoryCapacity != null) {
    if (factory.productionQueue > 0) {
      prompts.push({
        id: 'capacity-queue',
        severity: 'warn',
        title: 'Factory production is queued',
        body: view.overtimeEnabled
          ? 'Capacity is binding. Overtime can clear the queue faster — at a premium. Use it sparingly.'
          : 'Capacity is binding and overtime is off. Extra orders only grow the queue; they will not arrive sooner.',
      })
    }
    if (factory.overtimeUnits > 0) {
      prompts.push({
        id: 'overtime-used',
        severity: 'tip',
        title: 'Overtime was used',
        body: 'Those extra units cost more than regular production. Check whether overtime is buying real recovery or masking wild orders.',
      })
    }
  }

  if (view.history.length >= 8) {
    const m = view.metrics
    const retail = view.retailerIds[0]
    const rBw = retail ? (m.stages[retail]?.bullwhipRatio ?? 1) : 1
    const fBw = m.stages.factory?.bullwhipRatio ?? 1
    if (Number.isFinite(fBw) && Number.isFinite(rBw) && fBw > rBw * 2) {
      prompts.push({
        id: 'bullwhip',
        severity: 'warn',
        title: 'Bullwhip is visible',
        body: 'Factory order variance is much higher than retailer demand variance. Smooth orders and trust the pipeline to dampen the whip.',
      })
    }
  }

  if (view.week >= 3 && view.week <= 5) {
    prompts.push({
      id: 'pipeline-tip',
      severity: 'tip',
      title: 'Count your pipeline',
      body: 'On-hand inventory is not your only supply. Units already ordered or in transit will arrive — order the gap, not the full target from scratch.',
    })
  }

  const seen = new Set<string>()
  return prompts
    .filter((p) => {
      if (seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
    .slice(0, 4)
}
