import type { Context } from './context'
import type { Bounds, Point } from './geometry'
import type { BuildingRule } from './rules'
import type { PioneerPlot, Settler } from './state'
import { emit, tileOf } from './context'
import { distance, indexOf, inside, pointOf } from './geometry'
import { enterable, route } from './routing'
import { finish, finishers, start } from './settlers'
import { borders } from './territory'

/** Placement requires the footprint, the protected working space and the entrance. */
export function plotTiles(map: Bounds, rule: BuildingRule, origin: Point): number[] | null {
  if (!inside(map, origin.x, origin.y)) return null
  const tiles = new Set<number>()
  for (const [dx, dy] of [...rule.footprint, ...rule.protected, rule.door]) {
    const x = origin.x + dx, y = origin.y + dy
    if (!inside(map, x, y)) return null
    tiles.add(indexOf(map, x, y))
  }
  return [...tiles]
}

/** Grow from the existing frontier. A new landing must first establish a claim.
 * Each step rechecks live ownership. Unknown tiles wait for the pioneer to explore. */
function advancePlot(ctx: Context, s: Settler, plot: PioneerPlot): string | null {
  const rule = ctx.building.get(plot.building)
  const { map } = ctx.state, player = ctx.state.players[s.owner - 1]!
  if (!rule || rule.id === 'castle' || (rule.civilizations && !rule.civilizations.includes(player.civilization))) return 'Choose a building available to your civilization.'
  const tiles = plotTiles(map, rule, plot)
  if (!tiles) return 'The building does not fit here.'
  const missing = tiles.filter(t => map.owner[t] !== s.owner)
  if (missing.some(t => player.explored[t] && map.owner[t])) return 'Another player owns part of this site.'
  const from = tileOf(ctx, s)
  if (!missing.length) {
    s.plot = plot
    // Step off the construction ground so the assigned pioneer does not block placement.
    if (rule.footprint.some(([dx, dy]) => s.x === plot.x + dx && s.y === plot.y + dy)) {
      const door = indexOf(map, plot.x + rule.door[0], plot.y + rule.door[1])
      if (route(ctx, from, door).ok) start(ctx, s, 'settle', 0, [{ op: 'go', tile: door }])
    }
    emit(ctx, { player: s.owner, type: 'territory', text: `Land claimed for ${rule.name}. Check the site before building.`, tile: tileOf(ctx, plot), entity: s.id })
    return null
  }
  const next = missing.filter(t => player.explored[t] && borders(ctx, s.owner, t) && enterable(ctx, t, 0, t))
    .sort((a, b) => distance(s, pointOf(map, a)) - distance(s, pointOf(map, b)) || a - b)
    .find(t => route(ctx, from, t).ok)
  if (next === undefined) return 'No reachable border on this site. Claim land closer to it first.'
  s.plot = plot
  start(ctx, s, 'claim-site', tileOf(ctx, plot), [
    { op: 'go', tile: next }, { op: 'work', ticks: ctx.rules.territory.pioneerWork },
    { op: 'do', effect: 'pioneer' },
  ])
  return null
}

finishers.set('claim-site', (ctx, s, program, ok) => {
  if (!ok || !s.plot) return
  const error = advancePlot(ctx, s, s.plot)
  if (error) {
    s.diagnostic = error
    emit(ctx, { player: s.owner, type: 'territory', text: error, tile: program.ref, entity: s.id })
  }
})

export function orderClaim(ctx: Context, owner: number, command: Record<string, unknown>): string | null {
  if (!ctx.rules.pioneerSites) return 'These rules do not include site claims.'
  const s = ctx.state.settlers.get(command.settler as number)
  if (!s || s.owner !== owner || s.profession !== 'pioneer' || s.aboard || s.inside || s.cargo || s.workplace) return 'Choose one of your pioneers on land.'
  if (command.type === 'cancel-claim') {
    if (!s.plot) return 'This pioneer has no planned site.'
    if (s.program?.kind === 'claim-site') finish(ctx, s, false, 'Site claim cancelled.')
    delete s.plot
    return null
  }
  if (s.program || s.next >= 0) return 'Wait for this pioneer to finish working.'
  const { building, x, y } = command
  if (typeof building !== 'string' || typeof x !== 'number' || typeof y !== 'number' || !inside(ctx.state.map, x, y)) return 'Choose a building and a site on the map.'
  return advancePlot(ctx, s, { building, x, y })
}
