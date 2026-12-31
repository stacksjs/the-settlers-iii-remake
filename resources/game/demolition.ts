import type { Session } from '@stacksjs/ts-game-engine/simulation'
import { t, type SupportedLocale } from './i18n'

/** Only a completed military building keeps a settlement in play. */
function lastFort(session: Session, player: number, id: number): boolean {
  const target = session.state.buildings.get(id)
  if (!target || target.phase !== 'active' || !session.context.building.get(target.type)?.military) return false
  for (const other of session.state.buildings.values()) {
    if (other.owner === player && other.id !== id && other.phase === 'active' && session.context.building.get(other.type)?.military)
      return false
  }
  return true
}

/** A one-use order for the building shown when confirmation opened. */
export function prepareDemolition(
  current: () => Session | null, player: number, id: number, send: (id: number) => string | null,
  source: 'local' | 'live-seat' = 'local', locale: SupportedLocale = 'en',
) {
  const session = current(), building = session?.state.buildings.get(id)
  if (!session || !building || building.owner !== player || building.type === 'castle') return null
  const rule = session.context.building.get(building.type)!
  const name = locale === 'en' ? rule.name : t('building.' + building.type, locale)
  const warned = lastFort(session, player, id)
  const [num, den] = session.rules.demolition.refundFraction
  const basis = building.phase === 'active' ? rule.cost : building.used
  const refund: { good: string, amount: number }[] = []
  for (const [good, n] of Object.entries(basis)) {
    const amount = Math.floor(n * num / den)
    if (amount > 0) refund.push({ good, amount })
  }
  const producedGoods = new Set<string>()
  const wf = rule.workflow
  if (wf.kind === 'process' || wf.kind === 'extract' || wf.kind === 'harvest' || wf.kind === 'craft') {
    if ('outputs' in wf && wf.outputs) for (const g of Object.keys(wf.outputs)) producedGoods.add(g)
    if ('output' in wf && typeof wf.output === 'string') producedGoods.add(wf.output)
    if ('resource' in wf && typeof wf.resource === 'string') producedGoods.add(wf.resource)
  }
  const downstreamSet = new Set<string>()
  if (producedGoods.size > 0) {
    for (const other of session.state.buildings.values()) {
      if (other.owner !== player || other.id === id || other.phase !== 'active') continue
      const oRule = session.context.building.get(other.type)
      const oWf = oRule?.workflow
      if (oWf && 'inputs' in oWf && oWf.inputs) {
        for (const inp of Object.keys(oWf.inputs)) {
          if (producedGoods.has(inp)) { downstreamSet.add(oRule!.name); break }
        }
      }
    }
  }
  const territoryAtRisk = !!rule.military && building.phase === 'active'
  const downstreamConsumers = [...downstreamSet]
  let answered = false
  return {
    name, lastFort: warned, refund, territoryAtRisk, downstreamConsumers,
    confirm(): string | null {
      if (answered) return t('demolition.answered', locale)
      answered = true
      const latest = current(), target = latest?.state.buildings.get(id)
      // A controller stays bound to one match. Each verified turn replaces
      // the seat view, but a building keeps its ID, type and location.
      const sameSeat = source === 'live-seat' && session.identity.content.digest === 'seat-view'
        && latest?.identity.content.digest === 'seat-view' && latest.state.tick >= session.state.tick
        && target?.type === building.type && target.x === building.x && target.y === building.y
      if (!latest || target?.owner !== player || (!sameSeat && (latest !== session || target !== building)))
        return t('demolition.gone', locale)
      if (!warned && lastFort(latest, player, id)) return t('demolition.changed', locale)
      return send(id)
    },
  }
}
