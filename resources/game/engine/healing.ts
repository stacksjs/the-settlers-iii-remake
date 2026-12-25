import type { Session } from './session'
import { offsetTile } from './context'
import { fieldSoldier, healerStaffed, soldierRule } from './military'

/** The military panel and the selected hut read the same live treatment assignments. */
export function observeClinic(session: Session | null, player: number) {
  const wounded = session ? [...session.state.settlers.values()].flatMap(s => {
    if (s.owner !== player || !s.soldier) return []
    const { health, rank, treatment, garrison } = s.soldier
    const full = soldierRule(session.context, s)!.health[rank - 1]!
    if (health >= full) return []
    return [{
      id: s.id, profession: s.profession, rank, health, full, treatment, garrison,
      field: fieldSoldier(s), x: s.x, y: s.y, aboard: !!s.aboard,
    }]
  }).sort((a, b) => a.health * b.full - b.health * a.full || a.id - b.id) : []
  const patients = new Map(wounded.map(s => [s.treatment, s.id]))
  const huts = session ? [...session.state.buildings.values()].flatMap(b => {
    if (b.owner !== player) return []
    const heal = session.context.building.get(b.type)?.heal
    if (!heal) return []
    const staffed = healerStaffed(session.context, b)
    const status = b.suspended ? 'paused' : b.phase !== 'active' ? 'building' : !staffed ? 'vacant' : b.cycle ? 'cooldown' : patients.has(b.id) ? 'expected' : 'ready'
    return [{
      id: b.id, type: b.type, x: b.x, y: b.y, radius: heal.radius, spot: offsetTile(session.context, b, heal.spot), status, staffed,
      cooldown: b.cycle, patient: patients.get(b.id),
    }]
  }) : []
  return { wounded, huts, canOrder: !!session?.rules.healerOrders }
}
