import { response, route } from '@stacksjs/router'

/**
 * This file is the entry point for your application's API routes.
 * The routes defined here are automatically registered. Last but
 * not least, you may also create any other `routes/*.ts` files.
 *
 * Every route in this file is mounted under `/api`. The prefix comes from
 * the `'api'` key in `app/Routes.ts` and lines up with the path the dev
 * proxy forwards (`/api/*`), so `route.get('/hello', ...)` below answers
 * `GET /api/hello`. Paths at the document root belong in a route file
 * whose registry entry sets `prefix: ''`.
 *
 * Framework routes (auth, dashboard, commerce, CMS, etc.) are loaded
 * automatically from storage/framework/defaults/routes/dashboard.ts.
 * You do NOT need to define them here — only add your own custom routes.
 *
 * @see https://docs.stacksjs.com/routing
 */

// Your custom routes go here. This one answers `GET /api/hello`:
route.get('/hello', () => response.text('hello world'))

// Hall of Fame / Highscores: public leaderboard read, replay download, authenticated score submission.
route.get('/highscores', 'Actions/Highscores/ListHighscoresAction')
route.get('/highscores/:id/replay', 'Actions/Highscores/ShowHighscoreReplayAction')
route.post('/highscores', 'Actions/Highscores/SubmitHighscoreAction').middleware('auth')

// Cloud-synced campaign progress for signed-in commanders.
route.get('/campaigns/progress', 'Actions/Campaigns/ShowCampaignProgressAction').middleware('auth')
route.put('/campaigns/progress', 'Actions/Campaigns/SaveCampaignProgressAction').middleware('auth')

// Cloud-synced 8-slot settlement saves across web, macOS, and iOS.
route.get('/saves/slots', 'Actions/Saves/ListCloudSavesAction').middleware('auth')
route.put('/saves/slots/:slot', 'Actions/Saves/SaveCloudSlotAction').middleware('auth')
route.delete('/saves/slots/:slot', 'Actions/Saves/DeleteCloudSlotAction').middleware('auth')

// Community Map & Scenario Workshop.
route.get('/workshop/maps', 'Actions/Workshop/ListWorkshopMapsAction')
route.get('/workshop/maps/:id', 'Actions/Workshop/ShowWorkshopMapAction')
route.post('/workshop/maps', 'Actions/Workshop/PublishWorkshopMapAction').middleware('auth')
route.post('/workshop/maps/:id/upvote', 'Actions/Workshop/UpvoteWorkshopMapAction').middleware('auth')
route.post('/workshop/maps/:id/play', 'Actions/Workshop/PlayWorkshopMapAction')
route.get('/workshop/maps/:id/comments', 'Actions/Workshop/ListWorkshopCommentsAction')
route.post('/workshop/maps/:id/comments', 'Actions/Workshop/CreateWorkshopCommentAction').middleware('auth')

// Public commander directory, guild standings & public profiles (works signed-out too).
route.get('/players', 'Actions/Social/ListPlayersAction')
route.get('/guilds', 'Actions/Social/ListGuildsAction')
route.get('/profiles/:handle', 'Actions/Social/ShowProfileAction')
route.get('/pulse', 'Actions/Social/LivePulseAction')

// Optional pre-generated zig-tts character voice pack manifest (always HTTP 200 so clients never 404 when audio packs are absent).
route.get('/voices/manifest', 'Actions/Audio/VoicePackManifestAction')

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
