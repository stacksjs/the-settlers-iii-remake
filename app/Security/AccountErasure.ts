import { db } from '@stacksjs/database'

async function safeExec(sql: string, params: unknown[]): Promise<void> {
  try {
    await db.unsafe(sql, params).execute()
  }
  catch {
    // Table may not exist yet in fresh/minimal environments
  }
}

/**
 * GDPR Art. 17 & Apple App Store Guideline 5.1.1(v) complete erasure hook.
 * Invoked by Stacks' `DeleteAccountAction` (`config.auth.beforeUserDelete`) inside
 * the account-deletion transaction to purge or anonymize all game-specific rows
 * across all Eternal Empire, Engagement, Social, Workshop, and Save tables.
 */
export async function eraseGameAccountData(userId: number): Promise<void> {
  if (!Number.isInteger(userId) || userId <= 0) return

  // 1. Transfer Guild Founder leadership before removing guild membership
  try {
    const memberships = await db.unsafe(
      'SELECT "guild_tag", "role" FROM "guild_memberships" WHERE "user_id" = ?',
      [userId],
    ).execute() as unknown as Array<{ guild_tag: string, role: string }>
    await safeExec('DELETE FROM "guild_memberships" WHERE "user_id" = ?', [userId])
    for (const m of memberships ?? []) {
      if (m.role !== 'founder') continue
      const heir = await db.unsafe(
        'SELECT "user_id" FROM "guild_memberships" WHERE "guild_tag" = ? ORDER BY CASE WHEN "role" = \'officer\' THEN 0 ELSE 1 END, "joined_at" ASC LIMIT 1',
        [m.guild_tag],
      ).execute() as unknown as { user_id: number }[]
      if (heir?.[0]) {
        await safeExec(
          'UPDATE "guild_memberships" SET "role" = \'founder\' WHERE "guild_tag" = ? AND "user_id" = ?',
          [m.guild_tag, Number(heir[0].user_id)],
        )
      }
    }
  }
  catch { /* ignore if guild tables not initialized */ }

  // 2. Purge personal kingdom buildings, marches, trade routes, sieges, and capitals
  try {
    const ks = await db.unsafe(
      'SELECT "id" FROM "kingdoms" WHERE "user_id" = ?',
      [userId],
    ).execute() as unknown as { id: number }[]
    for (const k of ks ?? []) {
      await safeExec('DELETE FROM "kingdom_buildings" WHERE "kingdom_id" = ?', [k.id])
      await safeExec('DELETE FROM "world_marches" WHERE "source_kingdom_id" = ? OR "target_kingdom_id" = ?', [k.id, k.id])
      await safeExec('DELETE FROM "standing_trade_routes" WHERE "source_kingdom_id" = ? OR "target_kingdom_id" = ?', [k.id, k.id])
    }
  }
  catch { /* ignore */ }

  await safeExec('DELETE FROM "kingdoms" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "kingdom_researches" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "world_marches" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "standing_trade_routes" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "world_boss_contributions" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "live_siege_sessions" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "raid_reports" WHERE "attacker_user_id" = ? OR "defender_user_id" = ?', [userId, userId])

  // 3. Purge Social, Chat, Invites, Friendships, Moderation
  await safeExec('DELETE FROM "direct_messages" WHERE "sender_id" = ? OR "recipient_id" = ?', [userId, userId])
  await safeExec('DELETE FROM "friendships" WHERE "requester_id" = ? OR "addressee_id" = ?', [userId, userId])
  await safeExec('DELETE FROM "room_invites" WHERE "sender_id" = ? OR "recipient_id" = ?', [userId, userId])
  await safeExec('DELETE FROM "guild_messages" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "player_profiles" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "ranked_match_history" WHERE "user_id" = ? OR "opponent_user_id" = ?', [userId, userId])
  await safeExec('DELETE FROM "ranked_season_archives" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "moderation_reports" WHERE "reporter_user_id" = ?', [userId])
  await safeExec('DELETE FROM "user_sanctions" WHERE "user_id" = ?', [userId])

  // 4. Purge Saves, Campaigns, Highscores, Workshop authored content & votes
  await safeExec('DELETE FROM "cloud_save_slots" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "campaign_saves" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "highscores" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "workshop_map_votes" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "workshop_comments" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "workshop_creator_milestones" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "workshop_maps" WHERE "user_id" = ?', [userId])

  // 5. Purge Daily Engagement, Seasons, Push Devices, Preferences, Notifications, Telemetry
  await safeExec('DELETE FROM "daily_trial_runs" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "daily_puzzle_runs" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "daily_contract_progresses" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "daily_podium_settlements" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "player_deeds" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "player_engagements" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "season_progresses" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "season_era_archives" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "spotlight_user_plays" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "mp_daily_bot_crates" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "guild_war_settlements" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "push_devices" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "notification_preferences" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "notifications" WHERE "user_id" = ?', [userId])
  await safeExec('DELETE FROM "retention_funnel_events" WHERE "user_id" = ?', [userId])
}

/** Collects a GDPR Art. 15/20 portable export of all game-domain data for `userId`. */
export async function exportGameAccountData(userId: number): Promise<Record<string, unknown>> {
  const safeSelect = async (sql: string, params: unknown[]) => {
    try {
      const rows = await db.unsafe(sql, params).execute()
      return Array.isArray(rows) ? rows : []
    }
    catch {
      return []
    }
  }

  return {
    exportedAt: new Date().toISOString(),
    userId,
    profile: await safeSelect('SELECT * FROM "player_profiles" WHERE "user_id" = ?', [userId]),
    engagement: await safeSelect('SELECT * FROM "player_engagements" WHERE "user_id" = ?', [userId]),
    seasons: await safeSelect('SELECT * FROM "season_progresses" WHERE "user_id" = ?', [userId]),
    seasonArchives: await safeSelect('SELECT * FROM "season_era_archives" WHERE "user_id" = ?', [userId]),
    rankedArchives: await safeSelect('SELECT * FROM "ranked_season_archives" WHERE "user_id" = ?', [userId]),
    rankedHistory: await safeSelect('SELECT * FROM "ranked_match_history" WHERE "user_id" = ?', [userId]),
    deeds: await safeSelect('SELECT * FROM "player_deeds" WHERE "user_id" = ?', [userId]),
    dailyTrials: await safeSelect('SELECT * FROM "daily_trial_runs" WHERE "user_id" = ?', [userId]),
    dailyPuzzles: await safeSelect('SELECT * FROM "daily_puzzle_runs" WHERE "user_id" = ?', [userId]),
    kingdoms: await safeSelect('SELECT * FROM "kingdoms" WHERE "user_id" = ?', [userId]),
    kingdomResearch: await safeSelect('SELECT * FROM "kingdom_researches" WHERE "user_id" = ?', [userId]),
    standingTradeRoutes: await safeSelect('SELECT * FROM "standing_trade_routes" WHERE "user_id" = ?', [userId]),
    highscores: await safeSelect('SELECT "id", "civilization", "mode", "map_name", "outcome", "score", "duration_seconds", "created_at" FROM "highscores" WHERE "user_id" = ?', [userId]),
    campaignSaves: await safeSelect('SELECT "id", "completed_json", "last_group", "updated_at" FROM "campaign_saves" WHERE "user_id" = ?', [userId]),
    cloudSaveSlots: await safeSelect('SELECT "slot", "label", "civilization", "map_name", "updated_at" FROM "cloud_save_slots" WHERE "user_id" = ?', [userId]),
    workshopMaps: await safeSelect('SELECT "id", "title", "description", "tags", "upvotes", "plays", "created_at" FROM "workshop_maps" WHERE "user_id" = ?', [userId]),
    workshopComments: await safeSelect('SELECT "id", "map_id", "body", "created_at" FROM "workshop_comments" WHERE "user_id" = ?', [userId]),
    directMessagesSent: await safeSelect('SELECT "id", "recipient_id", "body", "created_at" FROM "direct_messages" WHERE "sender_id" = ?', [userId]),
    guildMessages: await safeSelect('SELECT "id", "guild_tag", "body", "created_at" FROM "guild_messages" WHERE "user_id" = ?', [userId]),
    notificationPreferences: await safeSelect('SELECT * FROM "notification_preferences" WHERE "user_id" = ?', [userId]),
    pushDevicesCount: (await safeSelect('SELECT "id", "platform", "driver", "created_at" FROM "push_devices" WHERE "user_id" = ?', [userId])).length,
  }
}
