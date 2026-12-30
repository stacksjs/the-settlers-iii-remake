/**
 * Single source of truth for outbound Royal Herald notification categories.
 * Shared across backend Stores/PushDispatcher/Jobs and frontend Profile preferences UI
 * so category keys can never drift.
 */

export const OUTBOUND_NOTIFICATION_CATEGORIES = [
  'kingdom_raids',
  'kingdom_timers',
  'streak_rescue',
  'rivals',
  'guild_rallies',
  'spotlight',
  'weekly_chronicle',
  'win_back',
] as const

export type OutboundNotificationCategory = typeof OUTBOUND_NOTIFICATION_CATEGORIES[number]

export interface NotificationCategoryDescriptor {
  key: OutboundNotificationCategory
  label: string
  description: string
}

export const NOTIFICATION_CATEGORY_CATALOG: readonly NotificationCategoryDescriptor[] = Object.freeze([
  { key: 'kingdom_raids', label: 'Incoming Raid Warnings', description: 'Urgent alerts when a rival column marches on your Eternal Empire.' },
  { key: 'kingdom_timers', label: 'Buildings, Research & Fleets', description: 'When upgrades, Academy techs, or Trade Ships complete.' },
  { key: 'streak_rescue', label: 'Daily Streak Rescue', description: 'Evening reminder before your Daily Trial streak expires.' },
  { key: 'rivals', label: 'Rival Overtaken Alerts', description: 'When another commander passes your score on the Hall of Fame.' },
  { key: 'guild_rallies', label: 'Guild Citadel & Rallies', description: 'Guild War rallies, Wonder stages, and Ally reinforcements.' },
  { key: 'spotlight', label: 'Workshop Spotlight & Seasons', description: 'Featured community maps, Celestial Era tiers, and Weekly Decrees.' },
  { key: 'weekly_chronicle', label: 'Weekly Royal Chronicle', description: 'Sunday digest of your victories, empire power, and contracts.' },
  { key: 'win_back', label: 'Return to the Frontier', description: 'Occasional reminders if your empire rests unattended.' },
])
