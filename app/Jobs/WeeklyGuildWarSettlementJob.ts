import { db } from '@stacksjs/database'
import { useDatabase } from '@stacksjs/notifications'
import { Job } from '@stacksjs/queue'
import { utcIsoWeekKey } from '../../resources/game/daily-contracts'
import { ensureEngagementBroadcastHub } from '../Engagement/BroadcastHub'
import { ensureEngagementTables, grantOrBankEmpireCrate } from '../Engagement/Store'
import { ensureKingdomTables } from '../Kingdom/Store'

/**
 * Settles the previous ISO week's Guild Frontier War brackets every Monday 00:05 UTC,
 * awarding Supply Crates & Royal Herald notices to participating members of ranked guilds.
 */
export default new Job({
  name: 'WeeklyGuildWarSettlementJob',
  description: 'Settle weekly Guild Frontier War brackets and deliver bracket Supply Crates to guild members',
  queue: 'kingdom',
  tries: 3,
  backoff: [60, 300, 900],
  async handle(payload?: { weekKey?: string }) {
    ensureEngagementTables()
    ensureKingdomTables()
    ensureEngagementBroadcastHub()
    const prevDate = new Date(Date.now() - 24 * 3_600_000)
    const weekKey = payload?.weekKey || utcIsoWeekKey(prevDate)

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
      const members = await db.unsafe(
        'SELECT "user_id" FROM "player_profiles" WHERE UPPER(TRIM("guild_tag")) = ? LIMIT 60',
        [g.guild_tag],
      ).execute() as unknown as Array<{ user_id: number }>
      for (const m of members) {
        const uid = Number(m.user_id)
        if (!uid) continue
        grantOrBankEmpireCrate(uid, {
          source: `guild-war:${weekKey}:${g.guild_tag}`,
          label: `${tier} Guild War Crate (#${rank})`,
          planks: bonusPlanks,
          stone: Math.round(bonusPlanks * 0.8),
          gold: bonusGold,
          hasteMinutes: rank <= 3 ? 45 : 20,
        })
        await useDatabase().send({
          userId: uid,
          type: 'guild.war_settled',
          data: {
            title: `[${g.guild_tag}] finished #${rank} (${tier} Bracket)!`,
            body: `Your guild earned ${g.weekly_campaign_points.toLocaleString('en-US')} Frontier Points. A ${tier} Supply Crate awaits in your Capital!`,
            url: '/kingdom?tab=wonder',
          },
          idempotencyKey: `guild-war:${weekKey}:${uid}`,
        })
        rewardedMembers++
      }
    }
    return { weekKey, guildsSettled: guilds.length, rewardedMembers }
  },
})
