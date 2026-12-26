import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'bun:test'
import { CAMPAIGN_MISSIONS } from '../../resources/game/campaigns'
import { CAMPAIGN_ARCS, campaignStoryFor } from '../../resources/game/campaign-story'

const publicDir = resolve(import.meta.dir, '../../public')

test('every campaign arc has valid artwork, deity metadata, and no em-dashes', () => {
  const arcs = Object.values(CAMPAIGN_ARCS)
  expect(arcs.length).toBe(9)
  for (const arc of arcs) {
    expect(arc.sagaTitle.length).toBeGreaterThan(2)
    expect(arc.deity.length).toBeGreaterThan(2)
    expect(arc.tagline.length).toBeGreaterThan(10)
    expect(arc.prologue.length).toBeGreaterThan(20)
    expect(existsSync(resolve(publicDir, arc.plate.replace(/^\//, '')))).toBe(true)
    expect(existsSync(resolve(publicDir, arc.crest.replace(/^\//, '')))).toBe(true)
    expect(`${arc.sagaTitle} ${arc.tagline} ${arc.prologue}`).not.toMatch(/[—–]/)
  }
})

test('every one of the 73 campaign missions resolves to a complete illustrated story chapter', () => {
  expect(CAMPAIGN_MISSIONS.length).toBe(73)
  const seenChapters = new Set<string>()
  for (const spec of CAMPAIGN_MISSIONS) {
    const story = campaignStoryFor(spec)
    expect(story.arc.id).toBe(spec.campaign)
    expect(story.chapterLabel.length).toBeGreaterThan(3)
    expect(story.chapterTitle.length).toBeGreaterThan(3)
    expect(story.deityQuote.length).toBeGreaterThan(10)
    expect(story.opening.length).toBeGreaterThan(30)
    expect(story.counsel.length).toBeGreaterThan(20)
    expect(story.victoryEpilogue.length).toBeGreaterThan(30)
    expect(story.defeatReflection.length).toBeGreaterThan(20)
    expect(existsSync(resolve(publicDir, story.victoryPlate.replace(/^\//, '')))).toBe(true)
    expect(`${story.chapterLabel} ${story.chapterTitle} ${story.deityQuote} ${story.opening} ${story.counsel} ${story.victoryEpilogue} ${story.defeatReflection}`).not.toMatch(/[—–]/)
    seenChapters.add(spec.slot)
  }
  expect(seenChapters.size).toBe(73)
  const tutorial = campaignStoryFor(CAMPAIGN_MISSIONS.find(m => m.slot === 'tutorial')!)
  expect(tutorial.deityQuote.toLowerCase()).toContain('plank')
  expect(tutorial.deityQuote.toLowerCase()).not.toContain('gold')
})
