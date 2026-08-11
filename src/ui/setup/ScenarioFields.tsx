import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  activeStages,
  ALLOCATION_RULES,
  DEMAND_PATTERNS,
  POLICIES,
  retailerIds,
  stageLabel,
  STOCKOUT_MODELS,
  VISIBILITY_MODES,
  type AllocationRule,
  type DemandPattern,
  type PolicyKind,
  type StageId,
} from '../../engine'
import {
  ALLOCATION_LABELS,
  DEMAND_PATTERN_LABELS,
  POLICY_LABELS,
  VISIBILITY_LABELS,
  type ScenarioForm,
} from '../labels'
import { DemandSparkline } from '../DemandSparkline'
import { stageColor } from '../labels'
import { demandsFromForm, type AppMode } from '../scenario'

function Accordion({
  title,
  open,
  onToggle,
  children,
}: {
  title: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section className="setup-section">
      <button
        type="button"
        className="setup-section-toggle"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span>{title}</span>
        <span aria-hidden>{open ? '−' : '+'}</span>
      </button>
      {open && <div className="setup-section-body">{children}</div>}
    </section>
  )
}

function CustomDemandEditor({
  form,
  setForm,
}: {
  form: ScenarioForm
  setForm: (next: ScenarioForm) => void
}) {
  const ids = retailerIds(form.retailerCount)
  const [active, setActive] = useState(ids[0] ?? 'retailer-1')

  const series =
    form.customDemands[active] ??
    Array.from({ length: form.horizon }, () => form.baseDemand)

  const setWeek = (week: number, value: number) => {
    const next = [...series]
    while (next.length < form.horizon) next.push(form.baseDemand)
    next[week] = Math.max(0, Math.round(value))
    setForm({
      ...form,
      customDemands: { ...form.customDemands, [active]: next.slice(0, form.horizon) },
    })
  }

  const maxValue = Math.max(1, ...series, form.steppedDemand * 2)
  const w = 300
  const h = 90
  const xForWeek = (week: number) => (week / Math.max(1, form.horizon - 1)) * w
  const yForValue = (value: number) =>
    h - (Math.max(0, value) / maxValue) * (h - 10) - 5

  const svgRef = useRef<SVGSVGElement | null>(null)
  const draggingRef = useRef(false)

  // Drag-to-shape: pointer events on the SVG map x→week, y→value.
  const applyPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
    const week = Math.min(
      form.horizon - 1,
      Math.max(0, Math.round(x * (form.horizon - 1))),
    )
    setWeek(week, Math.round((1 - y) * maxValue))
  }

  return (
    <div className="custom-demand-editor">
      {ids.length > 1 && (
        <div className="debrief-tabs">
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              className={active === id ? 'primary' : 'ghost'}
              onClick={() => setActive(id)}
            >
              {stageLabel(id)}
            </button>
          ))}
        </div>
      )}
      <p className="metrics-sub">
        Drag on the chart to shape demand; fine-tune in the grid below.
      </p>
      <svg
        ref={svgRef}
        className="demand-editor-svg"
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        style={{ maxWidth: w, touchAction: 'none' }}
        role="img"
        aria-label="Drag to edit weekly demand"
        onPointerDown={(e) => {
          draggingRef.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          applyPointer(e.clientX, e.clientY)
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) applyPointer(e.clientX, e.clientY)
        }}
        onPointerUp={() => {
          draggingRef.current = false
        }}
        onPointerCancel={() => {
          draggingRef.current = false
        }}
      >
        <rect
          x={0}
          y={0}
          width={w}
          height={h}
          fill="transparent"
          style={{ cursor: 'crosshair' }}
        />
        <polyline
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.5"
          points={series.map((v, week) => `${xForWeek(week)},${yForValue(v)}`).join(' ')}
        />
        {series.map((v, week) => (
          <circle
            key={week}
            cx={xForWeek(week)}
            cy={yForValue(v)}
            r={week === 0 || week === form.horizon - 1 ? 0 : 3.5}
            fill="var(--accent)"
            style={{ cursor: 'grab' }}
          />
        ))}
      </svg>
      <div className="custom-demand-grid">
        {Array.from({ length: form.horizon }, (_, week) => (
          <label key={week} className="field compact">
            <span>W{week + 1}</span>
            <input
              type="number"
              min={0}
              value={series[week] ?? form.baseDemand}
              onChange={(e) => setWeek(week, Number(e.target.value))}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

export function ScenarioFields({
  form,
  setForm,
  mode,
  readOnly = false,
}: {
  form: ScenarioForm
  setForm: (next: ScenarioForm) => void
  mode: AppMode
  readOnly?: boolean
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({
    rounds: true,
    delays: true,
    demand: true,
    costs: false,
    capacity: false,
    inventory: false,
    fulfillment: false,
    npc: mode !== 'compare',
    seats: mode === 'session' || mode === 'online',
  })

  useEffect(() => {
    if (mode === 'session' || mode === 'online') {
      setOpen((o) => ({ ...o, seats: true }))
    }
    if (mode !== 'compare') {
      setOpen((o) => ({ ...o, npc: true }))
    }
  }, [mode])

  const set =
    (key: keyof ScenarioForm) =>
    (value: string | number | boolean) => {
      if (readOnly) return
      setForm({ ...form, [key]: value })
    }

  const playableRoles = activeStages(form.retailerCount)
  const totalLead = form.orderLeadTime + form.shippingLeadTime

  const toggleHuman = (role: StageId) => {
    if (readOnly) return
    const has = form.humanRoles.includes(role)
    const humanRoles = has
      ? form.humanRoles.filter((r) => r !== role)
      : [...form.humanRoles, role]
    setForm({ ...form, humanRoles })
  }

  const setStagePolicy = (role: StageId, policy: PolicyKind) => {
    if (readOnly) return
    setForm({
      ...form,
      stagePolicies: { ...form.stagePolicies, [role]: policy },
      autoPolicy: role === 'factory' ? policy : form.autoPolicy,
    })
  }

  const toggle = (key: string) =>
    setOpen((o) => ({ ...o, [key]: !o[key] }))

  return (
    <div className={`scenario-fields ${readOnly ? 'is-readonly' : ''}`}>
      {mode === 'play' && (
        <label className="field">
          <span>Your role</span>
          <select
            disabled={readOnly}
            value={
              playableRoles.includes(form.playerRole)
                ? form.playerRole
                : 'retailer-1'
            }
            onChange={(e) => set('playerRole')(e.target.value as StageId)}
          >
            {playableRoles.map((role) => (
              <option key={role} value={role}>
                {stageLabel(role)}
              </option>
            ))}
          </select>
        </label>
      )}

      <Accordion
        title="Rounds & pacing"
        open={!!open.rounds}
        onToggle={() => toggle('rounds')}
      >
        <div className="scenario-grid">
          <label className="field">
            <span>Rounds</span>
            <input
              type="number"
              min={5}
              max={100}
              disabled={readOnly}
              value={form.horizon}
              onChange={(e) => set('horizon')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Turn timer (sec)</span>
            <input
              type="number"
              min={0}
              max={600}
              disabled={readOnly}
              value={form.turnTimerSeconds}
              onChange={(e) => set('turnTimerSeconds')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Seed</span>
            <input
              type="number"
              min={1}
              disabled={readOnly}
              value={form.seed}
              onChange={(e) => set('seed')(Number(e.target.value))}
            />
          </label>
          {mode === 'compare' && (
            <label className="field">
              <span>Monte Carlo runs</span>
              <input
                type="number"
                min={1}
                max={200}
                disabled={readOnly}
                value={form.monteCarloRuns}
                onChange={(e) => set('monteCarloRuns')(Number(e.target.value))}
              />
            </label>
          )}
          <label className="field checkbox">
            <span>Teaching mode</span>
            <input
              type="checkbox"
              disabled={readOnly}
              checked={form.teachingMode}
              onChange={(e) => set('teachingMode')(e.target.checked)}
            />
          </label>
        </div>
      </Accordion>

      <Accordion
        title="Fulfilment delays"
        open={!!open.delays}
        onToggle={() => toggle('delays')}
      >
        <div className="scenario-grid">
          <label className="field">
            <span>Order delay</span>
            <input
              type="number"
              min={0}
              max={10}
              disabled={readOnly}
              value={form.orderLeadTime}
              onChange={(e) => set('orderLeadTime')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Shipping delay</span>
            <input
              type="number"
              min={0}
              max={10}
              disabled={readOnly}
              value={form.shippingLeadTime}
              onChange={(e) => set('shippingLeadTime')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Lead-time jitter</span>
            <input
              type="number"
              min={0}
              max={5}
              step={1}
              disabled={readOnly}
              value={form.leadTimeJitter}
              onChange={(e) => set('leadTimeJitter')(Number(e.target.value))}
            />
          </label>
        </div>
        <p className="metrics-sub">
          Total lead time {totalLead} week{totalLead === 1 ? '' : 's'} (drives
          base-stock targets).
        </p>
      </Accordion>

      <Accordion
        title="Customer demand"
        open={!!open.demand}
        onToggle={() => toggle('demand')}
      >
        <div className="scenario-grid">
          <label className="field">
            <span>Pattern</span>
            <select
              disabled={readOnly}
              value={form.demandPattern}
              onChange={(e) =>
                set('demandPattern')(e.target.value as DemandPattern)
              }
            >
              {DEMAND_PATTERNS.map((p) => (
                <option key={p} value={p}>
                  {DEMAND_PATTERN_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Base → stepped</span>
            <div className="inline-pair">
              <input
                type="number"
                disabled={readOnly}
                value={form.baseDemand}
                onChange={(e) => set('baseDemand')(Number(e.target.value))}
              />
              <input
                type="number"
                disabled={readOnly}
                value={form.steppedDemand}
                onChange={(e) => set('steppedDemand')(Number(e.target.value))}
              />
            </div>
          </label>
          <label className="field">
            <span>Step week</span>
            <input
              type="number"
              min={0}
              disabled={readOnly}
              value={form.stepWeek}
              onChange={(e) => set('stepWeek')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Noise σ</span>
            <input
              type="number"
              min={0}
              step={0.1}
              disabled={readOnly}
              value={form.demandNoise}
              onChange={(e) => set('demandNoise')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>AR(1) ρ</span>
            <input
              type="number"
              min={-1}
              max={1}
              step={0.05}
              disabled={readOnly}
              value={form.demandRho}
              onChange={(e) => set('demandRho')(Number(e.target.value))}
            />
          </label>
          {form.demandPattern === 'spike' && (
            <>
              <label className="field">
                <span>Spike week</span>
                <input
                  type="number"
                  min={0}
                  disabled={readOnly}
                  value={form.spikeWeek}
                  onChange={(e) => set('spikeWeek')(Number(e.target.value))}
                />
              </label>
              <label className="field">
                <span>Spike amplitude</span>
                <input
                  type="number"
                  min={0}
                  disabled={readOnly}
                  value={form.spikeAmplitude}
                  onChange={(e) =>
                    set('spikeAmplitude')(Number(e.target.value))
                  }
                />
              </label>
            </>
          )}
          {form.demandPattern === 'seasonal' && (
            <>
              <label className="field">
                <span>Period</span>
                <input
                  type="number"
                  min={2}
                  disabled={readOnly}
                  value={form.seasonalPeriod}
                  onChange={(e) =>
                    set('seasonalPeriod')(Number(e.target.value))
                  }
                />
              </label>
              <label className="field">
                <span>Amplitude</span>
                <input
                  type="number"
                  min={0}
                  disabled={readOnly}
                  value={form.seasonalAmplitude}
                  onChange={(e) =>
                    set('seasonalAmplitude')(Number(e.target.value))
                  }
                />
              </label>
            </>
          )}
          <label className="field">
            <span>Retailers</span>
            <select
              disabled={readOnly}
              value={form.retailerCount}
              onChange={(e) => set('retailerCount')(Number(e.target.value))}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={3}>3</option>
            </select>
          </label>
        </div>
        {form.demandPattern === 'custom' ? (
          !readOnly && <CustomDemandEditor form={form} setForm={setForm} />
        ) : (
          <div className="demand-preview">
            <span className="metrics-sub">Preview (per retailer)</span>
            <div className="demand-preview-row">
              {retailerIds(form.retailerCount).map((id) => {
                const series = demandsFromForm(form)[id] ?? []
                return (
                  <div key={id} className="demand-preview-item">
                    <span
                      className="metrics-sub"
                      style={{ color: stageColor(id) }}
                    >
                      {stageLabel(id)}
                    </span>
                    <DemandSparkline series={series} stroke={stageColor(id)} />
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </Accordion>

      <Accordion
        title="Information & fulfillment"
        open={!!open.fulfillment}
        onToggle={() => toggle('fulfillment')}
      >
        <div className="scenario-grid">
          <label className="field">
            <span>Information sharing</span>
            <select
              disabled={readOnly}
              value={form.visibility}
              onChange={(e) =>
                set('visibility')(e.target.value as ScenarioForm['visibility'])
              }
            >
              {VISIBILITY_MODES.map((v) => (
                <option key={v} value={v}>
                  {VISIBILITY_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Stockout model</span>
            <select
              disabled={readOnly}
              value={form.stockoutModel}
              onChange={(e) =>
                set('stockoutModel')(
                  e.target.value as ScenarioForm['stockoutModel'],
                )
              }
            >
              {STOCKOUT_MODELS.map((m) => (
                <option key={m} value={m}>
                  {m === 'backorder' ? 'Backorder' : 'Lost sales'}
                </option>
              ))}
            </select>
          </label>
          {form.stockoutModel === 'lostSales' && (
            <label className="field">
              <span>Lost fraction</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                disabled={readOnly}
                value={form.lostSalesFraction}
                onChange={(e) =>
                  set('lostSalesFraction')(Number(e.target.value))
                }
              />
            </label>
          )}
        </div>
        <p className="metrics-sub">
          Sharing lets upstream stages order from real customer demand;
          lost-sales turns unmet demand into lost customers instead of
          backorders.
        </p>
      </Accordion>

      <Accordion
        title="Costs"
        open={!!open.costs}
        onToggle={() => toggle('costs')}
      >
        <div className="scenario-grid">
          <label className="field">
            <span>Holding / unit</span>
            <input
              type="number"
              min={0}
              step={0.1}
              disabled={readOnly}
              value={form.holdingCostPerUnit}
              onChange={(e) =>
                set('holdingCostPerUnit')(Number(e.target.value))
              }
            />
          </label>
          <label className="field">
            <span>Stockout / unit</span>
            <input
              type="number"
              min={0}
              step={0.1}
              disabled={readOnly}
              value={form.stockoutCostPerUnit}
              onChange={(e) =>
                set('stockoutCostPerUnit')(Number(e.target.value))
              }
            />
          </label>
          <label className="field">
            <span>Order cost fixed</span>
            <input
              type="number"
              min={0}
              step={0.1}
              disabled={readOnly}
              value={form.orderCostFixed}
              onChange={(e) => set('orderCostFixed')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Order cost / unit</span>
            <input
              type="number"
              min={0}
              step={0.1}
              disabled={readOnly}
              value={form.orderCostPerUnit}
              onChange={(e) => set('orderCostPerUnit')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Overtime cost / unit</span>
            <input
              type="number"
              min={0}
              step={0.1}
              disabled={readOnly}
              value={form.overtimeCostPerUnit}
              onChange={(e) =>
                set('overtimeCostPerUnit')(Number(e.target.value))
              }
            />
          </label>
          <label className="field">
            <span>Expedite cost / unit</span>
            <input
              type="number"
              min={0}
              step={0.1}
              disabled={readOnly}
              value={form.expediteCostPerUnit}
              onChange={(e) =>
                set('expediteCostPerUnit')(Number(e.target.value))
              }
            />
          </label>
        </div>
      </Accordion>

      <Accordion
        title="Capacity"
        open={!!open.capacity}
        onToggle={() => toggle('capacity')}
      >
        <div className="scenario-grid">
          <label className="field">
            <span>Factory capacity</span>
            <input
              type="number"
              min={0}
              max={500}
              placeholder="∞"
              disabled={readOnly}
              value={form.factoryCapacity}
              onChange={(e) => set('factoryCapacity')(e.target.value)}
            />
          </label>
          <label className="field checkbox">
            <span>Overtime allowed</span>
            <input
              type="checkbox"
              disabled={readOnly}
              checked={form.overtimeEnabled}
              onChange={(e) => set('overtimeEnabled')(e.target.checked)}
            />
          </label>
          <label className="field">
            <span>Allocation</span>
            <select
              disabled={readOnly}
              value={form.allocationRule}
              onChange={(e) =>
                set('allocationRule')(e.target.value as AllocationRule)
              }
            >
              {ALLOCATION_RULES.map((rule) => (
                <option key={rule} value={rule}>
                  {ALLOCATION_LABELS[rule]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Accordion>

      <Accordion
        title="Inventory"
        open={!!open.inventory}
        onToggle={() => toggle('inventory')}
      >
        <div className="scenario-grid">
          <label className="field">
            <span>Initial inventory</span>
            <input
              type="number"
              min={0}
              disabled={readOnly}
              value={form.initialInventory}
              onChange={(e) => set('initialInventory')(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Safety buffer</span>
            <input
              type="number"
              min={0}
              disabled={readOnly}
              value={form.safetyBuffer}
              onChange={(e) => set('safetyBuffer')(Number(e.target.value))}
            />
          </label>
        </div>
      </Accordion>

      {mode !== 'compare' && (
        <Accordion
          title="NPC policies"
          open={!!open.npc}
          onToggle={() => toggle('npc')}
        >
          <div className="scenario-grid">
            <label className="field">
              <span>Default / fill-all</span>
              <select
                disabled={readOnly}
                value={form.autoPolicy}
                onChange={(e) => {
                  const policy = e.target.value as PolicyKind
                  const stagePolicies = Object.fromEntries(
                    playableRoles.map((id) => [id, policy]),
                  )
                  setForm({ ...form, autoPolicy: policy, stagePolicies })
                }}
              >
                {POLICIES.map((policy) => (
                  <option key={policy} value={policy}>
                    {POLICY_LABELS[policy]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>MA window</span>
              <input
                type="number"
                min={1}
                max={20}
                disabled={readOnly}
                value={form.maWindow}
                onChange={(e) => set('maWindow')(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span>Smoothing α</span>
              <input
                type="number"
                min={0.01}
                max={1}
                step={0.05}
                disabled={readOnly}
                value={form.smoothingAlpha}
                onChange={(e) => set('smoothingAlpha')(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span>Batch size (s,S)</span>
              <input
                type="number"
                min={1}
                max={100}
                disabled={readOnly}
                value={form.batchSize}
                onChange={(e) => set('batchSize')(Number(e.target.value))}
              />
            </label>
          </div>
          <ul className="seat-list">
            {playableRoles.map((role) => (
              <li key={role}>
                <span>{stageLabel(role)}</span>
                <select
                  disabled={readOnly}
                  value={form.stagePolicies[role] ?? form.autoPolicy}
                  onChange={(e) =>
                    setStagePolicy(role, e.target.value as PolicyKind)
                  }
                >
                  {POLICIES.map((policy) => (
                    <option key={policy} value={policy}>
                      {POLICY_LABELS[policy]}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </Accordion>
      )}

      {(mode === 'session' || mode === 'online') && (
        <Accordion
          title="Human seats"
          open={!!open.seats}
          onToggle={() => toggle('seats')}
        >
          <p className="metrics-sub">
            {mode === 'online'
              ? 'Check roles for online players. Host creates the room; others claim seats.'
              : 'Check roles for people at the table. Pass the device each turn.'}
          </p>
          <ul className="seat-list">
            {playableRoles.map((role) => (
              <li key={role}>
                <label className="seat-check">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={form.humanRoles.includes(role)}
                    onChange={() => toggleHuman(role)}
                  />
                  <span>{stageLabel(role)}</span>
                </label>
                {form.humanRoles.includes(role) && (
                  <input
                    type="text"
                    className="name-input"
                    placeholder="Player name"
                    disabled={readOnly}
                    value={form.playerNames[role] ?? ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        playerNames: {
                          ...form.playerNames,
                          [role]: e.target.value,
                        },
                      })
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        </Accordion>
      )}
    </div>
  )
}
