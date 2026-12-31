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
  'liveops.double_renown_weekend',
  'liveops.ashen_armada_boss',
  'liveops.fast_expeditions',
] as const

export type EngagementFlagName = (typeof ENGAGEMENT_FLAG_NAMES)[number]

let registered = false
const runtimeLiveOpsOverrides = new Map<EngagementFlagName, boolean>()

function defaultLiveOpsActive(flag: EngagementFlagName, now: Date = new Date()): boolean {
  const dow = now.getUTCDay()
  if (flag === 'liveops.double_renown_weekend') return dow === 5 || dow === 6 || dow === 0
  if (flag === 'liveops.ashen_armada_boss') return dow === 5 || dow === 6 || dow === 0
  if (flag === 'liveops.fast_expeditions') return false
  return true
}

/** Synchronous check for Live-Ops flags (honors explicit runtime overrides and Fri–Sun UTC defaults). */
export function isLiveOpsFlagActiveSync(flag: EngagementFlagName, now: Date = new Date()): boolean {
  if (runtimeLiveOpsOverrides.has(flag)) return runtimeLiveOpsOverrides.get(flag)!
  return defaultLiveOpsActive(flag, now)
}

/** Sets or clears a runtime Live-Ops override (used by `liveops:toggle` CLI and tests). */
export async function setLiveOpsFlagOverride(flag: EngagementFlagName, enabled: boolean | null): Promise<void> {
  ensureEngagementFlagsRegistered()
  if (enabled === null) {
    runtimeLiveOpsOverrides.delete(flag)
    try { await Feature.purge(flag) } catch { /* ignore */ }
    return
  }
  runtimeLiveOpsOverrides.set(flag, enabled)
  try {
    // Re-register resolver so Feature.for(scope).active(flag) immediately reads the override
    Feature.define(flag, () => isLiveOpsFlagActiveSync(flag))
    await Feature.purge(flag)
  }
  catch { /* fallback to runtime override map */ }
}

/** Registers all engagement, Eternal Empire, and runtime Live-Ops feature flags once per process. */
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
  // Live-Ops seasonal toggles (weekend Fri–Sun defaults active automatically or overridden in DB/CLI)
  Feature.define('liveops.double_renown_weekend', () => isLiveOpsFlagActiveSync('liveops.double_renown_weekend'))
  Feature.define('liveops.ashen_armada_boss', () => isLiveOpsFlagActiveSync('liveops.ashen_armada_boss'))
  Feature.define('liveops.fast_expeditions', () => isLiveOpsFlagActiveSync('liveops.fast_expeditions'))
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
