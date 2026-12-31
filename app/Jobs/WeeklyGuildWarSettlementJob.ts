import { db, mutationCount } from '@stacksjs/database'
import { useDatabase } from '@stacksjs/notifications'
import { Job } from '@stacksjs/queue'
import { utcIsoWeekKey } from '../../resources/game/daily-contracts'
import { ensureEngagementBroadcastHub } from '../Engagement/BroadcastHub'
import { dispatchUserPush } from '../Engagement/PushDispatcher'
import { ensureEngagementTables, grantOrBankEmpireCrate } from '../Engagement/Store'
import { settleEndedRivalGuildWars } from '../Kingdom/Endgame'
import { ensureKingdomTables } from '../Kingdom/Store'

/**
 * Settles the previous ISO week's Guild Frontier War brackets every Monday 00:05 UTC,
 * awarding Supply Crates & Royal Herald notices idempotently to all participating members.
 */
export default new Job({
  name: 'WeeklyGuildWarSettlementJob',
  description: 'Settle weekly Guild Frontier War brackets and deliver bracket Supply Crates idempotently to guild members',
  queue: 'kingdom',
  tries: 3,
  backoff: [60, 300, 900],
  async handle(payload?: { weekKey?: string }) {
    ensureEngagementTables()
    ensureKingdomTables()
    ensureEngagementBroadcastHub()
    const prevDate = new Date(Date.now() - 24 * 3_600_000)
    const weekKey = payload?.weekKey || utcIsoWeekKey(prevDate)
    const nowIso = new Date().toISOString()

    await db.unsafe(`
      CREATE TABLE IF NOT EXISTS "guild_war_settlements" (
        "id" INTEGER PRIMARY KEY AUTOINCREMENT,
        "week_key" TEXT NOT NULL,
        "guild_tag" TEXT NOT NULL,
        "user_id" INTEGER NOT NULL,
        "rank" INTEGER NOT NULL DEFAULT 0,
        "settled_at" TEXT NOT NULL,
        UNIQUE("week_key", "user_id")
      )
    `).execute()

    const guilds = await db.unsafe(
      `SELECT "guild_tag", "wonder_name", "weekly_campaign_points"
       FROM "guild_citadels"
       WHERE "weekly_campaign_week_key" = ? AND "weekly_campaign_points" > 0
       ORDER BY "weekly_campaign_points" DESC
       LIMIT 50`,
      [weekKey],
    ).execute() as unknown as Array<{ guild_tag: string, wonder_name: string, weekly_campaign_points: number }>

    let rewardedMembers = 0
    for (let i = 0; i < guilds.length; i++) {
      const g = guilds[i]!
      const rank = i + 1
      const tier = rank <= 3 ? 'Pantheon' : rank <= 10 ? 'Gold' : rank <= 25 ? 'Silver' : 'Bronze'
      const bonusPlanks = rank <= 3 ? 250 : rank <= 10 ? 160 : 100
      const bonusGold = rank <= 3 ? 25 : rank <= 10 ? 15 : 8

      // Deterministically paginate all guild members without a 60-member cutoff
      let lastUserId = 0
      while (true) {
        const members = await db.unsafe(
          'SELECT "user_id", COALESCE("guild_tag_changed_at", \'\') AS "guild_tag_changed_at" FROM "player_profiles" WHERE UPPER(TRIM("guild_tag")) = ? AND "user_id" > ? ORDER BY "user_id" ASC LIMIT 100',
          [g.guild_tag, lastUserId],
        ).execute() as unknown as Array<{ user_id: number, guild_tag_changed_at: string }>
        if (!members.length) break
        for (const m of members) {
          const uid = Number(m.user_id)
          if (uid > lastUserId) lastUserId = uid
          if (!uid) continue
          // Guard against last-minute tag hopping to poach Pantheon War Crates (require 12h tenure when changed timestamp exists)
          if (m.guild_tag_changed_at) {
            const changedMs = Date.parse(m.guild_tag_changed_at)
            if (Number.isFinite(changedMs) && (Date.now() - changedMs) < 12 * 3_600_000) continue
          }
          // Atomic idempotency claim prevents duplicate crates on job retry or tag-switching
          const claim = await db.unsafe(
            'INSERT OR IGNORE INTO "guild_war_settlements" ("week_key", "guild_tag", "user_id", "rank", "settled_at") VALUES (?, ?, ?, ?, ?)',
            [weekKey, g.guild_tag, uid, rank, nowIso],
          ).execute()
          if (mutationCount(claim) <= 0) continue

          grantOrBankEmpireCrate(uid, {
            source: `guild-war:${weekKey}:${g.guild_tag}:${uid}`,
            label: `${tier} Guild War Crate (#${rank})`,
            planks: bonusPlanks,
            stone: Math.round(bonusPlanks * 0.8),
            gold: bonusGold,
            hasteMinutes: rank <= 3 ? 45 : 20,
          })
          const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [uid]).execute() as unknown as { locale?: string }[]
          const isDe = locRows[0]?.locale === 'de'
          const title = isDe
            ? `[${g.guild_tag}] belegte Platz #${rank} (${tier}-Liga)!`
            : `[${g.guild_tag}] finished #${rank} (${tier} Bracket)!`
          const body = isDe
            ? `Deine Gilde sammelte ${g.weekly_campaign_points.toLocaleString('de-DE')} Kriegspunkte. Eine ${tier}-Kiste wartet in deiner Hauptstadt!`
            : `Your guild earned ${g.weekly_campaign_points.toLocaleString('en-US')} Frontier Points. A ${tier} Supply Crate awaits in your Capital!`
          await useDatabase().send({
            userId: uid,
            type: 'guild.war_settled',
            data: { title, body, url: '/kingdom?tab=wonder' },
            idempotencyKey: `guild-war:${weekKey}:${uid}`,
          })
          await dispatchUserPush(uid, 'guild_rallies', {
            title,
            body,
            url: '/kingdom?tab=wonder',
            tag: `guild-war-${weekKey}`,
          }).catch(() => {})
          rewardedMembers++
        }
        if (members.length < 100) break
      }
    }
    const rivalWarsSettled = await settleEndedRivalGuildWars(weekKey).catch(() => 0)
    return { weekKey, guildsSettled: guilds.length, rewardedMembers, rivalWarsSettled }
  },
})
