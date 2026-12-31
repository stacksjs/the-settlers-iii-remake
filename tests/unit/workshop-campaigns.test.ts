import { afterAll, describe, expect, it } from 'bun:test'
import { db } from '@stacksjs/database'
import { getCampaignProgress, saveCampaignProgress } from '../../app/Campaigns/Store'
import {
  getWorkshopMap,
  listWorkshopMaps,
  publishWorkshopMap,
  recordWorkshopPlay,
  upvoteWorkshopMap,
} from '../../app/Workshop/Store'
import { mergeCampaignProgress } from '../../resources/game/campaign-sync'
import { CAMPAIGN_GROUPS, CAMPAIGN_MISSIONS } from '../../resources/game/campaigns'
import { createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'

const TEST_USER_1 = 991_001
const TEST_USER_2 = 991_002
const createdMapIds: number[] = []

function cleanup(): void {
  try {
    db.unsafe('DELETE FROM "campaign_saves" WHERE "user_id" IN (?, ?)', [TEST_USER_1, TEST_USER_2]).execute()
  }
  catch { /* ignore */ }
  try {
    if (createdMapIds.length) {
      const placeholders = createdMapIds.map(() => '?').join(',')
      db.unsafe(`DELETE FROM "workshop_map_votes" WHERE "map_id" IN (${placeholders})`, createdMapIds).execute()
      db.unsafe(`DELETE FROM "workshop_maps" WHERE "id" IN (${placeholders})`, createdMapIds).execute()
    }
    db.unsafe('DELETE FROM "workshop_map_votes" WHERE "user_id" IN (?, ?)', [TEST_USER_1, TEST_USER_2]).execute()
    db.unsafe('DELETE FROM "workshop_maps" WHERE "user_id" IN (?, ?)', [TEST_USER_1, TEST_USER_2]).execute()
  }
  catch { /* ignore */ }
}

describe('cloud campaign sync & community map workshop', () => {
  afterAll(() => cleanup())

  it('unions campaign progress across devices and filters invalid slot names', async () => {
    cleanup()
    expect(getCampaignProgress(TEST_USER_1).completed).toEqual([])

    const slotA = CAMPAIGN_MISSIONS[0]!.slot
    const slotB = CAMPAIGN_MISSIONS[1]!.slot
    const slotC = CAMPAIGN_MISSIONS[2]!.slot
    const groupA = CAMPAIGN_GROUPS[0]!.id
    const groupB = CAMPAIGN_GROUPS[1]!.id

    const first = await saveCampaignProgress(TEST_USER_1, {
      completed: [slotA, 'bogus-slot-99'],
      lastGroup: groupA,
    })
    expect(first.completed).toEqual([slotA])
    expect(first.lastGroup).toBe(groupA)
    expect(first.totalWins).toBe(1)

    // Syncing from a second device with a different completed mission preserves slotA!
    const second = await saveCampaignProgress(TEST_USER_1, {
      completed: [slotB],
      lastGroup: groupB,
    })
    expect(second.completed).toEqual([slotA, slotB].sort())
    expect(second.lastGroup).toBe(groupB)
    expect(second.totalWins).toBe(2)

    const merged = mergeCampaignProgress(
      { version: 1, completed: [slotC], attempted: [slotC], lastOutcomes: { [slotC]: 'won' }, lastGroup: groupA },
      second,
    )
    expect(merged.completed).toEqual([slotA, slotB, slotC].sort())
    expect(merged.lastGroup).toBe(groupA)
  })

  it('validates, publishes, searches, upvotes, and records plays for workshop maps', async () => {
    cleanup()

    const editor = createScenarioEditor(GOLD_ENGINEERING, {
      width: 48,
      height: 48,
      id: 'golden-fjords',
      name: 'Golden Fjords',
      author: 'Cartographer',
    })
    const validJson = JSON.stringify(editor.doc)

    // Invalid scenario JSON must be rejected server-side
    await expect(publishWorkshopMap({ id: TEST_USER_1, name: 'Marcus' }, {
      title: 'Broken Map',
      scenarioJson: '{"not":"a scenario"}',
    })).rejects.toThrow()

    const published = await publishWorkshopMap({ id: TEST_USER_1, name: 'Marcus' }, {
      title: 'Golden Fjords',
      description: 'Two-island timber and iron duel with rich mountain veins.',
      tags: 'naval, duel, gold',
      scenarioJson: validJson,
    })
    createdMapIds.push(published.id)

    expect(published.title).toBe('Golden Fjords')
    expect(published.width).toBe(48)
    expect(published.height).toBe(48)
    expect(published.playerCount).toBe(editor.doc.players.length)
    expect(published.tags).toEqual(['naval', 'duel', 'gold'])
    expect(published.scenarioJson).toBe(validJson)

    // Search and fetch full detail
    const found = listWorkshopMaps({ q: 'fjords', userId: TEST_USER_2 })
    expect(found.maps.some(m => m.id === published.id)).toBe(true)

    const detail = getWorkshopMap(published.id, TEST_USER_2)
    expect(detail.scenarioJson).toBe(validJson)

    // Upvote toggles cleanly
    const up = await upvoteWorkshopMap(published.id, TEST_USER_2)
    expect(up.upvoted).toBe(true)
    expect(up.upvotes).toBe(1)

    const un = await upvoteWorkshopMap(published.id, TEST_USER_2)
    expect(un.upvoted).toBe(false)
    expect(un.upvotes).toBe(0)

    // Play counter increments
    const played = await recordWorkshopPlay(published.id)
    expect(played.plays).toBe(1)
  })
})
