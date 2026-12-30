import { Feature } from '@stacksjs/feature-flags'

export const ENGAGEMENT_FLAG_NAMES = [
  'engagement.daily_hub',
  'engagement.daily_contracts',
  'engagement.streak_shields',
  'engagement.seasons',
  'engagement.push_reminders',
  'engagement.email_digests',
  'engagement.community_goals',
  'engagement.blitz_weekday',
  'engagement.eternal_empire',
  'engagement.pvp_raids',
] as const

export type EngagementFlagName = (typeof ENGAGEMENT_FLAG_NAMES)[number]

let registered = false

/** Registers all engagement & Eternal Empire feature flags once per process. */
export function ensureEngagementFlagsRegistered(): void {
  if (registered) return
  Feature.define('engagement.daily_hub', true)
  Feature.define('engagement.daily_contracts', true)
  Feature.define('engagement.streak_shields', true)
  Feature.define('engagement.seasons', true)
  Feature.define('engagement.push_reminders', true)
  Feature.define('engagement.email_digests', true)
  Feature.define('engagement.community_goals', true)
  Feature.define('engagement.blitz_weekday', true)
  Feature.define('engagement.eternal_empire', true)
  Feature.define('engagement.pvp_raids', true)
  registered = true
}

/** Always awaits scoped evaluation (`Feature.for(scope).active()` returns a Promise). */
export async function isEngagementFeatureActive(flag: EngagementFlagName, userId?: number | null): Promise<boolean> {
  ensureEngagementFlagsRegistered()
  const scope = userId && userId > 0 ? { id: userId } : { id: 'anonymous' }
  return Boolean(await Feature.for(scope).active(flag))
}

export async function getAllEngagementFlags(userId?: number | null): Promise<Record<EngagementFlagName, boolean>> {
  ensureEngagementFlagsRegistered()
  const scope = userId && userId > 0 ? { id: userId } : { id: 'anonymous' }
  const scoped = Feature.for(scope)
  const out = {} as Record<EngagementFlagName, boolean>
  for (const name of ENGAGEMENT_FLAG_NAMES) {
    out[name] = Boolean(await scoped.active(name))
  }
  return out
}
