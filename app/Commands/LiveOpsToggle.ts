import { defineCommand } from '@stacksjs/cli'
import { ENGAGEMENT_FLAG_NAMES, getAllEngagementFlags, setLiveOpsFlagOverride, type EngagementFlagName } from '../Engagement/Flags'

export default defineCommand({
  name: 'liveops:toggle',
  description: 'Toggle or reset a Live-Ops feature flag override (e.g. liveops.double_renown_weekend)',
  options: {
    '--flag, -f': { description: 'Feature flag name', default: 'liveops.double_renown_weekend' },
    '--state, -s': { description: 'Target state: on, off, or default', default: 'on' },
  },
  async handle(options) {
    const flag = String(options.flag ?? '').trim() as EngagementFlagName
    if (!ENGAGEMENT_FLAG_NAMES.includes(flag)) {
      console.error(`Unknown flag "${flag}". Valid flags:\n  ${ENGAGEMENT_FLAG_NAMES.join('\n  ')}`)
      process.exitCode = 1
      return
    }
    const rawState = String(options.state ?? 'on').trim().toLowerCase()
    const target: boolean | null = rawState === 'default' || rawState === 'reset'
      ? null
      : rawState === 'off' || rawState === 'false' || rawState === '0'
        ? false
        : true
    await setLiveOpsFlagOverride(flag, target)
    const flags = await getAllEngagementFlags(null)
    console.log(`Flag ${flag} => ${flags[flag] ? 'ON' : 'OFF'} (override: ${target === null ? 'cleared/default' : String(target)})`)
  },
})
