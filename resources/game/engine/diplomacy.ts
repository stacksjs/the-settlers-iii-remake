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

const RANK: Record<DiplomaticStatus, number> = { war: 0, peace: 1, ally: 2 }
/** The key of one player's standing offer to another. Unlike a relation, an offer has a direction. */
export const offerKey = (from: number, to: number): string => `${from}>${to}`

/**
 * Sets diplomatic status between the issuing player and another player.
 *
 * Where the rules ask for mutual consent, only a step toward war takes effect
 * on one player's word. A step toward peace or alliance is an offer: it stands
 * until the other player offers the same or more, and then the relation becomes
 * the lesser of the two offers. Declaring war, or asking for no more than the
 * relation already is, withdraws the issuer's offer. A player who issues no
 * diplomacy orders, such as a computer player, therefore never becomes an ally.
 */
export function setDiplomacy(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const target = value.target
  const status = value.status
  if (!Number.isInteger(target) || (target as number) < 1 || (target as number) > ctx.state.players.length || target === player) return 'Choose another player.'
  if (status !== 'war' && status !== 'peace' && status !== 'ally') return 'Diplomacy status must be war, peace, or ally.'
  const other = target as number
  if (ctx.rules.diplomacyConsent !== 'mutual') { settle(ctx, player, other, status); return null }
  const offers = ctx.state.diplomacyOffers ?? {}, mine = offerKey(player, other), theirs = offerKey(other, player)
  const now = relation(ctx.state, player, other)
  const name = (id: number): string => ctx.state.players.find(p => p.id === id)!.name
  if (RANK[status] <= RANK[now]) {
    delete offers[mine]
    // Stepping down also answers the other side's offer with a refusal.
    if (RANK[status] < RANK[now] || status === 'war') delete offers[theirs]
    keepOffers(ctx, offers)
    if (RANK[status] < RANK[now]) settle(ctx, player, other, status)
    return null
  }
  const answer = offers[theirs]
  if (!answer) {
    if (offers[mine] === status) return null
    offers[mine] = status as 'peace' | 'ally'
    keepOffers(ctx, offers)
    emit(ctx, { player, type: 'diplomacy', text: `You offered ${name(other)} ${status === 'ally' ? 'an alliance' : 'peace'}` })
    emit(ctx, { player: other, type: 'diplomacy', text: `${name(player)} offers ${status === 'ally' ? 'an alliance' : 'peace'}` })
    return null
  }
  // Both sides have asked for more than they have: they get what both asked for.
  const agreed: DiplomaticStatus = RANK[answer] < RANK[status] ? answer : status
  delete offers[theirs]
  if (RANK[status] > RANK[agreed]) offers[mine] = status as 'peace' | 'ally'
  else delete offers[mine]
  keepOffers(ctx, offers)
  if (RANK[agreed] > RANK[now]) settle(ctx, player, other, agreed)
  return null
}

function keepOffers(ctx: Context, offers: Record<string, 'peace' | 'ally'>): void {
  if (Object.keys(offers).length) ctx.state.diplomacyOffers = offers
  else delete ctx.state.diplomacyOffers
}

/** Puts a relation into effect, with everything that follows from it. */
function settle(ctx: Context, player: number, target: number, status: DiplomaticStatus): void {
  const key = diplomacyKey(player, target)
  const prev = relation(ctx.state, player, target)
  ;(ctx.state.diplomacy ??= {})[key] = status
  if (prev !== status) {
    const p1 = ctx.state.players.find(p => p.id === player)!.name
    const p2 = ctx.state.players.find(p => p.id === target)!.name
    emit(ctx, { player, type: 'diplomacy', text: `Relations with ${p2} changed to ${status}` })
    emit(ctx, { player: target, type: 'diplomacy', text: `Relations with ${p1} changed to ${status}` })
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
}
