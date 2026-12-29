import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { Action } from '@stacksjs/actions'
import { db } from '@stacksjs/database'
import pkg from '../../../package.json'
import { rooms } from '../../Multiplayer/Rooms'

let cachedVoiceCueCount: number | null = null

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

export default new Action({
  name: 'Production Health Check',
  description: 'Verifies SQLite database reachability, multiplayer room registry, and studio voice pack readiness',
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
    const healthy = database === 'ok'

    return new Response(JSON.stringify({
      ok: healthy,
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
      voices: {
        ready: cues >= 36,
        cueCount: cues,
      },
      timestamp: new Date().toISOString(),
    }), {
      status: healthy ? 200 : 503,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  },
})
