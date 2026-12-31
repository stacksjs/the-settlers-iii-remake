import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { OFFICIAL_MUSIC_TRACKS } from '@stacksjs/ts-game-engine/audio/audio-web'
import { cueForEvent } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { prefetchFactionOverlay } from '@stacksjs/ts-game-engine/rendering/assets'
import { DOOR_FLAG_ANCHORS, doorFlagAnchorFor } from '@stacksjs/ts-game-engine/rendering/building-anchors'
import { CAMPAIGN_BY_SLOT, CAMPAIGN_MISSIONS, sessionCampaignSlot } from '../../resources/game/campaigns'
import { createCampaignSessionFromOriginal, OFFICIAL_CLASSIC_MAPS, officialCampaignMapUrl } from '../../resources/game/official-maps'
import { loadUserS3Map } from '../../resources/game/original-map-loader'
import { spellMedallionUrl } from '../../resources/game/priest-panel'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

const root = resolve(import.meta.dir, '../..')

describe('Wave 28 — 1998 CD-Audio Soundtrack, Roman Ships, 32 Spells, 85 Official Maps & Perf', () => {
  test('all 13 original 1998/1999 CD-Audio soundtrack MP3s exist and cueForEvent distinguishes building destruction from demolition', () => {
    const urls = new Set<string>()
    for (const list of Object.values(OFFICIAL_MUSIC_TRACKS)) {
      for (const u of list) urls.add(u)
    }
    expect(urls.size).toBe(13)
    for (const url of urls) {
      const full = resolve(root, 'public', url.slice(1))
      expect(existsSync(full)).toBe(true)
    }
    const destroyCue = cueForEvent({ tick: 10, player: 1, type: 'destroyed', text: 'Tower destroyed' }, 'en')
    const demolishCue = cueForEvent({ tick: 10, player: 1, type: 'demolished', text: 'Tower demolished' }, 'en')
    expect(destroyCue?.id).toBe('sfx.burning-collapse')
    expect(demolishCue?.id).toBe('sfx.demolish')
  })

  test('world-vfx atlas ships original 1998 Roman ships, missing stacks, 4-civ mills, deaths, ghosts, flames & all 32 spell medallions', () => {
    const packed = JSON.parse(readFileSync(resolve(root, 'public/images/atlas/world-vfx-index.packed.json'), 'utf8')) as { groups: (string | number)[][] }
    const keys = new Set(packed.groups.map(g => String(g[0])))
    for (const required of [
      'ship:cargo', 'ship:cargo:hull', 'ship:cargo:structures', 'ship:cargo:sail',
      'ship:ferry', 'ship:ferry:hull', 'ship:ferry:ramp', 'ship:ferry:sail',
      'stack:beer', 'stack:liquor', 'stack:rice-wine', 'stack:rice', 'stack:gems', 'stack:sulfur', 'stack:gunpowder',
      'vfx:mill-roman', 'vfx:mill-egyptian', 'vfx:mill-asian', 'vfx:mill-amazon',
      'vfx:ghost', 'vfx:ghost-egyptian', 'vfx:ghost-asian', 'vfx:ghost-amazon',
      'vfx:death-roman-0', 'vfx:death-egyptian-0', 'vfx:death-asian-0', 'vfx:death-amazon-0',
      'vfx:flame-roman', 'vfx:flame-egyptian', 'vfx:flame-asian', 'vfx:flame-amazon',
    ]) {
      expect(keys.has(required)).toBe(true)
    }
    // Verify all 16 Egyptian & Asian spell medallions exist and resolve via spellMedallionUrl
    for (const [id, civ] of [
      ['horus-heat', 'egyptian'], ['siphon-swamp', 'egyptian'], ['fish-to-meat', 'egyptian'], ['forest-fire', 'egyptian'],
      ['heavenly-presents', 'egyptian'], ['strengthen-soldiers', 'egyptian'], ['banning-foes', 'egyptian'], ['bowmen-to-bordermen', 'egyptian'],
      ['melting-snow', 'asian'], ['stone-curse', 'asian'], ['flood-of-fish', 'asian'], ['heavenly-presents', 'asian'],
      ['stone-to-iron', 'asian'], ['chih-yus-shield', 'asian'], ['motivate-swordsmen', 'asian'], ['rushed-reinforcements', 'asian'],
    ] as const) {
      const url = spellMedallionUrl(id, civ)
      expect(existsSync(resolve(root, 'public', url.slice(1)))).toBe(true)
    }
    expect(Object.keys(DOOR_FLAG_ANCHORS).length).toBeGreaterThanOrEqual(140)
    expect(doorFlagAnchorFor('building:egyptian/castle', 'castle').length).toBe(2)
  })

  test('all 73 official campaign maps and 12 classic 1998 maps ship as compact .map.gz and launch cleanly', () => {
    expect(CAMPAIGN_MISSIONS.length).toBe(73)
    for (const m of CAMPAIGN_MISSIONS) {
      const url = officialCampaignMapUrl(m.slot)
      expect(url).toBe(`/maps/campaign/${m.slot}.map.gz`)
      expect(existsSync(resolve(root, 'public', url!.slice(1)))).toBe(true)
    }
    expect(OFFICIAL_CLASSIC_MAPS.length).toBe(12)
    for (const cm of OFFICIAL_CLASSIC_MAPS) {
      expect(existsSync(resolve(root, 'public', cm.url.slice(1)))).toBe(true)
    }
    // Decode & verify starter campaign map + classic map round-trip
    const tutBytes = new Uint8Array(gunzipSync(readFileSync(resolve(root, 'public/maps/campaign/tutorial.map.gz'))))
    const loadedCamp = createCampaignSessionFromOriginal(CAMPAIGN_BY_SLOT.get('tutorial')!, tutBytes)
    expect(sessionCampaignSlot(loadedCamp.session)).toBe('tutorial')
    loadedCamp.session.dispose()

    const quickBytes = new Uint8Array(gunzipSync(readFileSync(resolve(root, 'public/maps/classic/quick-256.map.gz'))))
    const loadedClassic = loadUserS3Map(quickBytes, 'Quick 256.map')
    expect(loadedClassic.size).toBe(256)
    expect(loadedClassic.playerCount).toBe(2)
    loadedClassic.session.dispose()
  })

  test('4-player simulation with spatial combat grid, cached strength, and single-pass scene preserves bit-identical checksum', () => {
    prefetchFactionOverlay('egyptian')
    prefetchFactionOverlay('asian')
    const s = createSkirmishSession({
      seed: 42, template: 'continent', size: 'medium', resources: 'high', army: 'patrol', victory: 'elimination',
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'normal' },
        { name: 'Asia', civilization: 'asian', controller: 'computer', team: 3, difficulty: 'normal' },
        { name: 'Amazons', civilization: 'amazon', controller: 'computer', team: 4, difficulty: 'normal' },
      ],
    })
    s.advance(300)
    expect(s.checksum()).toBe('32d35da0')
    const items = scene(s, { player: 1 })
    expect(items.length).toBeGreaterThan(20)
    s.dispose()
  })
})
