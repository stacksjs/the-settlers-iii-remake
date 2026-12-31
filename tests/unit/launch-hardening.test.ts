import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, describe, expect, test } from 'bun:test'
import { db } from '@stacksjs/database'
import { buildAndroidAssetLinks } from '../../app/Actions/WellKnown/AndroidAssetLinksAction'
import { auditLocalLaunchEnv } from '../../app/Commands/LaunchReadiness'
import { generateVapidKeyPair } from '../../app/Commands/VapidKeygen'
import { getDailySpotlight } from '../../app/Engagement/Store'
import { ensureStarterWorkshopMaps, resetStarterWorkshopMapsCache, STARTER_WORKSHOP_MAPS } from '../../app/Workshop/StarterMaps'
import serverConfig from '../../config/server'

const SAMPLE_FP = 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99'

afterAll(() => {
  resetStarterWorkshopMapsCache()
})

describe('Launch Hardening — Starter Workshop, CSP, AssetLinks, VAPID & SEO', () => {
  test('ensureStarterWorkshopMaps seeds all 6 curated maps idempotently and activates Daily Spotlight', async () => {
    resetStarterWorkshopMapsCache()
    const titles = STARTER_WORKSHOP_MAPS.map(m => m.title)
    const placeholders = titles.map(() => '?').join(',')
    try {
      db.unsafe(`DELETE FROM "workshop_maps" WHERE "title" IN (${placeholders})`, titles).execute()
    }
    catch { /* table may not exist yet */ }

    const first = await ensureStarterWorkshopMaps({ force: true })
    expect(first.created).toBe(STARTER_WORKSHOP_MAPS.length)
    expect(first.skipped).toBe(0)

    const second = await ensureStarterWorkshopMaps({ force: true })
    expect(second.created).toBe(0)
    expect(second.skipped).toBe(STARTER_WORKSHOP_MAPS.length)

    const spotlight = getDailySpotlight()
    expect(spotlight).not.toBeNull()
    expect(spotlight!.workshopMapId).toBeGreaterThan(0)
  })

  test('buildAndroidAssetLinks serves [] when unconfigured and valid Digital Asset Links when configured', () => {
    const empty = buildAndroidAssetLinks({})
    expect(empty.configured).toBe(false)
    expect(empty.statements).toEqual([])

    const invalid = buildAndroidAssetLinks({ ANDROID_APP_LINK_SHA256: 'not-a-valid-fingerprint' })
    expect(invalid.configured).toBe(false)
    expect(invalid.statements).toEqual([])

    const valid = buildAndroidAssetLinks({
      ANDROID_PACKAGE_NAME: 'org.stacksjs.the_settlers_iii_remake',
      ANDROID_APP_LINK_SHA256: `${SAMPLE_FP.toLowerCase()}, ${SAMPLE_FP}`,
    })
    expect(valid.configured).toBe(true)
    expect(valid.fingerprints).toEqual([SAMPLE_FP])
    expect(valid.statements).toHaveLength(1)
    expect(valid.statements[0]!.relation).toEqual(['delegate_permission/common.handle_all_urls'])
    expect(valid.statements[0]!.target.package_name).toBe('org.stacksjs.the_settlers_iii_remake')
    expect(valid.statements[0]!.target.sha256_cert_fingerprints).toEqual([SAMPLE_FP])
  })

  test('generateVapidKeyPair produces valid RFC 8292 P-256 base64url keys', () => {
    const a = generateVapidKeyPair('mailto:ops@settlers-remake.app')
    const b = generateVapidKeyPair()
    const pubBytes = Buffer.from(a.publicKey, 'base64url')
    const privBytes = Buffer.from(a.privateKey, 'base64url')
    expect(pubBytes.length).toBe(65)
    expect(pubBytes[0]).toBe(0x04)
    expect(privBytes.length).toBe(32)
    expect(a.subject).toBe('mailto:ops@settlers-remake.app')
    expect(a.publicKey).not.toBe(b.publicKey)
  })

  test('auditLocalLaunchEnv flags missing secrets and passes when configured', () => {
    const missing = auditLocalLaunchEnv({})
    expect(missing.every(i => i.status === 'warn')).toBe(true)

    const full = auditLocalLaunchEnv({
      DB_BACKUP_DESTINATION: 'disk://backups',
      VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
      VAPID_SUBJECT: 'mailto:hello@settlers-remake.app',
      ALERT_WEBHOOK_URL: 'https://hooks.example.test/abc',
      ANDROID_APP_LINK_SHA256: SAMPLE_FP,
      ANALYTICSHQ_SITE_ID: 'site_123',
    })
    expect(full.every(i => i.status === 'ok')).toBe(true)
  })

  test('config/server.ts enables page Content-Security-Policy and proxies /.well-known/assetlinks.json', () => {
    expect(serverConfig.proxy.paths).toContain('/.well-known/assetlinks.json')
    const csp = serverConfig.security.csp
    expect(csp).toBeTruthy()
    expect(typeof csp).toBe('object')
    const directives = (csp as { directives: Record<string, string[]> }).directives
    expect(directives['default-src']).toContain('\'self\'')
    expect(directives['object-src']).toEqual(['\'none\''])
    expect(directives['frame-ancestors']).toEqual(['\'self\''])
    expect(directives['base-uri']).toEqual(['\'self\''])
    expect(directives['form-action']).toEqual(['\'self\''])
  })

  test('public views carry canonical, OpenGraph, and Twitter card metadata', () => {
    const pages: readonly (readonly [string, string])[] = [
      ['resources/views/menu.stx', '/menu'],
      ['resources/views/privacy.stx', '/privacy'],
      ['resources/views/terms.stx', '/terms'],
      ['resources/views/watch.stx', '/watch'],
    ]
    for (const [file, path] of pages) {
      const html = readFileSync(resolve(process.cwd(), file), 'utf8')
      expect(html).toContain(`rel="canonical" href="https://settlers-remake.app${path}"`)
      expect(html).toContain('property="og:title"')
      expect(html).toContain('property="og:description"')
      expect(html).toContain('property="og:image"')
      expect(html).toContain('name="twitter:card"')
    }
  })
})
