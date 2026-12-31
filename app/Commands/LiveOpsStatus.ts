import { defineCommand } from '@stacksjs/cli'
import { ENGAGEMENT_FLAG_NAMES, getAllEngagementFlags } from '../Engagement/Flags'

export default defineCommand({
  name: 'liveops:status',
  description: 'Display active status for all Engagement, Eternal Empire, and Live-Ops feature flags',
  async handle() {
    const flags = await getAllEngagementFlags(null)
    console.log('\n=== Live-Ops & Engagement Feature Flags ===')
    for (const name of ENGAGEMENT_FLAG_NAMES) {
      const active = Boolean(flags[name])
      console.log(`  ${active ? '[ON ]' : '[OFF]'}  ${name}`)
    }
    console.log('')
  },
})
