import { expect, test } from 'bun:test'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { healing } from '@stacksjs/ts-game-engine/command/healing'
import { prepareHighMeadow } from '../../resources/game/high-meadow'
import { playerSlotsForContent } from '@stacksjs/ts-game-engine/rendering/player-colors'
import { mapName, snapshot } from '../../resources/game/controller'
import { restartLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { skirmishPlayers } from '@stacksjs/ts-game-engine/generation/skirmish-setup'

const config: SkirmishConfig = {
  seed: 12047, template: 'continent', size: 'small', resources: 'high', victory: 'elimination',
  players: skirmishPlayers('2v2', 'roman', [
    { civilization: 'egyptian', difficulty: 'normal' },
    { civilization: 'asian', difficulty: 'hard' },
    { civilization: 'amazon', difficulty: 'easy' },
  ]),
}

test('skirmishes keep the civilian start by default and reject unknown army presets', () => {
  const original = createSkirmishSession(config)
  const unarmed = createSkirmishSession({ ...config, army: 'none' })
  try {
    expect(unarmed.checksum()).toBe(original.checksum())
    expect([...unarmed.state.settlers.values()].some(s => s.soldier)).toBe(false)
    expect(() => createSkirmishSession({ ...config, army: 'extra' } as unknown as SkirmishConfig)).toThrow('army')
  }
  finally { original.dispose(); unarmed.dispose() }
})

test('every seat gets the same opening patrol across resource levels and civilizations', () => {
  for (const resources of ['low', 'medium', 'high'] as const) {
    const match = { ...config, resources, army: 'patrol' as const }
    const game = createSkirmishSession(match)
    const repeat = createSkirmishSession(match)
    try {
      expect(game.skipped).toEqual({})
      expect(repeat.checksum()).toBe(game.checksum())
      for (const id of [1, 2, 3, 4]) {
        const force = [...game.state.settlers.values()].filter(s => s.owner === id && s.soldier)
        expect(force.map(s => s.profession).sort()).toEqual(['bowman', 'bowman', 'pikeman', 'pikeman', 'swordsman', 'swordsman', 'swordsman'])
      }
      game.advance(3)
      expect(audit(game.context)).toEqual([])
    }
    finally { game.dispose(); repeat.dispose() }
  }
})

test('aborting preparation stops the opening before the patrol can be played', async () => {
  const stop = new AbortController()
  const updates: number[] = []
  const cancelled = await prepareHighMeadow({ signal: stop.signal, progress(percent) {
    updates.push(percent)
    stop.abort()
  } })
  expect(cancelled).toBeNull()
  expect(updates).toHaveLength(1)
  expect(await prepareHighMeadow({ signal: stop.signal })).toBeNull()
})

test('High Meadow opens on the wounded patrol with a live opponent and saves the rescue', async () => {
  const game = await prepareHighMeadow()
  if (!game) throw new Error('Missing battle')
  try {
    expect(mapName(game.session)).toBe('High Meadow')
    expect(playerSlotsForContent(game.session.identity.content, 2, [])).toEqual([0, 1])
    expect(snapshot(game.session, null, '', 0).rescue).toBe(58)
    expect(snapshot(game.session, null, '', 1).rescue).toBeNull()
    expect(game.session.checksum()).toBe('549f5e92')
    expect(game.session.state.tick).toBe(2049)
    expect(game.troops.selected()).toEqual([])
    expect(game.troops.groupSizes().slice(0, 3)).toEqual([2, 4, 6])
    expect(healing(game.session, 1).wounded.map(p => p.id)).toEqual([58])
    await game.rememberOpening()
    expect(game.send('seek-healing', { soldier: 58 })).toBeNull()
    expect(snapshot(game.session, null, '', 0).rescue).toBeNull()
    const resumed = restoreLocalGame(game.save())
    try {
      const retry = await restartLocalGame(resumed, new AbortController().signal)
      expect(retry.session.checksum()).toBe('549f5e92')
      expect(retry.troops.groupSizes().slice(0, 3)).toEqual([2, 4, 6])
      expect(snapshot(retry.session, null, '', 0).rescue).toBe(58)
      retry.session.dispose()
      resumed.advance(850)
      expect(resumed.session.checksum()).toBe('1a987de7')
      expect(healing(resumed.session, 2).huts).toMatchObject([{ staffed: true }])
      expect(healing(resumed.session, 1).wounded.map(p => p.id)).toEqual([57, 59])
      resumed.advance(362)
      expect(resumed.session.checksum()).toBe('2b09192e')
      expect(healing(resumed.session, 1).wounded).toEqual([])
      expect(resumed.session.state.settlers.get(58)?.soldier?.health).toBe(200)
      expect(audit(resumed.session.context)).toEqual([])
    }
    finally { resumed.session.dispose() }
  }
  finally { game.session.dispose() }
}, 60000)
