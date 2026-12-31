import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isAllowedWebhookUrl, sanitizeWebhookText } from '../../app/Engagement/CommunityWebhooks'
import gatesConfig from '../../app/Gates'
import { listHighscores } from '../../app/Highscores/Store'
import { eraseGameAccountData, exportGameAccountData } from '../../app/Security/AccountErasure'
import { assertCleanUgcText, containsProhibitedLanguage } from '../../app/Security/Moderation'
import { verifySubmittedReplayJson } from '../../app/Security/ReplayVerifier'
import { t } from '../../resources/game/i18n'
import { resolveNativeDeepLink } from '../../resources/native/app'

const ROOT = resolve(import.meta.dir, '../..')

describe('Wave U–Y Public Launch Readiness Regressions', () => {
  test('U2: fresh SQLite database applies every Settlers game migration cleanly with aligned schema & W4 indexes', () => {
    const dir = mkdtempSync(join(tmpdir(), 's3-fresh-db-'))
    const dbPath = join(dir, 'fresh.sqlite')
    const sqlDb = new Database(dbPath)
    try {
      const migrationsDir = join(ROOT, 'database/migrations')
      const allFiles = readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()
      const gameFiles = [
        '0000000044-create-users-table.sql',
        ...allFiles.filter(f => f >= '1789486698594-'),
      ]
      expect(gameFiles.length).toBeGreaterThanOrEqual(70)

      for (const file of gameFiles) {
        const sql = readFileSync(join(migrationsDir, file), 'utf8').trim()
        if (!sql) continue
        try {
          sqlDb.exec(sql)
        }
        catch (err) {
          throw new Error(`Migration ${file} failed on fresh SQLite DB: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      const tables = new Set(
        (sqlDb.query(`SELECT name FROM sqlite_master WHERE type='table'`).all() as { name: string }[]).map(r => r.name),
      )

      const requiredTables = [
        'users',
        'live_siege_sessions',
        'daily_podium_settlements',
        'cloud_save_slots',
        'world_boss_contributions',
        'guild_war_settlements',
        'guild_diplomacies',
        'guild_messages',
        'spotlight_user_plays',
        'mp_daily_bot_crates',
        'workshop_map_votes',
        'moderation_reports',
        'user_sanctions',
      ]
      for (const tbl of requiredTables) {
        expect(tables.has(tbl)).toBe(true)
      }

      const colNames = (table: string) =>
        new Set((sqlDb.query(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map(c => c.name))

      expect(colNames('live_siege_sessions').has('target_id')).toBe(true)
      expect(colNames('live_siege_sessions').has('consumed_at')).toBe(true)
      expect(colNames('cloud_save_slots').has('slot')).toBe(true)
      expect(colNames('cloud_save_slots').has('payload')).toBe(true)
      expect(colNames('guild_messages').has('guild_tag')).toBe(true)
      expect(colNames('workshop_map_votes').has('map_id')).toBe(true)

      const indexes = new Set(
        (sqlDb.query(`SELECT name FROM sqlite_master WHERE type='index'`).all() as { name: string }[]).map(r => r.name),
      )
      expect([...indexes].some(n => n.includes('idx_dm_pair_rev'))).toBe(true)
      expect([...indexes].some(n => n.includes('idx_highscores_user_score'))).toBe(true)
      expect([...indexes].some(n => n.includes('idx_world_marches_source_status'))).toBe(true)
    }
    finally {
      sqlDb.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('U1 & U12: UGC moderation blocks HTML tags and severe slurs while allowing Settlers terms', () => {
    expect(() => assertCleanUgcText('<script>alert(1)</script>', 'Display name')).toThrow()
    expect(() => assertCleanUgcText('Roman <b>General</b>', 'Display name')).toThrow()
    expect(containsProhibitedLanguage('Roman Legionnaire of Jupiter')).toBe(false)
    expect(containsProhibitedLanguage('Amazon Priestess & Woodcutter')).toBe(false)
    expect(containsProhibitedLanguage('go kys now')).toBe(true)
    expect(assertCleanUgcText('  Marcus Aurelius  ', 'Display name')).toBe('Marcus Aurelius')
  })

  test('U8: RBAC gates reject unverified @stacksjs.com emails and allow verified admins', () => {
    const adminGate = gatesConfig.gates['access-admin']
    expect(typeof adminGate).toBe('function')
    expect(adminGate({ id: 1, email: 'spoof@stacksjs.com', role: 'player' } as never)).toBe(false)
    expect(adminGate({ id: 2, email: 'chris@stacksjs.com', email_verified_at: null, role: 'player' } as never)).toBe(false)
    expect(adminGate({ id: 3, email: 'admin@example.com', email_verified_at: '2026-01-01T00:00:00Z', role: 'admin' } as never)).toBe(true)
  })

  test('U9: Community webhooks enforce strict HTTPS host + path prefixes and sanitize @mentions', () => {
    expect(isAllowedWebhookUrl('https://discord.com/api/webhooks/123456/abcdef')).toBe(true)
    expect(isAllowedWebhookUrl('https://hooks.slack.com/services/T00/B00/XXX')).toBe(true)
    expect(isAllowedWebhookUrl('https://discord.com/api/v10/channels/123')).toBe(false)
    expect(isAllowedWebhookUrl('https://hooks.slack.com/other/path')).toBe(false)
    expect(isAllowedWebhookUrl('http://discord.com/api/webhooks/123/abc')).toBe(false)
    expect(isAllowedWebhookUrl('http://169.254.169.254/latest/meta-data')).toBe(false)

    const cleaned = sanitizeWebhookText('Hello @everyone visit https://evil.test `code`')
    expect(cleaned).not.toContain('@')
    expect(cleaned).not.toContain('https://')
    expect(cleaned).toContain('[link]')
  })

  test('U10: GDPR account export and erasure run cleanly for any user ID', async () => {
    const exportData = await exportGameAccountData(999_991)
    expect(exportData).toBeTruthy()
    expect(typeof exportData).toBe('object')
    await expect(eraseGameAccountData(999_991)).resolves.toBeUndefined()
  })

  test('V1 & V2: Replay verifier rejects malformed/tampered payloads and listHighscores excludes sandbox by default', () => {
    expect(verifySubmittedReplayJson('{not valid json').ok).toBe(false)
    expect(verifySubmittedReplayJson(JSON.stringify({ fake: true })).ok).toBe(false)
    expect(verifySubmittedReplayJson(JSON.stringify({ checksums: Array.from({ length: 80_000 }, () => '0') })).ok).toBe(false)

    const defaultBoard = listHighscores({ limit: 50 })
    expect(defaultBoard.entries.every(e => e.mode !== 'sandbox')).toBe(true)
  })

  test('X7: Polish (pl) localization resolves key UI strings', () => {
    expect(t('menu.build', 'pl')).toBeTruthy()
    expect(t('menu.build', 'pl')).not.toBe('menu.build')
    expect(t('menu.goods', 'pl')).not.toBe(t('menu.goods', 'en'))
  })

  test('Y3: Native deep-link resolver maps custom scheme & Universal Links and blocks unsafe origins', () => {
    expect(resolveNativeDeepLink('settlers3://daily')).toBe('/daily')
    expect(resolveNativeDeepLink('settlers3://kingdom?tab=war')).toBe('/kingdom?tab=war')
    expect(resolveNativeDeepLink('settlers3://workshop?map=7')).toBe('/workshop?map=7')
    expect(resolveNativeDeepLink('https://settlers-remake.app/daily')).toBe('/daily')
    expect(resolveNativeDeepLink('https://settlers-remake.app/play')).toBe('/')
    expect(resolveNativeDeepLink('https://settlers-remake.app/watch')).toBe('/multiplayer')
    expect(resolveNativeDeepLink('https://evil.example/daily')).toBeNull()
    expect(resolveNativeDeepLink('javascript:alert(1)')).toBeNull()

    const aasaRaw = readFileSync(join(ROOT, 'public/.well-known/apple-app-site-association'), 'utf8')
    const aasa = JSON.parse(aasaRaw) as { applinks: { details: Array<{ appIDs: string[], components: unknown[] }> } }
    expect(aasa.applinks.details[0]?.appIDs).toContain('3JJRNQW6B7.org.stacksjs.the-settlers-iii-remake')
    expect(aasa.applinks.details[0]?.components.length).toBeGreaterThanOrEqual(6)
  })

  test('W3 & Y1: SW precache stays lean and desktop view builder copies cosmetics/', () => {
    const sw = readFileSync(join(ROOT, 'public/sw.js'), 'utf8')
    expect(sw).not.toContain('sprites.')
    const desktopBuild = readFileSync(join(ROOT, 'app/Desktop/build-views.ts'), 'utf8')
    expect(desktopBuild).toContain("'cosmetics'")
  })
})
