import { expect, test } from 'bun:test'
import { campaignBriefing, campaignSelection, missionOptions } from '../../resources/game/campaign-briefing'
import { snapshot } from '../../resources/game/controller'
import { CAMPAIGN_BY_SLOT, CAMPAIGN_MISSIONS, CampaignProgress, createCampaignSession } from '../../resources/game/campaigns'

test('all translated briefings keep the same stock, targets, mission locks and progression', () => {
  const progress = new CampaignProgress()
  progress.recordOutcome('base-roman-01', 'won')
  progress.recordOutcome('base-roman-02', 'lost')
  const numbers = (text: string) => text.match(/\d+/g) ?? []
  for (const mission of CAMPAIGN_MISSIONS) {
    const en = campaignBriefing(mission, progress)
    const original = missionOptions(mission.campaign, progress)
    for (const locale of ['de', 'fr'] as const) {
      const brief = campaignBriefing(mission, progress, locale)
      expect(brief.opening).not.toBe(en.opening)
      expect(brief.objective).not.toBe(en.objective)
      expect(numbers(brief.supplies)).toEqual(numbers(en.supplies))
      expect(numbers(brief.objective)).toEqual(numbers(en.objective))
      expect(numbers(brief.progression)).toEqual(numbers(en.progression))
      expect(JSON.stringify(brief)).not.toMatch(/(?:opening|campaign|goal|civ)\.|\{\w+\}/)
      const options = missionOptions(mission.campaign, progress, locale)
      expect(options.map(m => [m.slot, m.locked])).toEqual(original.map(m => [m.slot, m.locked]))
      expect(options.every((m, i) => m.label !== original[i]!.label && !m.label.includes('mission.'))).toBe(true)
    }
  }
})

test('live mission titles, targets and instructions can change language without changing simulation state', () => {
  for (const slot of ['tutorial', 'base-roman-01', 'base-roman-02', 'base-roman-03', 'base-roman-05', 'base-roman-06']) {
    const { session } = createCampaignSession(slot)
    try {
      const before = session.checksum()
      const en = snapshot(session, null, '', 1)
      for (const locale of ['de', 'fr'] as const) {
        const hud = snapshot(session, null, '', 1, null, false, true, 0, 1, locale)
        expect(hud.map).not.toBe(en.map)
        expect(hud.tutorialTip).not.toBe(en.tutorialTip)
        expect(hud.goalProgress).toEqual(en.goalProgress)
        for (const [i, goal] of hud.objectives.entries()) {
          expect(goal.text).not.toBe(en.objectives[i]!.text)
          expect(goal.text.match(/\d+/g)).toEqual(en.objectives[i]!.text.match(/\d+/g))
        }
      }
      expect(session.checksum()).toBe(before)
    }
    finally { session.dispose() }
  }
})

test('setup starts at the tutorial, then offers the next unlocked mission or a retry in the last series', () => {
  const progress = new CampaignProgress()
  expect(campaignSelection(progress).slot).toBe('tutorial')
  progress.recordOutcome('base-roman-01', 'won')
  progress.recordOutcome('base-asian-01', 'lost')
  const saved = CampaignProgress.restore(progress.snapshot())
  expect(campaignSelection(saved).slot).toBe('base-asian-01')
  expect(campaignSelection(saved, 'base-roman').slot).toBe('base-roman-02')
  saved.recordOutcome('base-roman-01', 'lost')
  expect(campaignSelection(saved, 'base-roman').slot).toBe('base-roman-02')
  expect(campaignSelection(saved, 'unknown').slot).toBe('base-asian-01')
})

test('the briefing gives the same targets and starting goods as the launched mission', () => {
  const progress = new CampaignProgress()
  for (const slot of ['tutorial', 'base-roman-01', 'base-egyptian-06']) {
    const { spec, session } = createCampaignSession(slot)
    try {
      const briefing = campaignBriefing(spec, progress)
      expect(briefing.objective).toBe(session.state.mission!.definition.objectives.find(o => o.id === 'primary')!.text)
      expect(briefing.supplies).toContain(`${session.view(1).goods.plank} planks`)
    }
    finally { session.dispose() }
  }
  expect(campaignBriefing(CAMPAIGN_BY_SLOT.get('base-asian-02')!, progress).objective).toContain('50%')
})

test('the coalition briefing distinguishes allies, hostile forces and replay unlocks', () => {
  const progress = new CampaignProgress()
  for (let i = 1; i <= 4; i++) progress.recordOutcome(`base-roman-0${i}`, 'won')
  const mission = campaignSelection(progress)
  const brief = campaignBriefing(mission, progress)
  expect(brief.allies).toBe('Amazons (hard)')
  expect(brief.enemies).toBe('Egyptians (hard), Asians (hard)')
  expect(brief.progression).toContain('Base Roman 6')
  progress.recordOutcome(mission.slot, 'won')
  expect(campaignBriefing(mission, progress)).toMatchObject({ replay: true, progression: 'Replaying keeps your completed missions.' })
  expect(campaignSelection(progress).slot).toBe('base-roman-06')
})

test('island advice follows the map even in an elimination mission', () => {
  const brief = campaignBriefing(CAMPAIGN_BY_SLOT.get('base-roman-03')!, new CampaignProgress())
  expect(brief.supplies).toContain('archipelago')
  expect(brief.opening).toContain('ferry')
})

test('completed missions stay available to replay alongside the next challenge', () => {
  const progress = new CampaignProgress()
  progress.recordOutcome('base-roman-01', 'won')
  progress.recordOutcome('base-roman-02', 'won')
  const options = missionOptions('base-roman', progress)
  expect(options.filter(option => !option.locked).map(option => option.slot)).toEqual(['base-roman-01', 'base-roman-02', 'base-roman-03'])
  expect(options[0]!.label).toContain('Completed')
  expect(options[3]!.label).toContain('Locked')
})
