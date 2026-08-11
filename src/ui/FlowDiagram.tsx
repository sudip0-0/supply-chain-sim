import { useState } from 'react'
import { stageLabel, type SimView, type StageId } from '../engine'
import { stageColor } from './labels'

/** Animated supply-chain flow using in-transit lot data from the view. */
export function FlowDiagram({ view }: { view: SimView }) {
  const nodes = view.stageIds
  const [selected, setSelected] = useState<StageId | null>(null)
  const active = selected && view.stages[selected] ? selected : null

  return (
    <section
      className="flow-diagram"
      data-testid="flow-diagram"
      aria-label="Supply chain flow"
    >
      <h3>Chain flow</h3>
      <div className="flow-track">
        {nodes.map((id, index) => {
          const stage = view.stages[id]!
          const invPct = Math.min(1, stage.inventory / 40)
          const boPct = Math.min(1, stage.backorder / 20)
          const inbound = stage.incomingShipments.reduce((a, b) => a + b, 0)
          const outbound = stage.ordersInTransit.reduce((a, b) => a + b, 0)
          const isSelected = active === id
          return (
            <div key={id} className="flow-node-wrap">
              <button
                type="button"
                className={`flow-node ${stage.isPlayer ? 'is-player' : ''} ${isSelected ? 'is-selected' : ''}`}
                style={{ borderColor: stageColor(id) }}
                aria-expanded={isSelected}
                aria-label={`${stageLabel(id)} details`}
                onClick={() => setSelected(isSelected ? null : id)}
              >
                <strong style={{ color: stageColor(id) }}>
                  {stageLabel(id)}
                  {stage.isPlayer && (
                    <span className="flow-flag" title="You control this stage">
                      you
                    </span>
                  )}
                </strong>
                <div className="flow-meters">
                  <div className="flow-meter" title="Inventory">
                    <span>Inv</span>
                    <div className="flow-bar">
                      <i style={{ width: `${invPct * 100}%`, background: stageColor(id) }} />
                    </div>
                    <em className="mono">{stage.inventory}</em>
                  </div>
                  <div className="flow-meter" title="Backorder">
                    <span>BO</span>
                    <div className="flow-bar warn">
                      <i style={{ width: `${boPct * 100}%` }} />
                    </div>
                    <em className="mono">{stage.backorder}</em>
                  </div>
                </div>
                <div className="flow-lots metrics-sub">
                  <span className="lot-in" style={{ animationDelay: `${index * 80}ms` }}>
                    ← {inbound} in
                  </span>
                  <span className="lot-out" style={{ animationDelay: `${index * 80 + 40}ms` }}>
                    {outbound} out →
                  </span>
                </div>
                <div className="flow-badges">
                  {stage.expedited && (
                    <span className="tag flow-badge" title="This week's order was expedited">
                      ⚡ expedite
                    </span>
                  )}
                  {stage.overtimeUnits > 0 && (
                    <span className="tag flow-badge" title="Factory ran overtime this week">
                      🕒 overtime
                    </span>
                  )}
                  {stage.capacityShortfall > 0 && (
                    <span className="tag flow-badge" title="Orders queued beyond capacity">
                      ⌛ capped
                    </span>
                  )}
                </div>
              </button>
              {index < nodes.length - 1 && (
                <div className="flow-link" aria-hidden>
                  <span className="flow-pulse" />
                </div>
              )}
            </div>
          )
        })}
      </div>

      {active && (
        <div className="flow-detail" data-testid="flow-detail">
          <div className="flow-detail-head">
            <strong style={{ color: stageColor(active) }}>
              {stageLabel(active)}
            </strong>
            <span className="metrics-sub">
              {view.stages[active]!.isPlayer
                ? `you · ${view.stages[active]!.policy} policy`
                : `${view.stages[active]!.policy} policy`}
              {view.stages[active]!.playerName
                ? ` · ${view.stages[active]!.playerName}`
                : ''}
            </span>
          </div>
          <dl className="flow-detail-grid">
            <div>
              <dt>Last demand</dt>
              <dd className="mono">{view.stages[active]!.lastDemand}</dd>
            </div>
            <div>
              <dt>Shipped</dt>
              <dd className="mono">{view.stages[active]!.shipped}</dd>
            </div>
            <div>
              <dt>Received</dt>
              <dd className="mono">{view.stages[active]!.received}</dd>
            </div>
            <div>
              <dt>Order placed</dt>
              <dd className="mono">{view.stages[active]!.orderPlaced}</dd>
            </div>
            <div>
              <dt>Holding cost</dt>
              <dd className="mono">{view.stages[active]!.holdingCost.toFixed(1)}</dd>
            </div>
            <div>
              <dt>Stockout cost</dt>
              <dd className="mono">{view.stages[active]!.stockoutCost.toFixed(1)}</dd>
            </div>
            <div>
              <dt>Ordering cost</dt>
              <dd className="mono">{view.stages[active]!.orderingCost.toFixed(1)}</dd>
            </div>
            <div>
              <dt>Total cost</dt>
              <dd className="mono">{view.stages[active]!.totalCost.toFixed(1)}</dd>
            </div>
            {view.stages[active]!.productionQueue > 0 && (
              <div>
                <dt>Production queue</dt>
                <dd className="mono">{view.stages[active]!.productionQueue}</dd>
              </div>
            )}
            {view.stages[active]!.lostUnits > 0 && (
              <div>
                <dt>Lost units</dt>
                <dd className="mono">{view.stages[active]!.lostUnits}</dd>
              </div>
            )}
          </dl>
          <button
            type="button"
            className="ghost"
            onClick={() => setSelected(null)}
          >
            Close
          </button>
        </div>
      )}
    </section>
  )
}
