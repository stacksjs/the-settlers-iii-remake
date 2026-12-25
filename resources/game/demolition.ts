import type { Session } from './engine'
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
  const name = locale === 'en' ? session.context.building.get(building.type)!.name : t('building.' + building.type, locale)
  const warned = lastFort(session, player, id)
  let answered = false
  return {
    name, lastFort: warned,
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
