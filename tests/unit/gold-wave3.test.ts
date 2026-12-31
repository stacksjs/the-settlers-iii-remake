import { afterAll, describe, expect, it } from 'bun:test'
import { db } from '@stacksjs/database'
import { saveCampaignProgress } from '../../app/Campaigns/Store'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { ensurePlayerProfile, recordRankedMatchResult } from '../../app/Social/Store'
import { publishWorkshopMap } from '../../app/Workshop/Store'
import { computeEconomyRates, computeWorkforceLedger } from '@stacksjs/ts-game-engine/analysis/analytics'
import { CAMPAIGN_MISSIONS } from '../../resources/game/campaigns'
import { newSession } from '../../resources/game/controller'
import { campaignMedalFor, dailyChallengeConfig, dailyChallengeFor } from '../../resources/game/daily-challenge'
import { createScenarioEditor, symmetryPoints } from '@stacksjs/ts-game-engine/editor/editor'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { minimapPixelsForSession } from '@stacksjs/ts-game-engine/rendering/minimap'
import { rankTierForElo } from '../../resources/game/social'

const U_A = 992_001
const U_B = 992_002

function cleanup(): void {
  try { db.unsafe('DELETE FROM "campaign_saves" WHERE "user_id" IN (?, ?)', [U_A, U_B]).execute() } catch { /* ignore */ }
  try { db.unsafe('DELETE FROM "player_profiles" WHERE "user_id" IN (?, ?)', [U_A, U_B]).execute() } catch { /* ignore */ }
  try { db.unsafe('DELETE FROM "workshop_maps" WHERE "user_id" IN (?, ?)', [U_A, U_B]).execute() } catch { /* ignore */ }
  try { db.unsafe('DELETE FROM "room_invites" WHERE "sender_id" IN (?, ?) OR "recipient_id" IN (?, ?)', [U_A, U_B, U_A, U_B]).execute() } catch { /* ignore */ }
}

describe('wave 3 gold enhancements: minimap ores, ledger, medals, daily, symmetry, workshop MP, spectator, ELO', () => {
  afterAll(() => cleanup())

  it('renders surveyed ore beacons on minimap resources mode and computes workforce ledger + rates', () => {
    const session = newSession(42, 'roman')
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const tile = castle.y * session.state.map.width + castle.x
    session.state.players[0]!.signs.push({ tile, good: 'goldore', amount: 12, until: session.state.tick + 500 })

    const pixels = minimapPixelsForSession(session, 1, { territory: 'resources', settlers: 'none', buildings: false })
    expect(pixels.byteLength).toBeGreaterThan(0)

    const ledger = computeWorkforceLedger(session, 1)
    expect(ledger.carriersIdle + ledger.carriersBusy).toBeGreaterThan(0)
    expect(ledger.diggers).toBeGreaterThan(0)
    expect(ledger.builders).toBeGreaterThan(0)
    expect(ledger.ranks.length).toBe(3)

    const rates = computeEconomyRates(session, 1)
    expect(Array.isArray(rates)).toBe(true)
    session.dispose()
  })

  it('generates deterministic daily challenges and merges fastest campaign par-time medals', async () => {
    cleanup()
    const a = dailyChallengeFor('2026-12-26')
    const b = dailyChallengeFor('2026-12-26')
    const c = dailyChallengeFor('2026-12-27')
    expect(a).toEqual(b)
    expect(a.seed).not.toBe(c.seed)
    expect(dailyChallengeConfig(a).players.length).toBe(2)

    const slot = CAMPAIGN_MISSIONS[0]!.slot
    expect(campaignMedalFor(slot, false, 300)).toBeNull()
    expect(campaignMedalFor(slot, true, 300)).toBe('gold')
    expect(campaignMedalFor(slot, true, 500)).toBe('silver')
    expect(campaignMedalFor(slot, true, 2400)).toBe('bronze')

    await saveCampaignProgress(U_A, { completed: [slot], bestTimes: { [slot]: 950 } })
    const faster = await saveCampaignProgress(U_A, { completed: [slot], bestTimes: { [slot]: 620 } })
    const slower = await saveCampaignProgress(U_A, { completed: [slot], bestTimes: { [slot]: 1400 } })
    expect(faster.bestTimes[slot]).toBe(620)
    expect(slower.bestTimes[slot]).toBe(620)
  })

  it('supports editor symmetry brushes (mirror-180, quad) and flood-fill with atomic undo', () => {
    const editor = createScenarioEditor(GOLD_ENGINEERING, { width: 24, height: 24, id: 'sym', name: 'Sym', author: 'Test' })
    expect(symmetryPoints(24, 24, 3, 4, 'mirror-180')).toEqual([{ x: 3, y: 4 }, { x: 20, y: 19 }])
    expect(symmetryPoints(24, 24, 3, 4, 'quad').length).toBe(4)

    editor.paintTerrain(3, 4, 0, 'mountain', 'quad')
    expect(editor.doc.terrain[4 * 24 + 3]).toBe('mountain')
    expect(editor.doc.terrain[4 * 24 + 20]).toBe('mountain')
    expect(editor.doc.terrain[19 * 24 + 3]).toBe('mountain')
    expect(editor.doc.terrain[19 * 24 + 20]).toBe('mountain')
    expect(editor.undo()).toBe(true)
    expect(editor.doc.terrain[19 * 24 + 20]).toBe('grass')

    const filled = editor.floodFillTerrain(0, 0, 'desert')
    expect(filled).toBe(24 * 24)
    expect(editor.doc.terrain[12 * 24 + 12]).toBe('desert')
    expect(editor.undo()).toBe(true)
    expect(editor.doc.terrain[12 * 24 + 12]).toBe('grass')
  })

  it('hosts online matches on Workshop maps, computes spectator seatStats, updates ELO, and creates rematches', async () => {
    cleanup()
    const editor = createScenarioEditor(GOLD_ENGINEERING, { width: 48, height: 48, id: 'mp-ws', name: 'Arena 48', author: 'Marcus' })
    const ws = await publishWorkshopMap({ id: U_A, name: 'Marcus' }, {
      title: 'Arena 48',
      scenarioJson: JSON.stringify(editor.doc),
    })

    const rooms = new Rooms(() => {}, () => Date.now())
    const room = rooms.create({ id: U_A, name: 'Marcus' }, 42, {
      maxPlayers: 2,
      sharing: 'map',
      workshopMapId: ws.id,
      workshopMapTitle: ws.title,
    })
    rooms.join(room.code, { id: U_B, name: 'Livia' }, { sharing: 'map' })
    rooms.start(room.code, U_A)

    const watched = room.watch(999_999, 1)
    expect(watched.seatStats?.length).toBe(2)
    expect(watched.seatStats?.[0]?.settlers).toBeGreaterThan(0)
    expect(watched.seatStats?.[0]?.buildings).toBeGreaterThanOrEqual(1)

    const rematch = rooms.rematch(room.code, { id: U_A, name: 'Marcus' })
    expect(rematch.code).not.toBe(room.code)
    expect(rematch.describe().setup).toEqual({ kind: 'workshop', mapId: ws.id, title: ws.title })

    ensurePlayerProfile({ id: U_A, name: 'Marcus' })
    ensurePlayerProfile({ id: U_B, name: 'Livia' })
    const res = recordRankedMatchResult([{ id: U_A, name: 'Marcus' }], [{ id: U_B, name: 'Livia' }])
    expect(res.delta).toBeGreaterThanOrEqual(4)
    expect(rankTierForElo(1200)).toBe('Centurion')
    expect(rankTierForElo(1800)).toBe('Imperator')

    rooms.dispose()
  })
})
