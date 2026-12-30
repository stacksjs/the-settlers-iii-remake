import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { Action } from '@stacksjs/actions'

const EMPTY_MANIFEST = JSON.stringify({ schema: 'settlers.voice-pack/v1', cues: {} })
const EMPTY_ETAG = `"${createHash('sha1').update(EMPTY_MANIFEST).digest('hex').slice(0, 16)}"`

let cachedPath = ''
let cachedMtime = -1
let cachedBody = ''
let cachedEtag = ''

function readManifestCached(): { body: string, etag: string } {
  const candidates = [
    resolve(process.cwd(), 'public/audio/herald/manifest.json'),
    resolve(process.cwd(), 'public/audio/voices/manifest.json'),
  ]
  for (const manifestPath of candidates) {
    if (!existsSync(manifestPath)) continue
    try {
      const mtime = statSync(manifestPath).mtimeMs
      if (manifestPath === cachedPath && mtime === cachedMtime && cachedBody) {
        return { body: cachedBody, etag: cachedEtag }
      }
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { schema?: string, baseUrl?: string, cues?: Record<string, unknown> }
      if (parsed && typeof parsed === 'object' && parsed.cues && typeof parsed.cues === 'object') {
        cachedPath = manifestPath
        cachedMtime = mtime
        cachedBody = JSON.stringify(parsed)
        cachedEtag = `"${createHash('sha1').update(cachedBody).digest('hex').slice(0, 16)}"`
        return { body: cachedBody, etag: cachedEtag }
      }
    }
    catch {}
  }
  return { body: EMPTY_MANIFEST, etag: EMPTY_ETAG }
}

export default new Action({
  name: 'Voice Pack Manifest',
  description: 'Return the generated character voice pack manifest, or an empty manifest when voice files are not installed',
  method: 'GET',
  async handle(request) {
    const { body, etag } = readManifestCached()
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'ETag': etag,
    }
    const ifNoneMatch = (request as { headers?: { get?: (k: string) => string | null } } | undefined)?.headers?.get?.('if-none-match')
    if (ifNoneMatch && ifNoneMatch.trim() === etag) {
      return new Response(null, { status: 304, headers })
    }
    return new Response(body, { status: 200, headers })
  },
})
