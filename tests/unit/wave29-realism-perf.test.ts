import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fullChecksum } from '../../resources/game/engine/digest'
import { stepAI } from '../../resources/game/engine/runtime'
import { OFFICIAL_BRIEFING_SLOTS, officialBriefingAudioUrl, prefetchCampaignAssets, prefetchOfficialMap } from '../../resources/game/official-maps'
import { scene } from '../../resources/game/scene'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'
import { unitIconDataUrl } from '../../resources/game/unit-icons'

const root = resolve(import.meta.dir, '../..')

describe('Wave 29 — Auth Fix, 48 Voice Briefings, Egypt/Asian Portraits, 4-Civ VFX, Trails Sync & Engine/Atlas Perf', () => {
  test('/login and /register render native AuthFrame forms without broken dashboard component references', () => {
    const loginStx = readFileSync(resolve(root, 'resources/views/login.stx'), 'utf8')
    const registerStx = readFileSync(resolve(root, 'resources/views/register.stx'), 'utf8')
    expect(loginStx).not.toContain('login-dashboard')
    expect(registerStx).not.toContain('register-dashboard')
    expect(loginStx).toContain('<AuthFrame')
    expect(loginStx).toContain('type="email"')
    expect(loginStx).toContain('type="password"')
    expect(loginStx).toContain('@stacksjs/defaults/functions/auth')
    expect(registerStx).toContain('<AuthFrame')
    expect(registerStx).toContain('type="email"')
    expect(registerStx).toContain('type="password"')
    expect(registerStx).toContain('@stacksjs/defaults/functions/auth')
  })

  test('all 48 original 1998/1999 voice-acted campaign briefing MP3s exist and resolve cleanly', () => {
    expect(OFFICIAL_BRIEFING_SLOTS.size).toBe(48)
    for (const slot of OFFICIAL_BRIEFING_SLOTS) {
      const url = officialBriefingAudioUrl(slot)
      expect(url).toBe(`/audio/briefings/${slot}.mp3`)
      const full = resolve(root, 'public', url!.slice(1))
      expect(existsSync(full)).toBe(true)
      expect(statSync(full).size).toBeGreaterThan(10_000)
    }
    expect(officialBriefingAudioUrl('nonexistent-slot')).toBeNull()
  })

  test('18 Egyptian & Asian unit portraits and upgraded siege/ship portraits exist and resolve per faction', () => {
    const roles = ['swordsman', 'pikeman', 'bowman', 'priest', 'geologist', 'pioneer', 'thief', 'ferry', 'cargo'] as const
    for (const civ of ['egyptian', 'asian'] as const) {
      for (const role of roles) {
        const file = resolve(root, `public/images/hud-hd/units/${civ}-${role}.webp`)
        expect(existsSync(file)).toBe(true)
        expect(statSync(file).size).toBeGreaterThan(200)
        expect(unitIconDataUrl(role, civ)).toBe(`/images/hud-hd/units/${civ}-${role}.webp`)
      }
    }
    for (const upgraded of ['ballista', 'cannon', 'ferry', 'cargo'] as const) {
      const file = resolve(root, `public/images/hud-hd/units/${upgraded}.webp`)
      expect(existsSync(file)).toBe(true)
      expect(statSync(file).size).toBeGreaterThan(200)
    }
  })

  test('world-vfx atlas ships 4-civ temple braziers, fort gatehouses, Egypt/Asian slipways, spell vortex, waterfall & alert icon', () => {
    const packed = JSON.parse(readFileSync(resolve(root, 'public/images/atlas/world-vfx-index.packed.json'), 'utf8')) as { groups: (string | number)[][] }
    const keys = new Set(packed.groups.map(g => String(g[0])))
    for (const required of [
      'vfx:brazier-egyptian', 'vfx:brazier-asian',
      'vfx:gate-roman', 'vfx:gate-egyptian', 'vfx:gate-asian', 'vfx:gate-amazon',
      'vfx:dock-egyptian', 'vfx:dock-asian',
      'vfx:spell-vortex', 'vfx:waterfall', 'vfx:alert-stalled',
    ]) {
      expect(keys.has(required)).toBe(true)
    }
    const rendererSrc = readFileSync(resolve(root, 'resources/game/renderer.ts'), 'utf8')
    expect(rendererSrc).toContain('state.trails')
    expect(rendererSrc).toContain('vfx:gate-')
    expect(rendererSrc).toContain('vfx:dock-egyptian')
    expect(rendererSrc).toContain('vfx:alert-stalled')
  })

  test('scene() staticCacheKey matches uncached scene bit-for-bit and digest mission/trails optimization preserves exact checksum 6182d613', () => {
    const s = createSkirmishSession({
      seed: 42,
      template: 'continent',
      size: 'large',
      resources: 'medium',
      victory: 'elimination',
      trails: true,
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'P2', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'hard' },
        { name: 'P3', civilization: 'asian', controller: 'computer', team: 3, difficulty: 'hard' },
        { name: 'P4', civilization: 'amazon', controller: 'computer', team: 4, difficulty: 'hard' },
      ],
    })
    for (let i = 0; i < 400; i++) {
      for (let p = 2; p <= 4; p++) stepAI(s, p)
      s.advance(1)
    }
    const inc = s.checksum()
    const full = fullChecksum(s.state)
    expect(inc).toBe('6182d613')
    expect(full).toBe('6182d613')

    const uncached = scene(s, { player: 1 })
    const cachedMiss = scene(s, { player: 1, staticCacheKey: 'wave29-check' })
    const cachedHit = scene(s, { player: 1, staticCacheKey: 'wave29-check' })
    expect(cachedMiss).toEqual(uncached)
    expect(cachedHit).toEqual(uncached)
  })

  test('official map/briefing prefetching and Service Worker v31 offline caching are wired cleanly', () => {
    expect(typeof prefetchOfficialMap).toBe('function')
    expect(typeof prefetchCampaignAssets).toBe('function')
    const setupStx = readFileSync(resolve(root, 'resources/components/game/SetupDialog.stx'), 'utf8')
    expect(setupStx).toContain('prefetchOfficialMap(cm.url)')
    expect(setupStx).toContain('prefetchCampaignAssets(campaignSlot())')
    const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8')
    expect(sw).toContain('settlers-iii-remake-v31')
    expect(sw).toContain('/audio/briefings/')
    expect(sw).toContain('/maps/')
  })
})
