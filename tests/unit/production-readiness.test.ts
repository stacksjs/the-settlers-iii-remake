import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import HealthCheckAction from '../../app/Actions/Health/HealthCheckAction'
import VoicePackManifestAction from '../../app/Actions/Audio/VoicePackManifestAction'
import LivePulseAction from '../../app/Actions/Social/LivePulseAction'
import appConfig from '../../config/app'
import securityConfig from '../../config/security'

const ROOT = resolve(import.meta.dir, '../..')

describe('Production Readiness & Security Hardening', () => {
  test('security config restricts generated model APIs to own models, denies unscoped writes, and enables firewall + rate limits', () => {
    expect(securityConfig.api?.models).toBe('own')
    expect(securityConfig.api?.rowScoping).toBe('deny')
    expect(securityConfig.firewall?.enabled).toBe(true)
    expect(securityConfig.rateLimit?.scale).toBe(1)
  })

  test('app SEO config excludes auth and private profile pages from sitemap and robots', () => {
    expect(appConfig.seo?.sitemap?.exclude).toContain('/login')
    expect(appConfig.seo?.sitemap?.exclude).toContain('/register')
    expect(appConfig.seo?.robots?.disallow).toContain('/login')
    expect(appConfig.seo?.robots?.disallow).toContain('/profile')
  })

  test('routes remove scaffold /hello, expose /health, and apply throttle middleware to mutating game endpoints', () => {
    const apiRoutes = readFileSync(resolve(ROOT, 'routes/api.ts'), 'utf8')
    const mpRoutes = readFileSync(resolve(ROOT, 'routes/multiplayer.ts'), 'utf8')
    const socialRoutes = readFileSync(resolve(ROOT, 'routes/social.ts'), 'utf8')

    expect(apiRoutes).not.toContain("'/hello'")
    expect(apiRoutes).toContain("route.get('/readiness', 'Actions/Health/HealthCheckAction')")
    expect(apiRoutes).toContain('throttle:20,1')
    expect(apiRoutes).toContain('throttle:10,1')
    expect(mpRoutes).toContain('throttle:15,1')
    expect(mpRoutes).toContain('throttle:30,1')
    expect(socialRoutes).toContain('throttle:30,1')
  })

  test('HealthCheckAction, LivePulseAction, and VoicePackManifestAction return healthy responses with proper cache headers', async () => {
    const healthRes = await HealthCheckAction.handle({} as never) as Response
    expect(healthRes.status).toBe(200)
    expect(healthRes.headers.get('cache-control')).toBe('no-store')
    const health = await healthRes.json() as { ok: boolean, status: string, database: string, voices: { ready: boolean, cueCount: number } }
    expect(health.ok).toBe(true)
    expect(health.status).toBe('healthy')
    expect(health.database).toBe('ok')
    expect(health.voices.ready).toBe(true)
    expect(health.voices.cueCount).toBe(36)

    const pulseRes = await LivePulseAction.handle({} as never) as Response
    expect(pulseRes.status).toBe(200)
    expect(pulseRes.headers.get('cache-control')).toBe('no-store')
    const pulse = await pulseRes.json() as { openRooms: number, activeMatches: number, totalRooms: number }
    expect(typeof pulse.openRooms).toBe('number')
    expect(typeof pulse.totalRooms).toBe('number')

    const voiceRes = await VoicePackManifestAction.handle({} as never) as Response
    expect(voiceRes.status).toBe(200)
    expect(voiceRes.headers.get('cache-control')).toBe('no-cache')
    const manifest = await voiceRes.json() as { baseUrl: string, cues: Record<string, unknown> }
    expect(manifest.baseUrl).toBe('/audio/herald/')
    expect(Object.keys(manifest.cues).length).toBe(36)
  })
})
