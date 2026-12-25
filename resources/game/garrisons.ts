import type { Session } from './engine'
import type { Settler } from './engine/state'

export type GuardOrder = { action: 'call', role: 'infantry' | 'bowmen' } | { action: 'cancel' | 'release', soldier: number }

/** Only the owner can see the duty roster. A guard outside still occupies a place. */
export function garrisons(session: Session, player: number) {
  const { state, context, rules } = session
  const byBuilding = new Map<number, Settler[]>()
  for (const s of state.settlers.values()) {
    const g = s.owner === player ? s.soldier?.garrison : 0
    if (!g) continue
    let list = byBuilding.get(g)
    if (!list) { list = []; byBuilding.set(g, list) }
    list.push(s)
  }
  const canOrder = !!rules.garrisonOrders
  const out: {
    id: number, x: number, y: number, type: string, name: string
    roster: { id: number, profession: string, rank: number, health: number, full: number, role: 'infantry' | 'bowmen', duty: 'inside' | 'incoming' | 'outside' }[]
    roles: { role: 'infantry' | 'bowmen', capacity: number, assigned: number }[]
    inside: number, total: number, canOrder: boolean, refusal: string
  }[] = []
  for (const b of state.buildings.values()) {
    if (b.owner !== player || b.phase !== 'active') continue
    const rule = context.building.get(b.type)!
    const places = rule.garrison
    if (!places) continue
    const assigned = byBuilding.get(b.id)
    const roster: typeof out[number]['roster'] = []
    let inside = 0, infantry = 0, bowmen = 0
    if (assigned) {
      for (let i = 0; i < assigned.length; i++) {
        const s = assigned[i]!, soldier = s.soldier!, kind = context.profession.get(s.profession)!.soldier!
        const role = kind.ranged ? 'bowmen' : 'infantry'
        const duty = s.inside === b.id ? 'inside' : s.program?.kind === 'garrison' ? 'incoming' : 'outside'
        if (duty === 'inside') inside++
        if (role === 'bowmen') bowmen++
        else infantry++
        roster.push({
          id: s.id, profession: s.profession, rank: soldier.rank, health: soldier.health, full: kind.health[soldier.rank - 1]!,
          role, duty,
        })
      }
    }
    out.push({
      id: b.id, x: b.x, y: b.y, type: b.type, name: rule.name, roster,
      roles: [
        { role: 'infantry', capacity: places.infantry, assigned: infantry },
        { role: 'bowmen', capacity: places.bowmen, assigned: bowmen },
      ],
      inside, total: places.infantry + places.bowmen,
      canOrder, refusal: '',
    })
  }
  if (out.length > 1) out.sort((a, b) => a.inside - b.inside || a.id - b.id)
  return out
}
