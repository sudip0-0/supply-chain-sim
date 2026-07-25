import { stageLabel, type SimView } from '../engine'
import { stageColor } from './labels'

/** Animated supply-chain flow using in-transit lot data from the view. */
export function FlowDiagram({ view }: { view: SimView }) {
  const nodes = view.stageIds
  return (
    <section className="flow-diagram" data-testid="flow-diagram" aria-label="Supply chain flow">
      <h3>Chain flow</h3>
      <div className="flow-track">
        {nodes.map((id, index) => {
          const stage = view.stages[id]!
          const invPct = Math.min(1, stage.inventory / 40)
          const boPct = Math.min(1, stage.backorder / 20)
          const inbound = stage.incomingShipments.reduce((a, b) => a + b, 0)
          const outbound = stage.ordersInTransit.reduce((a, b) => a + b, 0)
          return (
            <div key={id} className="flow-node-wrap">
              <div
                className={`flow-node ${stage.isPlayer ? 'is-player' : ''}`}
                style={{ borderColor: stageColor(id) }}
              >
                <strong style={{ color: stageColor(id) }}>{stageLabel(id)}</strong>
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
              </div>
              {index < nodes.length - 1 && (
                <div className="flow-link" aria-hidden>
                  <span className="flow-pulse" />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
