import type { NotificationConfig } from '@stacksjs/types'
import { env } from '@stacksjs/env'

/**
 * **Notification Configuration**
 *
 * This configuration defines all of your notification options. Because Stacks is fully-typed,
 * you may hover any of the options below and the definitions will be provided. In case
 * you have any questions, feel free to reach out via Discord or GitHub Discussions.
 */
export default {
  default: 'email',

  alerts: {
    ...(env.ALERTS_EMAIL ? { email: String(env.ALERTS_EMAIL) } : {}),
    ...(env.DISCORD_WEBHOOK_URL ? { discord: { webhookUrl: String(env.DISCORD_WEBHOOK_URL) } } : {}),
  },

  tracking: {
    enabled: true,
    body: true,
  },
} satisfies NotificationConfig
