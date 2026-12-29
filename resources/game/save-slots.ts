import type { SaveInfo } from './saved-games'

export const SAVE_SLOT_COUNT = 8
export const AUTOSAVE_SLOT = 8
export const AUTOSAVE_INTERVAL_MS = 15 * 60_000
export const UNSAVED_REMINDER_MINUTES = 30

const AUTOSAVE_PREF_KEY = 'settlers.periodicAutosave15m'

export interface SaveSlotMeta {
  slot: number
  label: string
  isAutosave: boolean
  empty: boolean
  id: string | null
  name: string
  detail: string
  created: number
  dateLabel: string
  wins: number
}

/** Formats a slot-tagged save name clamped to the 48-char SaveCopy limit. */
export function slotNameFor(slot: number, baseName: string): string {
  const clampedSlot = Math.max(1, Math.min(SAVE_SLOT_COUNT, Math.floor(slot)))
  const clean = baseName.trim().replace(/\s+/g, ' ')
  if (clampedSlot === AUTOSAVE_SLOT) {
    return clean ? `Autosave - ${clean}`.slice(0, 48).trim() : 'Autosave'
  }
  const prefix = `Slot ${clampedSlot}: `
  const label = clean || `Settlement ${clampedSlot}`
  return `${prefix}${label}`.slice(0, 48).trim()
}

/** Extracts a slot number (1..8) from a save name if present. */
export function parseSlotNumber(name: string): number | null {
  const trimmed = name.trim()
  if (/^autosave\b/i.test(trimmed)) return AUTOSAVE_SLOT
  const match = /^slot\s+([1-7])(?::|\b)/i.exec(trimmed)
  return match ? Number(match[1]) : null
}

/** Maps a flat list of SaveInfo entries into 8 structured save slots (Slots 1-7 manual + Slot 8 Autosave). */
export function buildSaveSlotsSummary(
  copies: readonly SaveInfo[],
  formatDate: (ms: number) => string = ms => new Date(ms).toLocaleString(),
): SaveSlotMeta[] {
  const bySlot = new Map<number, SaveInfo>()
  const unslotted: SaveInfo[] = []
  const sorted = [...copies].sort((a, b) => b.created - a.created)

  for (const copy of sorted) {
    const slot = parseSlotNumber(copy.name)
    if (slot !== null && !bySlot.has(slot)) {
      bySlot.set(slot, copy)
    }
    else if (slot === null) {
      unslotted.push(copy)
    }
  }

  for (const copy of unslotted) {
    for (let s = 1; s < AUTOSAVE_SLOT; s++) {
      if (!bySlot.has(s)) {
        bySlot.set(s, copy)
        break
      }
    }
  }

  const slots: SaveSlotMeta[] = []
  for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
    const isAutosave = slot === AUTOSAVE_SLOT
    const entry = bySlot.get(slot)
    slots.push({
      slot,
      label: isAutosave ? 'Slot 8 · Autosave (15m)' : `Slot ${slot}`,
      isAutosave,
      empty: !entry,
      id: entry?.digest ?? null,
      name: entry?.name ?? (isAutosave ? 'Empty autosave slot' : 'Empty slot'),
      detail: entry?.detail ?? (isAutosave ? 'Updated every 15 minutes while playing' : 'Click Save to store current settlement'),
      created: entry?.created ?? 0,
      dateLabel: entry ? formatDate(entry.created) : 'Never saved',
      wins: entry?.completed.length ?? 0,
    })
  }
  return slots
}

export function readAutoSavePreference(fallback = true): boolean {
  try {
    if (typeof localStorage === 'undefined') return fallback
    const raw = localStorage.getItem(AUTOSAVE_PREF_KEY)
    if (raw === null) return fallback
    return raw !== '0' && raw !== 'false'
  }
  catch {
    return fallback
  }
}

export function writeAutoSavePreference(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(AUTOSAVE_PREF_KEY, enabled ? '1' : '0')
  }
  catch { /* ignore quota/private-mode errors */ }
}

export interface AutoSaveSchedulerOptions {
  intervalMs?: number
  reminderMinutes?: number
  enabled?: boolean
  now?: number
}

/**
 * Periodic 15-minute autosave scheduler & 30-minute unsaved reminder tracker
 * (matching monogameSettlers' AutosaveTimer + "Not saved for 30 min" feed warning).
 */
export function createAutoSaveScheduler(options: AutoSaveSchedulerOptions = {}) {
  const intervalMs = Math.max(60_000, options.intervalMs ?? AUTOSAVE_INTERVAL_MS)
  const reminderMinutes = Math.max(1, options.reminderMinutes ?? UNSAVED_REMINDER_MINUTES)
  let enabled = options.enabled ?? readAutoSavePreference(true)
  let lastSavedAt = options.now ?? Date.now()
  let lastRemindedBucket = 0

  return {
    get intervalMs() { return intervalMs },
    get reminderMinutes() { return reminderMinutes },
    get lastSavedAt() { return lastSavedAt },
    isEnabled(): boolean { return enabled },
    setEnabled(next: boolean, persist = true): void {
      enabled = next
      if (persist) writeAutoSavePreference(next)
    },
    markSaved(now = Date.now()): void {
      lastSavedAt = now
      lastRemindedBucket = 0
    },
    /** Returns true when a periodic autosave should fire (never overwrites autosave after defeat). */
    isDue(now = Date.now(), outcome?: string | null): boolean {
      if (!enabled || outcome === 'lost') return false
      return now - lastSavedAt >= intervalMs
    },
    msUntilNext(now = Date.now()): number {
      return Math.max(0, intervalMs - (now - lastSavedAt))
    },
    unsavedMinutes(now = Date.now()): number {
      return Math.max(0, Math.floor((now - lastSavedAt) / 60_000))
    },
    /** Returns the elapsed minutes bucket (30, 60, 90...) once per reminder window if unsaved. */
    checkUnsavedReminder(now = Date.now(), outcome?: string | null): number | null {
      if (outcome === 'lost') return null
      const mins = Math.floor((now - lastSavedAt) / 60_000)
      if (mins < reminderMinutes) {
        lastRemindedBucket = 0
        return null
      }
      const bucket = Math.floor(mins / reminderMinutes) * reminderMinutes
      if (bucket <= lastRemindedBucket) return null
      lastRemindedBucket = bucket
      return bucket
    },
  }
}
export type AutoSaveScheduler = ReturnType<typeof createAutoSaveScheduler>
