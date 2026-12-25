import type { Session } from './engine'
import { observeClinic } from './engine/healing'

/** Present the shared treatment roster in game seconds. */
export function healing(session: Session | null, player: number) {
  const { wounded, huts, canOrder } = observeClinic(session, player)
  return {
    wounded, canOrder, refusal: '',
    huts: session ? huts.map(({ cooldown, ...hut }) => ({ ...hut, seconds: Math.ceil(cooldown / session.rules.tickRate) })) : [],
  }
}
