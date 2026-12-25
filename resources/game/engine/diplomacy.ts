import type { Context } from './context'
import type { DiplomaticStatus, State } from './state'
import { emit } from './context'

const PAIR_KEY_LIMIT = 17
const PAIR_KEYS: string[][] = Array.from({ length: PAIR_KEY_LIMIT }, (_, a) =>
  Array.from({ length: PAIR_KEY_LIMIT }, (_, b) => (a < b ? `${a}:${b}` : `${b}:${a}`)))

export function diplomacyKey(a: number, b: number): string {
  if (a >= 0 && b >= 0 && a < PAIR_KEY_LIMIT && b < PAIR_KEY_LIMIT) return PAIR_KEYS[a]![b]!
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

/** Current diplomatic relation between two players. Absent entries default to 'war' for backwards compatibility. */
export function relation(state: Pick<State, 'diplomacy'>, a: number, b: number): DiplomaticStatus {
  if (a === b) return 'ally'
  const dip = state.diplomacy
  if (!dip) return 'war'
  return dip[diplomacyKey(a, b)] ?? 'war'
}

export const allied = (state: State, a: number, b: number): boolean => a === b || relation(state, a, b) === 'ally'
export const hostile = (state: Pick<State, 'diplomacy'>, a: number, b: number): boolean => a !== b && relation(state, a, b) === 'war'

const RANK: Record<DiplomaticStatus, number> = { war: 0, peace: 1, ally: 2 }
/** The key of one player's standing offer to another. Unlike a relation, an offer has a direction. */
export const offerKey = (from: number, to: number): string => `${from}>${to}`

export interface Negotiation {
  status: DiplomaticStatus
  offer: 'peace' | 'ally' | null
  offered: 'peace' | 'ally' | null
}
export type DiplomaticAction = 'accept' | 'peaceOnly' | 'decline' | 'withdraw' | 'offerPeace' | 'offerAlliance' | 'endAlliance' | 'declareWar'

/** The panel and the simulation agree on the legal replies to each standing offer. */
export function diplomaticActions({ status, offer, offered }: Negotiation): DiplomaticAction[] {
  const actions: DiplomaticAction[] = []
  if (offer) {
    actions.push('accept')
    if (offer === 'ally' && status === 'war') actions.push('peaceOnly')
    actions.push('decline')
  }
  else if (offered) actions.push('withdraw')
  else if (status !== 'ally') {
    if (status === 'war') actions.push('offerPeace')
    actions.push('offerAlliance')
  }
  if (status === 'ally') actions.push('endAlliance')
  if (status !== 'war') actions.push('declareWar')
  return actions
}

/** A delayed acceptance must never turn into a new offer or a declaration of war. */
export function negotiate(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  if (!ctx.rules.diplomacyReplies) return 'These rules do not support explicit diplomatic replies.'
  const state = ctx.state, target = state.players.find(p => p.id === value.target)
  if (!target || target.id === player || target.controller === 'observer') return 'Choose another player.'
  const other = target.id, mine = offerKey(player, other), theirs = offerKey(other, player)
  const status = relation(state, player, other)
  const offer = state.diplomacyOffers?.[theirs] ?? null, offered = state.diplomacyOffers?.[mine] ?? null
  if (value.status !== status || value.offer !== offer || value.offered !== offered)
    return 'Relations have changed. Check the current offer.'
  const action = diplomaticActions({ status, offer, offered }).find(a => a === value.action)
  if (!action) return 'Choose an available diplomatic action.'
  if (action === 'decline' || action === 'withdraw') {
    const offers = state.diplomacyOffers!
    delete offers[action === 'decline' ? theirs : mine]
    keepOffers(ctx, offers)
    const name = state.players[player - 1]!.name
    const what = (offer ?? offered) === 'ally' ? 'alliance' : 'peace'
    if (action === 'decline') {
      emit(ctx, { player, type: 'diplomacy', text: `You declined the ${what} offer from ${target.name}` })
      emit(ctx, { player: other, type: 'diplomacy', text: `${name} declined your ${what} offer` })
    }
    else {
      emit(ctx, { player, type: 'diplomacy', text: `You withdrew your ${what} offer to ${target.name}` })
      emit(ctx, { player: other, type: 'diplomacy', text: `${name} withdrew the ${what} offer` })
    }
    return null
  }
  const next = action === 'accept' ? offer : action === 'declareWar' ? 'war' : action === 'offerAlliance' ? 'ally' : 'peace'
  return setDiplomacy(ctx, player, { target: other, status: next })
}

/**
 * Sets diplomatic status between the issuing player and another player.
 *
 * Where the rules ask for mutual consent, only a step toward war takes effect
 * on one player's word. A step toward peace or alliance is an offer: it stands
 * until the other player offers the same or more, and then the relation becomes
 * the lesser of the two offers. Declaring war, or asking for no more than the
 * relation already is, withdraws the issuer's offer. Computer players use
 * the same orders when they choose to answer an offer.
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
        if (!b.tradeRoute) continue
        const recipient = b.tradeRoute.recipient ?? (b.tradeRoute.targetBuilding && ctx.state.buildings.get(b.tradeRoute.targetBuilding)?.owner)
        if ((b.owner === player && recipient === target) || (b.owner === target && recipient === player)) {
          b.tradeRoute.paused = true
          emit(ctx, { player: b.owner, type: 'trade-interrupted', text: 'Overland trade route paused due to war', entity: b.id })
        }
      }
      for (const ship of ctx.state.ships ?? []) {
        if (!ship.route?.orders.length) continue
        const recipient = ship.route.recipient ?? ctx.state.buildings.get(ship.route.toHarbor)?.owner
        if ((ship.owner === player && recipient === target) || (ship.owner === target && recipient === player)) {
          if (ctx.rules.tradePartners) {
            if (ship.cargo.length) {
              ship.route.leg = 'to-origin'
              ship.route.orders = []
            }
            else delete ship.route
          }
          else if (ship.route.leg === 'to-dest' || ship.route.leg === 'unload') ship.route.leg = 'to-origin'
          else delete ship.route
          ship.path = []
          emit(ctx, { player: ship.owner, type: 'trade-interrupted', text: 'Sea trade route interrupted due to war', entity: ship.id })
        }
      }
    }
  }
}
