import type { Point, RulesProfile, Session } from './engine'
import { area, distance, indexOf, pointOf } from './engine/geometry'
import { boardingParty } from './engine/naval'
import { perceivedRouting } from './engine/perception'
import { enterable, reachableTiles } from './engine/routing'
import { siteProgress } from './site-plan'

export const BOARDING_REACH = 6

const ferryCapacities = new WeakMap<RulesProfile, number>()
function ferryCapacityFor(rules: RulesProfile): number {
  let cap = ferryCapacities.get(rules)
  if (cap === undefined) {
    cap = 15
    for (let i = 0; i < rules.buildings.length; i++) {
      const sy = rules.buildings[i]!.shipyard
      if (sy) { cap = sy.ferryCapacity ?? 15; break }
    }
    ferryCapacities.set(rules, cap)
  }
  return cap
}

export function seats(session: Session, ship: { id?: number, passengers: number[] }): number {
  let reserved = 0
  if (session.rules.ferryCrews && session.state.ships?.length) {
    for (let i = 0; i < session.state.ships.length; i++) {
      const s = session.state.ships[i]!
      if (s.id === ship.id) { reserved = boardingParty(session.context, s).length; break }
    }
  }
  return Math.max(0, ferryCapacityFor(session.rules) - ship.passengers.length - reserved)
}

export function pioneerMuster(session: Session, player: number, shipId: number) {
  const view = session.view(player)
  const ship = view.ships?.find(s => s.id === shipId && s.owner === player && s.kind === 'ferry')
  if (!ship || !session.rules.ferryCrews || ship.sailing || !seats(session, ship)) return null
  const surface = perceivedRouting(session.context, session.state.players[player - 1]!)
  const tile = area(view, ship, BOARDING_REACH)
    .filter(t => view.owner[t] === player && view.explored[t] && enterable(session.context, t, player, -1, surface))
    .sort((a, b) => distance(pointOf(view, a), ship) - distance(pointOf(view, b), ship) || a - b)[0]
  return tile === undefined ? null : { profession: 'pioneer', count: 1, muster: true, ...pointOf(view, tile) }
}

export function pioneersAshore(session: Session | null, player: number) {
  if (!session?.rules.ferryCrews) return []
  const map = session.state.map
  const ashore: { id: number, x: number, y: number, busy: boolean, plot: ReturnType<typeof siteProgress>, home: boolean }[] = []
  for (const s of session.state.settlers.values()) {
    if (s.owner !== player || s.profession !== 'pioneer' || s.aboard || s.inside) continue
    ashore.push({
      id: s.id, x: s.x, y: s.y, busy: !!s.program || s.next >= 0,
      plot: siteProgress(session, s),
      home: map.owner[indexOf(map, s.x, s.y)] === player,
    })
  }
  return ashore
}

/** Only send settlers within boarding range. The engine refuses the whole group if one is too far away. */
export function embarkCandidates(session: Session, player: number, ship: Point & { passengers: number[] }, marked: number[] = [], pioneersOnly = false): number[] {
  const selection = marked.length > 0 ? new Set(marked) : null
  const limit = seats(session, ship)
  if (!limit) return []
  const candidates: { id: number, dist: number }[] = []
  for (const s of session.state.settlers.values()) {
    if (s.owner !== player || s.inside || s.aboard !== undefined || s.cargo) continue
    if (pioneersOnly ? s.profession !== 'pioneer' : (s.profession !== 'pioneer' && !s.soldier && s.profession !== 'geologist')) continue
    if (selection && !selection.has(s.id)) continue
    const dist = distance(s, ship)
    if (dist <= BOARDING_REACH) candidates.push({ id: s.id, dist })
  }
  if (candidates.length > 1) candidates.sort((a, b) => a.dist - b.dist || a.id - b.id)
  const out: number[] = []
  const count = Math.min(limit, candidates.length)
  for (let i = 0; i < count; i++) out.push(candidates[i]!.id)
  return out
}

/** Find a reachable assembly point on known land. Those inside march from the garrison door. */
export function ferryRallyOrder(session: Session, player: number, shipId: number, marked: number[] = []): { x: number, y: number, soldiers: number[] } | { error: string } {
  const view = session.view(player)
  const ship = view.ships?.find(s => s.id === shipId && s.owner === player && s.kind === 'ferry')
  if (!ship) return { error: 'Choose one of your ferries.' }
  if (ship.sailing) return { error: 'Wait for the ferry to stop before rallying soldiers.' }
  const room = seats(session, ship)
  if (!room) return { error: 'The ferry is full.' }
  const selection = new Set(marked)
  const aboard = new Set(view.ships?.flatMap(s => s.passengers))
  const troops = view.settlers.filter(s => s.owner === player && s.rank !== undefined && !s.cargo && !aboard.has(s.id)
    && (!selection.size || selection.has(s.id)))
    .sort((a, b) => Number(!!a.inside) - Number(!!b.inside) || distance(a, ship) - distance(b, ship) || a.id - b.id)
  const guards = new Map(view.buildings.filter(b => b.owner === player && b.garrison).map(b => [b.id, { door: b.door, spare: b.garrison! - 1 }]))
  const available = troops.flatMap(s => {
    if (!s.inside) return [{ id: s.id, from: indexOf(view, s.x, s.y) }]
    const guard = guards.get(s.inside)
    if (!guard || !guard.spare) return []
    guard.spare--
    return [{ id: s.id, from: guard.door }]
  })
  if (!available.length) return { error: selection.size ? 'No marked soldiers can march.' : 'Recruit more soldiers. Each garrison keeps its last guard.' }

  const surface = perceivedRouting(session.context, session.state.players[player - 1]!)
  const allowed = (tile: number) => view.explored[tile] === 1
  const shore = area(view, ship, BOARDING_REACH).filter(t => allowed(t) && enterable(session.context, t, 0, -1, surface))
    .sort((a, b) => distance(pointOf(view, a), ship) - distance(pointOf(view, b), ship))
  const checked = new Set<number>()
  for (const tile of shore) {
    if (checked.has(tile)) continue
    const connected = reachableTiles(session.context, tile, { allowed, surface })
    const soldiers = available.filter(s => connected.has(s.from)).slice(0, room).map(s => s.id)
    if (soldiers.length) return { ...pointOf(view, tile), soldiers }
    for (const t of shore) if (connected.has(t)) checked.add(t)
  }
  return { error: 'No known route to this ferry. Sail closer to a shore your soldiers can reach.' }
}

/** Marked groups survive a crossing, but land orders must leave passengers alone. */
export function ashore(session: Session, soldiers: number[]): number[] {
  return soldiers.filter(id => session.state.settlers.get(id)?.aboard === undefined)
}
