import { route } from '@stacksjs/router'

/**
 * Application API routes mounted under `/api` via `app/Routes.ts`.
 * Framework auth routes load automatically from defaults; game endpoints
 * declare explicit auth and rate-limit middleware below.
 *
 * @see https://docs.stacksjs.com/routing
 */

// Game-specific readiness probe (checks SQLite, multiplayer room registry, and studio voice pack).
// Stacks' built-in GET /api/health remains active for platform release/cache/DB latency checks.
route.get('/readiness', 'Actions/Health/HealthCheckAction').middleware('throttle:60,1')

// Hall of Fame / Highscores: public leaderboard read, replay download, authenticated score submission.
route.get('/highscores', 'Actions/Highscores/ListHighscoresAction').middleware('throttle:60,1')
route.get('/highscores/:id/replay', 'Actions/Highscores/ShowHighscoreReplayAction').middleware('throttle:30,1')
route.post('/highscores', 'Actions/Highscores/SubmitHighscoreAction').middleware(['auth', 'throttle:20,1'])

// Cloud-synced campaign progress for signed-in commanders.
route.get('/campaigns/progress', 'Actions/Campaigns/ShowCampaignProgressAction').middleware('auth')
route.put('/campaigns/progress', 'Actions/Campaigns/SaveCampaignProgressAction').middleware(['auth', 'throttle:30,1'])

// Cloud-synced 8-slot settlement saves across web, macOS, and iOS.
route.get('/saves/slots', 'Actions/Saves/ListCloudSavesAction').middleware('auth')
route.put('/saves/slots/:slot', 'Actions/Saves/SaveCloudSlotAction').middleware(['auth', 'throttle:30,1'])
route.delete('/saves/slots/:slot', 'Actions/Saves/DeleteCloudSlotAction').middleware(['auth', 'throttle:30,1'])

// Community Map & Scenario Workshop.
route.get('/workshop/collections', 'Actions/Workshop/ListWorkshopCollectionsAction').middleware('throttle:60,1')
route.get('/workshop/maps', 'Actions/Workshop/ListWorkshopMapsAction').middleware('throttle:60,1')
route.get('/workshop/maps/:id', 'Actions/Workshop/ShowWorkshopMapAction').middleware('throttle:30,1')
route.post('/workshop/maps', 'Actions/Workshop/PublishWorkshopMapAction').middleware(['auth', 'throttle:10,1'])
route.delete('/workshop/maps/:id', 'Actions/Workshop/DeleteWorkshopMapAction').middleware(['auth', 'throttle:20,1'])
route.post('/workshop/maps/:id/upvote', 'Actions/Workshop/UpvoteWorkshopMapAction').middleware(['auth', 'throttle:30,1'])
route.post('/workshop/maps/:id/play', 'Actions/Workshop/PlayWorkshopMapAction').middleware('throttle:60,1')
route.get('/workshop/maps/:id/comments', 'Actions/Workshop/ListWorkshopCommentsAction').middleware('throttle:60,1')
route.post('/workshop/maps/:id/comments', 'Actions/Workshop/CreateWorkshopCommentAction').middleware(['auth', 'throttle:20,1'])
route.delete('/workshop/comments/:id', 'Actions/Workshop/DeleteWorkshopCommentAction').middleware(['auth', 'throttle:20,1'])

// Public commander directory, guild standings & public profiles (works signed-out too).
route.get('/players', 'Actions/Social/ListPlayersAction').middleware('throttle:60,1')
route.get('/guilds', 'Actions/Social/ListGuildsAction').middleware('throttle:60,1')
route.get('/profiles/:handle', 'Actions/Social/ShowProfileAction').middleware('throttle:60,1')
route.get('/pulse', 'Actions/Social/LivePulseAction').middleware('throttle:60,1')

// Studio character voice pack manifest (always HTTP 200 so clients never 404 when audio packs are absent).
route.get('/voices/manifest', 'Actions/Audio/VoicePackManifestAction')

// Dynamic cached OpenGraph SVG cards, RSS 2.0 feeds, live spectator hub, and Community Cup brackets
route.get('/og/:kind/:id', 'Actions/Engagement/OgCardAction').middleware('throttle:60,1')
route.get('/feeds/:feed', 'Actions/Engagement/FeedRssAction').middleware('throttle:30,1')
route.get('/spectate/live', 'Actions/Multiplayer/ListLiveMatchesAction').middleware('throttle:60,1')
route.get('/spectate/rooms/:code/watch/:player', 'Actions/Multiplayer/PublicWatchRoomAction').middleware('throttle:60,1')
route.get('/multiplayer/public-rooms', 'Actions/Multiplayer/ListPublicRoomsAction').middleware('throttle:60,1')
route.get('/tournaments', 'Actions/Social/ListTournamentsAction').middleware('throttle:60,1')

// `/coming-soon` is served as an STX view from
// `storage/framework/defaults/resources/views/coming-soon.stx`. The
// view auto-resolves through stx-serve, so no route registration is
// needed here. To activate the holding page across the whole app:
//
//   ./buddy coming-soon [--secret=my-magic-token]
//
// Launch the site with `./buddy launch`. Maintenance mode (503 page,
// distinct cookie + state file) is the separate `./buddy down` /
// `./buddy up` pair.
