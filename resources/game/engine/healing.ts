import type { Session } from './session'
import { offsetTile } from './context'
import { soldierMaxHealthFor } from './hardcore'
import { fieldSoldier, healerStaffed, soldierRule } from './military'

/** The military panel and the selected hut read the same live treatment assignments. */
export function observeClinic(session: Session | null, player: number) {
  const wounded: {
    id: number, profession: string, rank: number, health: number, full: number
    treatment: number | undefined, garrison: number, field: boolean, x: number, y: number, aboard: boolean
  }[] = []
  const huts: {
    id: number, type: string, x: number, y: number, radius: number, spot: number
    status: 'paused' | 'building' | 'vacant' | 'cooldown' | 'expected' | 'ready'
    staffed: boolean, cooldown: number, patient: number | undefined
  }[] = []
  if (!session) return { wounded, huts, canOrder: false }
  const { state, context, rules } = session
  for (const s of state.settlers.values()) {
    if (s.owner !== player || !s.soldier) continue
    const { health, rank, treatment, garrison } = s.soldier
    const full = soldierMaxHealthFor(context, s.owner, soldierRule(context, s)!.health[rank - 1]!)
    if (health >= full) continue
    wounded.push({
      id: s.id, profession: s.profession, rank, health, full, treatment, garrison,
      field: fieldSoldier(s), x: s.x, y: s.y, aboard: !!s.aboard,
    })
  }
  if (wounded.length > 1) wounded.sort((a, b) => a.health * b.full - b.health * a.full || a.id - b.id)
  let patients: Map<number, number> | null = null
  if (wounded.length > 0) {
    for (let i = 0; i < wounded.length; i++) {
      const w = wounded[i]!
      if (w.treatment !== undefined) {
        patients ??= new Map()
        patients.set(w.treatment, w.id)
      }
    }
  }
  for (const b of state.buildings.values()) {
    if (b.owner !== player) continue
    const heal = context.building.get(b.type)?.heal
    if (!heal) continue
    const staffed = healerStaffed(context, b)
    const patient = patients?.get(b.id)
    const status = b.suspended ? 'paused' : b.phase !== 'active' ? 'building' : !staffed ? 'vacant' : b.cycle ? 'cooldown' : patient !== undefined ? 'expected' : 'ready'
    huts.push({
      id: b.id, type: b.type, x: b.x, y: b.y, radius: heal.radius, spot: offsetTile(context, b, heal.spot), status, staffed,
      cooldown: b.cycle, patient,
    })
  }
  return { wounded, huts, canOrder: !!rules.healerOrders }
}
