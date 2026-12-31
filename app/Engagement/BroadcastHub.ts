import { createBroadcastHub, getServer } from '@stacksjs/realtime'

let hubStarted = false

/**
 * Ensures the in-process Stacks HTTP/SSE broadcast hub is initialized without
 * opening a separate WebSocket port. `useDatabase().send()` automatically emits
 * `notifications.created` onto `private-user.{userId}` after transaction commit.
 */
export function ensureEngagementBroadcastHub(): void {
  if (hubStarted && getServer()) return
  try {
    if (!getServer()) createBroadcastHub()
    hubStarted = true
  }
  catch {
    hubStarted = true
  }
}
