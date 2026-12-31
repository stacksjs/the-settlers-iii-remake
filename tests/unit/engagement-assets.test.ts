import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import DailyRolloverJob from '../../app/Jobs/DailyRolloverJob'
import StreakRescueJob from '../../app/Jobs/StreakRescueJob'
import WinBackSequenceJob from '../../app/Jobs/WinBackSequenceJob'
import KingdomReconcileJob from '../../app/Jobs/KingdomReconcileJob'

const ROOT = join(import.meta.dir, '../..')

const ARTWORK_BUDGETS: ReadonlyArray<{ path: string, maxBytes: number }> = [
  // Banners (<220 KB)
  { path: 'public/images/banners/eternal-empire.webp', maxBytes: 220_000 },
  { path: 'public/images/banners/world-atlas.webp', maxBytes: 220_000 },
  { path: 'public/images/banners/guild-citadel.webp', maxBytes: 220_000 },
  { path: 'public/images/banners/war-room-raid.webp', maxBytes: 220_000 },
  { path: 'public/images/banners/royal-chronicle.webp', maxBytes: 220_000 },
  // Story & Era plates (<180 KB)
  { path: 'public/images/story/infinite-wager-prologue.webp', maxBytes: 180_000 },
  { path: 'public/images/story/ashen-armada.webp', maxBytes: 180_000 },
  { path: 'public/images/story/era-golden-tide.webp', maxBytes: 180_000 },
  { path: 'public/images/story/era-jade-tempest.webp', maxBytes: 180_000 },
  { path: 'public/images/story/era-emerald-awakening.webp', maxBytes: 180_000 },
  { path: 'public/images/story/era-ashen-eclipse.webp', maxBytes: 180_000 },
  // Wonders (<120 KB)
  { path: 'public/images/wonders/roman-pantheon.webp', maxBytes: 120_000 },
  { path: 'public/images/wonders/egyptian-pyramid.webp', maxBytes: 120_000 },
  { path: 'public/images/wonders/asian-pagoda.webp', maxBytes: 120_000 },
  { path: 'public/images/wonders/amazon-sun-tree.webp', maxBytes: 120_000 },
  // World Atlas landmarks (<85 KB)
  { path: 'public/images/world/oasis-gold.webp', maxBytes: 85_000 },
  { path: 'public/images/world/quarry-obsidian.webp', maxBytes: 85_000 },
  { path: 'public/images/world/ashen-camp.webp', maxBytes: 85_000 },
  { path: 'public/images/world/ancient-watchtower.webp', maxBytes: 85_000 },
  { path: 'public/images/world/regional-monument.webp', maxBytes: 85_000 },
  { path: 'public/images/world/sunken-sanctuary.webp', maxBytes: 85_000 },
  // Cosmetics & icons
  { path: 'public/images/cosmetics/banner-olympus.webp', maxBytes: 180_000 },
  { path: 'public/images/cosmetics/banner-pharaoh.webp', maxBytes: 180_000 },
  { path: 'public/images/cosmetics/banner-celestial.webp', maxBytes: 180_000 },
  { path: 'public/images/cosmetics/banner-grove.webp', maxBytes: 180_000 },
  { path: 'public/images/cosmetics/banner-obsidian.webp', maxBytes: 180_000 },
  { path: 'public/images/cosmetics/streak-shield.webp', maxBytes: 80_000 },
  { path: 'public/images/cosmetics/imperial-crate.webp', maxBytes: 80_000 },
  // OpenGraph cards
  { path: 'public/images/og/daily.jpg', maxBytes: 220_000 },
  { path: 'public/images/og/kingdom.jpg', maxBytes: 220_000 },
]

describe('Engagement & Eternal Empire artwork, wiring, and scheduled jobs', () => {
  test('all 30 custom painterly WebP and OG artwork assets exist and respect size budgets', () => {
    for (const item of ARTWORK_BUDGETS) {
      const abs = join(ROOT, item.path)
      expect(existsSync(abs)).toBe(true)
      const size = statSync(abs).size
      expect(size).toBeGreaterThan(2_000)
      expect(size).toBeLessThanOrEqual(item.maxBytes)
    }
  })

  test('new and updated STX views, service worker, and native Craft screen wire engagement & Eternal Empire', () => {
    const header = readFileSync(join(ROOT, 'resources/components/SiteHeader.stx'), 'utf8')
    expect(header).toContain('/daily')
    expect(header).toContain('/kingdom')
    expect(header).toContain('<RoyalHeraldInbox />')
    expect(header).toContain('forgetKeptState()')
    expect(header).toContain('clearServerData()')

    const play = readFileSync(join(ROOT, 'resources/views/play.stx'), 'utf8')
    expect(play).toContain('submitDailyTrialRun')
    expect(play).toContain('syncDailyContracts')
    expect(play).toContain('consumeStagedLiveSiege')
    expect(play.split('\n').length).toBeLessThan(3100)

    const sw = readFileSync(join(ROOT, 'public/sw.js'), 'utf8')
    expect(sw).toContain("addEventListener('push'")
    expect(sw).toContain("addEventListener('notificationclick'")

    const profile = readFileSync(join(ROOT, 'resources/views/players/[handle].stx'), 'utf8')
    expect(profile).toContain('id="alerts"')
    expect(profile).toContain('subscribeBrowserWebPush')
    expect(profile).toContain('banner-olympus.webp')

    expect(existsSync(join(ROOT, 'resources/views/daily.stx'))).toBe(true)
    expect(existsSync(join(ROOT, 'resources/views/kingdom.stx'))).toBe(true)
    expect(existsSync(join(ROOT, 'resources/views/unsubscribe.stx'))).toBe(true)
    expect(existsSync(join(ROOT, 'resources/components/RoyalHeraldInbox.stx'))).toBe(true)
    expect(existsSync(join(ROOT, 'resources/native/Kingdom.stx'))).toBe(true)
  })

  test('scheduled engagement and Eternal Empire jobs execute cleanly', async () => {
    expect(typeof DailyRolloverJob.handle).toBe('function')
    expect(typeof StreakRescueJob.handle).toBe('function')
    expect(typeof WinBackSequenceJob.handle).toBe('function')
    expect(typeof KingdomReconcileJob.handle).toBe('function')

    if (typeof DailyRolloverJob.handle === 'function') {
      const rollover = await DailyRolloverJob.handle({}) as { todayKey: string }
      expect(rollover.todayKey).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }

    if (typeof StreakRescueJob.handle === 'function') {
      const rescue = await StreakRescueJob.handle({}) as { alerted: number }
      expect(typeof rescue.alerted).toBe('number')
    }

    if (typeof WinBackSequenceJob.handle === 'function') {
      const winback = await WinBackSequenceJob.handle({}) as { evaluated: number }
      expect(typeof winback.evaluated).toBe('number')
    }

    if (typeof KingdomReconcileJob.handle === 'function') {
      const reconcile = await KingdomReconcileJob.handle({}) as { marchesResolved: number }
      expect(typeof reconcile.marchesResolved).toBe('number')
    }
  })
})
