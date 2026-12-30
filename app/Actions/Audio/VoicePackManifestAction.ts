import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { Action } from '@stacksjs/actions'

const EMPTY_MANIFEST = { schema: 'settlers.voice-pack/v1', cues: {} }
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' }

export default new Action({
  name: 'Voice Pack Manifest',
  description: 'Return the generated character voice pack manifest, or an empty manifest when voice files are not installed',
  method: 'GET',
  async handle() {
    const candidates = [
      resolve(process.cwd(), 'public/audio/herald/manifest.json'),
      resolve(process.cwd(), 'public/audio/voices/manifest.json'),
    ]
    for (const manifestPath of candidates) {
      if (!existsSync(manifestPath)) continue
      try {
        const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { schema?: string, baseUrl?: string, cues?: Record<string, unknown> }
        if (parsed && typeof parsed === 'object' && parsed.cues && typeof parsed.cues === 'object')
          return new Response(JSON.stringify(parsed), { status: 200, headers: HEADERS })
      }
      catch {}
    }
    return new Response(JSON.stringify(EMPTY_MANIFEST), { status: 200, headers: HEADERS })
  },
})
