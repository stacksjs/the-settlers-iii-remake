import { db } from '@stacksjs/database'
import { transaction } from '@stacksjs/orm'
import { CAMPAIGN_BY_SLOT, CAMPAIGN_GROUPS } from '../../resources/game/campaigns'
import { RoomError } from '../Multiplayer/Room'

const VALID_GROUPS = new Set<string>(CAMPAIGN_GROUPS.map(g => g.id))

export interface CloudCampaignProgress {
  completed: string[]
  bestTimes: Record<string, number>
  lastGroup: string | null
  totalWins: number
  updatedAt: string | null
}

let schemaReady = false

function ensureCampaignSaveTable(): void {
  if (schemaReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "campaign_saves" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL UNIQUE,
      "completed_json" TEXT NOT NULL DEFAULT '[]',
      "best_times_json" TEXT NOT NULL DEFAULT '{}',
      "last_group" TEXT NOT NULL DEFAULT '',
      "total_wins" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  const cols = db.unsafe('PRAGMA table_info("campaign_saves")').execute() as unknown as { name: string }[]
  if (!cols.some(c => c.name === 'best_times_json')) {
    db.unsafe('ALTER TABLE "campaign_saves" ADD COLUMN "best_times_json" TEXT NOT NULL DEFAULT \'{}\'').execute()
  }
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_campaign_saves_user" ON "campaign_saves" ("user_id")').execute()
  schemaReady = true
}

export function resetCampaignSaveSchemaCache(): void {
  schemaReady = false
}

function parseSlots(raw: unknown): string[] {
  let list: unknown[] = []
  if (Array.isArray(raw)) {
    list = raw
  }
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) list = parsed
    }
    catch {
      list = []
    }
  }
  const unique = new Set<string>()
  for (const item of list) {
    if (typeof item === 'string' && CAMPAIGN_BY_SLOT.has(item)) unique.add(item)
  }
  return Array.from(unique).sort()
}

function normalizeGroup(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toLowerCase()
  return VALID_GROUPS.has(trimmed) ? trimmed : null
}

function parseBestTimes(raw: unknown): Record<string, number> {
  let obj: Record<string, unknown> = {}
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>
  }
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>
    }
    catch { obj = {} }
  }
  const out: Record<string, number> = {}
  for (const [slot, val] of Object.entries(obj)) {
    const secs = Number(val)
    if (CAMPAIGN_BY_SLOT.has(slot) && Number.isFinite(secs) && secs > 0 && secs <= 864_000) {
      out[slot] = Math.round(secs)
    }
  }
  return out
}

function mergeBestTimes(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = { ...a }
  for (const [slot, secs] of Object.entries(b)) {
    if (!out[slot] || secs < out[slot]!) out[slot] = secs
  }
  return out
}

interface RawCampaignRow {
  completed_json: string
  best_times_json?: string
  last_group: string
  total_wins: number
  updated_at: string
}

export function getCampaignProgress(userId: number): CloudCampaignProgress {
  ensureCampaignSaveTable()
  const rows = db.unsafe(
    'SELECT "completed_json", "best_times_json", "last_group", "total_wins", "updated_at" FROM "campaign_saves" WHERE "user_id" = ? LIMIT 1',
    [userId],
  ).execute() as unknown as RawCampaignRow[]
  const row = rows[0]
  if (!row) {
    return { completed: [], bestTimes: {}, lastGroup: null, totalWins: 0, updatedAt: null }
  }
  const completed = parseSlots(row.completed_json)
  const bestTimes = parseBestTimes(row.best_times_json)
  return {
    completed,
    bestTimes,
    lastGroup: normalizeGroup(row.last_group),
    totalWins: completed.length,
    updatedAt: row.updated_at || null,
  }
}

export async function saveCampaignProgress(
  userId: number,
  fields: Record<string, unknown>,
): Promise<CloudCampaignProgress> {
  ensureCampaignSaveTable()
  if (fields.completed !== undefined && !Array.isArray(fields.completed)) {
    throw new RoomError('Completed campaign slots must be an array.', 422)
  }
  const incoming = parseSlots(fields.completed ?? [])
  const incomingTimes = parseBestTimes(fields.bestTimes)
  const now = new Date().toISOString()
  let result: CloudCampaignProgress = { completed: incoming, bestTimes: incomingTimes, lastGroup: null, totalWins: incoming.length, updatedAt: now }

  await transaction(async () => {
    const rows = await db.unsafe(
      'SELECT "completed_json", "best_times_json", "last_group", "updated_at" FROM "campaign_saves" WHERE "user_id" = ? LIMIT 1',
      [userId],
    ).execute() as unknown as { completed_json?: string, best_times_json?: string, last_group?: string, updated_at?: string }[]
    const existingRow = rows?.[0]
    let existingCompleted: string[] = []
    let existingTimes: Record<string, number> = {}
    if (existingRow) {
      try { existingCompleted = parseSlots(JSON.parse(existingRow.completed_json || '[]')) } catch {}
      try { existingTimes = parseBestTimes(JSON.parse(existingRow.best_times_json || '{}')) } catch {}
    }
    const merged = Array.from(new Set([...existingCompleted, ...incoming])).sort()
    const bestTimes = mergeBestTimes(existingTimes, incomingTimes)
    const lastGroup = normalizeGroup(fields.lastGroup) ?? normalizeGroup(existingRow?.last_group) ?? ''
    const completedJson = JSON.stringify(merged)
    const bestTimesJson = JSON.stringify(bestTimes)

    await db.unsafe(
      `INSERT INTO "campaign_saves" ("user_id", "completed_json", "best_times_json", "last_group", "total_wins", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT("user_id") DO UPDATE SET
         "completed_json" = excluded."completed_json",
         "best_times_json" = excluded."best_times_json",
         "last_group" = excluded."last_group",
         "total_wins" = excluded."total_wins",
         "updated_at" = excluded."updated_at"`,
      [userId, completedJson, bestTimesJson, lastGroup, merged.length, now, now],
    ).execute()

    result = {
      completed: merged,
      bestTimes,
      lastGroup: lastGroup || null,
      totalWins: merged.length,
      updatedAt: now,
    }
  })
  return result
}
