import { defineCommand } from '@stacksjs/cli'
import { db } from '@stacksjs/database'
import { setLiveOpsFlagOverride } from '../Engagement/Flags'
import { ensureEndgameTables, ensureWeekendWorldBoss, getWorldBossState } from '../Kingdom/Endgame'

export default defineCommand({
  name: 'empire:boss',
  description: 'Inspect, force-spawn, or reset the Eternal Empire Ashen Armada Dreadnought World Boss',
  options: {
    '--spawn': { description: 'Force-activate Live-Ops boss flag and ensure a boss exists for this week', default: 'false' },
    '--reset': { description: 'Restore current active boss HP to 100%', default: 'false' },
  },
  async handle(options) {
    ensureEndgameTables()
    const doSpawn = String(options.spawn ?? 'false') === 'true' || options.spawn === true
    const doReset = String(options.reset ?? 'false') === 'true' || options.reset === true
    if (doSpawn) {
      await setLiveOpsFlagOverride('liveops.ashen_armada_boss', true)
      await ensureWeekendWorldBoss()
    }
    const state = await getWorldBossState(null)
    if (doReset && state.boss) {
      await db.unsafe(
        'UPDATE "world_bosses" SET "current_hp" = "max_hp", "status" = \'active\', "defeated_at" = \'\', "updated_at" = ? WHERE "id" = ?',
        [new Date().toISOString(), state.boss.id],
      ).execute()
      console.log(`Reset World Boss #${state.boss.id} (${state.boss.name}) back to full HP (${state.boss.maxHp}).`)
    }
    const latest = await getWorldBossState(null)
    console.log('\n=== Eternal Empire World Boss Status ===')
    console.log(`Live-Ops Flag Active: ${latest.active ? 'YES' : 'NO'}`)
    if (!latest.boss) {
      console.log('No World Boss spawned for the current ISO week. Pass --spawn=true to force-spawn.\n')
      return
    }
    const b = latest.boss
    console.log(`Boss: ${b.name} (${b.bossKey}) · Status: ${b.status.toUpperCase()}`)
    console.log(`HP: ${b.currentHp.toLocaleString('en-US')} / ${b.maxHp.toLocaleString('en-US')} (${b.hpPct}%) · Ends: ${b.endsAt}`)
    console.log(`Top Commanders: ${latest.leaderboard.length} · Top Guilds: ${latest.guildLeaderboard.length}\n`)
  },
})
