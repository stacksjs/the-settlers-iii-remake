import { Buffer } from 'node:buffer'
import { db } from '@stacksjs/database'
import { RoomError } from '../Multiplayer/Room'

export interface CloudSaveSlotSummary {
  slot: number
  label: string
  mapName: string
  civilization: string
  tick: number
  updatedAt: string
}

export interface CloudSaveSlotRecord extends CloudSaveSlotSummary {
  payload: string
}

const MAX_SLOT = 8
const MAX_PAYLOAD_BYTES = 1_500_000
let schemaReady = false

function ensureCloudSaveTable(): void {
  if (schemaReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "cloud_save_slots" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "slot" INTEGER NOT NULL,
      "label" TEXT NOT NULL DEFAULT '',
      "map_name" TEXT NOT NULL DEFAULT '',
      "civilization" TEXT NOT NULL DEFAULT 'roman',
      "tick" INTEGER NOT NULL DEFAULT 0,
      "payload" TEXT NOT NULL DEFAULT '',
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE("user_id", "slot")
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_cloud_save_slots_user" ON "cloud_save_slots" ("user_id")').execute()
  schemaReady = true
}

export function resetCloudSaveSchemaCache(): void {
  schemaReady = false
}

export function listCloudSaves(userId: number): CloudSaveSlotSummary[] {
  ensureCloudSaveTable()
  const rows = db.unsafe(
    'SELECT slot, label, map_name, civilization, tick, updated_at FROM "cloud_save_slots" WHERE user_id = ? ORDER BY slot ASC',
    [userId],
  ).execute() as unknown as Array<{ slot: number, label: string, map_name: string, civilization: string, tick: number, updated_at: string }>
  return rows.map(r => ({
    slot: Number(r.slot),
    label: String(r.label || `Slot ${r.slot}`),
    mapName: String(r.map_name || 'Settlement'),
    civilization: String(r.civilization || 'roman'),
    tick: Number(r.tick || 0),
    updatedAt: String(r.updated_at || ''),
  }))
}

export function getCloudSaveSlot(userId: number, slot: number): CloudSaveSlotRecord | null {
  if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SLOT)
    throw new RoomError(`Save slot must be between 1 and ${MAX_SLOT}.`, 422)
  ensureCloudSaveTable()
  const rows = db.unsafe(
    'SELECT slot, label, map_name, civilization, tick, payload, updated_at FROM "cloud_save_slots" WHERE user_id = ? AND slot = ? LIMIT 1',
    [userId, slot],
  ).execute() as unknown as Array<{ slot: number, label: string, map_name: string, civilization: string, tick: number, payload: string, updated_at: string }>
  const row = rows[0]
  if (!row) return null
  return {
    slot: Number(row.slot),
    label: String(row.label || `Slot ${row.slot}`),
    mapName: String(row.map_name || 'Settlement'),
    civilization: String(row.civilization || 'roman'),
    tick: Number(row.tick || 0),
    payload: String(row.payload || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

export async function upsertCloudSaveSlot(
  userId: number,
  input: { slot: number, label?: string, mapName?: string, civilization?: string, tick?: number, payload: string },
): Promise<CloudSaveSlotSummary> {
  const slot = Number(input.slot)
  if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SLOT)
    throw new RoomError(`Save slot must be between 1 and ${MAX_SLOT}.`, 422)
  if (typeof input.payload !== 'string' || !input.payload.trim())
    throw new RoomError('Save payload is required.', 422)
  if (Buffer.byteLength(input.payload, 'utf8') > MAX_PAYLOAD_BYTES)
    throw new RoomError('Save payload exceeds the 1.5 MB cloud slot limit.', 413)
  const label = String(input.label ?? `Slot ${slot}`).trim().slice(0, 80) || `Slot ${slot}`
  const mapName = String(input.mapName ?? 'Settlement').trim().slice(0, 80) || 'Settlement'
  const civRaw = String(input.civilization ?? 'roman').toLowerCase()
  const civilization = ['roman', 'egyptian', 'asian', 'amazon'].includes(civRaw) ? civRaw : 'roman'
  const tick = Math.max(0, Math.floor(Number(input.tick ?? 0) || 0))
  const updatedAt = new Date().toISOString()

  ensureCloudSaveTable()
  await db.unsafe(
    `INSERT INTO "cloud_save_slots" (user_id, slot, label, map_name, civilization, tick, payload, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, slot) DO UPDATE SET
       label = excluded.label,
       map_name = excluded.map_name,
       civilization = excluded.civilization,
       tick = excluded.tick,
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
    [userId, slot, label, mapName, civilization, tick, input.payload, updatedAt],
  ).execute()
  return { slot, label, mapName, civilization, tick, updatedAt }
}

export async function deleteCloudSaveSlot(userId: number, slot: number): Promise<boolean> {
  if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SLOT)
    throw new RoomError(`Save slot must be between 1 and ${MAX_SLOT}.`, 422)
  ensureCloudSaveTable()
  const existing = getCloudSaveSlot(userId, slot)
  if (!existing) return false
  await db.unsafe('DELETE FROM "cloud_save_slots" WHERE user_id = ? AND slot = ?', [userId, slot]).execute()
  return true
}
