import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { evaluateHomeOnboarding, HOME_ONBOARDING_STEPS } from '../../resources/game/home-onboarding'

const ROOT = join(import.meta.dir, '../..')

describe('Homepage above-the-fold Royal Herald onboarding', () => {
  test('progresses cleanly across Woodcutter -> Sawmill -> Residence -> 4x Thrive', () => {
    expect(HOME_ONBOARDING_STEPS.length).toBe(4)

    const s0 = evaluateHomeOnboarding({ hasWoodcutter: false, hasSawmill: false, hasResidence: false, speed: 1, buildings: 1 })
    expect(s0.completedCount).toBe(0)
    expect(s0.recommendedIndex).toBe(0)
    expect(s0.percent).toBe(0)
    expect(s0.allComplete).toBe(false)

    const s1 = evaluateHomeOnboarding({ hasWoodcutter: true, hasSawmill: false, hasResidence: false, speed: 1, buildings: 2 })
    expect(s1.completedCount).toBe(1)
    expect(s1.recommendedIndex).toBe(1)
    expect(s1.percent).toBe(25)

    const s2 = evaluateHomeOnboarding({ hasWoodcutter: true, hasSawmill: true, hasResidence: false, speed: 1, buildings: 3 })
    expect(s2.completedCount).toBe(2)
    expect(s2.recommendedIndex).toBe(2)
    expect(s2.percent).toBe(50)

    const s3 = evaluateHomeOnboarding({ hasWoodcutter: true, hasSawmill: true, hasResidence: true, speed: 1, buildings: 3 })
    expect(s3.completedCount).toBe(3)
    expect(s3.recommendedIndex).toBe(3)
    expect(s3.percent).toBe(75)
    expect(s3.allComplete).toBe(false)

    const s4 = evaluateHomeOnboarding({ hasWoodcutter: true, hasSawmill: true, hasResidence: true, speed: 4, buildings: 4 })
    expect(s4.completedCount).toBe(4)
    expect(s4.recommendedIndex).toBe(3)
    expect(s4.percent).toBe(100)
    expect(s4.allComplete).toBe(true)
  })

  test('index.stx renders Marcus Aurelius inside the live playing field without em-dashes', () => {
    const html = readFileSync(join(ROOT, 'resources/views/index.stx'), 'utf8')
    const canvasPos = html.indexOf('id="demo-map"')
    const topbarPos = html.indexOf('class="s3-field-topbar"')
    const heraldPos = html.indexOf('id="home-herald"')
    const toolbarPos = html.indexOf('role="toolbar"')
    expect(canvasPos).toBeGreaterThan(0)
    expect(topbarPos).toBeGreaterThan(canvasPos)
    expect(topbarPos).toBeLessThan(toolbarPos)
    expect(heraldPos).toBeGreaterThan(canvasPos)
    expect(heraldPos).toBeLessThan(toolbarPos)
    expect(html).toContain('/images/advisors/roman-herald.webp')
    expect(html).toContain('/assets/settlers-original/woodcutter.png')
    expect(html).toContain('/assets/settlers-original/forester.png')
    expect(html).toContain('/assets/settlers-original/sawmill.png')
    expect(html).toContain('/assets/settlers-original/stonecutter.png')
    expect(html).toContain('/assets/settlers-original/small-residence.png')
    expect(html).toContain('/images/hud-hd/lower-signpost-active.webp')
    expect(html).toContain('HomeAuthenticity')
    expect(html).toContain('playSfxPreview')
    expect(html).not.toContain('href="/showcase/settlement.webp"')
    expect(html).toContain('evaluateHomeOnboarding')
    expect(html).toContain('data-herald-recommended')
    expect(html).toContain('s3-field-herald-companion')
    expect(html).not.toMatch(/[—–]/)
  })
})
