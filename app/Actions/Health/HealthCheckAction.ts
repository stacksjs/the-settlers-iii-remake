import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { Action } from '@stacksjs/actions'
import { db } from '@stacksjs/database'
import pkg from '../../../package.json'
import { utcDateKey } from '../../../resources/game/daily-challenge'
import { rooms } from '../../Multiplayer/Rooms'

let cachedVoiceCueCount: number | null = null
let cachedEmpireProbe: { at: number, overdueMarches: number, todaySpotlightReady: boolean, failingPushDevices: number } | null = null

function voiceCueCount(): number {
  if (cachedVoiceCueCount !== null) return cachedVoiceCueCount
  try {
    const manifestPath = resolve(process.cwd(), 'public/audio/herald/manifest.json')
    if (existsSync(manifestPath)) {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { cues?: Record<string, unknown> }
      cachedVoiceCueCount = Object.keys(parsed.cues ?? {}).length
      return cachedVoiceCueCount
    }
  }
  catch {}
  return 0
}

function readEmpireReadinessProbe(): { overdueMarches: number, todaySpotlightReady: boolean, failingPushDevices: number } {
  const now = Date.now()
  if (cachedEmpireProbe && now - cachedEmpireProbe.at < 30_000) {
    return {
      overdueMarches: cachedEmpireProbe.overdueMarches,
      todaySpotlightReady: cachedEmpireProbe.todaySpotlightReady,
      failingPushDevices: cachedEmpireProbe.failingPushDevices,
    }
  }
  const safeCount = (sqlText: string, params: unknown[] = []): number => {
    try {
      const rows = db.unsafe(sqlText, params).execute() as unknown as { cnt: number }[]
      return Number(rows[0]?.cnt ?? 0)
    }
    catch {
      return 0
    }
  }
  const nowIso = new Date(now).toISOString()
  const overdueMarches = safeCount(
    'SELECT COUNT(*) as cnt FROM "world_marches" WHERE "status" IN (\'marching\', \'returning\', \'rallying\') AND "arrives_at" <= ?',
    [nowIso],
  )
  const todaySpotlightReady = safeCount(
    'SELECT COUNT(*) as cnt FROM "daily_spotlights" WHERE "date_key" = ?',
    [utcDateKey()],
  ) > 0
  const failingPushDevices = safeCount(
    'SELECT COUNT(*) as cnt FROM "push_devices" WHERE "failed_count" >= 3',
  )
  cachedEmpireProbe = { at: now, overdueMarches, todaySpotlightReady, failingPushDevices }
  return { overdueMarches, todaySpotlightReady, failingPushDevices }
}

export default new Action({
  name: 'Production Health Check',
  description: 'Verifies SQLite database reachability, multiplayer room registry, Eternal Empire scheduler probes, and studio voice pack readiness',
  method: 'GET',
  async handle() {
    let database: 'ok' | 'error' = 'ok'
    try {
      db.unsafe('SELECT 1 AS ok').execute()
    }
    catch {
      database = 'error'
    }

    const publicRooms = rooms.listPublicRooms()
    const openRooms = publicRooms.filter(r => r.status === 'lobby').length
    const activeMatches = publicRooms.filter(r => r.status === 'running').length
    const cues = voiceCueCount()
    const empire = database === 'ok'
      ? readEmpireReadinessProbe()
      : { overdueMarches: 0, todaySpotlightReady: false, failingPushDevices: 0 }
    const marchesHealthy = empire.overdueMarches <= 50
    const healthy = database === 'ok' && marchesHealthy

    return new Response(JSON.stringify({
      ok: database === 'ok',
      status: healthy ? 'healthy' : 'degraded',
      service: 'the-settlers-iii-remake',
      version: pkg.version,
      uptimeSeconds: Math.floor(process.uptime()),
      database,
      multiplayer: {
        totalRooms: rooms.size,
        openRooms,
        activeMatches,
      },
      empire,
      voices: {
        ready: cues >= 36,
        cueCount: cues,
      },
      timestamp: new Date().toISOString(),
    }), {
      status: database === 'ok' ? 200 : 503,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  },
})
