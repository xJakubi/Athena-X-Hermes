import type { PlanLimitsResult } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { type CSSProperties, useEffect } from 'react'
import { useNavigate } from 'react-router'

import { Tip } from '@/components/ui/tooltip'
import { onGatewayEvent } from '@/contrib/events'
import { $gateway } from '@/store/gateway'
import { $activeGatewayProfile } from '@/store/profile'
import { $gatewayState } from '@/store/session'

import { $planLimits, allLimits, type PlanLimit } from './plan-limits'
import { USAGE_ROUTE } from './studio-routes'

/** The backend asks Anthropic and GitHub at most every two minutes, however often it is asked itself. */
const EVERY = 3 * 60_000

/** One stretch of the bar: its upper edge is a stream as long as what is left, its name and number stand below. */
function Gauge({ from, limit, onOpen }: { from: string; limit: PlanLimit; onOpen: () => void }) {
  return (
    <Tip
      label={
        <span className="plan-gauge-tip">
          <span>{limit.words}</span>
          <span>{limit.detail}</span>
          {from && <span>{`Last read at ${from}`}</span>}
        </span>
      }
    >
      <button
        aria-label={`${limit.label}: ${limit.words}. Open usage`}
        className="plan-gauge"
        data-stale={from ? '' : undefined}
        data-state={limit.state}
        onClick={onOpen}
        style={{ '--left': limit.left } as CSSProperties}
        type="button"
      >
        <span aria-hidden className="plan-gauge-stream" />
        <span className="plan-gauge-label">{limit.label}</span>
        <span className="plan-gauge-left">{limit.leftText}</span>
      </button>
    </Tip>
  )
}

/** What is left of the Claude and Copilot plans, beside the clock. Each opens its part of the Usage page. */
export function PlanGauges() {
  const connected = useStore($gatewayState) === 'open'
  const profile = useStore($activeGatewayProfile)
  const read = useStore($planLimits)
  const navigate = useNavigate()

  useEffect(() => {
    if (!connected) {
      return
    }

    let gone = false

    const load = () =>
      void $gateway
        .get()
        ?.request<PlanLimitsResult>('usage.plan_limits', { profile }, 60_000)
        // A failed read keeps the last numbers; the backend marks them stale when they get old.
        .then(
          result => !gone && $planLimits.set(result),
          () => undefined
        )

    load()
    const timer = window.setInterval(load, EVERY)
    const off = onGatewayEvent('message.complete', load)
    window.addEventListener('focus', load)

    return () => {
      gone = true
      window.clearInterval(timer)
      window.removeEventListener('focus', load)
      off()
    }
  }, [connected, profile])

  const limits = allLimits(read, Date.now())

  if (!read || !limits.length) {
    return null
  }

  const old = (from: null | number) =>
    from ? new Date(from * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''

  return (
    <div aria-label="Plan limits" className="plan-gauges" role="group">
      {limits.map(limit => {
        const plan = limit.scope === 'copilot' ? read.copilot : read
        const from = plan?.stale ? old(plan.as_of) : ''

        return (
          <Gauge
            from={from}
            key={limit.label}
            limit={limit}
            onOpen={() => navigate(`${USAGE_ROUTE}?show=${limit.scope}`)}
          />
        )
      })}
    </div>
  )
}
