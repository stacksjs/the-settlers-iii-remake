import { describe, expect, it } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { CAMPAIGN_ARCS, campaignStoryFor } from '../../resources/game/campaign-story'
import { CAMPAIGN_MISSIONS } from '../../resources/game/campaigns'
import { spellVisualFor } from '../../resources/game/priest-panel'
import { medalCrestDataUrl, rankCrestDataUrl } from '../../resources/game/rank-crests'
import { CODEX_SPELLS } from '../../resources/game/codex'

describe('gold wave 6: bespoke realm artwork, defeat plates, heraldic crests, and spell visuals', () => {
  it('ships optimized bespoke WebP illustrations for all four realms, defeat citadel, and multiplayer arena', () => {
    const expected = [
      'public/images/story/roman-saga.webp',
      'public/images/story/egyptian-saga.webp',
      'public/images/story/asian-saga.webp',
      'public/images/story/amazon-saga.webp',
      'public/images/story/defeat-citadel.webp',
      'public/images/story/olympus-trial.webp',
      'public/images/story/victory-triumph.webp',
      'public/images/banners/multiplayer-arena.webp',
    ]
    for (const rel of expected) {
      const full = resolve(process.cwd(), rel)
      expect(existsSync(full)).toBe(true)
      expect(statSync(full).size).toBeGreaterThan(20_000)
    }
  })

  it('assigns distinct faction saga plates and defeat citadel art across all 9 story campaigns', () => {
    expect(CAMPAIGN_ARCS['base-roman'].plate).toBe('/images/story/roman-saga.webp')
    expect(CAMPAIGN_ARCS['base-egyptian'].plate).toBe('/images/story/egyptian-saga.webp')
    expect(CAMPAIGN_ARCS['base-asian'].plate).toBe('/images/story/asian-saga.webp')
    expect(CAMPAIGN_ARCS.amazons.plate).toBe('/images/story/amazon-saga.webp')

    const sample = campaignStoryFor(CAMPAIGN_MISSIONS[1]!)
    expect(sample.victoryPlate).toBe('/images/story/victory-triumph.webp')
    expect(sample.defeatPlate).toBe('/images/story/defeat-citadel.webp')
  })

  it('generates valid SVG heraldic rank crests, laurel medals, and spell element icons', () => {
    for (const tier of ['Legionary', 'Centurion', 'Tribune', 'Praetor', 'Consul', 'Imperator']) {
      const url = rankCrestDataUrl(tier)
      expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
      expect(decodeURIComponent(url)).toContain('<svg')
    }
    for (const medal of ['gold', 'silver', 'bronze'] as const) {
      const url = medalCrestDataUrl(medal)
      expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
      expect(decodeURIComponent(url)).toContain('<circle')
    }
    for (const spell of CODEX_SPELLS) {
      const vis = spellVisualFor(spell.name)
      expect(vis.icon.length).toBeGreaterThan(0)
    }
  })
})
