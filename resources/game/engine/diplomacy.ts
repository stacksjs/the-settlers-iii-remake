import type { Context } from './context'
import type { DiplomaticStatus, State } from './state'
import { emit } from './context'

export const diplomacyKey = (a: number, b: number): string => a < b ? `${a}:${b}` : `${b}:${a}`

/** Current diplomatic relation between two players. Absent entries default to 'war' for backwards compatibility. */
export function relation(state: State, a: number, b: number): DiplomaticStatus {
  if (a === b) return 'ally'
  return state.diplomacy?.[diplomacyKey(a, b)] ?? 'war'
}

export const allied = (state: State, a: number, b: number): boolean => a === b || relation(state, a, b) === 'ally'
export const hostile = (state: State, a: number, b: number): boolean => a !== b && relation(state, a, b) === 'war'

/** Sets diplomatic status between the issuing player and another player. */
export function setDiplomacy(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const target = value.target
  const status = value.status
  if (!Number.isInteger(target) || (target as number) < 1 || (target as number) > ctx.state.players.length || target === player) return 'Choose another player.'
  if (status !== 'war' && status !== 'peace' && status !== 'ally') return 'Diplomacy status must be war, peace, or ally.'
  const key = diplomacyKey(player, target as number)
  const prev = relation(ctx.state, player, target as number)
  ;(ctx.state.diplomacy ??= {})[key] = status
  if (prev !== status) {
    const p1 = ctx.state.players.find(p => p.id === player)!.name
    const p2 = ctx.state.players.find(p => p.id === target)!.name
    emit(ctx, { player, type: 'diplomacy', text: `Relations with ${p2} changed to ${status}` })
    emit(ctx, { player: target as number, type: 'diplomacy', text: `Relations with ${p1} changed to ${status}` })
    // Interrupt active human-to-human trade routes targeting a newly hostile player cleanly.
    if (status === 'war') {
      for (const b of ctx.state.buildings.values()) {
        if (!b.tradeRoute?.targetBuilding) continue
        const dest = ctx.state.buildings.get(b.tradeRoute.targetBuilding)
        if (!dest) continue
        if ((b.owner === player && dest.owner === target) || (b.owner === target && dest.owner === player)) {
          b.tradeRoute.paused = true
          emit(ctx, { player: b.owner, type: 'trade-interrupted', text: 'Overland trade route paused due to war', entity: b.id })
        }
      }
      for (const ship of ctx.state.ships ?? []) {
        if (!ship.route) continue
        const to = ctx.state.buildings.get(ship.route.toHarbor)
        if (to && ((ship.owner === player && to.owner === target) || (ship.owner === target && to.owner === player))) {
          if (ship.route.leg === 'to-dest' || ship.route.leg === 'unload') ship.route.leg = 'to-origin'
          else delete ship.route
          ship.path = []
          emit(ctx, { player: ship.owner, type: 'trade-interrupted', text: 'Sea trade route interrupted due to war', entity: ship.id })
        }
      }
    }
  }
  return null
}
