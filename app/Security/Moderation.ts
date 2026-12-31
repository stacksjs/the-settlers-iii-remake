import { db } from '@stacksjs/database'
import { RoomError } from '../Multiplayer/Room'

let moderationTablesReady = false

export function resetModerationSchemaCache(): void {
  moderationTablesReady = false
}

export function ensureModerationTables(): void {
  if (moderationTablesReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "moderation_reports" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "reporter_user_id" INTEGER NOT NULL,
      "target_type" TEXT NOT NULL,
      "target_id" TEXT NOT NULL,
      "target_user_id" INTEGER NOT NULL DEFAULT 0,
      "reason" TEXT NOT NULL,
      "details" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'open',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_moderation_reports_status" ON "moderation_reports" ("status", "id" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_moderation_reports_reporter" ON "moderation_reports" ("reporter_user_id", "target_type", "target_id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "user_sanctions" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "kind" TEXT NOT NULL,
      "reason" TEXT NOT NULL DEFAULT '',
      "expires_at" TEXT,
      "created_by" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_user_sanctions_user" ON "user_sanctions" ("user_id", "kind")').execute()
  moderationTablesReady = true
}

/**
 * Severe slur / hate-speech / abuse token check (normalized for leetspeak and repeated chars).
 * Designed to avoid false positives on historical Settlers III terms (e.g., Roman, knight, assassin, tithe).
 */
const SEVERE_PATTERNS: readonly RegExp[] = [
  /\bn[i1!|l]gg[e3a4@][r5s]?\b/i,
  /\bf[a4@]gg?[o0]t[s5]?\b/i,
  /\bk[i1!|]k[e3][s5]?\b/i,
  /\bch[i1!|]nk[s5]?\b/i,
  /\bsp[i1!|]c[s5]?\b/i,
  /\bretard(?:ed|s)?\b/i,
  /\bkys\b/i,
  /\bkill\s+your\s*self\b/i,
  /\bhitler\b/i,
  /\bnazi[s]?\b/i,
  /\bwhite\s*power\b/i,
]

function normalizeForFilter(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036F\u200B-\u200F\u202A-\u202E\u2060-\u206F]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1')
    .toLowerCase()
}

export function containsProhibitedLanguage(raw: string): boolean {
  if (!raw) return false
  const norm = normalizeForFilter(raw)
  return SEVERE_PATTERNS.some(rx => rx.test(norm))
}

/** Validates user-generated text against HTML tag injection and severe hate/harassment language. */
export function assertCleanUgcText(
  raw: string,
  fieldLabel = 'Text',
  opts: { allowAngleBrackets?: boolean } = {},
): string {
  const value = String(raw ?? '').trim()
  if (!opts.allowAngleBrackets && /[<>]/.test(value)) {
    throw new RoomError(`${fieldLabel} cannot contain "<" or ">" characters.`, 422)
  }
  if (containsProhibitedLanguage(value)) {
    throw new RoomError(`${fieldLabel} contains prohibited language. Please revise and try again.`, 422)
  }
  return value
}

/** Returns the strongest active sanction (`ban` or `mute`) for a user, or `null`. */
export function getActiveUserSanction(userId: number, now: Date = new Date()): { kind: 'ban' | 'mute', reason: string, expiresAt: string | null } | null {
  if (!userId || userId <= 0) return null
  try {
    ensureModerationTables()
    const rows = db.unsafe(
      'SELECT "kind", "reason", "expires_at" FROM "user_sanctions" WHERE "user_id" = ? ORDER BY "id" DESC LIMIT 10',
      [userId],
    ).execute() as unknown as Array<{ kind: string, reason: string, expires_at: string | null }>
    const nowMs = now.getTime()
    let activeMute: { kind: 'mute', reason: string, expiresAt: string | null } | null = null
    for (const r of rows ?? []) {
      if (r.expires_at && Date.parse(r.expires_at) <= nowMs) continue
      if (r.kind === 'ban') {
        return { kind: 'ban', reason: String(r.reason || 'Account suspended for Terms of Service violation.'), expiresAt: r.expires_at }
      }
      if (r.kind === 'mute' && !activeMute) {
        activeMute = { kind: 'mute', reason: String(r.reason || 'Chat privileges temporarily muted.'), expiresAt: r.expires_at }
      }
    }
    return activeMute
  }
  catch {
    return null
  }
}

export function assertUserNotBanned(userId: number): void {
  const s = getActiveUserSanction(userId)
  if (s?.kind === 'ban') {
    throw new RoomError(`Your account is suspended: ${s.reason}`, 403)
  }
}

export function assertUserNotMuted(userId: number): void {
  const s = getActiveUserSanction(userId)
  if (s?.kind === 'ban') {
    throw new RoomError(`Your account is suspended: ${s.reason}`, 403)
  }
  if (s?.kind === 'mute') {
    throw new RoomError(`You are currently muted from posting public messages: ${s.reason}`, 403)
  }
}

const VALID_REPORT_TARGETS = new Set(['player', 'dm', 'guild_chat', 'workshop_map', 'workshop_comment', 'tournament', 'kingdom'])
const VALID_REPORT_REASONS = new Set(['harassment', 'hate_speech', 'spam', 'cheating', 'inappropriate_name', 'other'])

export async function createModerationReport(
  reporter: { id: number, name: string },
  fields: Record<string, unknown>,
): Promise<{ ok: true, id: number, status: 'open' }> {
  ensureModerationTables()
  const targetType = String(fields.targetType ?? '').trim().toLowerCase()
  if (!VALID_REPORT_TARGETS.has(targetType)) {
    throw new RoomError('Invalid report target type.', 422)
  }
  const targetId = String(fields.targetId ?? '').trim().slice(0, 64)
  if (!targetId) throw new RoomError('Missing target ID to report.', 422)
  const targetUserId = Math.max(0, Math.round(Number(fields.targetUserId ?? 0) || 0))
  if (targetUserId > 0 && targetUserId === reporter.id) {
    throw new RoomError('You cannot report your own account.', 422)
  }
  const reason = String(fields.reason ?? 'other').trim().toLowerCase()
  const cleanReason = VALID_REPORT_REASONS.has(reason) ? reason : 'other'
  const details = String(fields.details ?? '').replace(/[\r\t]+/g, ' ').trim().slice(0, 500)

  // Dedupe open reports by same reporter on same target
  const dup = await db.unsafe(
    'SELECT "id" FROM "moderation_reports" WHERE "reporter_user_id" = ? AND "target_type" = ? AND "target_id" = ? AND "status" = \'open\' LIMIT 1',
    [reporter.id, targetType, targetId],
  ).execute() as unknown as { id: number }[]
  if (dup?.[0]) {
    return { ok: true, id: Number(dup[0].id), status: 'open' }
  }

  const now = new Date().toISOString()
  const inserted = await db.unsafe(
    `INSERT INTO "moderation_reports" ("reporter_user_id", "target_type", "target_id", "target_user_id", "reason", "details", "status", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?) RETURNING "id"`,
    [reporter.id, targetType, targetId, targetUserId, cleanReason, details, now, now],
  ).execute() as unknown as { id: number }[]

  return { ok: true, id: Number(inserted?.[0]?.id ?? 0), status: 'open' }
}

/** Returns IDs of users blocked by (or blocking) `viewerId` so chat/comment feeds can hide them. */
export function getBlockedUserIdsFor(viewerId: number | null | undefined): Set<number> {
  const blocked = new Set<number>()
  if (!viewerId || viewerId <= 0) return blocked
  try {
    const rows = db.unsafe(
      'SELECT "requester_id", "addressee_id" FROM "friendships" WHERE "status" = \'blocked\' AND ("requester_id" = ? OR "addressee_id" = ?)',
      [viewerId, viewerId],
    ).execute() as unknown as Array<{ requester_id: number, addressee_id: number }>
    for (const r of rows ?? []) {
      const other = Number(r.requester_id) === viewerId ? Number(r.addressee_id) : Number(r.requester_id)
      if (other > 0) blocked.add(other)
    }
  }
  catch { /* friendships table may not exist yet */ }
  return blocked
}
