import process from 'node:process'
import { utcDateKey } from '../resources/game/daily-challenge'
import FeedRssAction from '../app/Actions/Engagement/FeedRssAction'
import OgCardAction from '../app/Actions/Engagement/OgCardAction'
import ShowDailyPuzzleAction from '../app/Actions/Engagement/ShowDailyPuzzleAction'
import HealthCheckAction from '../app/Actions/Health/HealthCheckAction'
import ListLiveMatchesAction from '../app/Actions/Multiplayer/ListLiveMatchesAction'
import ListWorkshopCollectionsAction from '../app/Actions/Workshop/ListWorkshopCollectionsAction'

interface FakeRequest {
  getParam: (name: string) => string | undefined
  all: () => Record<string, unknown>
  header: (name: string) => string | undefined
  headers: Headers
}

function makeRequest(params: Record<string, string> = {}, body: Record<string, unknown> = {}): FakeRequest {
  const headers = new Headers()
  return {
    getParam: (name: string) => params[name],
    all: () => body,
    header: (name: string) => headers.get(name) ?? undefined,
    headers,
  }
}

async function run(): Promise<void> {
  const checks: Array<{ name: string, ok: boolean, detail: string }> = []
  const today = utcDateKey()

  // 1. Readiness probe
  const health = await HealthCheckAction.handle(makeRequest() as never) as Response
  const healthJson = await health.json() as { ok?: boolean, status?: string, database?: string }
  if (health.status !== 200 || !healthJson.ok || healthJson.database !== 'ok') {
    throw new Error(`Readiness failed: ${health.status} ${JSON.stringify(healthJson)}`)
  }
  checks.push({ name: 'GET /api/readiness', ok: true, detail: `status=${healthJson.status}` })

  // 2. Dynamic OG Daily & Empire SVG cards + sandbox CSP
  for (const kind of ['daily', 'empire'] as const) {
    const res = await OgCardAction.handle(makeRequest({ kind, id: kind === 'daily' ? today : 'unknown-handle' }) as never) as Response
    const svg = await res.text()
    const csp = res.headers.get('content-security-policy') || ''
    if (res.status !== 200 || !svg.includes('<svg') || !csp.includes('sandbox')) {
      throw new Error(`OG ${kind} failed: status=${res.status} csp=${csp}`)
    }
    checks.push({ name: `GET /api/og/${kind}`, ok: true, detail: `csp=${csp}` })
  }

  // 3. RSS 2.0 Daily Feed
  const rss = await FeedRssAction.handle(makeRequest({ feed: 'daily.xml' }) as never) as Response
  const xml = await rss.text()
  if (rss.status !== 200 || !xml.includes('<rss version="2.0">') || !xml.includes(today)) {
    throw new Error(`RSS feed failed: status=${rss.status}`)
  }
  checks.push({ name: 'GET /api/feeds/daily.xml', ok: true, detail: `bytes=${xml.length}` })

  // 4. Live Spectator Directory
  const live = await ListLiveMatchesAction.handle(makeRequest() as never) as Response
  const liveJson = await live.json() as { matches?: unknown[], total?: number }
  if (live.status !== 200 || !Array.isArray(liveJson.matches) || typeof liveJson.total !== 'number') {
    throw new Error(`Spectate live failed: ${live.status}`)
  }
  checks.push({ name: 'GET /api/spectate/live', ok: true, detail: `total=${liveJson.total}` })

  // 5. Curated Workshop Collections
  const cols = await ListWorkshopCollectionsAction.handle(makeRequest() as never) as Response
  const colsJson = await cols.json() as { collections?: unknown[] }
  if (cols.status !== 200 || !Array.isArray(colsJson.collections) || colsJson.collections.length < 4) {
    throw new Error(`Workshop collections failed: ${cols.status}`)
  }
  checks.push({ name: 'GET /api/workshop/collections', ok: true, detail: `count=${colsJson.collections.length}` })

  // 6. Daily 5-Minute Tactical Puzzle
  const puzzle = await ShowDailyPuzzleAction.handle(makeRequest({ date: today }) as never) as Response
  const puzzleJson = await puzzle.json() as { dateKey?: string, puzzle?: { title?: string } }
  if (puzzle.status !== 200 || puzzleJson.dateKey !== today || !puzzleJson.puzzle?.title) {
    throw new Error(`Daily puzzle failed: ${puzzle.status}`)
  }
  checks.push({ name: 'GET /api/engagement/daily-puzzle', ok: true, detail: `title=${puzzleJson.puzzle.title}` })

  console.log(JSON.stringify({ ok: true, checks }, null, 2))
}

run().catch((err) => {
  console.error('E2E smoke failed:', err instanceof Error ? err.message : err)
  process.exit(1)
})
