import type { Condition } from './mission'
import type { Goods } from './rules'
import type { Session } from './session'
import { add } from './state'

export interface Statistics {
  /**
   * Goods by where they are: lying loose, at doorsteps, waiting as inputs, on sites, stored, in a carrier's hands,
   * aboard a cargo ship or on a donkey. A good belongs to whoever owned it when it was loaded, whoever's vessel carries it.
   */
  stock: Record<'ground' | 'doorstep' | 'input' | 'construction' | 'storage' | 'transit' | 'ship' | 'donkey', Goods>
  /** Piles available for pickup, split by whether a job has claimed them. */
  free: Goods, reserved: Goods
  total: Goods
  produced: Goods, consumed: Goods
  occupations: Record<string, { total: number, working: number }>
  shortages: { building: number, type: string, shortage: string }[]
  /** Progress toward goods goals of the current mission, as reached and required amounts. */
  goals: { objective: string, good: string, have: number, need: number, production?: true }[]
}

/**
 * Derives statistics from world state for one player. Nothing here is stored
 * separately, so the figures cannot drift from the goods and people they count,
 * and other players' goods are never included.
 */
export function statistics(session: Session, player: number): Statistics {
  const { state } = session
  const stock: Statistics['stock'] = { ground: {}, doorstep: {}, input: {}, construction: {}, storage: {}, transit: {}, ship: {}, donkey: {} }, total: Goods = {}
  const free: Goods = {}, reserved: Goods = {}
  for (const s of state.stacks.values()) {
    if (s.owner !== player || !s.amount) continue
    add(stock[s.role === 'output' ? 'doorstep' : s.role], s.good, s.amount)
    add(total, s.good, s.amount)
    if (s.role === 'ground' || s.role === 'output' || s.role === 'storage') {
      add(free, s.good, s.amount - s.reservedOut)
      add(reserved, s.good, s.reservedOut)
    }
  }
  const occupations: Statistics['occupations'] = {}
  for (const s of state.settlers.values()) {
    if (s.owner !== player) continue
    if (s.cargo) { add(stock.transit, s.cargo, 1); add(total, s.cargo, 1) }
    const o = occupations[s.profession] ??= { total: 0, working: 0 }
    o.total++
    if (s.program || s.workplace) o.working++
  }
  for (const ship of state.ships ?? []) for (const item of ship.cargo) if (item.owner === player) { add(stock.ship, item.good, 1); add(total, item.good, 1) }
  for (const d of state.donkeys ?? []) if (d.cargo && (d.cargoOwner ?? d.owner) === player) { add(stock.donkey, d.cargo, 1); add(total, d.cargo, 1) }
  // A mission counts what is on land or in a carrier's hands: goods at sea or on a donkey are not yet delivered.
  const delivered = (good: string): number => (total[good] ?? 0) - (stock.ship[good] ?? 0) - (stock.donkey[good] ?? 0)
  const shortages: Statistics['shortages'] = []
  for (const b of state.buildings.values()) {
    if (b.owner === player && b.shortage && b.shortage !== 'suspended') shortages.push({ building: b.id, type: b.type, shortage: b.shortage })
  }
  const goals: Statistics['goals'] = []
  const ledger = state.ledger[player]
  const mission = state.mission
  if (mission) {
    const open = new Set<string>()
    for (const o of mission.definition.objectives) {
      if (o.player === player && mission.objectives[o.id] === 'open') open.add(o.id)
    }
    if (open.size > 0) {
      const visit = (c: Condition, objective: string): void => {
        if (c.kind === 'goods-at-least' && c.player === player) goals.push({ objective, good: c.good, have: delivered(c.good), need: c.amount })
        if (c.kind === 'goods-produced' && c.player === player) goals.push({ objective, good: c.good, production: true, have: ledger?.produced[c.good] ?? 0, need: c.amount })
        if (c.kind === 'all' || c.kind === 'any') for (const child of c.of) visit(child, objective)
      }
      for (const trigger of mission.definition.triggers) {
        for (const action of trigger.then) {
          if (action.kind === 'complete-objective' && open.has(action.objective)) visit(trigger.when, action.objective)
        }
      }
    }
  }
  return { stock, free, reserved, total, produced: { ...ledger?.produced }, consumed: { ...ledger?.consumed }, occupations, shortages, goals }
}
