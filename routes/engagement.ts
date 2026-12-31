import { route } from '@stacksjs/router'

/**
 * Daily Engagement, Royal Chronicle Seasons, Royal Herald Inbox, Live SSE Stream,
 * Notification Preferences, Web/Native Push & RFC 8058 Unsubscribe.
 * Mounted under `/api/engagement` via `app/Routes.ts`.
 */
route.get('/hub', 'Actions/Engagement/ShowDailyHubAction').middleware('throttle:60,1')
route.get('/daily-puzzle', 'Actions/Engagement/ShowDailyPuzzleAction').middleware('throttle:60,1')
route.get('/daily-trial/leaderboard', 'Actions/Engagement/DailyTrialLeaderboardAction').middleware('throttle:60,1')
route.get('/daily-trial/run/:id', 'Actions/Engagement/ShowDailyTrialRunAction').middleware('throttle:60,1')
route.get('/spotlight', 'Actions/Engagement/ShowDailySpotlightAction').middleware('throttle:60,1')
route.get('/push/vapid-key', 'Actions/Engagement/VapidPublicKeyAction').middleware('throttle:60,1')
route.get('/empire-leaderboard', 'Actions/Kingdom/EmpireLeaderboardAction').middleware('throttle:60,1')
route.get('/guild-leaderboard', 'Actions/Kingdom/GuildLeaderboardAction').middleware('throttle:60,1')

// RFC 8058 one-click email unsubscribe (signed HMAC token, no login or CSRF cookie required)
route.post('/unsubscribe', 'Actions/Engagement/OneClickUnsubscribeAction').middleware('throttle:30,1')

route.group({ middleware: ['auth'] }, () => {
  route.post('/check-in', 'Actions/Engagement/DailyCheckInAction').middleware('throttle:20,1')
  route.post('/daily-puzzle', 'Actions/Engagement/SubmitDailyPuzzleAction').middleware('throttle:20,1')
  route.post('/daily-trial', 'Actions/Engagement/SubmitDailyTrialAction').middleware('throttle:20,1')
  route.post('/contracts/sync', 'Actions/Engagement/SyncContractsAction').middleware('throttle:60,1')
  route.post('/contracts/claim', 'Actions/Engagement/ClaimContractAction').middleware('throttle:30,1')
  route.post('/contracts/reroll', 'Actions/Engagement/RerollContractAction').middleware('throttle:10,1')
  route.post('/deeds/sync', 'Actions/Engagement/SyncDeedsAction').middleware('throttle:30,1')
  route.post('/season/claim', 'Actions/Engagement/ClaimSeasonRewardAction').middleware('throttle:30,1')

  // Royal Herald In-App Inbox (Stacks useDatabase() + live SSE via createBroadcastResponse)
  route.get('/inbox', 'Actions/Engagement/ListInboxAction').middleware('throttle:60,1')
  route.post('/inbox/:id/read', 'Actions/Engagement/MarkInboxReadAction').middleware('throttle:60,1')
  route.post('/inbox/read-all', 'Actions/Engagement/MarkAllInboxReadAction').middleware('throttle:30,1')
  route.delete('/inbox/:id', 'Actions/Engagement/DeleteInboxItemAction').middleware('throttle:60,1')
  route.get('/stream', 'Actions/Engagement/StreamInboxAction').middleware('throttle:20,1')

  // Notification Preferences & Push Device Subscriptions
  route.get('/preferences', 'Actions/Engagement/ShowNotificationPrefsAction').middleware('throttle:60,1')
  route.put('/preferences', 'Actions/Engagement/UpdateNotificationPrefsAction').middleware('throttle:20,1')
  route.post('/push/subscribe', 'Actions/Engagement/SubscribePushAction').middleware('throttle:15,1')
  route.delete('/push/subscribe', 'Actions/Engagement/UnsubscribePushAction').middleware('throttle:15,1')
})
