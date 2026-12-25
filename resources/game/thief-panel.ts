import type { PlayerView, RulesProfile } from './engine'

/** Only the owner sees a thief's destination, disguise and last result. */
export function thiefPanel(view?: PlayerView, rules?: RulesProfile) {
  const people = (view?.settlers ?? []).flatMap(p => {
    if (!p.thief || p.owner !== view!.player) return []
    const { health, detected, returning, stealing, target, home } = p.thief
    const atHome = view!.owner[p.y * view!.width + p.x] === p.owner
    const away = !!p.aboard || !!p.inside
    const busy = p.busy || p.action === 'walking'
    const last = view!.events.findLast(e => e.entity === p.id && e.type.startsWith('thief-'))
    const showResult = !busy && !p.cargo && last?.tile === p.y * view!.width + p.x
    const mode = away ? 'away' : p.diagnostic ? 'blocked' : returning ? 'returning'
      : stealing ? 'raiding' : busy ? 'moving' : atHome ? 'home' : 'scouting'
    const tile = returning ? home : target
    const destination = busy && !away ? { x: tile % view!.width, y: Math.floor(tile / view!.width) } : null
    return [{ id: p.id, x: p.x, y: p.y, health, detected, cargo: p.cargo, mode, destination,
      canMove: !away, canRecall: !away && !returning && (busy || !atHome),
      canDismiss: !away && !p.cargo && !busy && atHome,
      result: showResult && last?.type === 'thief-delivered' ? 'delivered' : showResult && last?.type === 'thief-empty' ? 'empty' : '',
    }]
  })
  return { people, canRecall: !!rules?.thiefOrders, health: rules?.thieves?.health ?? 0 }
}
