import type { Session } from './engine'

export type GuardOrder = { action: 'call', role: 'infantry' | 'bowmen' } | { action: 'cancel' | 'release', soldier: number }

/** Only the owner can see the duty roster. A guard outside still occupies a place. */
export function garrisons(session: Session, player: number) {
  const troops = [...session.state.settlers.values()].filter(s => s.owner === player && s.soldier?.garrison)
  return [...session.state.buildings.values()].flatMap(b => {
    if (b.owner !== player || b.phase !== 'active') return []
    const rule = session.context.building.get(b.type)!
    const places = rule.garrison
    if (!places) return []
    const roster = troops.filter(s => s.soldier!.garrison === b.id).map(s => {
      const soldier = s.soldier!, kind = session.context.profession.get(s.profession)!.soldier!
      return {
        id: s.id, profession: s.profession, rank: soldier.rank, health: soldier.health, full: kind.health[soldier.rank - 1]!,
        role: kind.ranged ? 'bowmen' : 'infantry',
        duty: s.inside === b.id ? 'inside' : s.program?.kind === 'garrison' ? 'incoming' : 'outside',
      }
    })
    const inside = roster.filter(s => s.duty === 'inside').length
    const roles = (['infantry', 'bowmen'] as const).map(role => ({
      role, capacity: places[role], assigned: roster.filter(s => s.role === role).length,
    }))
    return [{
      id: b.id, x: b.x, y: b.y, type: b.type, name: rule.name, roster, roles, inside, total: places.infantry + places.bowmen,
      canOrder: !!session.rules.garrisonOrders, refusal: '',
    }]
  }).sort((a, b) => a.inside - b.inside || a.id - b.id)
}
