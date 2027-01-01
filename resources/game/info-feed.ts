/**
 * Floating in-field Info Feed and live Performance Telemetry HUD helpers
 * (matching monogameSettlers' InfoFeed.cs & PerfStats.cs).
 */
import { t, type SupportedLocale } from './i18n'

export type InfoFeedCategory = 'info' | 'combat' | 'economy' | 'diplomacy' | 'save'

export interface InfoFeedItem {
  id: number
  text: string
  category: InfoFeedCategory
  dotColor?: string
  createdAt: number
  expiresAt: number
}

export interface PerfTelemetry {
  fps: number
  frameMs: number
  settlers: number
  buildings: number
  stacks: number
  tick: number
  zoom: number
}

const DEFAULT_DOT_BY_CATEGORY: Record<InfoFeedCategory, string> = {
  info: '#f5c542',
  combat: '#f87171',
  economy: '#4ade80',
  diplomacy: '#38bdf8',
  save: '#c084fc',
}

export function createInfoFeed(maxItems = 5, ttlMs = 30_000) {
  let nextId = 1
  const items: InfoFeedItem[] = []
  let lastUnsavedReminderMin = 0

  function prune(now: number): void {
    while (items.length > 0 && items[0]!.expiresAt <= now) items.shift()
  }

  function push(text: string, category: InfoFeedCategory = 'info', dotColor?: string, now = Date.now()): InfoFeedItem | null {
    const clean = text.trim()
    if (!clean) return null
    prune(now)
    const last = items[items.length - 1]
    if (last && last.text === clean && now - last.createdAt < 4000) return last
    const item: InfoFeedItem = {
      id: nextId++,
      text: clean,
      category,
      dotColor: dotColor ?? DEFAULT_DOT_BY_CATEGORY[category],
      createdAt: now,
      expiresAt: now + ttlMs,
    }
    items.push(item)
    while (items.length > maxItems) items.shift()
    return item
  }

  function visible(now = Date.now()): readonly InfoFeedItem[] {
    prune(now)
    return [...items]
  }

  /** Emits a gentle reminder every 30 minutes of real time since the last manual/auto save. */
  function checkUnsavedReminder(lastSavedAt: number, now = Date.now(), everyMinutes = 30, locale: SupportedLocale = 'en'): InfoFeedItem | null {
    const elapsedMin = Math.floor((now - lastSavedAt) / 60_000)
    if (elapsedMin < everyMinutes) {
      lastUnsavedReminderMin = 0
      return null
    }
    const bucket = Math.floor(elapsedMin / everyMinutes) * everyMinutes
    if (bucket <= lastUnsavedReminderMin) return null
    lastUnsavedReminderMin = bucket
    return push(t('saves.reminder', locale, { n: bucket }), 'save', undefined, now)
  }

  function clear(): void {
    items.length = 0
    lastUnsavedReminderMin = 0
  }

  return { push, visible, checkUnsavedReminder, clear }
}

/** Formats live engine telemetry into a concise single-line HUD badge. */
export function formatPerfTelemetry(p: PerfTelemetry): string {
  return `${Math.round(p.fps)} FPS · ${p.frameMs.toFixed(1)}ms · ${p.settlers} units · ${p.buildings} bld · ${p.stacks} piles · t${p.tick} · ${p.zoom.toFixed(2)}×`
}
