import { defineCommand } from '@stacksjs/cli'
import { getRetentionFunnelSummary } from '../Engagement/Telemetry'

export default defineCommand({
  name: 'retention:funnel',
  description: 'Inspect server-side retention funnel milestone conversions across commanders',
  options: {
    '--days, -d': { description: 'Lookback window in days (0 = all time)', default: '30' },
  },
  async handle(options) {
    const days = Math.max(0, Math.round(Number(options.days ?? 30) || 0))
    const summary = await getRetentionFunnelSummary(days > 0 ? days : undefined)
    const label = summary.windowDays ? `Last ${summary.windowDays} days` : 'All Time'
    console.log(`\n=== Retention Funnel Summary (${label}) ===`)
    console.log(`Unique Commanders with Milestones: ${summary.totalCommanders}`)
    const entries = Object.entries(summary.milestones)
    if (!entries.length) {
      console.log('  (No milestones recorded yet.)\n')
      return
    }
    const denom = Math.max(1, summary.totalCommanders)
    for (const [milestone, count] of entries) {
      const pct = ((count / denom) * 100).toFixed(1)
      console.log(`  ${milestone.padEnd(22)} ${String(count).padStart(6)}  (${pct}%)`)
    }
    console.log('')
  },
})
