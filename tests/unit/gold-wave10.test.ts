import { describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  evaluateHeraldProgress,
  HERALD_PERSONAS,
  HERALD_STEPS,
  heraldForRace,
  heraldStepLine,
  typewriterSlice,
} from '../../resources/game/herald-tutorial'
import {
  buildSocialIntents,
  challengeSeedUrl,
  formatDailyShareSnippet,
} from '../../resources/game/social-share'

describe('Wave 10: animated Royal Herald persona, live onboarding & viral social sharing suite', () => {
  test('ships all 4 bespoke Settlers III Herald advisor portraits and 6 OpenGraph 1200x630 social cards', () => {
    const portraits = [
      'public/images/advisors/roman-herald.webp',
      'public/images/advisors/egyptian-herald.webp',
      'public/images/advisors/asian-herald.webp',
      'public/images/advisors/amazon-herald.webp',
    ]
    for (const rel of portraits) {
      const full = resolve(rel)
      expect(existsSync(full)).toBe(true)
      const bytes = statSync(full).size
      expect(bytes).toBeGreaterThan(10_000)
      expect(bytes).toBeLessThan(120_000)
    }

    const ogCards = [
      'public/images/og/settlers-home.jpg',
      'public/images/og/replays.jpg',
      'public/images/og/workshop.jpg',
      'public/images/og/highscores.jpg',
      'public/images/og/multiplayer.jpg',
      'public/images/og/players.jpg',
    ]
    for (const rel of ogCards) {
      const full = resolve(rel)
      expect(existsSync(full)).toBe(true)
      const bytes = statSync(full).size
      expect(bytes).toBeGreaterThan(40_000)
      expect(bytes).toBeLessThan(300_000)
    }
  })

  test('selects faction-specific Herald personas, reveals typewriter subtitles, and advances live chapters', () => {
    expect(heraldForRace('roman').name).toBe('Marcus')
    expect(heraldForRace('egyptian').name).toBe('Imhotep')
    expect(heraldForRace('asian').name).toBe('Master Shen')
    expect(heraldForRace('amazon').name).toBe('Lyra')
    expect(Object.keys(HERALD_PERSONAS)).toHaveLength(4)
    expect(HERALD_STEPS).toHaveLength(6)

    // Typewriter respects elapsed time and instant-completes under reduced motion
    const sample = heraldStepLine(HERALD_STEPS[0]!, HERALD_PERSONAS.roman)
    const partial = typewriterSlice(sample, 250, false, 40)
    expect(partial.done).toBe(false)
    expect(partial.text.length).toBe(10)
    const reduced = typewriterSlice(sample, 10, true, 40)
    expect(reduced.done).toBe(true)
    expect(reduced.text).toBe(sample)

    // Live simulation progression completes chapters cleanly
    let progress = { completedIds: [] as string[], minimized: false, muted: false, activeIndex: 0 }
    const step1 = evaluateHeraldProgress(progress, {
      buildings: [{ type: 'woodcutter', phase: 'active' }],
      settlers: 38,
      soldiers: 0,
      signs: 0,
      hasRally: false,
    })
    expect(step1.newlyCompleted?.id).toBe('timber')
    expect(step1.current.id).toBe('sawmill')
    progress = step1.next

    const stepAll = evaluateHeraldProgress(progress, {
      buildings: [
        { type: 'woodcutter', phase: 'active' },
        { type: 'sawmill', phase: 'active' },
        { type: 'stonecutter', phase: 'active' },
        { type: 'iron-mine', phase: 'active' },
        { type: 'barracks', phase: 'active' },
        { type: 'guard-tower', phase: 'active' },
      ],
      settlers: 64,
      soldiers: 8,
      signs: 4,
      hasRally: true,
    })
    expect(stepAll.allDone).toBe(true)
    expect(stepAll.next.completedIds).toHaveLength(6)
  })

  test('builds valid social intent URLs, Play-My-Seed deep links, and spoiler-free Daily Challenge cards', () => {
    const seedUrl = challengeSeedUrl('https://settlers-remake.app', { seed: 4242, civ: 'roman', template: 'archipelago' })
    expect(seedUrl).toBe('https://settlers-remake.app/play?seed=4242&civ=roman&template=archipelago')

    const intents = buildSocialIntents({
      title: 'Roman Victory',
      text: 'Built a thriving Roman colony!',
      url: seedUrl,
    })
    expect(intents.x).toContain('https://twitter.com/intent/tweet?')
    expect(intents.bluesky).toContain('https://bsky.app/intent/compose?text=')
    expect(intents.reddit).toContain('https://www.reddit.com/submit?')
    expect(intents.whatsapp).toContain('https://wa.me/?text=')

    const dailySnippet = formatDailyShareSnippet({
      dateKey: '2026-12-27',
      title: 'Jupiter\'s Archipelago',
      civilization: 'roman',
      seed: 987654,
      score: 3420,
      settlers: 148,
      durationLabel: '18:42',
      won: true,
    })
    expect(dailySnippet).toContain('The Settlers III Daily · 2026-12-27')
    expect(dailySnippet).toContain('Gold Par')
    expect(dailySnippet).toContain('Seed #987654')
    expect(dailySnippet).toContain('daily=1')
  })
})
