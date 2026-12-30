import { createBroadcastHub } from '@stacksjs/realtime'

let hubStarted = false

/**
 * Ensures the in-process Stacks HTTP/SSE broadcast hub is initialized without
 * opening a separate WebSocket port. `useDatabase().send()` automatically emits
 * `notifications.created` onto `private-user.{userId}` after transaction commit.
 */
export function ensureEngagementBroadcastHub(): void {
  if (hubStarted) return
  try {
    createBroadcastHub()
    hubStarted = true
  }
  catch {
    // Hub may already be active in the current process.
    hubStarted = true
  }
}
