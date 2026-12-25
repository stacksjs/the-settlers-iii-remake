import type { Point } from './geometry'
import type { RulesProfile } from './rules'
import type { PlayerView, Session } from './session'
import { footprint } from './context'
import { area, inside } from './geometry'
import { harvestableSite } from './production'

/** A mine's fixed extraction radius, forecast from this player's live survey signs only. */
export function surveyedMineForecast(view: Pick<PlayerView, 'player' | 'width' | 'height' | 'tick' | 'signs' | 'owner' | 'explored'>, rules: RulesProfile, type: string): (site: Point) => boolean {
  const work = rules.buildings.find(rule => rule.id === type)?.workflow
  if (work?.kind !== 'extract' || !work.food) return () => false
  // Capture matching knowledge once per search, rather than scanning all signs
  // again for every candidate in a large or densely surveyed settlement.
  const deposits = new Set(view.signs.filter(sign => sign.good === work.resource && sign.amount > 0 && sign.until > view.tick
    && view.owner[sign.tile] === view.player && view.explored[sign.tile] === 1).map(sign => sign.tile))
  return site => inside(view, site.x, site.y) && area(view, site, work.radius).some(tile => deposits.has(tile))
}

/**
 * Prefer known resources, then legal ground, in the keyboard control's nearest-ring order.
 * A site on the way of a settler who is already walking is passed over while a clear one
 * exists: it is legal now, but an order placed there is refused once he steps onto it,
 * which an online match decides a turn or two after the player chose.
 */
export function findBuildingSite(session: Session, player: number, type: string, origin: Point, prefer?: (site: Point) => boolean): Point | null {
  const map = session.state.map
  const rule = session.rules.buildings.find(b => b.id === type)
  if (!Number.isInteger(origin.x) || !Number.isInteger(origin.y) || !inside(map, origin.x, origin.y) || !rule) return null
  const known = session.state.players.find(p => p.id === player)?.explored
  const mine = rule.workflow.kind === 'extract' && !!rule.workflow.food
  const forecast = mine && known ? surveyedMineForecast(session.view(player), session.rules, type) : null
  // Every tile a walking settler stands on, is entering or still has ahead of him.
  const walked = new Set<number>()
  for (const settler of session.state.settlers.values()) {
    if (settler.inside || (settler.next < 0 && !settler.path.length)) continue
    walked.add(settler.y * map.width + settler.x)
    if (settler.next >= 0) walked.add(settler.next)
    for (const tile of settler.path) walked.add(tile)
  }
  const clear = (x: number, y: number): boolean => !walked.size || footprint(rule, { x, y }).every(p => !walked.has(p.y * map.width + p.x))
  let fallback: Point | null = null, crossed: Point | null = null, clearFallback: Point | null = null
  let nearby: Point | null = null
  const preferred = (x: number, y: number): boolean => {
    if (!inside(map, x, y) || map.owner[y * map.width + x] !== player || session.placement(player, type, x, y)) return false
    const open = clear(x, y)
    fallback ??= { x, y }
    if (open) clearFallback ??= { x, y }
    const wanted = mine ? forecast?.({ x, y }) ?? false : rule.workflow.kind !== 'harvest' || (!!known && harvestableSite(session.context, player, type, x, y, tile => known[tile] === 1))
    if (wanted && !open) crossed ??= { x, y }
    if (!wanted || !open) return false
    nearby ??= { x, y }
    return !prefer || prefer({ x, y })
  }
  const limit = Math.max(origin.x, map.width - 1 - origin.x, origin.y, map.height - 1 - origin.y)
  for (let radius = 0; radius <= limit; radius++) {
    for (let y = Math.max(0, origin.y - radius); y <= Math.min(map.height - 1, origin.y + radius); y++) {
      if (Math.abs(y - origin.y) === radius) {
        for (let x = Math.max(0, origin.x - radius); x <= Math.min(map.width - 1, origin.x + radius); x++) {
          if (preferred(x, y)) return { x, y }
        }
      }
      else {
        for (const x of [origin.x - radius, origin.x + radius]) if (preferred(x, y)) return { x, y }
      }
    }
  }
  // Preserve the nearest productive suggestion if the optional preference cannot be met.
  return nearby ?? crossed ?? clearFallback ?? fallback
}
