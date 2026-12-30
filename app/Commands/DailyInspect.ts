import { defineCommand } from '@stacksjs/cli'
import { db } from '@stacksjs/database'
import { dailyChallengeFor, utcDateKey } from '../../resources/game/daily-challenge'
import { ensureEngagementTables, getDailySpotlight } from '../Engagement/Store'

export default defineCommand({
  name: 'daily:inspect',
  description: 'Inspect today or upcoming Daily Trial seeds, edicts, par times, spotlight, and participation counts',
  options: {
    '--date': { description: 'Starting UTC date (YYYY-MM-DD)', default: '' },
    '--days, -d': { description: 'Number of consecutive days to inspect (1–14)', default: '7' },
  },
  handle(options) {
    ensureEngagementTables()
    const days = Math.max(1, Math.min(14, Math.round(Number(options.days ?? 7) || 7)))
    const baseKey = String(options.date ?? '').trim() || utcDateKey()
    const baseDate = new Date(`${baseKey}T12:00:00Z`)
    if (Number.isNaN(baseDate.getTime())) {
      console.error(`Invalid --date "${baseKey}". Use YYYY-MM-DD.`)
      process.exitCode = 1
      return
    }

    console.log(`\n=== Daily Frontier Schedule (${days}d starting ${baseKey}) ===`)
    for (let i = 0; i < days; i++) {
      const dt = new Date(baseDate.getTime() + i * 86_400_000)
      const key = utcDateKey(dt)
      const ch = dailyChallengeFor(key)
      const runRows = db.unsafe(
        'SELECT COUNT(*) as cnt, COALESCE(MAX("score"), 0) as top_score FROM "daily_trial_runs" WHERE "date_key" = ?',
        [key],
      ).execute() as unknown as { cnt: number, top_score: number }[]
      const sp = i === 0 ? getDailySpotlight(key) : null
      const runs = Number(runRows[0]?.cnt ?? 0)
      const topScore = Number(runRows[0]?.top_score ?? 0)
      console.log(
        `${key} [${ch.format.toUpperCase()}] ${ch.civilization} vs ${ch.rivalCiv} (${ch.rivalPersonality}) · ${ch.victory} · Edict: ${ch.edictTitle} · Gold <=${Math.round(ch.parTimes.goldSeconds / 60)}m · Runs: ${runs} (top ${topScore})`,
      )
      if (sp) {
        console.log(`  Spotlight: #${sp.workshopMapId} "${sp.title}" by ${sp.authorName} (${sp.plays} plays today)`)
      }
    }
    console.log('')
  },
})
