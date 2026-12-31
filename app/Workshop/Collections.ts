import { db, mutationCount } from '@stacksjs/database'
import type { WorkshopMapSummary } from '../../resources/game/workshop'
import { dispatchUserPush } from '../Engagement/PushDispatcher'
import { awardSeasonRenown, grantOrBankEmpireCrate, syncPlayerDeeds } from '../Engagement/Store'
import { listWorkshopMaps } from './Store'

let collectionTablesReady = false

export function resetWorkshopCollectionSchemaCache(): void {
  collectionTablesReady = false
}

export function ensureWorkshopCollectionTables(): void {
  if (collectionTablesReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "workshop_collections" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "slug" TEXT NOT NULL UNIQUE,
      "title" TEXT NOT NULL,
      "description" TEXT NOT NULL DEFAULT '',
      "filter_tag" TEXT NOT NULL DEFAULT '',
      "filter_players" INTEGER NOT NULL DEFAULT 0,
      "sort_order" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "workshop_creator_milestones" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "milestone_key" TEXT NOT NULL,
      "renown_awarded" INTEGER NOT NULL DEFAULT 0,
      "claimed_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_workshop_creator_milestone_pair" ON "workshop_creator_milestones" ("user_id", "milestone_key")').execute()

  const defaults = [
    { slug: 'ranked-1v1', title: '1v1 Tournament Arenas', description: 'Balanced symmetrical islands tuned for competitive 1v1 duels.', tag: 'mirror', players: 2, order: 1 },
    { slug: 'coop-expeditions', title: '2v2 & Co-op Expeditions', description: 'Team-focused scenarios built for allied logistics and joint sieges.', tag: '2v2', players: 4, order: 2 },
    { slug: 'naval-archipelagos', title: 'Naval Archipelagos', description: 'Shipyard-heavy island chains demanding ferries and coastal landings.', tag: 'naval', players: 0, order: 3 },
    { slug: 'community-hall', title: 'Most Upvoted Classics', description: 'Highest-rated community maps across all player counts.', tag: '', players: 0, order: 4 },
  ]
  const now = new Date().toISOString()
  for (const c of defaults) {
    db.unsafe(
      `INSERT OR IGNORE INTO "workshop_collections" ("slug", "title", "description", "filter_tag", "filter_players", "sort_order", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [c.slug, c.title, c.description, c.tag, c.players, c.order, now, now],
    ).execute()
  }
  collectionTablesReady = true
}

export type CartographerTier = 'Apprentice Scribe' | 'Journeying Mapmaker' | 'Master Cartographer' | 'Grand Cartographer'

export function cartographerTierFor(totalPlays: number, totalUpvotes: number): CartographerTier {
  if (totalPlays >= 250 || totalUpvotes >= 100) return 'Grand Cartographer'
  if (totalPlays >= 50 || totalUpvotes >= 25) return 'Master Cartographer'
  if (totalPlays >= 10 || totalUpvotes >= 5) return 'Journeying Mapmaker'
  return 'Apprentice Scribe'
}

const CREATOR_MILESTONES: ReadonlyArray<{
  key: string
  metric: 'plays' | 'upvotes'
  threshold: number
  renown: number
  label: string
  grantsPrestigeDeed?: boolean
}> = [
  { key: 'plays-10', metric: 'plays', threshold: 10, renown: 40, label: '10 Community Plays' },
  { key: 'plays-50', metric: 'plays', threshold: 50, renown: 100, label: '50 Community Plays', grantsPrestigeDeed: true },
  { key: 'plays-250', metric: 'plays', threshold: 250, renown: 250, label: '250 Community Plays', grantsPrestigeDeed: true },
  { key: 'upvotes-5', metric: 'upvotes', threshold: 5, renown: 40, label: '5 Workshop Upvotes' },
  { key: 'upvotes-25', metric: 'upvotes', threshold: 25, renown: 100, label: '25 Workshop Upvotes', grantsPrestigeDeed: true },
  { key: 'upvotes-100', metric: 'upvotes', threshold: 100, renown: 250, label: '100 Workshop Upvotes', grantsPrestigeDeed: true },
]

/** Checks & awards idempotent Workshop Creator Milestones whenever a map receives a play or upvote. */
export async function checkWorkshopCreatorMilestones(mapId: number): Promise<{ newlyUnlocked: string[], tier: CartographerTier }> {
  ensureWorkshopCollectionTables()
  const owners = await db.unsafe(
    'SELECT "user_id", "author_name" FROM "workshop_maps" WHERE "id" = ? LIMIT 1',
    [mapId],
  ).execute() as unknown as Array<{ user_id: number, author_name: string }>
  const owner = owners[0]
  if (!owner || Number(owner.user_id) <= 0) return { newlyUnlocked: [], tier: 'Apprentice Scribe' }

  const authorId = Number(owner.user_id)
  const totals = await db.unsafe(
    'SELECT COALESCE(SUM("plays"), 0) AS plays, COALESCE(SUM("upvotes"), 0) AS upvotes FROM "workshop_maps" WHERE "user_id" = ?',
    [authorId],
  ).execute() as unknown as Array<{ plays: number, upvotes: number }>
  const totalPlays = Number(totals[0]?.plays ?? 0)
  const totalUpvotes = Number(totals[0]?.upvotes ?? 0)
  const tier = cartographerTierFor(totalPlays, totalUpvotes)
  const now = new Date().toISOString()

  const newlyUnlocked: string[] = []
  for (const m of CREATOR_MILESTONES) {
    const val = m.metric === 'plays' ? totalPlays : totalUpvotes
    if (val < m.threshold) continue
    const ins = await db.unsafe(
      'INSERT OR IGNORE INTO "workshop_creator_milestones" ("user_id", "milestone_key", "renown_awarded", "claimed_at") VALUES (?, ?, ?, ?)',
      [authorId, m.key, m.renown, now],
    ).execute()
    if (mutationCount(ins) <= 0) continue

    newlyUnlocked.push(m.key)
    awardSeasonRenown(authorId, m.renown, `workshop_milestone:${m.key}`)
    grantOrBankEmpireCrate(authorId, {
      source: `workshop-milestone:${authorId}:${m.key}`,
      label: `Cartographer Milestone Crate (${m.label})`,
      planks: 90,
      stone: 75,
      gold: 35,
      manna: 20,
      relicShards: 12,
      hasteMinutes: 15,
    })
    void dispatchUserPush(authorId, 'workshop_spotlight', {
      title: `🗺️ Cartographer Milestone: ${m.label}!`,
      body: `Your Workshop maps reached ${m.label}! Claimed +${m.renown} Renown, a Cartographer Crate, and rank "${tier}".`,
      url: '/workshop',
      tag: `ws-milestone-${m.key}`,
    }).catch(() => {})
    if (m.grantsPrestigeDeed) {
      void syncPlayerDeeds({ id: authorId, name: String(owner.author_name || 'Mapmaker') }, { 'prestige-cartographer': now }, 'workshop', { trustedServer: true }).catch(() => {})
    }
  }

  return { newlyUnlocked, tier }
}

export interface CuratedWorkshopCollection {
  slug: string
  title: string
  description: string
  filterTag: string
  filterPlayers: number
  maps: WorkshopMapSummary[]
}

export function listWorkshopCollections(viewerId?: number | null): CuratedWorkshopCollection[] {
  ensureWorkshopCollectionTables()
  const rows = db.unsafe(
    'SELECT "slug", "title", "description", "filter_tag", "filter_players" FROM "workshop_collections" ORDER BY "sort_order" ASC, "id" ASC LIMIT 12',
  ).execute() as unknown as Array<{ slug: string, title: string, description: string, filter_tag: string, filter_players: number }>

  return (Array.isArray(rows) ? rows : []).map((row) => {
    const filterTag = String(row.filter_tag || '')
    const filterPlayers = Number(row.filter_players || 0)
    const found = listWorkshopMaps({
      q: filterTag || undefined,
      players: filterPlayers > 0 ? filterPlayers : undefined,
      sort: 'popular',
      limit: 6,
      userId: viewerId,
    })
    return {
      slug: String(row.slug),
      title: String(row.title),
      description: String(row.description),
      filterTag,
      filterPlayers,
      maps: found.maps,
    }
  })
}
