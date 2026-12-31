import { randomBytes } from 'node:crypto'
import { db } from '@stacksjs/database'
import { advanceBracketMatch, bracketChampion, createBracket, type TournamentBracket } from '../../resources/game/tournament'
import { postTournamentChampionWebhook } from '../Engagement/CommunityWebhooks'
import { RoomError } from '../Multiplayer/Room'
import { assertCleanUgcText, assertUserNotMuted } from '../Security/Moderation'

let tournamentsReady = false

export function resetTournamentSchemaCache(): void {
  tournamentsReady = false
}

export function ensureTournamentTables(): void {
  if (tournamentsReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "community_tournaments" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "code" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL,
      "organizer_user_id" INTEGER NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'open',
      "bracket_json" TEXT NOT NULL DEFAULT '{}',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_community_tournaments_code" ON "community_tournaments" ("code")').execute()
  tournamentsReady = true
}

export interface PersistedTournament {
  id: number
  code: string
  name: string
  organizerUserId: number
  status: 'open' | 'active' | 'completed'
  champion: string | null
  bracket: TournamentBracket
  createdAt: string
  updatedAt: string
}

function hydrateTournament(row: {
  id: number, code: string, name: string, organizer_user_id: number, status: string, bracket_json: string, created_at: string, updated_at: string
}): PersistedTournament {
  let bracket: TournamentBracket
  try {
    const parsed = JSON.parse(row.bracket_json) as Partial<TournamentBracket>
    bracket = Array.isArray(parsed?.matches) ? (parsed as TournamentBracket) : createBracket(['Commander A', 'Commander B'], row.name)
  }
  catch {
    bracket = createBracket(['Commander A', 'Commander B'], row.name)
  }
  return {
    id: Number(row.id),
    code: String(row.code),
    name: String(row.name),
    organizerUserId: Number(row.organizer_user_id),
    status: row.status === 'completed' ? 'completed' : row.status === 'active' ? 'active' : 'open',
    champion: bracketChampion(bracket),
    bracket,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

export async function listCommunityTournaments(limit = 20): Promise<PersistedTournament[]> {
  ensureTournamentTables()
  const rows = await db.unsafe(
    'SELECT "id", "code", "name", "organizer_user_id", "status", "bracket_json", "created_at", "updated_at" FROM "community_tournaments" ORDER BY "id" DESC LIMIT ?',
    [Math.max(1, Math.min(50, limit))],
  ).execute() as unknown as Array<{
    id: number, code: string, name: string, organizer_user_id: number, status: string, bracket_json: string, created_at: string, updated_at: string
  }>
  return (Array.isArray(rows) ? rows : []).map(hydrateTournament)
}

export async function createCommunityTournament(
  organizer: { id: number, name: string },
  fields: { name?: unknown, entrants?: unknown },
): Promise<PersistedTournament> {
  ensureTournamentTables()
  assertUserNotMuted(organizer.id)
  const title = assertCleanUgcText(String(fields.name ?? 'Settlers III Community Cup').trim().slice(0, 80) || 'Settlers III Community Cup', 'Tournament name')
  const rawEntrants = Array.isArray(fields.entrants)
    ? fields.entrants.map(e => assertCleanUgcText(String(e ?? '').trim().slice(0, 48), 'Entrant name')).filter(Boolean)
    : []
  if (rawEntrants.length < 2 || rawEntrants.length > 8) {
    throw new RoomError('Provide between 2 and 8 entrant names for a Community Cup.', 422)
  }
  const bracket = createBracket(rawEntrants, title)
  const code = `CUP-${randomBytes(3).toString('hex').toUpperCase()}`
  const now = new Date().toISOString()
  const status = bracketChampion(bracket) ? 'completed' : 'active'
  const inserted = await db.unsafe(
    'INSERT INTO "community_tournaments" ("code", "name", "organizer_user_id", "status", "bracket_json", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING "id"',
    [code, title, organizer.id, status, JSON.stringify(bracket), now, now],
  ).execute() as unknown as { id: number }[]
  return {
    id: Number(inserted?.[0]?.id ?? 0),
    code,
    name: title,
    organizerUserId: organizer.id,
    status,
    champion: bracketChampion(bracket),
    bracket,
    createdAt: now,
    updatedAt: now,
  }
}

export async function advanceCommunityTournament(
  actor: { id: number, name: string },
  code: string,
  matchId: string,
  winnerName: string,
): Promise<PersistedTournament> {
  ensureTournamentTables()
  const cleanCode = code.trim().toUpperCase()
  const rows = await db.unsafe(
    'SELECT "id", "code", "name", "organizer_user_id", "status", "bracket_json", "created_at", "updated_at" FROM "community_tournaments" WHERE "code" = ? LIMIT 1',
    [cleanCode],
  ).execute() as unknown as Array<{
    id: number, code: string, name: string, organizer_user_id: number, status: string, bracket_json: string, created_at: string, updated_at: string
  }>
  const row = rows?.[0]
  if (!row) throw new RoomError('Community Cup not found.', 404)
  if (Number(row.organizer_user_id) !== actor.id) {
    throw new RoomError('Only the tournament organizer can record bracket match winners.', 403)
  }
  const current = hydrateTournament(row)
  const updatedBracket = advanceBracketMatch(current.bracket, matchId, winnerName)
  const champion = bracketChampion(updatedBracket)
  const nextStatus = champion ? 'completed' : 'active'
  const now = new Date().toISOString()
  await db.unsafe(
    'UPDATE "community_tournaments" SET "status" = ?, "bracket_json" = ?, "updated_at" = ? WHERE "id" = ?',
    [nextStatus, JSON.stringify(updatedBracket), now, current.id],
  ).execute()
  // Note: Public Discord/Slack champion webhooks are ONLY dispatched for verified live-room
  // tournament completions (`autoAdvanceTournamentByRoom`) to prevent manual webhook spam.
  return {
    ...current,
    status: nextStatus,
    champion,
    bracket: updatedBracket,
    updatedAt: now,
  }
}

/** Attaches a live spectatable room code to a Community Cup bracket match. */
export async function attachRoomToTournamentMatch(
  actor: { id: number, name: string },
  code: string,
  matchId: string,
  roomCode: string,
): Promise<PersistedTournament> {
  ensureTournamentTables()
  const cleanCode = code.trim().toUpperCase()
  const rows = await db.unsafe(
    'SELECT "id", "code", "name", "organizer_user_id", "status", "bracket_json", "created_at", "updated_at" FROM "community_tournaments" WHERE "code" = ? LIMIT 1',
    [cleanCode],
  ).execute() as unknown as Array<{
    id: number, code: string, name: string, organizer_user_id: number, status: string, bracket_json: string, created_at: string, updated_at: string
  }>
  const row = rows?.[0]
  if (!row) throw new RoomError('Community Cup not found.', 404)
  const current = hydrateTournament(row)
  const target = current.bracket.matches.find(m => m.id === matchId)
  if (!target) throw new RoomError('Bracket match not found.', 404)
  const isParticipant = target.playerA?.toLowerCase() === actor.name.toLowerCase() || target.playerB?.toLowerCase() === actor.name.toLowerCase()
  if (Number(row.organizer_user_id) !== actor.id && !isParticipant) {
    throw new RoomError('Only the organizer or a seated match player can launch this Cup match.', 403)
  }
  const nextMatches = current.bracket.matches.map(m => m.id === matchId ? { ...m, roomCode: roomCode.trim().toUpperCase() } : m)
  const nextBracket: TournamentBracket = { ...current.bracket, matches: nextMatches }
  const now = new Date().toISOString()
  await db.unsafe(
    'UPDATE "community_tournaments" SET "bracket_json" = ?, "updated_at" = ? WHERE "id" = ?',
    [JSON.stringify(nextBracket), now, current.id],
  ).execute()
  return { ...current, bracket: nextBracket, updatedAt: now }
}

/** Auto-advances any active Community Cup match linked to `roomCode` when the match finishes. */
export async function autoAdvanceTournamentByRoom(roomCode: string, winnerName: string): Promise<boolean> {
  ensureTournamentTables()
  const cleanRoom = roomCode.trim().toUpperCase()
  const cleanWinner = winnerName.trim()
  if (!cleanRoom || !cleanWinner) return false
  const rows = await db.unsafe(
    'SELECT "id", "code", "name", "organizer_user_id", "status", "bracket_json", "created_at", "updated_at" FROM "community_tournaments" WHERE "status" != \'completed\' ORDER BY "id" DESC LIMIT 40',
  ).execute() as unknown as Array<{
    id: number, code: string, name: string, organizer_user_id: number, status: string, bracket_json: string, created_at: string, updated_at: string
  }>
  for (const row of rows) {
    const cup = hydrateTournament(row)
    const match = cup.bracket.matches.find(m => m.roomCode?.toUpperCase() === cleanRoom && !m.winner)
    if (!match) continue
    const matchedPlayer = [match.playerA, match.playerB].find(p => p && p.toLowerCase() === cleanWinner.toLowerCase())
    if (!matchedPlayer) continue
    const updatedBracket = advanceBracketMatch(cup.bracket, match.id, matchedPlayer)
    const champion = bracketChampion(updatedBracket)
    const nextStatus = champion ? 'completed' : 'active'
    const now = new Date().toISOString()
    await db.unsafe(
      'UPDATE "community_tournaments" SET "status" = ?, "bracket_json" = ?, "updated_at" = ? WHERE "id" = ?',
      [nextStatus, JSON.stringify(updatedBracket), now, cup.id],
    ).execute()
    if (champion) {
      void postTournamentChampionWebhook({
        cupName: cup.name,
        code: cup.code,
        championName: champion,
      }).catch(() => {})
    }
    return true
  }
  return false
}
