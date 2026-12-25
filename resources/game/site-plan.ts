import type { Point, Session } from './engine'
import type { Offset } from './engine/rules'
import type { Settler } from './engine/state'
import { area, distance, indexOf, inside, neighbours, pointOf } from './engine/geometry'
import { perceivedRouting } from './engine/perception'
import { plotTiles } from './engine/site-claim'

/** Suggest a site on this pioneer's frontier. Unexplored ground remains uncertain.
 * The ordinary build order makes the final decision once all the land is owned. */
export function suggestedPlot(session: Session, me: number, settler: number, building: string): Point | null {
  const { context: ctx } = session, s = session.state.settlers.get(settler)
  const rule = ctx.building.get(building), player = session.state.players[me - 1]
  if (!session.rules.pioneerSites || !s || !player || s.owner !== me || s.profession !== 'pioneer' || s.aboard || s.inside
    || !rule || rule.id === 'castle' || (rule.civilizations && !rule.civilizations.includes(player.civilization))) return null
  const surface = perceivedRouting(ctx, player)
  if (!surface) return null
  const view = session.view(me)
  const occupied = new Set(view.settlers.filter(p => !p.aboard && !p.inside && p.id !== settler).map(p => indexOf(view, p.x, p.y)))
  for (const pile of [...view.stacks, ...(view.remembered?.stacks ?? [])]) if (!('building' in pile) || !pile.building) occupied.add(pile.tile)
  const reserved = new Set<number>()
  for (const b of [...view.buildings, ...(view.remembered?.buildings ?? [])]) {
    for (const [dx, dy] of ctx.building.get(b.type)!.protected) reserved.add(indexOf(view, b.x + dx, b.y + dy))
  }
  let best: Point | null = null, score = -Infinity
  for (const center of area(view, s, 12)) {
    if (!view.explored[center] || (rule.ground && !rule.ground.includes(surface.terrain(center).id))) continue
    const at = pointOf(view, center), tiles = plotTiles(view, rule, at)
    if (!tiles || !tiles.some(t => view.owner[t] === me)) continue
    const tile = ([dx, dy]: Offset) => indexOf(view, at.x + dx, at.y + dy)
    if (tiles.some(t => view.explored[t] && ((view.owner[t] && view.owner[t] !== me) || surface.building(t)
      || !surface.terrain(t).walkable || surface.object(t)?.blocks))) continue
    if (rule.footprint.map(tile).some(t => {
      if (!view.explored[t]) return false
      const terrain = surface.terrain(t)
      return occupied.has(t) || reserved.has(t) || surface.object(t)
        || !(rule.footprintGround ? rule.footprintGround.includes(terrain.id) : terrain.buildable || rule.ground?.includes(terrain.id))
    })) continue
    if (rule.footprintGround && [...rule.protected, ...(rule.groundBorder ?? [])].some(([dx, dy]) => {
      const t = tile([dx, dy])
      return inside(view, at.x + dx, at.y + dy) && view.explored[t] && !rule.footprintGround!.includes(surface.terrain(t).id)
    })) continue
    if (rule.coastal && !area(view, at, rule.coast ?? 12).some(t => view.explored[t] && surface.terrain(t).water)) continue
    const owned = tiles.filter(t => view.owner[t] === me).length
    if (owned < tiles.length && !tiles.some(t => view.explored[t] && !view.owner[t] && neighbours(view, t).some(n => view.owner[n] === me))) continue
    const known = tiles.filter(t => view.explored[t]).length
    const rating = owned * 4 + known - distance(s, at)
    if (rating > score) { score = rating; best = at }
  }
  return best
}

export function siteProgress(session: Session, s: Settler) {
  const plot = s.plot
  if (!plot) return null
  const rule = session.context.building.get(plot.building)!
  const { map } = session.state, player = session.state.players[s.owner - 1]!
  const tiles = plotTiles(map, rule, plot)!
  const owned = tiles.filter(t => map.owner[t] === s.owner).length
  const unknown = tiles.filter(t => !player.explored[t]).length
  const error = owned === tiles.length ? session.placement(s.owner, rule.id, plot.x, plot.y) : null
  return {
    ...plot, name: rule.name, total: tiles.length, owned, unknown, error,
    ready: owned === tiles.length && !error, claiming: s.program?.kind === 'claim-site',
  }
}
