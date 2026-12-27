import { db } from '@stacksjs/database'
import { CAMPAIGN_BY_SLOT, CAMPAIGN_GROUPS } from '../../resources/game/campaigns'
import { RoomError } from '../Multiplayer/Room'

const VALID_GROUPS = new Set<string>(CAMPAIGN_GROUPS.map(g => g.id))

export interface CloudCampaignProgress {
  completed: string[]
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
      "last_group" TEXT NOT NULL DEFAULT '',
      "total_wins" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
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

interface RawCampaignRow {
  completed_json: string
  last_group: string
  total_wins: number
  updated_at: string
}

export function getCampaignProgress(userId: number): CloudCampaignProgress {
  ensureCampaignSaveTable()
  const rows = db.unsafe(
    'SELECT "completed_json", "last_group", "total_wins", "updated_at" FROM "campaign_saves" WHERE "user_id" = ? LIMIT 1',
    [userId],
  ).execute() as unknown as RawCampaignRow[]
  const row = rows[0]
  if (!row) {
    return { completed: [], lastGroup: null, totalWins: 0, updatedAt: null }
  }
  const completed = parseSlots(row.completed_json)
  return {
    completed,
    lastGroup: normalizeGroup(row.last_group),
    totalWins: completed.length,
    updatedAt: row.updated_at || null,
  }
}

export function saveCampaignProgress(
  userId: number,
  fields: Record<string, unknown>,
): CloudCampaignProgress {
  ensureCampaignSaveTable()
  if (fields.completed !== undefined && !Array.isArray(fields.completed)) {
    throw new RoomError('Completed campaign slots must be an array.', 422)
  }
  const existing = getCampaignProgress(userId)
  const incoming = parseSlots(fields.completed ?? [])
  // Always union with existing server wins so syncing from a second device never erases progress.
  const merged = Array.from(new Set([...existing.completed, ...incoming])).sort()
  const lastGroup = normalizeGroup(fields.lastGroup) ?? existing.lastGroup ?? ''
  const now = new Date().toISOString()
  const completedJson = JSON.stringify(merged)

  db.unsafe(
    `INSERT INTO "campaign_saves" ("user_id", "completed_json", "last_group", "total_wins", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT("user_id") DO UPDATE SET
       "completed_json" = excluded."completed_json",
       "last_group" = excluded."last_group",
       "total_wins" = excluded."total_wins",
       "updated_at" = excluded."updated_at"`,
    [userId, completedJson, lastGroup, merged.length, now, now],
  ).execute()

  return {
    completed: merged,
    lastGroup: lastGroup || null,
    totalWins: merged.length,
    updatedAt: now,
  }
}
