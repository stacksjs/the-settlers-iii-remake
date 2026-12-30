import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'bun:test'
import { CAMPAIGN_MISSIONS } from '../../resources/game/campaigns'
import { CAMPAIGN_ARCS, campaignMedalPace, campaignStoryBeat, campaignStoryFor } from '../../resources/game/campaign-story'
import { evaluateCampaignStoryBeat, parseClockSeconds } from '../../resources/game/campaign-runtime'

const publicDir = resolve(import.meta.dir, '../../public')
const rootDir = resolve(import.meta.dir, '../..')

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

test('every one of the 73 campaign missions resolves to a faction-distinct illustrated story chapter with par targets', () => {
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
    expect(story.parGoldMinutes).toBeGreaterThan(0)
    expect(story.parSilverMinutes).toBeGreaterThan(story.parGoldMinutes)
    expect(existsSync(resolve(publicDir, story.victoryPlate.replace(/^\//, '')))).toBe(true)
    expect(`${story.chapterLabel} ${story.chapterTitle} ${story.deityQuote} ${story.opening} ${story.counsel} ${story.victoryEpilogue} ${story.defeatReflection}`).not.toMatch(/[—–]/)
    seenChapters.add(spec.slot)
  }
  expect(seenChapters.size).toBe(73)
  const tutorial = campaignStoryFor(CAMPAIGN_MISSIONS.find(m => m.slot === 'tutorial')!)
  expect(tutorial.deityQuote.toLowerCase()).toContain('plank')
  expect(tutorial.deityQuote.toLowerCase()).not.toContain('gold')

  // Distinct faction openings for the same archetype
  const roman1 = campaignStoryFor(CAMPAIGN_MISSIONS.find(m => m.slot === 'base-roman-01')!)
  const egypt1 = campaignStoryFor(CAMPAIGN_MISSIONS.find(m => m.slot === 'base-egyptian-01')!)
  const asian1 = campaignStoryFor(CAMPAIGN_MISSIONS.find(m => m.slot === 'base-asian-01')!)
  const amazon1 = campaignStoryFor(CAMPAIGN_MISSIONS.find(m => m.slot === 'amazons-01')!)
  expect(new Set([roman1.opening, egypt1.opening, asian1.opening, amazon1.opening]).size).toBe(4)
})

test('campaign medal pace, mid-mission story beats, and desktop story bundle wiring stay intact', () => {
  const roman1 = CAMPAIGN_MISSIONS.find(m => m.slot === 'base-roman-01')!
  const story = campaignStoryFor(roman1)
  expect(parseClockSeconds('12:30')).toBe(750)
  expect(campaignMedalPace(story, 600)).toBe('gold')
  expect(campaignMedalPace(story, 1200)).toBe('silver')
  expect(campaignMedalPace(story, 2400)).toBe('bronze')

  const seen = new Set<string>()
  const half = evaluateCampaignStoryBeat(roman1, { outcome: 'playing', goalProgress: '5 / 10', invaders: 0, enemyForts: 2 }, seen)
  expect(half?.kind).toBe('halfway')
  expect(half?.speaker).toBe('Jupiter')
  // Duplicate halfway does not spam
  expect(evaluateCampaignStoryBeat(roman1, { outcome: 'playing', goalProgress: '6 / 10', invaders: 0, enemyForts: 2 }, seen)).toBeNull()
  const contact = evaluateCampaignStoryBeat(roman1, { outcome: 'playing', goalProgress: '6 / 10', invaders: 2, enemyForts: 2 }, seen)
  expect(contact?.kind).toBe('first-contact')
  const finalBeat = evaluateCampaignStoryBeat(roman1, { outcome: 'playing', goalProgress: '9 / 10', invaders: 0, enemyForts: 2 }, seen)
  expect(finalBeat?.kind).toBe('final-push')
  expect(`${campaignStoryBeat(roman1, 'halfway').line} ${campaignStoryBeat(roman1, 'first-contact').line}`).not.toMatch(/[—–]/)

  // Desktop app bundles public/images/story and logo-heads.webp so zero campaign plates 404 offline
  const desktopBuild = readFileSync(resolve(rootDir, 'app/Desktop/build-views.ts'), 'utf8')
  expect(desktopBuild).toContain("'story'")
  expect(desktopBuild).toContain("'logo-heads.webp'")
  expect(existsSync(resolve(rootDir, 'resources/components/game/CampaignStoryHud.stx'))).toBe(true)
})
