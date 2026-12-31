import type { PlayerView, RulesProfile } from '@stacksjs/ts-game-engine/simulation'

/** Only the owner sees a thief's destination, disguise and last result. */
export function thiefPanel(view?: PlayerView, rules?: RulesProfile) {
  const people: {
    id: number, x: number, y: number, health: number, detected: boolean, cargo: string | null
    mode: string, destination: { x: number, y: number } | null
    canMove: boolean, canRecall: boolean, canDismiss: boolean, result: string
  }[] = []
  if (view) {
    const { width, owner, settlers, events, player } = view
    for (let i = 0; i < settlers.length; i++) {
      const p = settlers[i]!
      if (!p.thief || p.owner !== player) continue
      const { health, detected, returning, stealing, target, home } = p.thief
      const atHome = owner[p.y * width + p.x] === player
      const away = !!p.aboard || !!p.inside
      const busy = !!p.busy || p.action === 'walking'
      const last = !busy && !p.cargo ? events.findLast(e => e.entity === p.id && e.type.startsWith('thief-')) : undefined
      const showResult = last?.tile === p.y * width + p.x
      const mode = away ? 'away' : p.diagnostic ? 'blocked' : returning ? 'returning'
        : stealing ? 'raiding' : busy ? 'moving' : atHome ? 'home' : 'scouting'
      const tile = returning ? home : target
      const destination = busy && !away ? { x: tile % width, y: Math.floor(tile / width) } : null
      people.push({
        id: p.id, x: p.x, y: p.y, health, detected, cargo: p.cargo, mode, destination,
        canMove: !away, canRecall: !away && !returning && (busy || !atHome),
        canDismiss: !away && !p.cargo && !busy && atHome,
        result: showResult && last?.type === 'thief-delivered' ? 'delivered' : showResult && last?.type === 'thief-empty' ? 'empty' : '',
      })
    }
  }
  return { people, canRecall: !!rules?.thiefOrders, health: rules?.thieves?.health ?? 0 }
}
